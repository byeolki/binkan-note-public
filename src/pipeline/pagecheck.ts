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
import {
  brandTerms,
  hasUsableTerms,
  matchBrands,
  prepareText,
  type BrandTerms,
} from '../analysis/mention.ts';
import type { Clock, FetchLike, Sleep } from './ports.ts';
import { writeJsonAtomic } from './store-writer.ts';

export const PAGE_USER_AGENT = 'binkan-note-pagecheck/1.0';
const ROBOTS_TOKEN = 'binkan-note-pagecheck';
export const HOST_DELAY_MS = 3_000;
export const PAGE_TIMEOUT_MS = 10_000;
export const PAGE_MAX_BYTES = 2 * 1024 * 1024;
export const PAGE_CACHE_DAYS = 28;
/** A timeout or HTTP error may be passing, so it is retried after this many days. */
export const PAGE_RETRY_DAYS = 2;
const RETRY_REASONS: readonly (PageFetchReason | undefined)[] = ['timeout', 'http_error'];
/** RFC 9309 asks crawlers to follow at least five redirects, for pages and robots.txt alike. */
const MAX_REDIRECTS = 5;
const ROBOTS_MAX_CHARS = 500_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const HTTP_TOO_MANY_REQUESTS = 429;
/**
 * Skipped as the host itself or any subdomain: cafe requires login, Instagram is a login wall,
 * and GenRank's terms rule out fetching its own pages that answers cite.
 */
