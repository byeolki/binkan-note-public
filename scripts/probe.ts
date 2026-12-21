// One-off data probe against the GenRank API v2 (base key, hard unit cap).
// Standalone on purpose: Node built-ins only and erasable TypeScript, so it runs
// with `node --env-file=.env scripts/probe.ts --phase <name>` before any package exists.
//
// Every API response is written to probe/raw before it is parsed and indexed in
// probe/ledger.jsonl, so a re-run reads the saved answer instead of spending a unit again.

import { createHash } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

const API_BASE = 'https://www.genrank.com/api/v2';
const LANGUAGE = 'ko';
// The cap applies per quota day: the daily quota resets at midnight KST, so each night's run
// gets its own budget instead of sharing one total with earlier days.
const UNIT_CAP_PER_QUOTA_DAY = 75;
const MIN_UNITS_LEFT = 6;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const BULK2_UNIT_CAP = 60;
const BULK2_MIN_QUOTA_AT_START = 80;
const MIN_GAP_MS = 7_000;
const PROBE_DIR = 'probe';
const RAW_DIR = join(PROBE_DIR, 'raw');
const LEDGER_PATH = join(PROBE_DIR, 'ledger.jsonl');
const SELECTION_PATH = join(PROBE_DIR, 'selection.json');
const PAGES_PATH = join(PROBE_DIR, 'pages.json');
const SUMMARY_PATH = join(PROBE_DIR, 'probe.json');
const BOGUS_SLUG = 'probe-nonexistent-question-slug';
const API_TIMEOUT_MS = 30_000;
const DEFAULT_RETRY_AFTER_S = 10;

const PAGE_USER_AGENT = 'binkan-note-probe/0.1';
const PAGE_HOST_DELAY_MS = 3_000;
const PAGE_TIMEOUT_MS = 10_000;
const PAGE_MAX_BYTES = 2 * 1024 * 1024;
const PAGE_MAX_REDIRECTS = 5;
const PAGE_SAMPLE_SIZE = 60;
const ROBOTS_PATH = join(PROBE_DIR, 'robots.json');
// Matched as the host itself or any subdomain (m.cafe.naver.com, m.instagram.com).
const POLICY_SKIP_HOST_SUFFIXES = ['cafe.naver.com', 'instagram.com'];

// Response headers that may identify the account or session; never written to disk.
const DROPPED_RESPONSE_HEADERS = new Set(['set-cookie', 'authorization', 'cf-ray', 'x-request-id']);

type Params = Record<string, string>;

interface LedgerEntry {
  seq: number;
  key: string;
  route: string;
  params: Params;
  ifNoneMatch: string | null;
  status: number;
  code: string | null;
  estimatedCost: number;
  quotaRemaining: number | null;
  quotaMonthRemaining: number | null;
  etag: string | null;
  stale: string | null;
  phase: string;
  file: string;
  time: string;
}

interface SavedResponse {
  route: string;
  params: Params;
  ifNoneMatch: string | null;
  status: number;
  headers: Record<string, string>;
  body: unknown;
  fetchedAt: string;
}

interface Selection {
  leaves: string[];
  deep: string[];
  graph: string[];
  bulk: string[];
  bulkUpdatedSinceLeaf: string | null;
  bulk2: string[];
  backfill: { slug: string; week: string }[];
  history: { categoryKey: string; entityId: string } | null;
  entitySearch: { q?: string; domain?: string }[];
  entityDetail: string[];
  etag: { route: string; params: Params } | null;
}

class QuotaStop extends Error {}

function ensureDirs(): void {
  mkdirSync(RAW_DIR, { recursive: true });
}

function readLedger(): LedgerEntry[] {
  if (!existsSync(LEDGER_PATH)) return [];
  return readFileSync(LEDGER_PATH, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as LedgerEntry);
}

function requestKey(route: string, params: Params, ifNoneMatch: string | null): string {
  const sorted = Object.keys(params)
    .sort()
    .map((name) => `${name}=${String(params[name])}`)
    .join('&');
  return `${route}?${sorted}${ifNoneMatch === null ? '' : '#inm'}`;
}

