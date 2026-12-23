/**
 * Page audit (pivot slice): fetch every page cited in one edition's answers, once, politely, and
 * store what the audit detectors read from it (`pageaudit/{week}/{sha1(normalizedUrl)}.json`).
 * Page HTML lives only in memory while the detectors run and is never written anywhere.
 *
 * Fetch rules are those of the page check (pagecheck.ts): robots.txt per origin, 3 s between
 * requests to a host, 10 s timeout, 2 MB cap, HTML only, the m.blog.naver.com rewrite, and the
 * policy hosts (genrank.com included). On top: one request per host at a time across workers,
 * policy and robots checked again on every redirect hop, and a user agent that names the site's
 * /about page.
 */
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  MAX_PAIRS_PER_PAGE_ANSWER,
  PageAuditSchema,
  SCHEMA_VERSION,
  loadPageAudits,
  normalizeAuditUrl,
  pageAuditPath,
  readQuestionResult,
  staleBefore,
  type AuditLabelClass,
  type EntityId,
  type PageAudit,
  type PageAuditOutcome,
  type PageAuditReason,
  type RawStore,
  type StoredCopiedPair,
  type SurfaceId,
  type WeekStart,
} from '../contracts/index.ts';
import {
  HOST_DELAY_MS,
  PAGE_TIMEOUT_MS,
  PAGE_USER_AGENT,
  decodeHtml,
  isPolicyHost,
  isWebUrl,
  parseRobots,
  readCapped,
  robotsAllows,
} from './pagecheck.ts';
import { normalizeCitedUrl } from '../analysis/cited-url.ts';
import type { Clock, FetchLike, Sleep } from './ports.ts';
import { writeJsonAtomic } from './store-writer.ts';

/** RFC 9309 asks crawlers to follow at least five redirects, for pages and robots.txt alike. */
const MAX_REDIRECTS = 5;
const ROBOTS_MAX_CHARS = 500_000;
const HTTP_OK = 200;
const HTTP_TOO_MANY_REQUESTS = 429;
const NAVER_BLOG_HOST = 'blog.naver.com';
const NAVER_MOBILE_BLOG_HOST = 'm.blog.naver.com';
const HTML_CONTENT_TYPE = /text\/html|application\/xhtml\+xml/i;
const PAGE_ACCEPT = 'text/html,application/xhtml+xml';
const NO_CONTENT_STATUSES: readonly number[] = [204, 205];
const ROBOTS_ACCEPT = 'text/plain';
/** Hosts are crawled in parallel up to this many at once; each host still sees one request at a time. */
export const DEFAULT_HOST_WORKERS = 8;

/**
 * The crawler's user agent: the page check's product token, so robots.txt groups written for it
 * apply, plus the /about URL where a site owner reads what is fetched and why.
 */
export function pageAuditUserAgent(siteUrl: string): string {
  return `${PAGE_USER_AGENT} (+${new URL('/about', siteUrl).href})`;
}

/** A brand named in a citing answer, with what the store knows of its other names and website. */
export interface AnswerEntity {
  id: EntityId;
  name: string;
  slug: string;
  aliases: readonly string[];
  website: string | null;
}

/** One answer that cited the page: what the detectors need for pairs and brand matches. */
export interface CitingAnswer {
  questionSlug: string;
  categories: readonly string[];
  surfaceId: SurfaceId;
  responseText: string;
  entities: readonly AnswerEntity[];
}

/**
 * One page to audit: the cited URL cleaned by `normalizeCitedUrl` (the form first seen), and
 * every answer citing it.
 */
export interface AuditTarget {
  url: string;
  /** GenRank's citation `type` (`blog`, `media`, ...), a hint for the page type. */
  genrankType: string | null;
  citedBy: readonly CitingAnswer[];
}

/** A fetched page; `html` must not outlive the detector call. */
export interface FetchedPage {
  url: string;
  /** Where the page was read after redirects and the Naver mobile rewrite. */
  finalUrl: string;
  /** The whole document, so header labels outside the post body (Naver 쇼핑 커넥트) are readable. */
  html: string;
}

export type FetchedFindings = Pick<
  PageAudit,
  | 'pageType'
  | 'textChars'
  | 'scriptRendered'
  | 'title'
  | 'contentHash'
  | 'language'
  | 'publishDate'
  | 'disclosures'
  | 'sellerOwned'
  | 'businessBlog'
  | 'brandMentions'
  | 'bannerImageCandidate'
  | 'pairs'