const POLICY_HOST_SUFFIXES = ['cafe.naver.com', 'instagram.com', 'genrank.com'];
/** Only web pages are fetched; `file:`, `data:`, `ftp:` and the like are left alone. */
const WEB_PROTOCOLS = ['http:', 'https:'];
const NAVER_BLOG_HOST = 'blog.naver.com';
const NAVER_MOBILE_BLOG_HOST = 'm.blog.naver.com';
const HTML_CONTENT_TYPE = /text\/html|application\/xhtml\+xml/i;
const CONTENT_TYPE_CHARSET = /charset\s*=\s*["']?([\w.:-]+)/i;
/** Matches both `<meta charset=...>` and `<meta http-equiv=... content="...; charset=...">`. */
const META_CHARSET = /<meta[^>]+charset\s*=\s*["']?([\w.:-]+)/i;
/** How far into the body a `<meta>` charset is looked for. */
const CHARSET_SNIFF_BYTES = 4096;
/**
 * Above this share of replacement characters among the non-ASCII ones, the page was decoded with
 * the wrong charset, and matching on it would report brands as absent that the page names.
 */
const MAX_REPLACEMENT_SHARE = 0.5;
const REPLACEMENT_CHARACTER = '\uFFFD';
const MAX_ASCII = 0x7f;
const MAX_CODE_POINT = 0x10ffff;
const HEX_RADIX = 16;

/** One URL to check and the brands to evaluate on it, with their prepared match terms. */
export interface PageTarget {
  url: string;
  brands: readonly BrandTerms[];
}

/**
 * The pages to check after a first derive: every `CitedPage` URL in the panels, evaluated for
 * every brand that lists the category of a worklist citing the page (PageCheckRecord contract).
 * A brand whose terms all fall to the length filter is left out, so no record carries an entry
 * for it and the analysis reports it as not run rather than not mentioned. A page left with no
 * brand to evaluate is not fetched at all.
 */
export function pageTargetsFromSite(site: Pick<DerivedSite, 'brands' | 'worklists'>): PageTarget[] {
  const brandsByCategory = new Map<string, BrandTerms[]>();
  for (const brand of site.brands) {
    const terms = brandTerms(brand);
    if (!hasUsableTerms(terms)) continue;
    for (const category of brand.categories) {
      const list = brandsByCategory.get(category.key) ?? [];
      list.push(terms);
      brandsByCategory.set(category.key, list);
    }
  }
  const targets = new Map<string, Map<EntityId, BrandTerms>>();
  for (const worklist of site.worklists) {
    const brands = brandsByCategory.get(worklist.category.key) ?? [];
    if (brands.length === 0) continue;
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

/** `reachable: false` when robots.txt timed out or answered 429 or 5xx: no verdict this pass. */
interface RobotsAnswer {
  rules: RobotsRules;
  reachable: boolean;
}

const ROBOTS_UNREACHABLE: RobotsAnswer = { rules: DISALLOW_ALL, reachable: false };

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

export function isWebUrl(url: URL): boolean {
  return WEB_PROTOCOLS.includes(url.protocol);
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
    .replace(/&#(\d+);/g, (_match, code: string) => codePointText(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, code: string) =>
      codePointText(Number.parseInt(code, HEX_RADIX)),
    )
    .replace(/&amp;/g, '&');
}

/** An out-of-range numeric entity would make `String.fromCodePoint` throw; it reads as a space. */
function codePointText(code: number): string {
  return Number.isInteger(code) && code >= 0 && code <= MAX_CODE_POINT
    ? String.fromCodePoint(code)
    : ' ';
}

function hasMostlyReplacementCharacters(text: string): boolean {
  let nonAscii = 0;
  let replaced = 0;
  for (const char of text) {
    if ((char.codePointAt(0) ?? 0) <= MAX_ASCII) continue;
    nonAscii += 1;
    if (char === REPLACEMENT_CHARACTER) replaced += 1;
  }
  return nonAscii > 0 && replaced / nonAscii > MAX_REPLACEMENT_SHARE;
}

function newDecoder(label: string | undefined): TextDecoder {
  if (label === undefined) return new TextDecoder('utf-8');
  try {
    return new TextDecoder(label);
  } catch (error) {
    // An unknown label throws a RangeError; the page is then tried as UTF-8 and judged below.
    if (error instanceof RangeError) return new TextDecoder('utf-8');
    throw error;
  }
}

/**
 * Decodes an HTML body with the charset from `Content-Type`, else from a `<meta>` tag near the
 * top, else UTF-8 (`euc-kr` included). Returns null when the result is mostly replacement
 * characters, since its text cannot support a "no mention" verdict.
 */
export function decodeHtml(bytes: Uint8Array, contentType: string): string | null {
  const head = Buffer.from(bytes.subarray(0, CHARSET_SNIFF_BYTES)).toString('latin1');
  const label = CONTENT_TYPE_CHARSET.exec(contentType)?.[1] ?? META_CHARSET.exec(head)?.[1];
  const text = newDecoder(label).decode(bytes);
  return hasMostlyReplacementCharacters(text) ? null : text;
}

type FetchOutcome =
  | { status: 'fetched'; text: string }
  | { status: 'unreachable'; reason: Exclude<PageFetchReason, 'policy'> }
  | { status: 'not_checked'; reason: 'policy' }
  /** robots.txt could not be read this pass; nothing is stored, so the next pass tries again. */
  | { status: 'deferred' };

const POLICY_SKIP: FetchOutcome = { status: 'not_checked', reason: 'policy' };
const DEFERRED: FetchOutcome = { status: 'deferred' };
const HTTP_ERROR: FetchOutcome = { status: 'unreachable', reason: 'http_error' };

function errorReason(error: unknown): 'timeout' | 'http_error' {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    ? 'timeout'
    : 'http_error';
}

function isRedirect(status: number): boolean {
  return status >= 300 && status < 400;
}

/** The body, or null once it passes `PAGE_MAX_BYTES`; the rest is not read. */
export async function readCapped(response: Response): Promise<Uint8Array | null> {
  const reader = response.body?.getReader();
  if (reader === undefined) return new Uint8Array();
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
  return Buffer.concat(chunks);
}

export interface PageCheckOptions {
  /** The store's `pagecheck/` folder. */
  dir: string;
  fetch: FetchLike;
  now: Clock;
  sleep: Sleep;
}

export interface PageCheckSummary {
  checked: number;
  cached: number;
  /** Pages left without a new record because their robots.txt could not be read. */
  deferred: number;
  byStatus: Record<PageCheckRecord['status'], number>;
}

/** What `PageChecker.check` did with one target. */
export type CheckResult =
  { kind: 'cached' } | { kind: 'deferred' } | { kind: 'stored'; record: PageCheckRecord };

/** Fetches pages under the design 2.6 rules; robots answers are cached per origin for a run. */
export class PageChecker {
  private readonly robots = new Map<string, RobotsAnswer>();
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
   * robots.txt for the URL's origin, following up to five redirects (each hop waits for its
   * host) and applying the final answer to this origin (RFC 9309). A 4xx other than 429 allows
   * everything, as do more than five redirects. 429, 5xx, a redirect without a usable Location
   * (including one to a scheme other than http or https) and network errors leave the origin unreachable for this pass: 429 means the host asks us to
   * back off.
   */
  async robotsFor(url: URL): Promise<RobotsAnswer> {
    const origin = `${url.protocol}//${url.host}`;
    const cached = this.robots.get(origin);
    if (cached) return cached;
    let answer: RobotsAnswer;
    try {
      answer = await this.readRobots(new URL('/robots.txt', origin));
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      answer = ROBOTS_UNREACHABLE;
    }
    this.robots.set(origin, answer);
    return answer;
  }

  private async readRobots(start: URL): Promise<RobotsAnswer> {
    let current = start;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const response = await this.request(current, 'text/plain');
      const location = response.headers.get('location');
      if (isRedirect(response.status) && location !== null) {
        await response.body?.cancel();
        current = new URL(location, current);
        if (!isWebUrl(current)) return ROBOTS_UNREACHABLE;
        continue;
      }
      if (response.ok) {
        const text = (await response.text()).slice(0, ROBOTS_MAX_CHARS);
        return { rules: parseRobots(text), reachable: true };
      }
      await response.body?.cancel();
      const clientError =
        response.status >= 400 &&
        response.status < 500 &&
        response.status !== HTTP_TOO_MANY_REQUESTS;
      return clientError ? { rules: ALLOW_ALL, reachable: true } : ROBOTS_UNREACHABLE;
    }
    return { rules: ALLOW_ALL, reachable: true };
  }

  /** Fetches one page; the text it returns must not outlive the matching step. */
  async fetchPage(rawUrl: string): Promise<FetchOutcome> {
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch (error) {
      if (error instanceof TypeError) return HTTP_ERROR;
      throw error;
    }
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      // Checked on every hop, so a redirect cannot lead the fetcher off the web either.
      if (!isWebUrl(url)) return POLICY_SKIP;
      if (url.hostname === NAVER_BLOG_HOST) {
        // The desktop blog wraps posts in a frame; the mobile page has the text, if robots
        // allows. This holds for a redirect into the desktop blog too.
        url = new URL(url.href);
        url.hostname = NAVER_MOBILE_BLOG_HOST;
      }
      if (isPolicyHost(url.hostname)) return POLICY_SKIP;
      const robots = await this.robotsFor(url);
      if (!robots.reachable) return DEFERRED;
      if (!robotsAllows(robots.rules, url.pathname + url.search)) return POLICY_SKIP;
      let response: Response;
      try {
        response = await this.request(url, 'text/html,application/xhtml+xml');
      } catch (error) {
        return { status: 'unreachable', reason: errorReason(error) };
      }
      const location = response.headers.get('location');
      if (isRedirect(response.status) && location !== null) {
        await response.body?.cancel();
        try {
          url = new URL(location, url);
        } catch (error) {
          if (error instanceof TypeError) return HTTP_ERROR;
          throw error;
        }
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        return HTTP_ERROR;
      }
      const contentType = response.headers.get('content-type') ?? '';
      if (!HTML_CONTENT_TYPE.test(contentType)) {
        await response.body?.cancel();
        return { status: 'unreachable', reason: 'not_html' };
      }
      let bytes: Uint8Array | null;
      try {
        bytes = await readCapped(response);
      } catch (error) {
        return { status: 'unreachable', reason: errorReason(error) };
      }
      if (bytes === null) return { status: 'unreachable', reason: 'too_large' };
      const html = decodeHtml(bytes, contentType);
      if (html === null) return { status: 'unreachable', reason: 'not_html' };
      return { status: 'fetched', text: htmlToText(html) };
    }
    return HTTP_ERROR;
  }

  private recordPath(url: string): string {
    return join(this.options.dir, pageCheckFileName(url));
  }

  stored(url: string): PageCheckRecord | null {
    const path = this.recordPath(url);
    return existsSync(path) ? readVersionedJson(path, PageCheckRecordSchema) : null;
  }

  /**
   * True when a stored record within its cache period already answers the target: 28 days, or
   * 2 days for a timeout or HTTP error. A page that could not be fetched stays skipped for its
   * period, and a fetched page needs a new fetch only for brands it has not been evaluated for.
   */
  private isFresh(record: PageCheckRecord | null, target: PageTarget): boolean {
    if (record === null || !this.isWithinCache(record)) return false;
    if (record.status !== 'fetched') return true;
    return target.brands.every((brand) => Object.hasOwn(record.matchedChars, brand.id));
  }

  /** Checks one target and stores its record, unless the cached record still holds. */
  async check(target: PageTarget): Promise<CheckResult> {
    const existing = this.stored(target.url);
    if (this.isFresh(existing, target)) return { kind: 'cached' };
    const outcome = await this.fetchPage(target.url);
    if (outcome.status === 'deferred') return { kind: 'deferred' };
    const checkedAt = this.options.now().toISOString();
    let record: PageCheckRecord;
    if (outcome.status === 'fetched') {
      const matches = matchBrands(prepareText(outcome.text), target.brands);
      // Entries of an expired record would look fresh again under the new checkedAt.
      const keep = existing?.status === 'fetched' && this.isWithinCache(existing) ? existing : null;
      const matchedChars = { ...keep?.matchedChars };
      const ambiguous = { ...keep?.ambiguous };
      for (const brand of target.brands) {
        const match = matches.get(brand.id);
        matchedChars[brand.id] = match?.matchedChars ?? 0;
        ambiguous[brand.id] = match?.ambiguous ?? false;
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
      return { kind: 'cached' };
    } else {
      record = this.failureRecord(target.url, outcome, checkedAt);
    }
    return { kind: 'stored', record: this.write(record) };
  }

  /** Stores `unreachable/http_error` for a target whose check threw. */
  storeCheckError(url: string): PageCheckRecord {
    const outcome = { status: 'unreachable', reason: 'http_error' } as const;
    return this.write(this.failureRecord(url, outcome, this.options.now().toISOString()));
  }

  private failureRecord(
    url: string,
    outcome: Extract<FetchOutcome, { reason: PageFetchReason }>,
    checkedAt: string,
  ): PageCheckRecord {
    return {
      schemaVersion: SCHEMA_VERSION,
      url,
      status: outcome.status,
      reason: outcome.reason,
      checkedAt,
      matchedChars: {},
      ambiguous: {},
    };
  }

  private write(record: PageCheckRecord): PageCheckRecord {
    writeJsonAtomic(this.recordPath(record.url), PageCheckRecordSchema.parse(record));
    return record;
  }

  private isWithinCache(record: PageCheckRecord): boolean {
    const days =
      record.status === 'unreachable' && RETRY_REASONS.includes(record.reason)
        ? PAGE_RETRY_DAYS
        : PAGE_CACHE_DAYS;
    return this.options.now().getTime() - Date.parse(record.checkedAt) < days * DAY_MS;
  }
}

/**
 * Checks every target in order and counts the outcomes. An unexpected error on one page is
 * stored as `unreachable/http_error` for that page, so one bad page never stops the pass.
 */
export async function runPageChecks(
  targets: readonly PageTarget[],
  options: PageCheckOptions,
): Promise<PageCheckSummary> {
  const checker = new PageChecker(options);
  const summary: PageCheckSummary = {
    checked: 0,
    cached: 0,
    deferred: 0,
    byStatus: { fetched: 0, unreachable: 0, not_checked: 0 },
  };
  for (const target of targets) {
    let result: CheckResult;
    try {
      result = await checker.check(target);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      result = { kind: 'stored', record: checker.storeCheckError(target.url) };
    }
    if (result.kind === 'cached') summary.cached += 1;
    if (result.kind === 'deferred') summary.deferred += 1;
    if (result.kind !== 'stored') continue;
    summary.checked += 1;
    summary.byStatus[result.record.status] += 1;
  }
  return summary;
}