function routeSlug(route: string): string {
  return route
    .replace(/^\//, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .slice(0, 60);
}

function headerNumber(headers: Headers, name: string): number | null {
  const value = headers.get(name);
  if (value === null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function quotaDayOf(time: string): string {
  return new Date(Date.parse(time) + KST_OFFSET_MS).toISOString().slice(0, 10);
}

function entriesOfQuotaDay(ledger: LedgerEntry[], day: string): LedgerEntry[] {
  return ledger.filter((entry) => quotaDayOf(entry.time) === day);
}

function currentQuotaDay(): string {
  return quotaDayOf(new Date().toISOString());
}

function unitsSpent(ledger: LedgerEntry[]): number {
  // Conservative: a 304 is counted at its estimate. The X-Quota-Remaining deltas are the
  // real number when they disagree.
  return ledger.reduce((sum, entry) => sum + entry.estimatedCost, 0);
}

function lastQuotaRemaining(ledger: LedgerEntry[]): number | null {
  for (let i = ledger.length - 1; i >= 0; i -= 1) {
    const value = ledger[i]?.quotaRemaining;
    if (value !== null && value !== undefined) return value;
  }
  return null;
}

function retryAfterSeconds(headers: Headers): number {
  const parsed = Number(headers.get('retry-after'));
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : DEFAULT_RETRY_AFTER_S;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readSaved(file: string): SavedResponse {
  return JSON.parse(readFileSync(file, 'utf8')) as SavedResponse;
}

interface CallOptions {
  cost?: number;
  ifNoneMatch?: string;
  phase: string;
}

async function callApi(
  route: string,
  params: Params,
  options: CallOptions,
): Promise<SavedResponse> {
  const fullParams: Params = { language: LANGUAGE, ...params };
  const ifNoneMatch = options.ifNoneMatch ?? null;
  const key = requestKey(route, fullParams, ifNoneMatch);
  const ledger = readLedger();
  // Only successful answers are reused; an error status is asked again on the next run.
  const previous = ledger.find(
    (entry) => entry.key === key && (entry.status === 200 || entry.status === 304),
  );
  if (previous !== undefined) return readSaved(previous.file);

  const apiKey = process.env['GENRANK_API_KEY'];
  if (apiKey === undefined || apiKey === '')
    throw new Error('GENRANK_API_KEY is not set; run with --env-file=.env');

  const cost = options.cost ?? 1;
  const today = entriesOfQuotaDay(ledger, currentQuotaDay());
  const spent = unitsSpent(today);
  if (spent + cost > UNIT_CAP_PER_QUOTA_DAY)
    throw new QuotaStop(
      `cap: ${String(spent)} spent today + ${String(cost)} would exceed ${String(UNIT_CAP_PER_QUOTA_DAY)}`,
    );
  const remaining = lastQuotaRemaining(today);
  if (remaining !== null && remaining - cost < MIN_UNITS_LEFT) {
    throw new QuotaStop(
      `reserve: ${String(remaining)} left, call costs ${String(cost)}, floor ${String(MIN_UNITS_LEFT)}`,
    );
  }

  const lastEntry = ledger.at(-1);
  const lastTime = lastEntry === undefined ? 0 : Date.parse(lastEntry.time);
  const wait = lastTime + MIN_GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);

  const url = new URL(API_BASE + route);
  for (const [name, value] of Object.entries(fullParams)) url.searchParams.set(name, value);

  for (;;) {
    const requestHeaders: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
    };
    if (ifNoneMatch !== null) requestHeaders['If-None-Match'] = ifNoneMatch;
    const response = await fetch(url, {
      headers: requestHeaders,
      redirect: 'manual',
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
    const text = await response.text();
    let body: unknown;
    try {
      body = text === '' ? null : JSON.parse(text);
    } catch {
      body = { unparsedText: text.slice(0, 2000) };
    }
    const headers: Record<string, string> = {};
    response.headers.forEach((value, name) => {
      if (!DROPPED_RESPONSE_HEADERS.has(name.toLowerCase())) headers[name] = value;
    });
    const code =
      body !== null && typeof body === 'object' && 'code' in body && typeof body.code === 'string'
        ? body.code
        : null;

    const seq = readLedger().length + 1;
    const file = join(RAW_DIR, `${String(seq).padStart(3, '0')}-${routeSlug(route)}.json`);
    const saved: SavedResponse = {
      route,
      params: fullParams,
      ifNoneMatch,
      status: response.status,
      headers,
      body,
      fetchedAt: new Date().toISOString(),
    };
    writeFileSync(file, JSON.stringify(saved, null, 2));
    const entry: LedgerEntry = {
      seq,
      key,
      route,
      params: fullParams,
      ifNoneMatch,
      status: response.status,
      code,
      estimatedCost: response.status === 429 && code === 'RATE_LIMITED' ? 0 : cost,
      quotaRemaining: headerNumber(response.headers, 'x-quota-remaining'),
      quotaMonthRemaining: headerNumber(response.headers, 'x-quota-month-remaining'),
      etag: response.headers.get('etag'),
      stale: response.headers.get('x-genrank-stale'),
      phase: options.phase,
      file,
      time: saved.fetchedAt,
    };
    appendFileSync(LEDGER_PATH, `${JSON.stringify(entry)}\n`);
    console.log(
      `[${String(seq)}] ${String(response.status)} ${route} ${JSON.stringify(fullParams).slice(0, 120)} quota=${String(entry.quotaRemaining)} month=${String(entry.quotaMonthRemaining)}`,
    );

    if (response.status === 429 && code === 'QUOTA_EXCEEDED')
      throw new QuotaStop('429 QUOTA_EXCEEDED');
    if (response.status === 429 && code === 'RATE_LIMITED') {
      await sleep(retryAfterSeconds(response.headers) * 1000 + 500);
      continue;
    }
    return saved;
  }
}

function readSelection(): Selection {
  if (!existsSync(SELECTION_PATH))
    throw new Error(`${SELECTION_PATH} is missing; write it after the globals phase`);
  return JSON.parse(readFileSync(SELECTION_PATH, 'utf8')) as Selection;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' ? value : null;
}

function savedBody(route: string, params: Params): unknown {
  const key = requestKey(route, { language: LANGUAGE, ...params }, null);
  const entry = readLedger().find((item) => item.key === key && item.status === 200);
  return entry === undefined ? null : readSaved(entry.file).body;
}

function savedBodies(routePrefix: string): { entry: LedgerEntry; body: unknown }[] {
  return readLedger()
    .filter((entry) => entry.route.startsWith(routePrefix) && entry.status === 200)
    .map((entry) => ({ entry, body: readSaved(entry.file).body }));
}

function questionSlugsOf(categoryKey: string, activeOnly: boolean): string[] {
  const body = asRecord(savedBody(`/categories/${categoryKey}/questions`, {}));
  return asArray(body['questions'])
    .map(asRecord)
    .filter((question) => !activeOnly || question['status'] === 'active')
    .map((question) => asString(question['slug']))
    .filter((slug): slug is string => slug !== null);
}

async function phasePing(): Promise<void> {
  await callApi('/runs', { weeks: '12' }, { phase: 'ping' });
}

async function phaseGlobals(): Promise<void> {
  await callApi('/runs', { weeks: '12' }, { phase: 'globals' });
  await callApi('/models', {}, { phase: 'globals' });
  await callApi('/categories', {}, { phase: 'globals' });
  await callApi('/sources', { scope: 'national' }, { phase: 'globals' });
  await callApi('/methodology', {}, { phase: 'globals' });
}

async function phaseLeaves(): Promise<void> {
  for (const key of readSelection().leaves) {
    await callApi(`/categories/${key}/questions`, {}, { phase: 'leaves' });
    await callApi(`/categories/${key}/rankings`, { limit: '100' }, { phase: 'leaves' });
  }
}

async function phaseDeep(): Promise<void> {
  const selection = readSelection();
  for (const key of selection.deep) {
    await callApi(`/categories/${key}/citations`, { limit: '50', urls: '10' }, { phase: 'deep' });
    await callApi(`/categories/${key}/matrix`, { limit: '50' }, { phase: 'deep' });
  }
  for (const key of selection.graph) {
    await callApi(`/categories/${key}/graph`, { domains: '30' }, { phase: 'deep' });
  }
}

interface WeekRun {
  week: string;
  completed: string | null;
  questions: number;
}

/** One run per week, newest week first. A week can list several completed runs (small
 * partial reruns); the completed national run with the most questions stands for it. */
function weeklyRuns(): WeekRun[] {
  const byWeek = new Map<string, WeekRun>();
  for (const run of asArray(asRecord(savedBody('/runs', { weeks: '12' }))['runs']).map(asRecord)) {
    if (run['status'] !== 'completed' || run['scope'] !== 'national') continue;
    const candidate: WeekRun = {
      week: asString(run['week_start']) ?? '',
      completed: asString(run['completed_at']),
      questions: asNumber(run['questions_completed']) ?? 0,
    };
    const current = byWeek.get(candidate.week);
    if (current === undefined || candidate.questions > current.questions)
      byWeek.set(candidate.week, candidate);
  }
  return [...byWeek.values()].sort((a, b) => b.week.localeCompare(a.week));
}

function previousRunCompletedAt(): string | null {
  return weeklyRuns()[1]?.completed ?? null;
}

function latestRunCompletedAt(): string | null {
  return weeklyRuns()[0]?.completed ?? null;
}

async function phaseBulk(): Promise<void> {
  const selection = readSelection();
  for (const [index, key] of selection.bulk.entries()) {
    const slugs = questionSlugsOf(key, true);
    if (slugs.length === 0)
      throw new Error(`no saved questions for ${key}; run the leaves phase first`);
    const params: Params = { slugs: (index === 0 ? [...slugs, BOGUS_SLUG] : slugs).join(',') };
    if (key === selection.bulkUpdatedSinceLeaf) {
      const since = previousRunCompletedAt();
      if (since !== null) params['updated_since'] = since;
    }
    await callApi('/questions/results', params, { phase: 'bulk', cost: slugs.length });
  }
  // Two slugs already read, asked again with updated_since after the latest run: shows
  // whether `unchanged` slugs are returned and whether they cost a unit.
  const firstSlugs = questionSlugsOf(selection.bulk[0] ?? '', true).slice(0, 2);
  const latest = latestRunCompletedAt();
  if (firstSlugs.length === 2 && latest !== null) {
    const since = new Date(Date.parse(latest) + 60_000).toISOString();
    await callApi(
      '/questions/results',
      { slugs: firstSlugs.join(','), updated_since: since },
      { phase: 'bulk', cost: 2 },
    );
  }
}

/** One cheap call that reads today's X-Quota-Remaining before any bulk read. */
async function phaseQuota(): Promise<void> {
  await callApi('/runs', { weeks: '2' }, { phase: 'quota' });
}

/**
 * Latest-week bulk results for more leaves, in selection order. Leaves that would push the
 * phase past its cap are cut from the end; leaves already saved cost nothing again.
 */
async function phaseBulk2(): Promise<void> {
  const ledger = readLedger();
  const firstReading = entriesOfQuotaDay(ledger, currentQuotaDay()).find(
    (entry) => entry.quotaRemaining !== null,
  )?.quotaRemaining;
  if (firstReading === undefined || firstReading === null)
    throw new QuotaStop('no quota reading today; run the quota phase first');
  if (firstReading < BULK2_MIN_QUOTA_AT_START)
    throw new QuotaStop(
      `quota ${String(firstReading)} at start is below ${String(BULK2_MIN_QUOTA_AT_START)}`,
    );
  for (const key of readSelection().bulk2) {
    const slugs = questionSlugsOf(key, true);
    if (slugs.length === 0)
      throw new Error(`no saved questions for ${key}; run the leaves phase first`);
    const params: Params = { slugs: slugs.join(',') };
    if (savedBody('/questions/results', params) === null) {
      const spent = unitsSpent(readLedger().filter((entry) => entry.phase === 'bulk2'));
      if (spent + slugs.length > BULK2_UNIT_CAP) {
        console.log(
          `cut ${key} and later leaves: ${String(spent)} + ${String(slugs.length)} > ${String(BULK2_UNIT_CAP)}`,
        );
        return;
      }
    }
    await callApi('/questions/results', params, { phase: 'bulk2', cost: slugs.length });
  }
}

async function phaseBackfill(): Promise<void> {
  const selection = readSelection();
  for (const { slug, week } of selection.backfill) {
    await callApi(`/questions/${slug}/results`, { week }, { phase: 'backfill' });
  }
  if (selection.history !== null) {
    await callApi(
      `/categories/${selection.history.categoryKey}/history`,
      { weeks: '26', top: '50', entity: selection.history.entityId },
      { phase: 'backfill' },
    );
  }
}

async function phaseEntities(): Promise<void> {
  const selection = readSelection();
  for (const search of selection.entitySearch) {
    const params: Params = {};
    if (search.q !== undefined) params['q'] = search.q;
    if (search.domain !== undefined) params['domain'] = search.domain;
    await callApi('/entities/search', params, { phase: 'entities' });
  }
  for (const id of selection.entityDetail)
    await callApi(`/entities/${id}`, {}, { phase: 'entities' });
}

async function phaseEtag(): Promise<void> {
  const target = readSelection().etag;
  if (target === null) return;
  const key = requestKey(target.route, { language: LANGUAGE, ...target.params }, null);
  const original = readLedger().find((entry) => entry.key === key && entry.status === 200);
  if (original === undefined || original.etag === null)
    throw new Error('etag target has no saved 200 with an ETag');
  await callApi(target.route, target.params, { phase: 'etag', ifNoneMatch: original.etag });
  // A 304 carries no X-Quota-* headers, so the next counted call shows whether it cost a unit.
  await callApi('/categories/places-cafes', {}, { phase: 'etag' });
}

interface RobotsRules {
  allow: string[];
  disallow: string[];
  fetchStatus: number | 'error';
  fetchedAt: string | null;
}

/** Saved robots.txt answers per origin, oldest first, appended by every run. */
type RobotsEvidence = Record<string, (RobotsRules & { phase: string })[]>;

type PolicyDetail = 'policy_host' | 'robots_disallow' | 'robots_unavailable';

interface BrandAliases {
  id: string;
  name: string;
  aliases: string[];
}

interface PageRecord {
  url: string;
  fetchedUrl: string | null;
  host: string;
  hostClass: string;
  status: 'mentioned' | 'not_mentioned' | 'unreachable' | 'not_checked';
  reason: string | null;
  detail: PolicyDetail | null;
  httpStatus: number | null;
  namedBrandIds: string[];
  matchedChars: Record<string, number>;
  checkedAt: string;
}

const robotsCache = new Map<string, RobotsRules & { phase: string }>();
const hostLastFetch = new Map<string, number>();

function hostClassOf(host: string): string {
  if (host === 'blog.naver.com' || host === 'm.blog.naver.com') return 'naver_blog';
  if (host.endsWith('cafe.naver.com')) return 'naver_cafe';
  if (host.includes('instagram.com')) return 'instagram';
  if (host.endsWith('news.naver.com') || host === 'v.daum.net' || host === 'news.nate.com')
    return 'news_portal';
  if (host.endsWith('.naver.com') || host === 'naver.me') return 'naver_other';
  if (host.endsWith('tistory.com')) return 'tistory';
  if (host.includes('youtube.com') || host === 'youtu.be') return 'youtube';
  if (host.includes('namu.wiki') || host.includes('wikipedia.org')) return 'wiki';
  if (host.includes('google.')) return 'google';
  return 'other_web';
}

function isPolicyHost(host: string): boolean {
  return POLICY_SKIP_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

function robotsUnavailable(rules: RobotsRules): boolean {
  return rules.fetchStatus === 'error' || rules.fetchStatus === 429 || rules.fetchStatus >= 500;
}

async function waitForHost(host: string): Promise<void> {
  const last = hostLastFetch.get(host) ?? 0;
  const wait = last + PAGE_HOST_DELAY_MS - Date.now();
  if (wait > 0) await sleep(wait);
  hostLastFetch.set(host, Date.now());
}

function parseRobots(text: string): { allow: string[]; disallow: string[] } {
  // Groups are matched by our product token first, then `*`, as RFC 9309 describes.
  const groups: { agents: string[]; allow: string[]; disallow: string[] }[] = [];
  let current: { agents: string[]; allow: string[]; disallow: string[] } | null = null;
  let lastWasAgent = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, '').trim();
    const separator = line.indexOf(':');
    if (separator < 0) continue;
    const field = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    if (field === 'user-agent') {
      if (current === null || !lastWasAgent) {
        current = { agents: [], allow: [], disallow: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (current === null) continue;
    if (field === 'allow' && value !== '') current.allow.push(value);
    if (field === 'disallow' && value !== '') current.disallow.push(value);
  }
  const token = 'binkan-note-probe';
  const own = groups.filter((group) =>
    group.agents.some((agent) => agent !== '*' && token.startsWith(agent)),
  );
  const chosen = own.length > 0 ? own : groups.filter((group) => group.agents.includes('*'));
  return {
    allow: chosen.flatMap((group) => group.allow),
    disallow: chosen.flatMap((group) => group.disallow),
  };
}

function robotsPatternMatches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith('$');
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const regex = new RegExp(
    `^${body
      .split('*')
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')}${anchored ? '$' : ''}`,
  );
  return regex.test(path);
}

function robotsAllows(rules: RobotsRules, path: string): boolean {
  const allowMatch = rules.allow.filter((pattern) => robotsPatternMatches(pattern, path));
  const disallowMatch = rules.disallow.filter((pattern) => robotsPatternMatches(pattern, path));
  const longestAllow = Math.max(-1, ...allowMatch.map((pattern) => pattern.length));
  const longestDisallow = Math.max(-1, ...disallowMatch.map((pattern) => pattern.length));
  return longestAllow >= longestDisallow;
}

async function robotsFor(origin: URL, phase: string): Promise<RobotsRules> {
  const cacheKey = `${origin.protocol}//${origin.host}`;
  const cached = robotsCache.get(cacheKey);
  if (cached !== undefined) return cached;
  await waitForHost(origin.host);
  const fetchedAt = new Date().toISOString();
  let rules: RobotsRules;
  try {
    const response = await fetch(`${cacheKey}/robots.txt`, {
      headers: { 'User-Agent': PAGE_USER_AGENT },
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
    });
    // 429 is treated like a server error (full disallow): the host is asking us to back off.
    if (response.status >= 400 && response.status < 500 && response.status !== 429) {
      rules = { allow: [], disallow: [], fetchStatus: response.status, fetchedAt };
    } else if (response.ok) {
      rules = {
        ...parseRobots((await response.text()).slice(0, 500_000)),
        fetchStatus: response.status,
        fetchedAt,
      };
    } else {
      // RFC 9309: an unreachable robots.txt (5xx) means full disallow.
      rules = { allow: [], disallow: ['/'], fetchStatus: response.status, fetchedAt };
    }
  } catch {
    rules = { allow: [], disallow: ['/'], fetchStatus: 'error', fetchedAt };
  }
  robotsCache.set(cacheKey, { ...rules, phase });
  return rules;
}

function readRobotsEvidence(): RobotsEvidence {
  return existsSync(ROBOTS_PATH)
    ? (JSON.parse(readFileSync(ROBOTS_PATH, 'utf8')) as RobotsEvidence)
    : {};
}

function saveRobotsEvidence(): void {
  const evidence = readRobotsEvidence();
  for (const [origin, observation] of robotsCache) {
    const list = evidence[origin] ?? [];
    if (!list.some((saved) => saved.fetchedAt === observation.fetchedAt)) list.push(observation);
    evidence[origin] = list;
  }
  writeFileSync(ROBOTS_PATH, JSON.stringify(evidence, null, 2));
}

async function readCapped(response: Response): Promise<{ text: string; tooLarge: boolean }> {
  const reader = response.body?.getReader();
  if (reader === undefined) return { text: '', tooLarge: false };
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > PAGE_MAX_BYTES) {
      await reader.cancel();
      return { text: '', tooLarge: true };
    }
    chunks.push(value);
  }
  return { text: Buffer.concat(chunks).toString('utf8'), tooLarge: false };
}

function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCodePoint(Number(code)));
}

function stripForMatch(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

function aliasesFor(name: string, extra: string[]): string[] {
  const candidates = new Set<string>([name, ...extra]);
  candidates.add(name.replace(/\s*\([^)]*\)\s*/g, '').trim());
  for (const value of [...candidates]) candidates.add(value.replace(/주식회사|㈜/g, '').trim());
  return [...candidates].filter((alias) => {
    const hangul = (alias.match(/[가-힣]/g) ?? []).length;
    const latin = (alias.match(/[a-zA-Z]/g) ?? []).length;
    return hangul >= 2 || latin >= 3;
  });
}

function countMatches(pageText: string, aliases: string[]): number {
  const stripped = stripForMatch(pageText);
  const lowered = pageText.normalize('NFKC').toLowerCase();
  let matched = 0;
  for (const alias of aliases) {
    if (/[가-힣]/.test(alias)) {
      const needle = stripForMatch(alias);
      if (needle === '') continue;
      matched += (stripped.split(needle).length - 1) * needle.length;
    } else {
      const needle = alias
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const hits = lowered.match(new RegExp(`(?<![a-z0-9])${needle}(?![a-z0-9])`, 'g')) ?? [];
      matched += hits.length * alias.length;
    }
  }
  return matched;
}

type PageOutcome = Omit<PageRecord, 'url' | 'hostClass' | 'namedBrandIds' | 'checkedAt'>;

function policySkip(fetchedUrl: string | null, host: string, detail: PolicyDetail): PageOutcome {
  return {
    fetchedUrl,
    host,
    status: 'not_checked',
    reason: 'policy',
    detail,
    httpStatus: null,
    matchedChars: {},
  };
}

function robotsDetail(rules: RobotsRules): PolicyDetail {
  return robotsUnavailable(rules) ? 'robots_unavailable' : 'robots_disallow';
}

async function fetchPage(rawUrl: string, brands: BrandAliases[]): Promise<PageOutcome> {
  let url = new URL(rawUrl);
  const originalHost = url.hostname;
  if (isPolicyHost(url.hostname)) return policySkip(null, originalHost, 'policy_host');
  if (url.hostname === 'blog.naver.com') {
    const mobile = new URL(url.href);
    mobile.hostname = 'm.blog.naver.com';
    const mobileRules = await robotsFor(mobile, 'pages');
    if (!robotsAllows(mobileRules, mobile.pathname + mobile.search)) {
      return policySkip(mobile.href, originalHost, robotsDetail(mobileRules));
    }
    url = mobile;
  }
  for (let hop = 0; hop <= PAGE_MAX_REDIRECTS; hop += 1) {
    const rules = await robotsFor(url, 'pages');
    if (!robotsAllows(rules, url.pathname + url.search))
      return policySkip(url.href, originalHost, robotsDetail(rules));
    await waitForHost(url.host);
    let response: Response;
    try {
      response = await fetch(url, {
        headers: { 'User-Agent': PAGE_USER_AGENT, Accept: 'text/html,application/xhtml+xml' },
        redirect: 'manual',
        signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
      });
    } catch (error) {
      const reason =
        error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'http_error';
      return {
        fetchedUrl: url.href,
        host: originalHost,
        status: 'unreachable',
        reason,
        detail: null,
        httpStatus: null,
        matchedChars: {},
      };
    }
    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location !== null) {
      await response.body?.cancel();
      url = new URL(location, url);
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      return {
        fetchedUrl: url.href,
        host: originalHost,
        status: 'unreachable',
        reason: 'http_error',
        detail: null,
        httpStatus: response.status,
        matchedChars: {},
      };
    }
    const contentType = response.headers.get('content-type') ?? '';
    if (!/text\/html|application\/xhtml\+xml/i.test(contentType)) {
      await response.body?.cancel();
      return {
        fetchedUrl: url.href,
        host: originalHost,
        status: 'unreachable',
        reason: 'not_html',
        detail: null,
        httpStatus: response.status,
        matchedChars: {},
      };
    }
    let body: { text: string; tooLarge: boolean };
    try {
      body = await readCapped(response);
    } catch (error) {
      const reason =
        error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'http_error';
      return {
        fetchedUrl: url.href,
        host: originalHost,
        status: 'unreachable',
        reason,
        detail: null,
        httpStatus: response.status,
        matchedChars: {},
      };
    }
    if (body.tooLarge) {
      return {
        fetchedUrl: url.href,
        host: originalHost,
        status: 'unreachable',
        reason: 'too_large',
        detail: null,
        httpStatus: response.status,
        matchedChars: {},
      };
    }
    const text = htmlToText(body.text);
    const matchedChars: Record<string, number> = {};
    for (const brand of brands) {
      const count = countMatches(text, brand.aliases);
      if (count > 0) matchedChars[brand.id] = count;
    }
    return {
      fetchedUrl: url.href,
      host: originalHost,
      status: Object.keys(matchedChars).length > 0 ? 'mentioned' : 'not_mentioned',
      reason: null,
      detail: null,
      httpStatus: response.status,
      matchedChars,
    };
  }
  return {
    fetchedUrl: url.href,
    host: originalHost,
    status: 'unreachable',
    reason: 'http_error',
    detail: null,
    httpStatus: null,
    matchedChars: {},
  };
}