>;

/** Without page text only the host and GenRank's type are known; seller matches are by website or host. */
export type UnfetchedFindings = Pick<PageAudit, 'pageType' | 'sellerOwned'>;

/**
 * The audit detectors (src/analysis/audit), injected so the crawler does not depend on their
 * rules and tests can stand in for them.
 */
export interface PageAuditDetectors {
  inspectFetched(page: FetchedPage, target: AuditTarget): FetchedFindings;
  inspectUnfetched(target: AuditTarget): UnfetchedFindings;
}

function answerEntities(
  store: RawStore,
  refs: readonly { id: string; slug: string; name: string }[],
  cache: Map<EntityId, AnswerEntity>,
): AnswerEntity[] {
  return refs.map((ref) => {
    const cached = cache.get(ref.id);
    if (cached) return cached;
    const stored = store.entity(ref.id);
    const detail = stored?.kind === 'detail' ? stored.data.entity : null;
    const entity: AnswerEntity = {
      id: ref.id,
      name: ref.name,
      slug: ref.slug,
      aliases: detail?.aliases ?? [],
      website: detail?.website ?? null,
    };
    cache.set(ref.id, entity);
    return entity;
  });
}

/**
 * Every page cited by an answer of `week`, once per cleaned and normalized URL (the audit file
 * name), with all the answers that cited it. Citations without a URL are dropped.
 */
export function auditTargetsForWeek(store: RawStore, week: WeekStart): AuditTarget[] {
  const targets = new Map<
    string,
    { url: string; genrankType: string | null; citedBy: CitingAnswer[] }
  >();
  const entities = new Map<EntityId, AnswerEntity>();
  for (const slug of Object.keys(store.week(week).questions).sort()) {
    const result = readQuestionResult(store, week, slug);
    if (result === null) continue;
    for (const response of result.responses) {
      const citations = response.citations ?? [];
      if (citations.length === 0) continue;
      const answer: CitingAnswer = {
        questionSlug: slug,
        categories: result.question.categories ?? [],
        surfaceId: response.model_id,
        responseText: response.response_text ?? '',
        entities: answerEntities(store, response.entities ?? [], entities),
      };
      for (const citation of citations) {
        if (citation.url === null || citation.url === undefined) continue;
        // The cleaned form is what is requested and what the derive looks pages up by, so share
        // tokens and tracking parameters never leave in a request.
        const url = normalizeCitedUrl(citation.url).url;
        const key = normalizeAuditUrl(url);
        const target = targets.get(key) ?? {
          url,
          genrankType: citation.type ?? null,
          citedBy: [],
        };
        if (!target.citedBy.includes(answer)) target.citedBy.push(answer);
        targets.set(key, target);
      }
    }
  }
  return [...targets.values()];
}

type RobotsRules = ReturnType<typeof parseRobots>;
/** `reachable: false` when robots.txt timed out or answered 429 or 5xx: no verdict this pass. */
interface RobotsAnswer {
  rules: RobotsRules;
  reachable: boolean;
}

const ALLOW_ALL: RobotsRules = { allow: [], disallow: [] };
const ROBOTS_UNREACHABLE: RobotsAnswer = {
  rules: { allow: [], disallow: ['/'] },
  reachable: false,
};

/** What fetching one cited URL came to, before the detectors run. */
export type PageFetchResult =
  | { kind: 'fetched'; finalUrl: string; html: string; httpStatus: number }
  | {
      kind: 'unreachable';
      reason: Extract<PageAuditReason, 'http_error' | 'timeout' | 'network_error'>;
      httpStatus: number | null;
    }
  | {
      kind: 'not_checked';
      reason: Extract<PageAuditReason, 'robots' | 'policy' | 'not_html' | 'too_large'>;
      httpStatus: number | null;
    }
  /** robots.txt for a hop could not be read, so the page was not requested. */
  | { kind: 'robots_unreachable' };

/** The enum has no reason of its own for an empty body; the server did not serve the page, as with an HTTP error. */
function emptyBodyResult(httpStatus: number): Extract<PageFetchResult, { kind: 'unreachable' }> {
  return { kind: 'unreachable', reason: 'http_error', httpStatus };
}

type RequestErrorReason = 'timeout' | 'network_error';

function requestErrorReason(error: unknown): RequestErrorReason {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    ? 'timeout'
    : 'network_error';
}

