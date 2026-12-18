/**
 * Page check (design 2.6): fetch each cited page once, politely, and store how many characters
 * of each covered brand's terms it contains. Page text lives only in memory during matching and
 * is never written anywhere.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  PageCheckRecordSchema,
  SCHEMA_VERSION,
  type DerivedSite,
  type EntityId,
  type PageCheckRecord,
  type PageFetchReason,
} from '../contracts/index.ts';
import { readVersionedJson } from '../contracts/read-json.ts';
import type { BrandTerms, Clock, FetchLike, MatchBrands, Sleep } from './ports.ts';
import { writeJsonAtomic } from './store-writer.ts';

export const PAGE_USER_AGENT = 'binkan-note-pagecheck/1.0';
const ROBOTS_TOKEN = 'binkan-note-pagecheck';
export const HOST_DELAY_MS = 3_000;
export const PAGE_TIMEOUT_MS = 10_000;
export const PAGE_MAX_BYTES = 2 * 1024 * 1024;
export const PAGE_CACHE_DAYS = 28;
const MAX_REDIRECTS = 5;
const ROBOTS_MAX_CHARS = 500_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const HTTP_TOO_MANY_REQUESTS = 429;
/** Skipped as the host itself or any subdomain: cafe requires login, Instagram is a login wall. */
const POLICY_HOST_SUFFIXES = ['cafe.naver.com', 'instagram.com'];
const NAVER_BLOG_HOST = 'blog.naver.com';
const NAVER_MOBILE_BLOG_HOST = 'm.blog.naver.com';
const HTML_CONTENT_TYPE = /text\/html|application\/xhtml\+xml/i;

/** One URL to check and the brands to evaluate on it. */
export interface PageTarget {
  url: string;
  brands: readonly BrandTerms[];
}

/**
 * The pages to check after a first derive: every `CitedPage` URL in the panels, evaluated for
 * every brand that lists the category of a worklist citing the page (PageCheckRecord contract).
 */
export function pageTargetsFromSite(site: Pick<DerivedSite, 'brands' | 'worklists'>): PageTarget[] {
  const brandsByCategory = new Map<string, BrandTerms[]>();
  for (const brand of site.brands) {
    for (const category of brand.categories) {
      const list = brandsByCategory.get(category.key) ?? [];
      list.push({ id: brand.id, aliases: brand.aliases });
      brandsByCategory.set(category.key, list);
    }
  }
  const targets = new Map<string, Map<EntityId, BrandTerms>>();
  for (const worklist of site.worklists) {
    const brands = brandsByCategory.get(worklist.category.key) ?? [];
    for (const gap of worklist.gaps) {
      for (const page of gap.sources.groups.flatMap((group) => group.pages)) {
        const byId = targets.get(page.url) ?? new Map<EntityId, BrandTerms>();
        for (const brand of brands) byId.set(brand.id, brand);
        targets.set(page.url, byId);
      }
    }
  }
  return [...targets].map(([url, byId]) => ({ url, brands: [...byId.values()] }));
}

export function pageCheckFileName(url: string): string {
  return `${createHash('sha1').update(url).digest('hex')}.json`;
}

interface RobotsRules {
  allow: string[];
  disallow: string[];
}

const DISALLOW_ALL: RobotsRules = { allow: [], disallow: ['/'] };
const ALLOW_ALL: RobotsRules = { allow: [], disallow: [] };