interface CitedSample {
  url: string;
  categoryKey: string;
  namedBrandIds: Set<string>;
}

function bulkResults(): { categoryKey: string; result: Record<string, unknown> }[] {
  const selection = readSelection();
  const slugToCategory = new Map<string, string>();
  for (const key of selection.leaves)
    for (const slug of questionSlugsOf(key, false)) slugToCategory.set(slug, key);
  const out: { categoryKey: string; result: Record<string, unknown> }[] = [];
  for (const { body } of savedBodies('/questions/results')) {
    for (const result of asArray(asRecord(body)['results']).map(asRecord)) {
      const slug = asString(asRecord(result['question'])['slug']) ?? '';
      out.push({ categoryKey: slugToCategory.get(slug) ?? 'unknown', result });
    }
  }
  return out;
}

function collectCitedUrls(): CitedSample[] {
  const byUrl = new Map<string, CitedSample>();
  for (const { categoryKey, result } of bulkResults()) {
    for (const response of asArray(result['responses']).map(asRecord)) {
      const named = asArray(response['entities'])
        .map(asRecord)
        .map((entity) => asString(entity['id']))
        .filter((id): id is string => id !== null);
      for (const citation of asArray(response['citations']).map(asRecord)) {
        const url = asString(citation['url']);
        if (url === null || !/^https?:/i.test(url)) continue;
        const sample = byUrl.get(url) ?? { url, categoryKey, namedBrandIds: new Set<string>() };
        for (const id of named) sample.namedBrandIds.add(id);
        byUrl.set(url, sample);
      }
    }
  }
  return [...byUrl.values()];
}