/**
 * A 2xx that declares no body. Read as a fetched page with no text it would be filed as
 * script-rendered, so it is stored as unreachable and asked again at the end of the run.
 */
function declaresNoBody(response: Response): boolean {
  return (
    NO_CONTENT_STATUSES.includes(response.status) ||
    response.body === null ||
    response.headers.get('content-length')?.trim() === '0'
  );
}

function isRedirect(status: number): boolean {
  return status >= 300 && status < 400;
}

function parseUrl(raw: string, base?: URL): URL | null {
  try {
    return new URL(raw, base);
  } catch (error) {
    if (error instanceof TypeError) return null;
    throw error;
  }
}

/** A fragment never reaches the server; dropping it keeps one robots and request form per page. */
function withoutFragment(url: URL): URL {
  if (url.hash === '') return url;
  const plain = new URL(url.href);
  plain.hash = '';
  return plain;
}

/** The desktop blog wraps posts in a frame; the mobile page carries the text itself. */
function withNaverRewrite(url: URL): URL {
  if (url.hostname !== NAVER_BLOG_HOST) return url;
  const mobile = new URL(url.href);
  mobile.hostname = NAVER_MOBILE_BLOG_HOST;
  return mobile;
}

/**
 * Serializes requests per host and keeps `HOST_DELAY_MS` between the end of one request (its
 * body read included) and the start of the next, whichever worker sends them.
 */
class HostGate {
  private readonly tails = new Map<string, Promise<void>>();
  private readonly lastDone = new Map<string, number>();

  constructor(
    private readonly now: Clock,
    private readonly sleep: Sleep,
  ) {}

  async run<T>(host: string, task: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(host) ?? Promise.resolve();
    let release: () => void = () => undefined;
    const turn = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.tails.set(
      host,
      previous.then(() => turn),
    );
    await previous;
    try {
      const last = this.lastDone.get(host);
      const wait = last === undefined ? 0 : last + HOST_DELAY_MS - this.now().getTime();
      if (wait > 0) await this.sleep(wait);
      return await task();
    } finally {
      this.lastDone.set(host, this.now().getTime());
      release();
    }
  }
}

export interface PageAuditFetcherOptions {
  fetch: FetchLike;
  now: Clock;
  sleep: Sleep;
  userAgent: string;
}

type HopAnswer =
  | { kind: 'redirect'; location: string; httpStatus: number }
  | Exclude<PageFetchResult, { kind: 'robots_unreachable' }>;

/** Fetches cited pages under the rules in the module comment; robots answers are cached per origin. */
export class PageAuditFetcher {
  private readonly gate: HostGate;
  private readonly robots = new Map<string, Promise<RobotsAnswer>>();

  constructor(private readonly options: PageAuditFetcherOptions) {
    this.gate = new HostGate(options.now, options.sleep);
  }

  /** Forgets robots.txt answers that were unreachable, so a retry pass asks those hosts again. */
  async forgetUnreachableRobots(): Promise<void> {
    for (const [origin, pending] of [...this.robots]) {
      if (!(await pending).reachable) this.robots.delete(origin);
    }
  }

  private request<T>(url: URL, accept: string, read: (response: Response) => Promise<T>) {
    return this.gate.run(url.host, async () => {
      const response = await this.options.fetch(url, {
        headers: { 'User-Agent': this.options.userAgent, Accept: accept },
        redirect: 'manual',
        signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
      });
      return read(response);
    });
  }

  private robotsFor(url: URL): Promise<RobotsAnswer> {
    const origin = `${url.protocol}//${url.host}`;
    const cached = this.robots.get(origin);
    if (cached) return cached;
    const pending = this.readRobots(new URL('/robots.txt', origin)).catch((error: unknown) => {
      if (!(error instanceof Error)) throw error;
      return ROBOTS_UNREACHABLE;
    });
    this.robots.set(origin, pending);
    return pending;
  }