/** Picks our product token's group, else `*`, as RFC 9309 describes. */
export function parseRobots(text: string): RobotsRules {
  type Group = { agents: string[]; allow: string[]; disallow: string[] };
  const groups: Group[] = [];
  let current: Group | null = null;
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
  const own = groups.filter((group) =>
    group.agents.some((agent) => agent !== '*' && ROBOTS_TOKEN.startsWith(agent)),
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
  const source = body
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${source}${anchored ? '$' : ''}`).test(path);
}

/** Longest match wins; an allow wins a tie (RFC 9309). */
export function robotsAllows(rules: RobotsRules, path: string): boolean {
  const longest = (patterns: string[]) =>
    Math.max(-1, ...patterns.filter((p) => robotsPatternMatches(p, path)).map((p) => p.length));
  return longest(rules.allow) >= longest(rules.disallow);
}

export function isPolicyHost(host: string): boolean {
  return POLICY_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

/** Visible text of an HTML document, roughly: scripts, styles and tags removed. */
export function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, '&');
}

type FetchOutcome =
  | { status: 'fetched'; text: string }
  | { status: 'unreachable'; reason: Exclude<PageFetchReason, 'policy'> }
  | { status: 'not_checked'; reason: 'policy' };

const POLICY_SKIP: FetchOutcome = { status: 'not_checked', reason: 'policy' };

function errorReason(error: unknown): 'timeout' | 'http_error' {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    ? 'timeout'
    : 'http_error';
}

async function readCapped(response: Response): Promise<string | null> {
  const reader = response.body?.getReader();
  if (reader === undefined) return '';
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > PAGE_MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export interface PageCheckOptions {
  /** The store's `pagecheck/` folder. */
  dir: string;
  fetch: FetchLike;
  match: MatchBrands;
  now: Clock;
  sleep: Sleep;
}

export interface PageCheckSummary {
  checked: number;
  cached: number;
  byStatus: Record<PageCheckRecord['status'], number>;
}

/** Fetches pages under the design 2.6 rules; robots answers are cached per origin for a run. */
export class PageChecker {
  private readonly robots = new Map<string, RobotsRules>();
  private readonly lastHit = new Map<string, number>();

  constructor(private readonly options: PageCheckOptions) {}

  /** Fixed delay per host, counted from the previous request to that host. */
  private async waitForHost(host: string): Promise<void> {
    const last = this.lastHit.get(host);
    const now = this.options.now().getTime();
    if (last !== undefined && last + HOST_DELAY_MS > now) {
      await this.options.sleep(last + HOST_DELAY_MS - now);
    }
    this.lastHit.set(host, this.options.now().getTime());
  }

  private async request(url: URL, accept: string): Promise<Response> {
    await this.waitForHost(url.host);
    return this.options.fetch(url, {
      headers: { 'User-Agent': PAGE_USER_AGENT, Accept: accept },
      redirect: 'manual',
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
    });
  }

  /**
   * robots.txt for the URL's origin. A 4xx other than 429 allows everything; 429, 5xx and network
   * errors disallow everything (RFC 9309; 429 means the host asks us to back off).
   */
  async robotsFor(url: URL): Promise<RobotsRules> {
    const origin = `${url.protocol}//${url.host}`;
    const cached = this.robots.get(origin);
    if (cached) return cached;
    let rules: RobotsRules;
    try {
      const response = await this.request(new URL('/robots.txt', origin), 'text/plain');
      if (response.ok) {
        rules = parseRobots((await response.text()).slice(0, ROBOTS_MAX_CHARS));
      } else {
        await response.body?.cancel();
        const clientError =
          response.status >= 400 &&
          response.status < 500 &&
          response.status !== HTTP_TOO_MANY_REQUESTS;
        rules = clientError ? ALLOW_ALL : DISALLOW_ALL;
      }
    } catch {
      rules = DISALLOW_ALL;
    }
    this.robots.set(origin, rules);
    return rules;
  }

  private async allowed(url: URL): Promise<boolean> {
    return robotsAllows(await this.robotsFor(url), url.pathname + url.search);
  }

  /** Fetches one page; the text it returns must not outlive the matching step. */
  async fetchPage(rawUrl: string): Promise<FetchOutcome> {
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      return { status: 'unreachable', reason: 'http_error' };
    }
    if (isPolicyHost(url.hostname)) return POLICY_SKIP;
    if (url.hostname === NAVER_BLOG_HOST) {
      // The desktop blog wraps posts in a frame; the mobile page has the text, if robots allows.
      url = new URL(url.href);
      url.hostname = NAVER_MOBILE_BLOG_HOST;
    }
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      if (isPolicyHost(url.hostname) || !(await this.allowed(url))) return POLICY_SKIP;
      let response: Response;
      try {
        response = await this.request(url, 'text/html,application/xhtml+xml');
      } catch (error) {
        return { status: 'unreachable', reason: errorReason(error) };
      }
      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location !== null) {
        await response.body?.cancel();
        url = new URL(location, url);
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        return { status: 'unreachable', reason: 'http_error' };
      }
      if (!HTML_CONTENT_TYPE.test(response.headers.get('content-type') ?? '')) {
        await response.body?.cancel();
        return { status: 'unreachable', reason: 'not_html' };
      }
      let html: string | null;
      try {
        html = await readCapped(response);
      } catch (error) {
        return { status: 'unreachable', reason: errorReason(error) };
      }
      if (html === null) return { status: 'unreachable', reason: 'too_large' };
      return { status: 'fetched', text: htmlToText(html) };
    }
    return { status: 'unreachable', reason: 'http_error' };
  }

  private recordPath(url: string): string {
    return join(this.options.dir, pageCheckFileName(url));
  }

  stored(url: string): PageCheckRecord | null {
    const path = this.recordPath(url);
    return existsSync(path) ? readVersionedJson(path, PageCheckRecordSchema) : null;
  }

  /**
   * True when a stored record from the last 28 days already answers the target: a page that could
   * not be fetched stays skipped for the cache period, and a fetched page needs a new fetch only
   * for brands it has not been evaluated for.
   */
  private isFresh(record: PageCheckRecord | null, target: PageTarget): boolean {
    if (record === null) return false;
    const age = this.options.now().getTime() - Date.parse(record.checkedAt);
    if (age >= PAGE_CACHE_DAYS * DAY_MS) return false;
    if (record.status !== 'fetched') return true;
    return target.brands.every((brand) => Object.hasOwn(record.matchedChars, brand.id));
  }

  /** Checks one target and stores its record. Returns null when the cached record still holds. */
  async check(target: PageTarget): Promise<PageCheckRecord | null> {
    const existing = this.stored(target.url);
    if (this.isFresh(existing, target)) return null;
    const outcome = await this.fetchPage(target.url);
    const checkedAt = this.options.now().toISOString();
    let record: PageCheckRecord;
    if (outcome.status === 'fetched') {
      const matches = this.options.match(outcome.text, target.brands);
      const keep = existing?.status === 'fetched' ? existing : null;
      const matchedChars = { ...keep?.matchedChars };
      const ambiguous = { ...keep?.ambiguous };
      for (const brand of target.brands) {
        const match = matches[brand.id] ?? { matchedChars: 0, ambiguous: false };
        matchedChars[brand.id] = match.matchedChars;
        ambiguous[brand.id] = match.ambiguous && match.matchedChars > 0;
      }
      record = {
        schemaVersion: SCHEMA_VERSION,
        url: target.url,
        status: 'fetched',
        checkedAt,
        matchedChars,
        ambiguous,
      };
    } else if (existing?.status === 'fetched' && this.isWithinCache(existing)) {
      // A recheck for new brands failed; the earlier verdicts are still within the cache period.
      return null;
    } else {
      record = {
        schemaVersion: SCHEMA_VERSION,
        url: target.url,
        status: outcome.status,
        reason: outcome.reason,
        checkedAt,
        matchedChars: {},
        ambiguous: {},
      };
    }
    writeJsonAtomic(this.recordPath(target.url), PageCheckRecordSchema.parse(record));
    return record;
  }

  private isWithinCache(record: PageCheckRecord): boolean {
    return this.options.now().getTime() - Date.parse(record.checkedAt) < PAGE_CACHE_DAYS * DAY_MS;
  }
}

/** Checks every target in order and counts the outcomes. */
export async function runPageChecks(
  targets: readonly PageTarget[],
  options: PageCheckOptions,
): Promise<PageCheckSummary> {
  const checker = new PageChecker(options);
  const summary: PageCheckSummary = {
    checked: 0,
    cached: 0,
    byStatus: { fetched: 0, unreachable: 0, not_checked: 0 },
  };
  for (const target of targets) {
    const record = await checker.check(target);
    if (record === null) {
      summary.cached += 1;
      continue;
    }
    summary.checked += 1;
    summary.byStatus[record.status] += 1;
  }
  return summary;
}