function stratifiedSample(samples: CitedSample[], size: number): CitedSample[] {
  // Deterministic: order by a hash of the URL, then round-robin across host classes so
  // one dominant class (usually Naver blog) does not crowd out the rest.
  const byClass = new Map<string, CitedSample[]>();
  const hashed = [...samples].sort((a, b) =>
    createHash('sha1')
      .update(a.url)
      .digest('hex')
      .localeCompare(createHash('sha1').update(b.url).digest('hex')),
  );
  for (const sample of hashed) {
    const hostClass = hostClassOf(new URL(sample.url).hostname);
    const list = byClass.get(hostClass) ?? [];
    list.push(sample);
    byClass.set(hostClass, list);
  }
  const picked: CitedSample[] = [];
  while (picked.length < size && [...byClass.values()].some((list) => list.length > 0)) {
    for (const list of byClass.values()) {
      const next = list.shift();
      if (next !== undefined && picked.length < size) picked.push(next);
    }
  }
  return picked;
}

function brandsByCategory(): Map<string, BrandAliases[]> {
  const out = new Map<string, BrandAliases[]>();
  const detailAliases = new Map<string, string[]>();
  for (const { body } of savedBodies('/entities/')) {
    const entity = asRecord(asRecord(body)['entity']);
    const id = asString(entity['id']);
    if (id !== null)
      detailAliases.set(
        id,
        asArray(entity['aliases'])
          .map(asString)
          .filter((a): a is string => a !== null),
      );
  }
  for (const key of readSelection().leaves) {
    const rankings = asArray(
      asRecord(savedBody(`/categories/${key}/rankings`, { limit: '100' }))['rankings'],
    ).map(asRecord);
    out.set(
      key,
      rankings.map((row) => {
        const id = asString(row['id']) ?? '';
        const name = asString(row['name']) ?? '';
        return { id, name, aliases: aliasesFor(name, detailAliases.get(id) ?? []) };
      }),
    );
  }
  return out;
}