  /**
   * robots.txt as RFC 9309 reads it: up to five redirects, then allow all; a 4xx other than 429
   * allows all; 429, 5xx, a bad redirect and network errors leave the origin unreachable.
   */
  private async readRobots(start: URL): Promise<RobotsAnswer> {
    let current = start;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const answer = await this.request(current, ROBOTS_ACCEPT, async (response) => {
        const location = response.headers.get('location');
        if (isRedirect(response.status) && location !== null) {
          await response.body?.cancel();
          return { redirect: location };
        }
        if (response.ok) {
          const text = (await response.text()).slice(0, ROBOTS_MAX_CHARS);
          return { rules: { rules: parseRobots(text), reachable: true } };
        }
        await response.body?.cancel();
        const clientError =
          response.status >= 400 &&
          response.status < 500 &&
          response.status !== HTTP_TOO_MANY_REQUESTS;
        return { rules: clientError ? { rules: ALLOW_ALL, reachable: true } : ROBOTS_UNREACHABLE };
      });
      if ('rules' in answer) return answer.rules;
      const next = parseUrl(answer.redirect, current);
      if (next === null || !isWebUrl(next)) return ROBOTS_UNREACHABLE;
      current = next;
    }
    return { rules: ALLOW_ALL, reachable: true };
  }

  private async readPage(url: URL): Promise<HopAnswer> {
    try {
      return await this.request(url, PAGE_ACCEPT, async (response): Promise<HopAnswer> => {
        const httpStatus = response.status;
        const location = response.headers.get('location');
        if (isRedirect(httpStatus) && location !== null) {
          await response.body?.cancel();
          return { kind: 'redirect', location, httpStatus };
        }
        if (!response.ok) {
          await response.body?.cancel();
          return { kind: 'unreachable', reason: 'http_error', httpStatus };
        }
        if (declaresNoBody(response)) {
          await response.body?.cancel();
          return emptyBodyResult(httpStatus);
        }
        const contentType = response.headers.get('content-type') ?? '';
        if (!HTML_CONTENT_TYPE.test(contentType)) {
          await response.body?.cancel();
          return { kind: 'not_checked', reason: 'not_html', httpStatus };
        }
        const bytes = await readCapped(response);
        if (bytes === null) return { kind: 'not_checked', reason: 'too_large', httpStatus };
        const html = decodeHtml(bytes, contentType);
        if (html === null) return { kind: 'not_checked', reason: 'not_html', httpStatus };
        if (html.trim() === '') return emptyBodyResult(httpStatus);
        return { kind: 'fetched', finalUrl: url.href, html, httpStatus };
      });
    } catch (error) {
      return { kind: 'unreachable', reason: requestErrorReason(error), httpStatus: null };
    }
  }

  /** Fetches one cited URL; the HTML it returns must not outlive the detector call. */
  async fetchPage(rawUrl: string): Promise<PageFetchResult> {
    let url = parseUrl(rawUrl);
    if (url === null) return { kind: 'unreachable', reason: 'http_error', httpStatus: null };
    let lastStatus: number | null = null;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      // Checked on every hop, so a redirect cannot lead the crawler off the web, into a policy
      // host or past a robots.txt that disallows the target.
      if (!isWebUrl(url)) return { kind: 'not_checked', reason: 'policy', httpStatus: lastStatus };
      url = withNaverRewrite(withoutFragment(url));
      if (isPolicyHost(url.hostname)) {
        return { kind: 'not_checked', reason: 'policy', httpStatus: lastStatus };
      }
      const robots = await this.robotsFor(url);
      if (!robots.reachable) return { kind: 'robots_unreachable' };
      if (!robotsAllows(robots.rules, url.pathname + url.search)) {
        return { kind: 'not_checked', reason: 'robots', httpStatus: lastStatus };
      }
      const answer = await this.readPage(url);
      if (answer.kind !== 'redirect') return answer;
      lastStatus = answer.httpStatus;
      const next = parseUrl(answer.location, url);
      if (next === null) {
        return { kind: 'unreachable', reason: 'http_error', httpStatus: answer.httpStatus };
      }
      url = next;
    }
    return { kind: 'unreachable', reason: 'http_error', httpStatus: lastStatus };
  }
}

/**
 * Keeps the most similar `MAX_PAIRS_PER_PAGE_ANSWER` pairs per citing answer, in their given
 * order otherwise, so a record always meets the store's cap.
 */
export function capPairs(pairs: readonly StoredCopiedPair[]): StoredCopiedPair[] {
  const kept = new Set<StoredCopiedPair>();
  const byAnswer = new Map<string, StoredCopiedPair[]>();
  for (const pair of pairs) {
    const key = JSON.stringify([pair.questionSlug, pair.surfaceId]);
    byAnswer.set(key, [...(byAnswer.get(key) ?? []), pair]);
  }
  for (const group of byAnswer.values()) {
    const best = [...group].sort((a, b) => b.jaccard - a.jaccard);
    for (const pair of best.slice(0, MAX_PAIRS_PER_PAGE_ANSWER)) kept.add(pair);
  }
  return pairs.filter((pair) => kept.has(pair));
}