async function phasePages(): Promise<void> {
  const brands = brandsByCategory();
  const sample = stratifiedSample(collectCitedUrls(), PAGE_SAMPLE_SIZE);
  const existing = readPages();
  const done = new Set(existing.map((record) => record.url));
  const records = [...existing];
  for (const item of sample) {
    if (done.has(item.url)) continue;
    const categoryBrands = brands.get(item.categoryKey) ?? [];
    const result = await fetchPage(item.url, categoryBrands);
    const record: PageRecord = {
      url: item.url,
      hostClass: hostClassOf(new URL(item.url).hostname),
      namedBrandIds: [...item.namedBrandIds],
      checkedAt: new Date().toISOString(),
      ...result,
    };
    records.push(record);
    writeFileSync(PAGES_PATH, JSON.stringify(records, null, 2));
    console.log(
      `${record.status}${record.reason === null ? '' : `/${record.reason}`} ${record.hostClass} ${record.host}`,
    );
  }
  saveRobotsEvidence();
}

/** pages.json written before policy details existed has no `detail` key at all. */
type StoredPageRecord = Omit<PageRecord, 'detail'> & { detail?: PolicyDetail | null };

function readPages(): PageRecord[] {
  return existsSync(PAGES_PATH)
    ? (JSON.parse(readFileSync(PAGES_PATH, 'utf8')) as PageRecord[])
    : [];
}