interface RecordBase {
  url: string;
  week: WeekStart;
  fetchedAt: string;
}

function fetchedRecord(base: RecordBase, httpStatus: number, findings: FetchedFindings): PageAudit {
  return {
    schemaVersion: SCHEMA_VERSION,
    ...base,
    outcome: 'fetched',
    httpStatus,
    ...findings,
    stale: findings.publishDate !== null && findings.publishDate < staleBefore(base.week),
    pairs: capPairs(findings.pairs),
  };
}

function unfetchedRecord(
  base: RecordBase,
  failure: { outcome: Exclude<PageAuditOutcome, 'fetched'>; reason: PageAuditReason },
  httpStatus: number | null,
  findings: UnfetchedFindings,
): PageAudit {
  return {
    schemaVersion: SCHEMA_VERSION,
    ...base,
    outcome: failure.outcome,
    reason: failure.reason,
    httpStatus,
    pageType: findings.pageType,
    textChars: null,
    scriptRendered: false,
    title: null,
    contentHash: null,
    language: null,
    publishDate: null,
    stale: false,
    disclosures: [],
    sellerOwned: findings.sellerOwned,
    businessBlog: null,
    brandMentions: null,
    bannerImageCandidate: false,
    pairs: [],
  };
}

/**
 * A 2xx other than 200 with no visible text is not the page. A 202 says the request was accepted,
 * not served; news.jkn.co.kr answers the crawler with a 202 bot-challenge document whose only
 * content is a script. A 200 with no visible text is the page itself, rendered by script.
 */
function isServedWithoutPage(httpStatus: number, findings: FetchedFindings): boolean {
  return httpStatus !== HTTP_OK && findings.textChars === 0;
}

/**
 * Builds the stored record for one fetch result. A robots.txt that could not be read stores the
 * page as unreachable with `network_error`: the host did not let us reach the page this run.
 */
export function pageAuditRecord(
  target: AuditTarget,
  result: PageFetchResult,
  context: { week: WeekStart; fetchedAt: string; detectors: PageAuditDetectors },
): PageAudit {
  const base = { url: target.url, week: context.week, fetchedAt: context.fetchedAt };
  if (result.kind === 'fetched') {
    const page = { url: target.url, finalUrl: result.finalUrl, html: result.html };
    const fetched = context.detectors.inspectFetched(page, target);
    if (!isServedWithoutPage(result.httpStatus, fetched)) {
      return fetchedRecord(base, result.httpStatus, fetched);
    }
    return unfetchedRecord(
      base,
      { outcome: 'unreachable', reason: 'http_error' },
      result.httpStatus,
      context.detectors.inspectUnfetched(target),
    );
  }
  const findings = context.detectors.inspectUnfetched(target);
  if (result.kind === 'robots_unreachable') {
    return unfetchedRecord(
      base,
      { outcome: 'unreachable', reason: 'network_error' },
      null,
      findings,
    );
  }
  return unfetchedRecord(
    base,
    { outcome: result.kind, reason: result.reason },
    result.httpStatus,
    findings,
  );
}

export interface PageAuditRunOptions extends PageAuditFetcherOptions {
  /** The store's `pageaudit/` folder; records go to `{dir}/{week}/`. */
  dir: string;
  week: WeekStart;
  detectors: PageAuditDetectors;
  hostWorkers?: number;
  log?: (line: string) => void;
}

export interface PageAuditRunSummary {
  targets: number;
  /** Already stored for this edition by an earlier, interrupted run; not fetched again. */
  kept: number;
  written: number;
  /** Pages fetched a second time at the end of the run. */
  retried: number;
  /** Pages left without a record because the detectors or the record check threw on them. */
  failed: string[];
}

/** Host a target is queued under: the first hop's host, after the Naver rewrite. */
function queueHost(url: string): string {
  const parsed = parseUrl(url);
  return parsed === null ? '' : withNaverRewrite(parsed).host;
}

/** One queue per host, largest first, so the longest host starts at once and sets the run time. */
function hostQueues(targets: readonly AuditTarget[]): AuditTarget[][] {
  const byHost = new Map<string, AuditTarget[]>();
  for (const target of targets) {
    const host = queueHost(target.url);
    byHost.set(host, [...(byHost.get(host) ?? []), target]);
  }
  return [...byHost.values()].sort((a, b) => b.length - a.length);
}