/** The origin whose robots.txt decided a page: the rewrite or redirect target if any. */
function decidingOrigin(page: StoredPageRecord): string {
  const target = new URL(page.fetchedUrl ?? page.url);
  if (target.hostname === 'blog.naver.com') target.hostname = 'm.blog.naver.com';
  return `${target.protocol}//${target.host}`;
}

/** The saved robots answer in force when the page was decided: the latest one fetched
 * before the page, else the earliest saved one. */
function rulesInForce(evidence: RobotsEvidence, page: StoredPageRecord): RobotsRules | null {
  const list = evidence[decidingOrigin(page)] ?? [];
  const before = list.filter(
    (rules) => rules.fetchedAt === null || rules.fetchedAt <= page.checkedAt,
  );
  return before[before.length - 1] ?? list[0] ?? null;
}

function policyDetailOf(page: StoredPageRecord, evidence: RobotsEvidence): PolicyDetail | null {
  if (isPolicyHost(page.host)) return 'policy_host';
  const rules = rulesInForce(evidence, page);
  if (rules === null) return null;
  const target = new URL(page.fetchedUrl ?? page.url);
  if (robotsUnavailable(rules)) return 'robots_unavailable';
  return robotsAllows(rules, target.pathname + target.search) ? null : 'robots_disallow';
}

/** Re-reads robots.txt once for every sampled origin (no page fetches, no API units) and
 * fills `detail` on policy skips recorded before details existed. */
async function phaseRobots(): Promise<void> {
  const pages: StoredPageRecord[] = readPages();
  const origins = new Set<string>();
  for (const page of pages) {
    origins.add(new URL(page.url).origin);
    origins.add(decidingOrigin(page));
  }
  for (const origin of [...origins].sort()) {
    const rules = await robotsFor(new URL(origin), 'robots');
    console.log(
      `${String(rules.fetchStatus)} ${origin} allow=${String(rules.allow.length)} disallow=${String(rules.disallow.length)}`,
    );
  }
  saveRobotsEvidence();

  const evidence = readRobotsEvidence();
  const updated = pages.map((page) => {
    if (page.status !== 'not_checked' || page.reason !== 'policy')
      return { ...page, detail: page.detail ?? null };
    if (page.detail !== undefined && page.detail !== null) return page;
    const detail = policyDetailOf(page, evidence);
    if (detail === null)
      console.warn(`no saved robots answer explains the policy skip of ${page.url}`);
    return { ...page, detail };
  });
  writeFileSync(PAGES_PATH, JSON.stringify(updated, null, 2));
}

interface Cell {
  entityId: string;
  modelId: string;
  trials: number;
  mentions: number;
}

function cellsOf(result: Record<string, unknown>): Cell[] {
  return asArray(asRecord(result['cells_4w'])['cells'])
    .map(asRecord)
    .map((cell) => ({
      entityId: asString(cell['entity_id']) ?? '',
      modelId: asString(cell['model_id']) ?? '',
      trials: asNumber(cell['trials']) ?? 0,
      mentions: asNumber(cell['mentions']) ?? 0,
    }));
}

const GAP_MIN_RIVAL_SURFACES = 3;
const GAP_MAX_BRAND_SURFACES = 1;
const BENCHMARK_SIZE = 5;
const RIVAL_MIN_WEEKS = 2;
const POSSIBLE_MIN_RATE_GAP = 0.25;
const POSSIBLE_MIN_REF_COUNT = 6;
const FEATURED_MIN_GAPS = 3;

type FeaturedTier = 'clear' | 'fallback' | 'none';

/** The featured-case gate: >= 3 clear gaps, else >= 3 clear + possible gaps. */
function featuredTierOf(clearGaps: number, possibleGaps: number): FeaturedTier {
  if (clearGaps >= FEATURED_MIN_GAPS) return 'clear';
  if (clearGaps + possibleGaps >= FEATURED_MIN_GAPS) return 'fallback';
  return 'none';
}

const TIER_ORDER: Record<FeaturedTier, number> = { clear: 0, fallback: 1, none: 2 };

interface GapEstimate {
  slug: string;
  clear: boolean;
  possible: boolean;
  rivalSurfaces: number;
  brandSurfaces: number;
  gapAnswersLatest: number;
  gapAnswersCitingLatest: number;
}

// Older model_ids of a current surface, taken from the model_id in saved responses per week
// (`/models` effective dates do not match them): Gemini answered as 3.6 Flash in week 10-25.
const SURFACE_ALIASES: Record<string, string> = {
  'google/gemini-3.6-flash': 'google/gemini-3.5-flash-lite',
};
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

interface QuestionScope {
  weeks: Set<string>;
  scoredEntityIds: Set<string>;
}

function currentSurfaceOf(modelId: string, currentSurfaces: Set<string>): string | null {
  const surface = SURFACE_ALIASES[modelId] ?? modelId;
  return currentSurfaces.has(surface) ? surface : null;
}

function weeksBetween(fromWeek: string, toWeek: string): string[] {
  const weeks: string[] = [];
  for (let time = Date.parse(fromWeek); time <= Date.parse(toWeek); time += WEEK_MS) {
    weeks.push(new Date(time).toISOString().slice(0, 10));
  }
  return weeks;
}

/**
 * Who was scored in each question, over every kept week the probe has data for: the
 * cells_4w window of the bulk results plus any single-week responses saved by backfill.
 * Only the six current surfaces count; cells and responses of retired surfaces are ignored.
 */