async function drain(
  queues: AuditTarget[][],
  workers: number,
  work: (target: AuditTarget) => Promise<void>,
): Promise<void> {
  const pending = [...queues];
  const worker = async () => {
    for (let queue = pending.shift(); queue !== undefined; queue = pending.shift()) {
      for (const target of queue) await work(target);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, workers) }, worker));
}

/**
 * Audits every target of one edition. Each record is written as soon as it is made, so an
 * interrupted run resumes: a target whose record already exists for this edition is kept as it
 * is. Records are never read from another edition. Unreachable pages get one more fetch after
 * all others; its result replaces the first record. A detector or schema error on one page is
 * logged and leaves that page without a record, so one bad page never stops the run.
 */
export async function runPageAudit(
  targets: readonly AuditTarget[],
  options: PageAuditRunOptions,
): Promise<PageAuditRunSummary> {
  const fetcher = new PageAuditFetcher(options);
  const log = options.log ?? (() => undefined);
  const summary: PageAuditRunSummary = {
    targets: targets.length,
    kept: 0,
    written: 0,
    retried: 0,
    failed: [],
  };
  const recordPath = (url: string) => join(options.dir, pageAuditPath(options.week, url));
  const todo = targets.filter((target) => !existsSync(recordPath(target.url)));
  summary.kept = targets.length - todo.length;
  const retry: AuditTarget[] = [];

  const audit = async (target: AuditTarget, isRetry: boolean) => {
    const result = await fetcher.fetchPage(target.url);
    try {
      const record = pageAuditRecord(target, result, {
        week: options.week,
        fetchedAt: options.now().toISOString(),
        detectors: options.detectors,
      });
      writeJsonAtomic(recordPath(target.url), PageAuditSchema.parse(record));
      if (!isRetry) summary.written += 1;
      // Unreachable records may pass on a second try, unlike a refusal by rule.
      if (!isRetry && record.outcome === 'unreachable') retry.push(target);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      // On the retry pass the first record stays in place.
      if (!isRetry) summary.failed.push(target.url);
      log(`page audit: no new record for ${target.url}: ${error.message}`);
    }
  };

  const workers = options.hostWorkers ?? DEFAULT_HOST_WORKERS;
  await drain(hostQueues(todo), workers, (target) => audit(target, false));
  await fetcher.forgetUnreachableRobots();
  summary.retried = retry.length;
  await drain(hostQueues(retry), workers, (target) => audit(target, true));
  return summary;
}

/** Counts of one edition's stored audits, for the run log and the report. */
export interface PageAuditCounts {
  pages: number;
  byOutcome: Record<PageAuditOutcome, number>;
  byReason: Partial<Record<PageAuditReason, number>>;
  /**
   * Each page once, first match wins in label order. This is a page-level count by the
   * crawler; the site's label rows come from the derive step.
   */
  byClass: Record<AuditLabelClass, number>;
  scriptRendered: number;
  notKorean: number;
  bannerImageCandidates: number;
  stale: number;
  pairs: number;
  pairsBySurface: Record<string, number>;
}

function pageClass(audit: PageAudit): AuditLabelClass {
  const visible = audit.disclosures.some(
    (item) => item.class === 'label_text' || item.class === 'banner',
  );
  if (visible) return 'disclosed';
  if (audit.sellerOwned.length > 0) return 'brand_side';
  if (audit.disclosures.some((item) => item.class === 'affiliate_link_only')) {
    return 'affiliate_link_only';
  }
  if (audit.outcome === 'unreachable') return 'unreachable';
  if (audit.outcome === 'not_checked' || audit.scriptRendered || audit.language === 'other') {
    return 'not_checked';
  }
  return 'no_text_label';
}

export function countPageAudits(audits: readonly PageAudit[]): PageAuditCounts {
  const counts: PageAuditCounts = {
    pages: audits.length,
    byOutcome: { fetched: 0, unreachable: 0, not_checked: 0 },
    byReason: {},
    byClass: {
      disclosed: 0,
      brand_side: 0,
      affiliate_link_only: 0,
      no_text_label: 0,
      unreachable: 0,
      not_checked: 0,
    },
    scriptRendered: 0,
    notKorean: 0,
    bannerImageCandidates: 0,
    stale: 0,
    pairs: 0,
    pairsBySurface: {},
  };
  for (const audit of audits) {
    counts.byOutcome[audit.outcome] += 1;
    if (audit.reason !== undefined) {
      counts.byReason[audit.reason] = (counts.byReason[audit.reason] ?? 0) + 1;
    }
    counts.byClass[pageClass(audit)] += 1;
    if (audit.scriptRendered) counts.scriptRendered += 1;
    if (audit.language === 'other') counts.notKorean += 1;
    if (audit.bannerImageCandidate) counts.bannerImageCandidates += 1;
    if (audit.stale) counts.stale += 1;
    counts.pairs += audit.pairs.length;
    for (const pair of audit.pairs) {
      counts.pairsBySurface[pair.surfaceId] = (counts.pairsBySurface[pair.surfaceId] ?? 0) + 1;
    }
  }
  return counts;
}

export interface AuditEditionOptions extends Omit<
  PageAuditRunOptions,
  'dir' | 'week' | 'userAgent'
> {
  store: RawStore;
  /** The store root; records go to `{dataDir}/pageaudit/{week}/`. */
  dataDir: string;
  /** The deployed site's URL, for the /about link in the user agent. */
  siteUrl: string;
  /** Defaults to the manifest's latest sealed week. */
  week?: WeekStart;
  /**
   * Audit only these cited URLs of the edition, fetching them again: their stored records are
   * removed before the run. An interrupted subset run is completed by a run without `urls`.
   */
  urls?: readonly string[];
}

/**
 * The targets of `urls`, matched by the stored file name so any spelling that normalizes to the
 * same URL works. Throws on a URL the edition does not cite, which would otherwise be skipped
 * silently.
 */
export function selectAuditTargets(
  targets: readonly AuditTarget[],
  urls: readonly string[],
  week: WeekStart,
): AuditTarget[] {
  const byPath = new Map(targets.map((item) => [pageAuditPath(week, item.url), item]));
  const selected = new Map<string, AuditTarget>();
  for (const url of urls) {
    const path = pageAuditPath(week, url);
    const found = byPath.get(path);
    if (found === undefined) throw new Error(`${url} is not cited in edition ${week}`);
    selected.set(path, found);
  }
  return [...selected.values()];
}

/** Audits one sealed edition of the raw store and returns the run summary and the stored counts. */
export async function auditEdition(
  options: AuditEditionOptions,
): Promise<{ week: WeekStart; run: PageAuditRunSummary; counts: PageAuditCounts }> {
  const manifest = options.store.manifest();
  const week = options.week ?? manifest.latestWeek;
  if (!manifest.weeks.includes(week)) {
    throw new Error(`week ${week} is not a sealed week of the store`);
  }
  const dir = join(options.dataDir, 'pageaudit');
  const { urls, ...runOptions } = options;
  const all = auditTargetsForWeek(options.store, week);
  const targets = urls === undefined ? all : selectAuditTargets(all, urls, week);
  if (urls !== undefined) {
    for (const item of targets) rmSync(join(dir, pageAuditPath(week, item.url)), { force: true });
  }
  const run = await runPageAudit(targets, {
    ...runOptions,
    dir,
    week,
    userAgent: pageAuditUserAgent(options.siteUrl),
  });
  const counts = countPageAudits(loadPageAudits(dir, week).all());
  return { week, run, counts };
}

/** One-line summaries of a run, for the CLI log and the workflow step summary. */
export function formatPageAuditReport(result: {
  week: WeekStart;
  run: PageAuditRunSummary;
  counts: PageAuditCounts;
}): string[] {
  const { week, run, counts } = result;
  const list = (record: Partial<Record<string, number>>) =>
    Object.entries(record)
      .map(([key, value]) => `${key} ${String(value ?? 0)}`)
      .join(', ');
  return [
    `page audit ${week}: ${String(run.targets)} cited pages, ${String(run.written)} written, ${String(run.kept)} kept from an earlier run, ${String(run.retried)} retried, ${String(run.failed.length)} without a record`,
    `outcomes: ${list(counts.byOutcome)}; reasons: ${list(counts.byReason)}`,
    `classes: ${list(counts.byClass)}`,
    `script-rendered ${String(counts.scriptRendered)}, not Korean ${String(counts.notKorean)}, banner-image candidates ${String(counts.bannerImageCandidates)}, stale ${String(counts.stale)}`,
    `copied pairs ${String(counts.pairs)}: ${list(counts.pairsBySurface)}`,
  ];
}