function questionScopes(
  bulk: Record<string, unknown>[],
  weekly: Record<string, unknown>[],
  currentSurfaces: Set<string>,
): Map<string, QuestionScope> {
  const scopes = new Map<string, QuestionScope>();
  const scopeOf = (slug: string): QuestionScope => {
    const scope = scopes.get(slug) ?? {
      weeks: new Set<string>(),
      scoredEntityIds: new Set<string>(),
    };
    scopes.set(slug, scope);
    return scope;
  };
  for (const result of bulk) {
    const scope = scopeOf(asString(asRecord(result['question'])['slug']) ?? '');
    const window = asRecord(result['cells_4w']);
    const fromWeek = asString(window['from_week']);
    const toWeek = asString(window['to_week']);
    if (fromWeek !== null && toWeek !== null)
      for (const week of weeksBetween(fromWeek, toWeek)) scope.weeks.add(week);
    // cells_4w also lists entities with zero mentions, so a cell alone does not mean scored.
    for (const cell of cellsOf(result)) {
      if (cell.mentions > 0 && currentSurfaceOf(cell.modelId, currentSurfaces) !== null)
        scope.scoredEntityIds.add(cell.entityId);
    }
  }
  for (const result of weekly) {
    const scope = scopeOf(asString(asRecord(result['question'])['slug']) ?? '');
    const week = asString(result['week_start']);
    if (week !== null) scope.weeks.add(week);
    for (const response of asArray(result['responses']).map(asRecord)) {
      if (response['status'] !== 'ok') continue;
      if (currentSurfaceOf(asString(response['model_id']) ?? '', currentSurfaces) === null)
        continue;
      for (const entity of asArray(response['entities']).map(asRecord)) {
        const id = asString(entity['id']);
        if (id !== null) scope.scoredEntityIds.add(id);
      }
    }
  }
  return scopes;
}

function estimateGaps(
  entityId: string,
  results: Record<string, unknown>[],
  currentSurfaces: Set<string>,
  scopes: Map<string, QuestionScope>,
): GapEstimate[] {
  const isScored = (result: Record<string, unknown>): boolean =>
    scopes
      .get(asString(asRecord(result['question'])['slug']) ?? '')
      ?.scoredEntityIds.has(entityId) ?? false;
  // A null topic never widens the scope.
  const scoredTopics = new Set<string>();
  for (const result of results) {
    const topic = asString(asRecord(result['question'])['topic']);
    if (topic !== null && isScored(result)) scoredTopics.add(topic);
  }
  const estimates: GapEstimate[] = [];
  for (const result of results) {
    const question = asRecord(result['question']);
    const cells = cellsOf(result).filter((cell) => currentSurfaces.has(cell.modelId));
    const topic = asString(question['topic']);
    const inScope = isScored(result) || (topic !== null && scoredTopics.has(topic));
    if (!inScope) continue;
    const totals = new Map<string, number>();
    for (const cell of cells) {
      if (cell.entityId === entityId) continue;
      totals.set(cell.entityId, (totals.get(cell.entityId) ?? 0) + cell.mentions);
    }
    const benchmark = [...totals.entries()]
      .filter(([, mentions]) => mentions > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, BENCHMARK_SIZE)
      .map(([id]) => id);
    if (benchmark.length === 0) continue;
    const rivalSurfaces = new Set(
      cells
        .filter((cell) => benchmark.includes(cell.entityId) && cell.mentions >= RIVAL_MIN_WEEKS)
        .map((cell) => cell.modelId),
    ).size;
    const brandSurfaces = new Set(
      cells
        .filter((cell) => cell.entityId === entityId && cell.mentions >= 1)
        .map((cell) => cell.modelId),
    ).size;
    const surfaceTrials = new Map<string, number>();
    for (const cell of cells) surfaceTrials.set(cell.modelId, cell.trials);
    const n = [...surfaceTrials.values()].reduce((sum, trials) => sum + trials, 0);
    const kBrand = cells
      .filter((cell) => cell.entityId === entityId)
      .reduce((sum, cell) => sum + cell.mentions, 0);
    const benchmarkCounts = benchmark.map((id) => totals.get(id) ?? 0).sort((a, b) => a - b);
    const middle = Math.floor(benchmarkCounts.length / 2);
    const kRef =
      benchmarkCounts.length % 2 === 1
        ? (benchmarkCounts[middle] ?? 0)
        : ((benchmarkCounts[middle - 1] ?? 0) + (benchmarkCounts[middle] ?? 0)) / 2;
    const clear =
      rivalSurfaces >= GAP_MIN_RIVAL_SURFACES && brandSurfaces <= GAP_MAX_BRAND_SURFACES;
    const possible =
      !clear &&
      n > 0 &&
      (kRef - kBrand) / n >= POSSIBLE_MIN_RATE_GAP &&
      kRef >= POSSIBLE_MIN_REF_COUNT;
    let gapAnswers = 0;
    let gapAnswersCiting = 0;
    for (const response of asArray(result['responses']).map(asRecord)) {
      if (response['status'] !== 'ok') continue;
      const named = asArray(response['entities']).map((entity) => asString(asRecord(entity)['id']));
      if (named.includes(entityId) || !named.some((id) => id !== null && benchmark.includes(id)))
        continue;
      gapAnswers += 1;
      if (asArray(response['citations']).length > 0) gapAnswersCiting += 1;
    }
    estimates.push({
      slug: asString(question['slug']) ?? '',
      clear,
      possible,
      rivalSurfaces,
      brandSurfaces,
      gapAnswersLatest: gapAnswers,
      gapAnswersCitingLatest: gapAnswersCiting,
    });
  }
  return estimates;
}

function phaseReport(): void {
  const ledger = readLedger();
  const selection = readSelection();
  const models = asRecord(savedBody('/models', {}));
  const currentSurfaces = new Set(
    asArray(models['models'])
      .map((model) => asString(asRecord(model)['model_id']))
      .filter((id): id is string => id !== null),
  );

  const unitsByPhase: Record<string, number> = {};
  for (const entry of ledger)
    unitsByPhase[entry.phase] = (unitsByPhase[entry.phase] ?? 0) + entry.estimatedCost;
  const byQuotaDay: Record<
    string,
    { requests: number; estimated: number; lastQuotaRemaining: number | null }
  > = {};
  for (const day of new Set(ledger.map((entry) => quotaDayOf(entry.time)))) {
    const entries = entriesOfQuotaDay(ledger, day);
    byQuotaDay[day] = {
      requests: entries.length,
      estimated: unitsSpent(entries),
      lastQuotaRemaining: lastQuotaRemaining(entries),
    };
  }

  const resultsByCategory = new Map<string, Record<string, unknown>[]>();
  for (const { categoryKey, result } of bulkResults()) {
    const list = resultsByCategory.get(categoryKey) ?? [];
    if (
      !list.some(
        (item) => asRecord(item['question'])['slug'] === asRecord(result['question'])['slug'],
      )
    )
      list.push(result);
    resultsByCategory.set(categoryKey, list);
  }

  const weeklyResults = savedBodies('/questions/')
    .filter(({ entry }) => /^\/questions\/[^/]+\/results$/.test(entry.route))
    .map(({ body }) => asRecord(body));
  const scopes = questionScopes(
    bulkResults().map(({ result }) => result),
    weeklyResults,
    currentSurfaces,
  );
  const scopeWeeksBySlug: Record<string, string[]> = {};
  for (const [slug, scope] of scopes) scopeWeeksBySlug[slug] = [...scope.weeks].sort();

  const shortlist: {
    entityId: string;
    categoryKey: string;
    name: string;
    rank: number;
    inScopeQuestions: number;
    clearGaps: number;
    possibleGaps: number;
    tier: FeaturedTier;
    citingShare: number | null;
    basis: string;
  }[] = [];
  for (const [categoryKey, results] of resultsByCategory) {
    const rankings = asArray(
      asRecord(savedBody(`/categories/${categoryKey}/rankings`, { limit: '100' }))['rankings'],
    ).map(asRecord);
    for (const row of rankings) {
      const rank = asNumber(row['rank']) ?? 0;
      if (rank < 8 || rank > 20) continue;
      const entityId = asString(row['id']) ?? '';
      const gaps = estimateGaps(entityId, results, currentSurfaces, scopes);
      const clear = gaps.filter((gap) => gap.clear);
      const flagged = gaps.filter((gap) => gap.clear || gap.possible);
      const answers = flagged.reduce((sum, gap) => sum + gap.gapAnswersLatest, 0);
      const citing = flagged.reduce((sum, gap) => sum + gap.gapAnswersCitingLatest, 0);
      shortlist.push({
        entityId,
        categoryKey,
        name: asString(row['name']) ?? '',
        rank,
        inScopeQuestions: gaps.length,
        clearGaps: clear.length,
        possibleGaps: flagged.length - clear.length,
        tier: featuredTierOf(clear.length, flagged.length - clear.length),
        citingShare: answers === 0 ? null : citing / answers,
        basis:
          'scope: current surfaces, saved weeks per question (scopeWeeksBySlug); verdict: bulk cells_4w (latest window); gap answers: latest-week responses',
      });
    }
  }
  shortlist.sort(
    (a, b) =>
      TIER_ORDER[a.tier] - TIER_ORDER[b.tier] ||
      b.clearGaps - a.clearGaps ||
      b.clearGaps + b.possibleGaps - (a.clearGaps + a.possibleGaps) ||
      (b.citingShare ?? 0) - (a.citingShare ?? 0) ||
      a.rank - b.rank,
  );

  const pages = readPages();
  const checked = pages.filter((page) => page.status !== 'not_checked');
  const reachable = checked.filter(
    (page) => page.status === 'mentioned' || page.status === 'not_mentioned',
  );
  const reachByClass: Record<
    string,
    { sampled: number; policy: number; checked: number; reachable: number }
  > = {};
  for (const page of pages) {
    const bucket = reachByClass[page.hostClass] ?? {
      sampled: 0,
      policy: 0,
      checked: 0,
      reachable: 0,
    };
    bucket.sampled += 1;
    if (page.status === 'not_checked') bucket.policy += 1;
    else bucket.checked += 1;
    if (page.status === 'mentioned' || page.status === 'not_mentioned') bucket.reachable += 1;
    reachByClass[page.hostClass] = bucket;
  }
  let recallPairs = 0;
  let recallHits = 0;
  for (const page of reachable) {
    for (const id of page.namedBrandIds) {
      recallPairs += 1;
      if ((page.matchedChars[id] ?? 0) > 0) recallHits += 1;
    }
  }

  const summary = {
    generatedAt: new Date().toISOString(),
    units: {
      capPerQuotaDay: UNIT_CAP_PER_QUOTA_DAY,
      estimatedTotal: unitsSpent(ledger),
      byPhase: unitsByPhase,
      byQuotaDay,
      firstQuotaRemaining:
        ledger.find((entry) => entry.quotaRemaining !== null)?.quotaRemaining ?? null,
      lastQuotaRemaining: lastQuotaRemaining(ledger),
      lastQuotaMonthRemaining:
        [...ledger].reverse().find((entry) => entry.quotaMonthRemaining !== null)
          ?.quotaMonthRemaining ?? null,
      requests: ledger.length,
    },
    selection,
    pageReach: {
      sampled: pages.length,
      policySkipped: pages.length - checked.length,
      checked: checked.length,
      reachable: reachable.length,
      reachRate: checked.length === 0 ? null : reachable.length / checked.length,
      byHostClass: reachByClass,
      mentionRecall: {
        pairs: recallPairs,
        hits: recallHits,
        rate: recallPairs === 0 ? null : recallHits / recallPairs,
      },
    },
    scopeWeeksBySlug,
    shortlistCandidates: shortlist,
  };
  writeFileSync(SUMMARY_PATH, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary.units, null, 2));
  console.log(JSON.stringify(summary.pageReach, null, 2));
  console.log(JSON.stringify(summary.shortlistCandidates, null, 2));
}

const PHASES: Record<string, () => Promise<void> | void> = {
  ping: phasePing,
  globals: phaseGlobals,
  leaves: phaseLeaves,
  deep: phaseDeep,
  bulk: phaseBulk,
  quota: phaseQuota,
  bulk2: phaseBulk2,
  backfill: phaseBackfill,
  entities: phaseEntities,
  etag: phaseEtag,
  pages: phasePages,
  robots: phaseRobots,
  report: phaseReport,
};

async function main(): Promise<void> {
  const flag = process.argv.indexOf('--phase');
  const name =
    flag >= 0 ? process.argv[flag + 1] : process.argv.includes('--ping') ? 'ping' : undefined;
  const phase = name === undefined ? undefined : PHASES[name];
  if (phase === undefined) {
    console.error(
      `usage: node --env-file=.env scripts/probe.ts --phase <${Object.keys(PHASES).join('|')}>`,
    );
    process.exit(2);
  }
  ensureDirs();
  try {
    await phase();
  } catch (error) {
    if (error instanceof QuotaStop) {
      console.error(`stopped: ${error.message}`);
      process.exit(3);
    }
    throw error;
  }
  if (readdirSync(RAW_DIR).length === 0) console.log('no API calls saved yet');
}

await main();
