/**
 * Shared data contracts. The raw contract describes what the pipeline stores from the
 * GenRank API; the derived contract is the only input the site reads.
 */

import type { EntityDetailResponse, EntityRedirect } from './api-schemas.ts';

export const SCHEMA_VERSION = 2;
export type WeekStart = string; // Sunday KST, YYYY-MM-DD
export type SurfaceId = string; // model_id from /models
export type EntityId = string;

// ---- raw contract ----
// Zod schemas are lenient: unknown fields pass through, optional fields may be null.
export interface ApiMeta {
  route: string;
  params: Record<string, string>;
  fetchedAt: string;
  status: number;
  /** The API error `code` (WEEK_NOT_MEASURED, NOT_FOUND, RATE_LIMITED, QUOTA_EXCEEDED, ...); null on success. */
  errorCode: string | null;
  /** Kept for the record only: repeat reads send no If-None-Match, so no logic reads it. */
  etag: string | null;
  staleAt: string | null;
  quotaRemaining: number | null;
  quotaMonthRemaining: number | null;
}
export interface ApiResult<T> {
  data: T | null;
  meta: ApiMeta;
}
/**
 * `not_modified` stays in the enum for 304 responses, but the pipeline sends no If-None-Match,
 * so no code needs to produce or special-case it.
 */
export type RequestOutcome = 'ok' | 'not_modified' | 'missing' | 'failed' | 'stale';
/**
 * Request error codes after which a retry in the same week cannot succeed. A sealed week may
 * hold a `failed` record only with one of these codes; any other failure (503, rate limit,
 * quota) keeps the week open for the next run.
 */
export const TERMINAL_ERROR_CODES = ['WEEK_NOT_MEASURED', 'NOT_FOUND', 'GONE'] as const;
export type TerminalErrorCode = (typeof TERMINAL_ERROR_CODES)[number];
/**
 * One planned request of a week and where its body is stored.
 *
 * `ok`, `not_modified` and `stale` records point at a file; `missing` and `failed` records have
 * `file: null`. On a 304 (`not_modified`) the pipeline copies nothing: `file` points at the stored
 * file that already holds that body, which may sit under an earlier week's folder. That exception
 * never applies to question records: a question record always points at a body of its own week.
 * Keys come from the builders in `raw-keys.ts`.
 *
 * Bulk question reads (`updated_since`):
 * - a slug in the body's `missing` list gets a `missing` record;
 * - a slug in the body's `unchanged` list on the first read of a week gets a single-week read
 *   (`results?week=`) instead; its 404 `WEEK_NOT_MEASURED` becomes a `failed` record with that
 *   errorCode;
 * - a slug in `unchanged` on a repeat read of the same week keeps the record it already has only
 *   when that record is `ok`, `missing` or a `failed` record with a terminal errorCode; a `stale`
 *   record, a non-terminal `failed` record, or no record gets a single-week read instead, so a
 *   week whose first attempt came back stale or failed can still seal.
 * "First read" means the first read that stored a body for the slug in that week.
 */
export interface RawRequestRecord {
  key: string;
  file: string | null;
  outcome: RequestOutcome;
  meta: ApiMeta;
}
export interface RawWeekBundle {
  schemaVersion: 2;
  week: WeekStart;
  runId: string;
  methodologyVersion: string;
  globals: RawRequestRecord[]; // runs, models
  categories: Record<string, RawRequestRecord[]>; // questions, rankings, history, graph
  questions: Record<string, RawRequestRecord>; // slug -> bulk or week read
  sealed: boolean;
  sealedAt: string | null; // never true while any record is 'stale'
}
/**
 * A stored entity read and the fetch that produced it. Entity files are written only for a 200
 * (`detail`), a 301 merge (`redirect`) and a 410 removal (`gone`, no body).
 */
export type StoredEntity =
  | { kind: 'detail'; data: EntityDetailResponse; meta: ApiMeta }
  | { kind: 'redirect'; data: EntityRedirect; meta: ApiMeta }
  | { kind: 'gone'; data: null; meta: ApiMeta };
/**
 * Read-only view over the raw store; implemented by loadRaw(dir).
 *
 * The pipeline writes `manifest.json` only when the first week seals, so an opened store always
 * has at least one sealed week, and `manifest.weeks` lists sealed weeks only. Alias chains in
 * `raw/idAlias.json` are stored resolved: every old id maps straight to the final keeper.
 */
export interface RawStore {
  manifest(): Manifest;
  week(week: WeekStart): RawWeekBundle;
  read<T>(record: RawRequestRecord, schema: { parse(x: unknown): T }): T | null;
  /** null when no file exists for the id (never fetched, or the fetch was not a 200/301/410). */
  entity(id: EntityId): StoredEntity | null;
  idAlias(): Record<EntityId, EntityId>; // merged old id -> keeper
}
export interface CuratedConfig {
  categories: { key: string; nameKo: string; coveredTopN: number }[]; // 12 at launch
  featuredShortlist: { entityId: EntityId; categoryKey: string }[];
  pageCheck: { topPagesPerGapQuestion: number; reachThreshold: number }; // set by the probe
}

// ---- derived contract ----
export type ActionabilityClass =
  | 'own_site'
  | 'directory_listing'
  | 'review_platform'
  | 'media'
  | 'comparison_site'
  | 'community'
  | 'out_of_reach'
  | 'unclassified';
export type PageCheckStatus = 'mentioned' | 'not_mentioned' | 'unreachable' | 'not_checked';
/** Why a fetch gave no page text. */
export type PageFetchReason = 'policy' | 'http_error' | 'timeout' | 'not_html' | 'too_large';
/** `not_run`: no page-check record exists for the URL yet, or page checks were cut. */
export type PageCheckReason = PageFetchReason | 'not_run';
export type GapVerdict = 'clear' | 'possible' | 'none';
export type ChangeVerdict = 'real_change' | 'within_noise' | 'insufficient_data';
export type CellState = 'mentioned' | 'not_mentioned' | 'no_answer' | 'not_measured';
export type QuestionState = 'active' | 'new_question' | 'retired';
/** `surface_model_change`: a surface answered with another model_id inside the window (Gemini, 2026-11-15). */
export type ContinuityNote = 'panel_change' | 'entity_merge' | 'surface_model_change';

export interface Provenance {
  runId: string;
  fetchedAt: string;
  requestCount: number;
  routes: { route: string; count: number }[];
}
/**
 * One type for the raw `manifest.json` and `DerivedSite.manifest`: the analysis copies the raw
 * manifest and replaces `generatedAt`. `categories` holds keys only; the site takes category
 * names from `worklists[].category`. Every week in `weeks` has a `methodologyVersions` entry.
 */
export interface Manifest {
  schemaVersion: 2;
  dataMode: 'live' | 'sample';
  latestWeek: WeekStart;
  editionLabel: string; // "2026년 12월 13일 에디션"
  weeks: WeekStart[];
  methodologyVersions: Record<WeekStart, string>;
  categories: string[];
  generatedAt: string;
  provenance: Provenance;
  newerRunAtBuild: WeekStart | null; // drives the stale banner
}
export interface Count {
  k: number;
  n: number;
}
export interface Rate extends Count {
  low: number;
  high: number;
} // Wilson 95%, reference only
export interface Surface {
  id: SurfaceId;
  name: string;
  /** Fraction 0..1, as `/models` reports it. */
  weight: number;
}
export interface BrandRef {
  id: EntityId;
  slug: string;
  name: string;
  genrankUrl: string;
}
export interface BrandIndexEntry extends BrandRef {
  /**
   * The term list for this brand (entity name, name without a parenthetical qualifier,
   * API aliases, name without 주식회사/㈜), deduplicated, before the length and stoplist filters.
   * Always includes `name`, even a short one such as "CU". It is also the client search index.
   * The page check matches these terms through `src/analysis/mention.ts`, which applies the
   * length and stoplist filters itself.
   */
  aliases: string[];
  /** Hosts from `config/brand-hosts.json`; empty when the brand has no entry. */
  websiteHosts: string[];
  categories: { key: string; nameKo: string; rank: number }[];
}
export interface WeeklyRate {
  week: WeekStart;
  count: Count;
}
export interface ChangeResult {
  verdict: ChangeVerdict;
  previous: WeeklyRate[];
  current: WeeklyRate[];
  pValue: number | null; // never rendered
  /** Notes for the weeks in `previous` plus `current`, which may reach before `Worklist.window`. */
  notes: ContinuityNote[];
}
export interface MentionGridCell {
  week: WeekStart;
  state: CellState;
  /**
   * Whether GenRank's listed brands for this surface-week answer include at least one of the
   * question's benchmark brands (the same list `count` reads). Present exactly when `state` is
   * `mentioned` or `not_mentioned` and the row has a benchmark; absent for `no_answer` and
   * `not_measured`. A gap answer is `state: 'not_mentioned'` with `rivalNamed: true`.
   */
  rivalNamed?: boolean;
}
export interface MentionGridRow {
  questionSlug: string;
  questionText: string;
  genrankUrl: string;
  questionState: QuestionState;
  bySurface: {
    surfaceId: SurfaceId;
    weeks: MentionGridCell[];
    count: Count;
    /**
     * Same pooled shape as `count`, from GenRank's listed brands: k = answers in the window that
     * list at least one benchmark brand, so `rivalCount.n === count.n`. Absent, with every cell's
     * `rivalNamed`, when the question has no benchmark brand.
     */
    rivalCount?: Count;
  }[];
}
/**
 * Page-check verdict for one brand on one cited page, derived from the fetch-level record.
 * "언급 추정" is `mentioned` with `ambiguous: true` (only aliases on the common-word stoplist matched).
 * Status and reason pair up as: `not_checked` + `policy` or `not_run`; `unreachable` + `http_error`,
 * `timeout`, `not_html` or `too_large`; verdicts without a reason. `checkedAt` is null exactly for
 * `not_run`.
 */
export interface PageCheck {
  status: PageCheckStatus;
  reason?: PageCheckReason;
  checkedAt: string | null;
  matchedChars: number;
  ambiguous: boolean;
}
export interface CitedPage {
  url: string;
  domain: string;
  title: string | null;
  genrankType: string | null;
  citedBy: { surfaceId: SurfaceId; week: WeekStart; rivalsNamed: BrandRef[] }[];
  evidenceCount: number; // = citedBy.length: one citation per (surface, week)
  ruleId: number;
  label: ActionabilityClass;
  check: PageCheck;
}
export interface DomainFlow {
  domain: string;
  rivalAnswers: number;
  brandAnswers: number;
}
/** `checked` = reachable + notCheckedPolicy + unreachable; `not_run` pages sit outside `checked`. */
export interface PageCoverage {
  checked: number;
  reachable: number;
  notCheckedPolicy: number;
  unreachable: number;
}
export interface SourcePanel {
  week: WeekStart;
  /**
   * The top `curated.pageCheck.topPagesPerGapQuestion` pages cited by the gap answers, ranked by
   * evidence count (ties: URL order), grouped by label. Groups and their pages arrive in display
   * order.
   */
  groups: { label: ActionabilityClass; pages: CitedPage[] }[];
  /** Distinct pages cited by the gap answers, including the ones cut from `groups`. */
  citedPages: number;
  /** Of `citedPages`, the pages labelled `unclassified` ("미분류 n개"). */
  unclassifiedPages: number;
  /** Surfaces whose gap answers cited nothing ("출처 미표시"). */
  uncitedSurfaces: SurfaceId[];
  /** Covers this panel's pages in `groups` only; `not_run` pages are not counted. */
  coverage: PageCoverage;
  graphFallback: {
    window: { fromWeek: WeekStart; toWeek: WeekStart };
    domains: DomainFlow[];
  } | null;
}
/**
 * A quote from one answer. `start`/`end` are offsets of a raw span of the answer's
 * `response_text`; `text` is that span with Markdown markup removed for display, so
 * `cleanQuote(responseText.slice(start, end)) === text` and `text.length <= end - start`.
 */
export interface QuoteSpan {
  surfaceId: SurfaceId;
  week: WeekStart;
  rival: BrandRef;
  text: string;
  start: number;
  end: number;
  attributeTags: string[];
  genrankUrl: string;
}
/** One citation: the page was cited by `surfaceId`'s answer to `questionSlug` in `week`. */
export interface EvidenceRef {
  questionSlug: string;
  week: WeekStart;
  surfaceId: SurfaceId;
}
/**
 * Ranked by evidence count, display order. Its page is always in the gap's `sources.groups`,
 * `label` equals that page's label, and the label is actionable (not `out_of_reach` or
 * `unclassified`). A page whose check is `not_checked` / `not_run` may carry an item, so the
 * checklist survives a page-check cut; whether a `not_checked` / `policy` or `unreachable` page
 * gets one is up to the template table.
 */
export interface ActionItem {
  id: string;
  templateId: string;
  label: ActionabilityClass;
  pageUrl: string;
  /** Action-led title naming the page, e.g. "ranking.example '카페 TOP 10'에 등재 요청하기". */
  titleKo: string;
  /** The full text: evidence sentence, page-check sentence and the template's next step. */
  detailKo: string;
  /** "왜: …", why this page: the citing answers and the page-check result. */
  whyKo?: string;
  /** "방법: …", the template's next step with its caution where it has one. */
  howKo?: string;
  rivals: BrandRef[];
  evidence: EvidenceRef[]; // each ref appears in the page's citedBy of that question's gap
  evidenceCount: number; // = evidence.length; evidence never empty; max 5 items per worklist
}
export interface GapItem {
  question: {
    slug: string;
    text: string;
    state: QuestionState;
    genrankQuestionScore: number | null;
    genrankUrl: string;
  };
  brandRate: Rate;
  benchmark: { brands: BrandRef[]; rate: Rate };
  rivalSurfaces: number;
  brandSurfaces: number;
  verdict: GapVerdict;
  quotes: QuoteSpan[];
  sources: SourcePanel;
  /**
   * Over all cited pages, not only the ones shown: `n` = `citedPages - unclassifiedPages`, `k` =
   * pages among them with an actionable label (not `out_of_reach`).
   */
  actionableShare: Count;
  /**
   * Answers in the window whose text names the brand while GenRank.com did not list it; they are
   * left out of `quotes`, `sources` and action evidence. GenRank counts are unchanged.
   */
  textMentionsNotCounted?: number;
}
export interface OutOfScopeQuestion {
  slug: string;
  text: string;
  genrankUrl: string;
}
/** Most brands an `AnswerCard` lists; the rest only count toward `listedMore`. */
export const ANSWER_CARD_MAX_LISTED = 8;
/**
 * One answer shown as the product moment: what GenRank.com listed for it. The answer is in
 * `Worklist.window.toWeek`, its grid cell is `not_mentioned` with `rivalNamed: true`, and its text
 * names no alias of the brand.
 */
export interface AnswerCard {
  questionSlug: string;
  surfaceId: SurfaceId;
  week: WeekStart;
  /**
   * GenRank's listed brands for this answer, in GenRank's rank order, at least one and at most
   * `ANSWER_CARD_MAX_LISTED`. Never the audited brand. `rank` can skip values, so it orders the
   * list and is not a display position.
   */
  listed: { name: string; rank: number | null }[];
  /** Listed brands cut by the cap. */
  listedMore: number;
}
export interface Worklist {
  brand: BrandRef;
  category: { key: string; nameKo: string; rank: number; totalRanked: number; genrankUrl: string };
  window: { fromWeek: WeekStart; toWeek: WeekStart };
  /** Notes for the weeks in `window` only; `change.notes` covers the change test's weeks. */
  notes: ContinuityNote[];
  categoryRate: Rate;
  grid: MentionGridRow[];
  rankSeries: { week: WeekStart; rank: number | null }[];
  rankNoiseBand: number | null;
  change: ChangeResult;
  gaps: GapItem[]; // only `clear` and `possible` items, display order
  questionsWithoutGap: number; // = grid.length - gaps.length
  outOfScopeQuestions: number;
  /**
   * The category's questions out of scope for this brand (named on no current surface in any kept
   * week), in GenRank question order. When present, its length equals `outOfScopeQuestions`.
   */
  outOfScope?: OutOfScopeQuestion[];
  actions: ActionItem[]; // display order
  /** The answer the audit opens with; absent when no answer in the latest week qualifies. */
  answerCard?: AnswerCard;
}
export type PageCheckMode = 'headline' | 'secondary' | 'off';
/**
 * Site-wide page-check state, so the site can tell whether to headline page checks.
 *
 * `coverage` counts every distinct URL among the panels' pages once. Mode rule: `off` exactly when
 * `coverage.checked === 0` (records left over from earlier weeks do not count); `secondary` when
 * reach = reachable / (reachable + unreachable), taken from this `coverage`, is below
 * `curated.pageCheck.reachThreshold` or has no denominator; otherwise `headline`.
 */
export interface SitePageCheck {
  mode: PageCheckMode;
  coverage: PageCoverage & { notRun: number };
}
export interface DerivedSite {
  manifest: Manifest;
  pageCheck: SitePageCheck;
  surfaces: Surface[];
  brands: BrandIndexEntry[]; // every (brand, listed category) pair has a worklist
  featured: { entityId: EntityId; categoryKey: string; gate: 'clear' | 'possible' };
  worklists: Worklist[];
  /** The source audit for `manifest.latestWeek`; absent until page audits exist for that week. */
  audit?: SiteAudit;
  /** Answers that cite GenRank.com pages; absent in sites derived before it existed. */
  genrankCited?: GenrankCited;
}

// ---- page-check store (pipeline -> analysis) ----
export type PageFetchStatus = 'fetched' | 'unreachable' | 'not_checked';
/**
 * One stored page fetch, covering every brand it was evaluated for.
 * Holds counts only; page text is never stored.
 *
 * `url` equals `CitedPage.url`, verbatim (not the m.blog.naver.com rewrite). For a URL the pipeline
 * evaluates every brand in `DerivedSite.brands` whose `categories` include the category of a
 * worklist that cites the page, passing that brand's `BrandIndexEntry.aliases` to the matcher in
 * `src/analysis/mention.ts` (imported, never copied), which applies the length and
 * stoplist filters. A re-check merges new brand entries into the existing record and keeps the
 * earlier ones.
 *
 * An entity id absent from `matchedChars` was not evaluated, and the analysis reports that brand
 * as `not_checked` / `not_run`. `ambiguous[id]` is true when only stoplisted aliases matched.
 * Status and reason pair up as: `not_checked` + `policy`; `unreachable` + `http_error`, `timeout`,
 * `not_html` or `too_large`; `fetched` without a reason.
 */
export interface PageCheckRecord {
  schemaVersion: 2;
  url: string;
  status: PageFetchStatus;
  reason?: PageFetchReason; // required unless fetched
  checkedAt: string;
  matchedChars: Record<EntityId, number>;
  ambiguous: Record<EntityId, boolean>;
}
/** Read-only view over stored page checks; implemented by loadPageChecks(dir). */
export interface PageCheckStore {
  get(url: string): PageCheckRecord | null;
  all(): readonly PageCheckRecord[];
}

export interface DeriveInputs {
  raw: RawStore;
  pageChecks: PageCheckStore;
  curated: CuratedConfig;
  brandHosts: BrandHostMap;
}
/**
 * The analysis entry point. Pure: everything it reads arrives in `inputs`.
 *
 * Order of work in the pipeline:
 * 1. derive once with an empty PageCheckStore;
 * 2. for each CitedPage URL in the panels, evaluate every brand in `site.brands` that lists the
 *    category of a worklist citing the page, matching `BrandIndexEntry.aliases` (see
 *    PageCheckRecord), and store or merge one record per URL;
 * 3. derive again with the filled store.
 * Pages without a record, or brands absent from a record, come out as `not_checked` / `not_run`.
 */
export type DeriveSite = (inputs: DeriveInputs) => DerivedSite;

// ---- brand hosts (config/brand-hosts.json, hand-curated) ----
/** Hosts and host+path prefixes that belong to a covered brand; drives actionability rule 1. */
export interface BrandHostMap {
  schemaVersion: 2;
  brands: Record<EntityId, { hosts: string[]; pathPrefixes: { host: string; prefix: string }[] }>;
}

// ---- page-audit store (pipeline -> analysis) ----
/** Page types the audit tells apart; blog and community pages are where disclosures are expected. */
export type AuditPageType =
  'blog' | 'community' | 'video' | 'media' | 'shopping' | 'directory' | 'official' | 'other';
/**
 * What a reader can tell from one piece of evidence: `label_text` is a disclosure sentence on the
 * page (Naver's 쇼핑 커넥트 header sentence included), `banner` a review-platform banner text or link,
 * `affiliate_link_only` an affiliate link with no visible label.
 */
export type DisclosureClass = 'label_text' | 'banner' | 'affiliate_link_only';
/** Most characters of a stored disclosure quote: the matching line or sentence, cut. */
export const DISCLOSURE_QUOTE_MAX_CHARS = 120;
/** Shortest answer sentence the landing's lead pair may show. */
export const LEAD_PAIR_MIN_ANSWER_CHARS = 30;
/**
 * Disclosure rules that name an affiliate programme or its host (쿠팡 파트너스, 쇼핑 커넥트): a brand
 * named in such a line is the programme, not a brand the page writes about.
 */
export const AFFILIATE_PROGRAMME_RULES: readonly string[] = [
  'coupang_partners',
  'shopping_connect',
  'affiliate_link',
  'affiliate_marketing',
  'commission',
];
/** Sponsorship disclosure rules; `platform_*` review-platform rules also count. */
export const SPONSORSHIP_RULES: readonly string[] = [
  'manuscript_fee',
  'provided_by_company',
  'sponsored',
  'experience_group',
];
/** Most characters of each stored sentence of a copied pair. */
export const PAIR_SENTENCE_MAX_CHARS = 200;
/** Most copied pairs kept per page per citing answer. */
export const MAX_PAIRS_PER_PAGE_ANSWER = 3;
/** Trigram Jaccard at or above which an answer sentence and a page sentence count as a copied pair. */
export const COPIED_PAIR_MIN_JACCARD = 0.5;
export interface DisclosureItem {
  /** Detector rule name, e.g. `coupang_partners`, `platform_revu`, `affiliate_link`. */
  rule: string;
  class: DisclosureClass;
  /**
   * The line or sentence holding the hit, at most `DISCLOSURE_QUOTE_MAX_CHARS`, with phone numbers
   * and e-mail addresses masked.
   */
  quote: string;
}
export type PageAuditOutcome = 'fetched' | 'unreachable' | 'not_checked';
/**
 * Why a page has no fetched text. `unreachable` pairs with `http_error`, `timeout` or
 * `network_error`; `not_checked` with `robots`, `policy`, `not_html` or `too_large`.
 */
export type PageAuditReason =
  'http_error' | 'timeout' | 'network_error' | 'robots' | 'policy' | 'not_html' | 'too_large';
/** Language of the visible text; the disclosure rules read Korean only. */
export type PageLanguage = 'ko' | 'other';
/** Which signal tied a cited page to a brand named in a citing answer. All are name matches. */
export type SellerSignal = 'website' | 'host_token' | 'blog_name' | 'branch_title';
export interface SellerMatch {
  entityId: EntityId;
  name: string;
  signal: SellerSignal;
}
/**
 * A blog that names itself a business (official blog, travel agency, branch office). Stored for
 * later use only: it does not make a page `brand_side`, which needs a brand-name match.
 */
export interface BusinessBlog {
  name: string;
  inCategory: boolean;
}
/**
 * One copied pair found at fetch time, since page text is never stored. `answerSentenceIndex`
 * indexes `splitSentences(response_text)` of that answer (src/analysis/audit), so the site can
 * mark the full sentence; both texts here are cut to `PAIR_SENTENCE_MAX_CHARS`.
 */
export interface StoredCopiedPair {
  questionSlug: string;
  surfaceId: SurfaceId;
  answerSentenceIndex: number;
  answerSentence: string;
  pageSentence: string;
  jaccard: number;
}
/**
 * The audit of one cited page in one edition, stored as
 * `pageaudit/{week}/{sha1(normalizeAuditUrl(url))}.json` (`pageAuditPath`). Records are per
 * edition and never reused across editions. Holds flags, short quotes and paired sentences only;
 * page text is never stored.
 *
 * Text evidence (`disclosures`, `pairs`, `brandMentions`, blog-name seller matches, `businessBlog`,
 * `bannerImageCandidate`) exists only when `outcome` is `fetched`. A value that was not captured
 * (records converted from the first page audit, 2026-12-13 edition) is null, never guessed:
 * `fetchedAt`, `textChars`, `title`, `contentHash`, `language` and `brandMentions`. `stale` is
 * true when `publishDate` lies more than two years before `week`.
 */
export interface PageAudit {
  schemaVersion: 2;
  url: string;
  week: WeekStart;
  fetchedAt: string | null;
  outcome: PageAuditOutcome;
  reason?: PageAuditReason; // required unless fetched
  httpStatus: number | null;
  pageType: AuditPageType;
  /** Visible characters of the cited unit's text, whitespace removed. */
  textChars: number | null;
  /** Fetched, but too little visible text to read without running scripts. */
  scriptRendered: boolean;
  title: string | null;
  /** SHA-1 of the normalized visible text, to tell a changed page between editions. */
  contentHash: string | null;
  language: PageLanguage | null;
  publishDate: string | null;
  stale: boolean;
  disclosures: DisclosureItem[];
  sellerOwned: SellerMatch[];
  businessBlog: BusinessBlog | null;
  /** Brands named in the citing answers whose aliases the page text contains. */
  brandMentions: EntityId[] | null;
  /** A banner-shaped image or sticker at the top or end of the post: a disclosure the text rules cannot read. */
  bannerImageCandidate: boolean;
  /** At most `MAX_PAIRS_PER_PAGE_ANSWER` per (questionSlug, surfaceId). */
  pairs: StoredCopiedPair[];
}
/** Read-only view over one edition's page audits; implemented by loadPageAudits(root, week). */
export interface PageAuditStore {
  week: WeekStart;
  /** Looks up by the cited URL, normalized the same way as the file name. */
  get(url: string): PageAudit | null;
  all(): readonly PageAudit[];
}

// ---- derived audit (analysis -> site) ----
/**
 * One class per cited page, first match wins, in this order: `disclosed` (label_text or banner),
 * `brand_side` (a brand-name match with a brand the citing answers name), `affiliate_link_only`,
 * `no_text_label` (read in Korean, no text label found), `unreachable`, `not_checked` (robots,
 * policy, not HTML, too large, script-rendered, not Korean, or no audit). Script-rendered and
 * non-Korean pages are never `no_text_label`. Korean wording: `AUDIT_LABEL_TEXT_KO`.
 */
export type AuditLabelClass =
  | 'disclosed'
  | 'brand_side'
  | 'affiliate_link_only'
  | 'no_text_label'
  | 'unreachable'
  | 'not_checked';
/** Why a cited page is `not_checked`. */
export type NotCheckedReason =
  'robots' | 'policy' | 'not_html' | 'too_large' | 'script_rendered' | 'not_korean' | 'no_audit';
/** One label row: how many of the cited pages fall in the class. Rows sum to the pages cited. */
export interface LabelRow {
  labelClass: AuditLabelClass;
  pages: number;
}
/** Label counts of one edition. */
export interface LabelCounts {
  week: WeekStart;
  pagesCited: number;
  rows: LabelRow[];
}
/**
 * A copied pair as the site shows it: an answer sentence almost the same as a sentence on a page
 * that answer cited. `id` is unique within its question; `pageDisclosed` is true when that page's
 * label class is `disclosed`.
 */
export interface CopiedPair {
  id: string;
  surfaceId: SurfaceId;
  url: string;
  answerSentence: string;
  pageSentence: string;
  jaccard: number;
  pageDisclosed: boolean;
}
/** Why the "협찬 빼고 보기" toggle strikes a sentence (the sentence-level strike). */
export type SentenceStrikeReason = 'paired_with_disclosed_page';
export interface AnswerSentence {
  text: string;
  /** Ids of the question's `CopiedPair`s for this sentence: the evidence marks. */
  pairIds: string[];
  strike: SentenceStrikeReason | null;
}
/** Answer-level strike: every page the answer cited carries a visible disclosure. */
export interface AnswerStrike {
  kind: 'all_cited_disclosed';
  pages: number;
}
/**
 * One listed disclosure word in one answer sentence, found by plain word matching (our
 * calculation): any occurrence counts, whatever the sentence means. `quote` is
 * `sentences[sentenceIndex].text`.
 */
export interface DisclosureWordMention {
  sentenceIndex: number;
  word: string;
  quote: string;
}
/** One AI surface's answer to the question in the label's week, sentence by sentence. */
export interface AnswerView {
  surfaceId: SurfaceId;
  genrankUrl: string;
  /** The surface's own public search or chat URL with the question text, or null when it has none. */
  reAskUrl: string | null;
  sentences: AnswerSentence[];
  citedUrls: string[];
  strike: AnswerStrike | null;
  /**
   * Every listed disclosure word in the answer, by sentence then list order, when the answer cites
   * a `disclosed` page (empty when it uses none of the words); null when it cites no `disclosed`
   * page.
   */
  disclosureWordMentions: DisclosureWordMention[] | null;
}
/**
 * Why a disclosure line found on a page was not counted for it: `site_footer` a site-wide footer
 * line, `unrelated_banner` a line that covers an ad banner unrelated to the article.
 */
export type UncountedDisclosureReason = 'site_footer' | 'unrelated_banner';
/** One cited page as the question page lists it, with what was found on it. */
export interface AuditSource {
  /** The URL the first answer of the question citing this page cited, in citation order. */
  url: string;
  /**
   * The other URLs answers of the same edition cited for this page (twins of one document), sorted;
   * an answer's `citedUrls` may name the page by one of them. Empty for nearly every page.
   */
  twinUrls: string[];
  domain: string;
  title: string | null;
  labelClass: AuditLabelClass;
  /** Set exactly when `labelClass` is `not_checked`. */
  notCheckedReason: NotCheckedReason | null;
  pageType: AuditPageType;
  publishDate: string | null;
  stale: boolean;
  disclosures: DisclosureItem[];
  /** Brand names matched for `brand_side`, shown with the class. */
  brandNames: string[];
  bannerImageCandidate: boolean;
  citedBy: SurfaceId[];
  /**
   * Set when the page holds a disclosure line the label does not count, because it covers
   * something other than the page; the page is still never `disclosed` for it. Null otherwise.
   */
  uncountedDisclosure: UncountedDisclosureReason | null;
  /**
   * Kept weeks up to the label's week in which an answer to the same question cited this URL,
   * oldest first, each with its citing answers (one per current surface; retired surfaces left
   * out) and their surfaces in panel order; set only on `disclosed` pages, null otherwise. The
   * disclosure was read only in audited editions: earlier weeks show the citation, not the label.
   */
  citedWeeks: CitedWeek[] | null;
  /** Continuity notes for the weeks of `citedWeeks`; null exactly when `citedWeeks` is null. */
  citedWeeksNotes: ContinuityNote[] | null;
}
/** One kept week in which answers to a question cited a page. */
export interface CitedWeek {
  week: WeekStart;
  answers: number;
  surfaces: SurfaceId[];
}
/**
 * A category's `disclosed` page cited in the most kept weeks by any answer to any curated
 * question (then most answers, most questions, URL). `weeks`, `questions`, `answers` and
 * `surfaces` count those answers across every curated question, current surfaces only;
 * `questionSlug` is the category's question listing the page whose `citedWeeks` is longest
 * (then most answers, slug). `notes` are the continuity notes for `weeks`.
 */
export interface DisclosedPageFootprint {
  url: string;
  questionSlug: string;
  weeks: WeekStart[];
  questions: number;
  answers: number;
  surfaces: SurfaceId[];
  notes: ContinuityNote[];
}
/**
 * What the "협찬 빼고 보기" control hides on one question: struck sentences (not counting those inside
 * a struck answer), struck answers, and folded `disclosed` pages. All zero means no control is
 * rendered.
 */
export interface ToggleEffect {
  sentences: number;
  answers: number;
  pages: number;
}
/**
 * How a cited page bears on one brand an answer names, first match wins: `disclosed` (the page's
 * label class is `disclosed`), `own` (a seller match with this brand), `other_brand` (a seller
 * match with another brand the citing answers name), `no_text_label` (read, names the brand, no
 * text disclosure found; affiliate-link-only pages land here), `not_read` (not read by the Korean
 * text rules, or its brand mentions were not captured, so whether it names the brand is unknown).
 * A brand named only inside an affiliate-programme disclosure line (`AFFILIATE_PROGRAMME_RULES`)
 * is not named by that page.
 */
export type BrandPageClass = 'disclosed' | 'own' | 'other_brand' | 'no_text_label' | 'not_read';
/**
 * A sponsorship disclosure line (`SPONSORSHIP_RULES`) of a `disclosed` page that carries the
 * brand's name, so the page itself ties its disclosure to the brand. `quote` is the stored
 * disclosure quote (at most `DISCLOSURE_QUOTE_MAX_CHARS`, contact details masked).
 */
export interface NamedInDisclosure {
  rule: string;
  quote: string;
}
/** One cited page counted for a brand. */
export interface BrandSupportPage {
  url: string;
  pageClass: BrandPageClass;
  /** Set only on `disclosed` pages whose sponsorship line names the brand. */
  namedInDisclosure: NamedInDisclosure | null;
}
/**
 * The count line of one brand on one question: `named` (N) read cited pages that
 * name the brand, of which `disclosed` (K) carry a visible disclosure, `own` (J) are the brand's
 * own pages, `otherBrand` (O) are another named brand's pages and `noTextLabel` (M) have no text
 * disclosure found; `notRead` (U) cited pages could not be read and sit outside N.
 */
export interface BrandSupportCounts {
  named: number;
  disclosed: number;
  own: number;
  otherBrand: number;
  noTextLabel: number;
  notRead: number;
}
/**
 * Every brand an answer names, with the pages cited by the answers naming it. Only pages that
 * name the brand (or are its own) and unread pages are listed, in source display order.
 * `allNamingPagesDisclosedOrOwn` is true exactly when N >= 2, K >= 1, M = 0 and O = 0; a row
 * whose pages are all the brand's own (K = 0) never carries it.
 */
export interface BrandSupport {
  entityId: EntityId;
  nameKo: string;
  /** The brand's GenRank.com page, `https://www.genrank.com/ko-kr/e/{slug}`. */
  genrankUrl: string;
  /** Surfaces whose answer names the brand, in panel order. */
  namedBy: SurfaceId[];
  counts: BrandSupportCounts;
  pages: BrandSupportPage[];
  allNamingPagesDisclosedOrOwn: boolean;
  /**
   * Since when each surface in `namedBy` has named the brand, for the surfaces that answered the
   * question in every kept week, in panel order. Absent in derived files made before the field.
   */
  starts?: BrandStart[];
}
/**
 * One surface's run of naming one brand for one question over the kept weeks up to the edition.
 * A week counts as named when GenRank's list or the answer text names the brand. `startWeek` is
 * the first week of the run ending at the edition, set only when no earlier kept week named it
 * and the run does not cover every kept week. `arrivalUrls` are read cited pages of the brand row
 * (any class but `not_read`) that this surface cited in the edition week and first cited for the
 * question in `startWeek`; one URL per page, empty unless `startWeek` is set.
 */
export interface BrandStart {
  surfaceId: SurfaceId;
  weeksNamed: number;
  weeksAnswered: number;
  startWeek: WeekStart | null;
  arrivalUrls: string[];
}
/**
 * Every `BrandSupport.starts` entry of the edition summed: `slots` entries, `whole` named in every
 * kept week, `started` with a `startWeek`, `arrived` of those with an arrival page. `weeks` is
 * the number of kept weeks every entry was answered in, and `notes` the panel-wide changes in them.
 */
export interface StartTotals {
  slots: number;
  whole: number;
  started: number;
  arrived: number;
  weeks: number;
  notes: ContinuityNote[];
}
/**
 * One item of "결제 전에 할 일", built from the question's result in a fixed order:
 * 1. `rival_page`: for a flagged brand, a read cited page with no label found that names another
 *    brand of an answer naming the flagged brand; `entityIds` are those rivals, `forEntityIds` the
 *    flagged brands it was picked for.
 * 2. `toggle`: the "협찬 빼고 보기" control in place, when the toggle hides something.
 * 3. `disclosed_pair`: the closest copied pair on a disclosed page and that page.
 * 4. `most_cited_pages`: when no cited page carries a visible disclosure, the (at most two) most
 *    cited read pages and the count of pages not read; image labels are not read.
 * Always last: `copy_question` (the GenRank question text), one `re_ask` link per surface that has
 * one (the question text only), and `no_disclosure_sources` (filter the source list to the read
 * pages with no visible disclosure found) when there is such a page.
 */
export type BeforePayingItem =
  | {
      kind: 'rival_page';
      url: string;
      label: string;
      entityIds: EntityId[];
      forEntityIds: EntityId[];
    }
  | { kind: 'toggle'; effect: ToggleEffect }
  | { kind: 'disclosed_pair'; pairId: string; url: string }
  | { kind: 'most_cited_pages'; urls: string[]; notRead: number }
  | { kind: 'copy_question'; text: string }
  | { kind: 're_ask'; surfaceId: SurfaceId; label: string; url: string }
  | { kind: 'no_disclosure_sources'; urls: string[] };
export type BeforePayingKind = BeforePayingItem['kind'];
/**
 * Per-question edition counts: `answersCitingDisclosed` (k answers citing a `disclosed` page, n
 * answers with a citation), `pairs` (k copied pairs on `disclosed` pages, n all pairs),
 * `disclosedPages` (k `disclosed` pages, n pages cited).
 */
export interface QuestionCounts {
  answersCitingDisclosed: Count;
  pairs: Count;
  disclosedPages: Count;
}
/** A question's label counts in the previous edition. */
export interface QuestionPrevious extends LabelCounts, QuestionCounts {}
/**
 * The ingredient label of one question for one week. `rows` lists all six classes in
 * `AuditLabelClass` order and sums to `pagesCited`; `sources` arrive in display order;
 * `copiedPairs` equals `pairs.length`. `previous` holds the previous edition's counts, or null
 * when that edition has no audit of this question.
 */
export interface QuestionLabel {
  questionSlug: string;
  questionText: string;
  genrankUrl: string;
  categoryKey: string;
  week: WeekStart;
  pagesCited: number;
  rows: LabelRow[];
  stalePages: number;
  copiedPairs: number;
  toggleEffect: ToggleEffect;
  counts: QuestionCounts;
  previous: QuestionPrevious | null;
  answers: AnswerView[];
  sources: AuditSource[];
  pairs: CopiedPair[];
  /**
   * Every brand an answer names: brands named by two or more surfaces first, then by N (most
   * naming pages first), then by name.
   */
  brandSupport: BrandSupport[];
  /** Never empty: `copy_question` is always there. */
  beforePaying: BeforePayingItem[];
  /** The brand most surfaces named and the pages each surface cited; null when no brand has two. */
  agreement: QuestionAgreement | null;
  /**
   * One surface whose first brand held over every kept week (`SteadyAnswer`), with the number of
   * the question's surfaces that qualify; null when none does.
   */
  steady: QuestionSteady | null;
  /**
   * The previous kept week's names found again in the edition (`KeptNames`); null when no stored
   * week precedes the edition. Absent in derived files made before the field.
   */
  keptNames?: KeptNames | null;
  /**
   * Keeper ids listed for the question in an earlier kept week, in no edition list under their own
   * or a same-name id, and held in an edition answer by the loose test, sorted. Absent in derived
   * files made before the field.
   */
  namesInTextOnly?: EntityId[];
  /**
   * By `brandSupport` id, the other ids that stand for the same brand (ids merged into it and
   * same-name ids, none listed itself), sorted; only brands that have any. Absent in derived files
   * made before the field.
   */
  otherListIds?: Record<EntityId, EntityId[]>;
  /** The question's companies seen with their own site (`OwnCited`). Absent in older files. */
  ownCited?: OwnCited;
}
/**
 * A company is a brand whose GenRank entity record gives a website (portal hosts and hosts given
 * for brands of different names left out); same-name ids are one company. Over the kept weeks up to
 * the edition, every stored answer to the question by a current service falls in one cell: the
 * company named (its GenRank list, or its own terms in the answer text) and a cited URL on its host
 * or a subdomain (`both`), named only, cited only, or neither. Our calculation from GenRank data.
 */
export interface OwnCitedRow {
  entityId: EntityId;
  host: string;
  both: number;
  namedOnly: number;
  citedOnly: number;
  neither: number;
  /** `both` answers of the edition week. */
  bothNow: number;
  /** The URLs on `host` those edition answers cited, sorted. */
  urlsNow: string[];
}
/**
 * Rows with `both` of at least one, by entity id, and the number of kept weeks with an answer to the
 * question by a current service.
 */
export interface OwnCited {
  weeks: number;
  rows: OwnCitedRow[];
}
/** Every question's `OwnCited` rows summed cell by cell, over the most weeks any question spans. */
export interface OwnCitedTotals {
  weeks: number;
  both: number;
  namedOnly: number;
  citedOnly: number;
  neither: number;
}
/**
 * Of the services that answered a question in both `previousWeek` and the edition week: n keeper
 * ids with a searchable name their GenRank lists gave in `previousWeek`, k of those any edition
 * answer holds by the loose test (a list or same-name id, or the brand's own terms in the text).
 * Our calculation from GenRank data.
 */
export interface KeptNames {
  previousWeek: WeekStart;
  count: Count;
}
/** Every question's `KeptNames` summed, with the panel-wide changes between the two weeks. */
export interface KeptNamesTotals extends KeptNames {
  notes: ContinuityNote[];
}
/** Kept weeks a steady answer spans: the eight consecutive weeks ending at the label's week. */
export const STEADY_ANSWER_WEEKS = 8;
/** A page counts in `SteadyAnswer.inTwoWeeks` / `inFourWeeks` when cited in at least this many weeks. */
export const STEADY_TWO_WEEKS = 2;
export const STEADY_FOUR_WEEKS = 4;
/**
 * A surface's page cited in the most weeks of a `SteadyAnswer` (then the latest last week, then
 * page key). `url` is a URL this question cites the page under: the source URL when the edition's
 * source list holds the page, else the URL the surface cited in its latest week citing it.
 * `labelClass` is that source's class, or null when this edition's answers did not cite the page.
 */
export interface SteadyPage {
  url: string;
  title: string | null;
  domain: string;
  weeks: WeekStart[];
  labelClass: AuditLabelClass | null;
}
/**
 * One current surface of a question that, in each of the `STEADY_ANSWER_WEEKS` kept weeks ending
 * at the label's week, answered, cited at least one page, and listed the same brand first in
 * GenRank's brand list for the answer (role `answer`, lowest per-answer rank, then list order,
 * merged ids; the rule of `AgreementRow.firstBrand`). Answers under an old model id of the surface
 * count as the surface's. Pages are documents (`PageIdentity`, twin URLs one page) over the weeks:
 * `citations` sums the pages cited per week, `addresses` counts distinct pages, `inTwoWeeks` and
 * `inFourWeeks` those cited in at least two and four weeks. Since one page cited under unmerged
 * variant URLs counts as several, `addresses` is a count of addresses and the two week counts are
 * lower bounds for pages. `notes` are the continuity notes for `weeks`; `modelChangeWeek` is the
 * first week the surface answered under its current model id when earlier weeks used an old one,
 * else null. The brand list is GenRank data; every count is our calculation.
 */
export interface SteadyAnswer {
  surfaceId: SurfaceId;
  brand: AgreementBrand;
  weeks: WeekStart[];
  citations: number;
  addresses: number;
  inTwoWeeks: number;
  inFourWeeks: number;
  longestPage: SteadyPage;
  notes: ContinuityNote[];
  modelChangeWeek: WeekStart | null;
}
/**
 * The steady answer a question page shows: of the qualifying surfaces, the one with the most
 * `citations`, then the first in panel order. `qualifying` counts every qualifying surface.
 */
export interface QuestionSteady {
  shown: SteadyAnswer;
  qualifying: number;
}
/**
 * Steady answers summed over every question of the edition. `pairs` counts qualifying (question,
 * surface) pairs on `questions` questions; `addresses` and `inFourWeeks` sum those pairs' counts.
 * `rows` counts distinct (question, surface, page) citations over the kept weeks for every
 * question and current surface, qualifying or not, and `rowsInFourWeeks` those cited in at least
 * four weeks: the base rate the steady counts compare with. Our calculation throughout.
 */
export interface SteadyTotals {
  pairs: number;
  questions: number;
  addresses: number;
  inFourWeeks: number;
  rows: number;
  rowsInFourWeeks: number;
}
/** One cited page in a surface's row of `QuestionAgreement`, with the label class of its source. */
export interface AgreementPage {
  url: string;
  labelClass: AuditLabelClass;
}
/** A brand of GenRank's per-answer brand lists, by its merged id. */
export interface AgreementBrand {
  entityId: EntityId;
  nameKo: string;
  genrankUrl: string;
}
/** One answering surface of a question: its cited pages in first-cited order. */
export interface AgreementRow {
  surfaceId: SurfaceId;
  /** Whether GenRank's brand list for this answer (role `answer`) holds the agreed brand. */
  namesBrand: boolean;
  /**
   * The brand GenRank lists first for this answer (role `answer`, lowest per-answer rank, then
   * list order), which may not be the agreed brand; null when the list has no such brand.
   */
  firstBrand: AgreementBrand | null;
  /**
   * One entry per cited page: the URL this answer cited for it, which may be a twin of the
   * source's `url` (`AuditSource.twinUrls`), and that source's class.
   */
  pages: AgreementPage[];
}
/** A brand named by as many surfaces as the agreed brand, with the surfaces naming it. */
export interface TiedAgreementBrand extends AgreementBrand {
  surfaces: SurfaceId[];
}
/**
 * How the answers to one question agree on a brand and on their pages. `brand` is the brand that
 * the most surfaces name in GenRank's per-answer brand list (role `answer`, merged ids), at least
 * two; ties go to GenRank's better ranking in the question's category (ranked before unranked),
 * then name, then id. `surfaces` are the surfaces naming it, in panel order. `tiedBrands` are the
 * other brands named by as many surfaces, in the same tie order. `rows` hold every answering
 * surface in panel order, with or without citations. Pages are documents (twin URLs of one page
 * are one page): `pages` counts distinct pages over the rows (the question's `pagesCited`).
 * `sharedPages` is k pages in two or more rows, n `pages`: a lower bound, since the identity rule
 * misses some twins (an unread permalink of a fetched post, an `m.` host), so a k above 0 prints
 * as '최소' and a 0 is shown as a zero only when `possibleTwinPages` is 0 and a hand check of the
 * question's cited pages found no twin. `possibleTwinPages` counts pairs of distinct pages on one
 * registrable host whose citations give an equal title, cited by different surfaces; a question
 * with any is not eligible for its category's agreement chip. `disclosedPages` is k `disclosed`
 * pages, n `pages`: a lower bound, as unread pages count as not disclosed. GenRank's brand list is
 * GenRank data; the page counts are our calculation.
 */
export interface QuestionAgreement {
  brand: AgreementBrand;
  surfaces: SurfaceId[];
  tiedBrands: TiedAgreementBrand[];
  rows: AgreementRow[];
  pages: number;
  sharedPages: Count;
  possibleTwinPages: number;
  disclosedPages: Count;
}
/**
 * Pages summed over every question of the edition: cited pages, and k pages cited by 2+ surfaces
 * of n cited pages, a lower bound as in `QuestionAgreement.sharedPages`.
 */
export interface AgreementTotals {
  pages: number;
  sharedPages: Count;
}
/**
 * One category's audit. `answersCitingDisclosed`: k = answers citing at least one `disclosed`
 * page, n = answers with at least one citation. `blogCommunityDisclosed`: k = `disclosed` pages,
 * n = blog and community pages that were read (fetched, not script-rendered, Korean).
 */
export interface CategoryAudit {
  categoryKey: string;
  nameKo: string;
  week: WeekStart;
  purchase: boolean;
  questions: number;
  pagesCited: number;
  rows: LabelRow[];
  answersCitingDisclosed: Count;
  /**
   * k = answers citing a `disclosed` page whose `disclosureWordMentions` is empty, n = answers
   * citing a `disclosed` page (`answersCitingDisclosed.k`). Any occurrence of a listed word counts
   * as a mention, so k is a lower bound of the answers that say nothing about paid sources as long
   * as the list covers the wording the answers use; derive logs every mention so a refresh can be
   * checked.
   */
  answersSilentOnDisclosure: Count;
  blogCommunityDisclosed: Count;
  copiedPairs: number;
  /** k = flagged brand entries (`allNamingPagesDisclosedOrOwn`), n = brand entries (per question). */
  brandsAllNamingPagesDisclosed: Count;
  /** Null when no question of the category cites a `disclosed` page this edition. */
  longestRunningDisclosed: DisclosedPageFootprint | null;
  /**
   * The category's question whose `agreement` the landing chip shows, among questions whose
   * `agreement` is set and has no `possibleTwinPages`: most agreeing surfaces, then fewest shared
   * pages, then the landing's default question order (most similar pair on a `disclosed` page,
   * then most `disclosed` pages), then slug; null when no question is eligible.
   */
  agreementQuestionSlug: string | null;
}
/** The headline numbers of an earlier edition, for the change line. */
export interface HeadlinePrevious {
  week: WeekStart;
  answersCitingDisclosed: Count;
  copiedPairs: number;
  /** Null when that edition captured no brand mentions (records converted from the first audit). */
  brandsAllNamingPagesDisclosed: Count | null;
  pairsOnDisclosedPages: Count;
}
/**
 * The two landing numbers. Categories arrive purchase categories first.
 * `newDisclosedPages` counts `disclosed` pages cited this edition and not cited in `previous`;
 * it and `previous` are null when no earlier edition has audits.
 */
export interface Headline {
  week: WeekStart;
  answersCitingDisclosed: Count;
  /** Summed over the categories' `answersSilentOnDisclosure`. */
  answersSilentOnDisclosure: Count;
  /**
   * `answersSilentOnDisclosure` per surface, every surface in panel order; the counts sum to the
   * total. Measured counts, not a ranking.
   */
  answersSilentOnDisclosureBySurface: { surfaceId: SurfaceId; count: Count }[];
  byCategory: { categoryKey: string; nameKo: string; purchase: boolean; count: Count }[];
  copiedPairs: { total: number; bySurface: { surfaceId: SurfaceId; pairs: number }[] };
  previous: HeadlinePrevious | null;
  newDisclosedPages: number | null;
  /** Over every question's `brandSupport`: k flagged entries, n entries. */
  brandsAllNamingPagesDisclosed: Count;
  /** k = copied pairs whose page is `disclosed`, n = all copied pairs. */
  pairsOnDisclosedPages: Count;
  /** The Sunday after the edition week (`week` + 7 days), when the next sealed edition starts. */
  nextEditionDate: string;
  /** The landing's lead copied pair, or null when no pair qualifies. */
  leadPair: LeadPair | null;
  /** Summed over every question, whether or not its answers agree on a brand. */
  agreement: AgreementTotals;
  steady: SteadyTotals;
  /** Absent in derived files made before the field. */
  starts?: StartTotals;
  /** Null without a stored week before the edition; absent in derived files made before the field. */
  keptNames?: KeptNamesTotals | null;
  /** Absent in derived files made before the field. */
  ownCited?: OwnCitedTotals;
}
/**
 * The landing's lead pair, by rule: answer sentence of at least `LEAD_PAIR_MIN_ANSWER_CHARS`
 * characters; pairs on `disclosed` pages first, then purchase categories, highest similarity,
 * ties by question slug, then pair order. `onDisclosedPage` false means no qualifying pair sits on
 * a disclosed page, so the site uses the heading for a pair on any page. `disclosures` are the
 * page's visible disclosure lines (empty when not on a disclosed page).
 */
export interface LeadPair {
  questionSlug: string;
  questionText: string;
  categoryKey: string;
  purchase: boolean;
  onDisclosedPage: boolean;
  pair: CopiedPair;
  disclosures: DisclosureItem[];
}
/**
 * Change of a question's counts from the previous edition. The first three are net: current k
 * minus previous k. `newDisclosedPages` is k = `disclosed` pages of the question this edition that
 * were not `disclosed` pages of it in the previous one (not cited by it then, or cited without a
 * visible disclosure), n = its `disclosed` pages this edition. Pages that lost their disclosure
 * number `newDisclosedPages.k - disclosedPages`, so a swap of disclosed pages shows here even when
 * the net counts are equal.
 */
export interface QuestionDeltas {
  answersCitingDisclosed: number;
  pairs: number;
  disclosedPages: number;
  newDisclosedPages: Count;
}
/** A question whose counts changed since the previous edition. */
export interface ChangedQuestion {
  questionSlug: string;
  categoryKey: string;
  deltas: QuestionDeltas;
}
export interface SiteAudit {
  week: WeekStart;
  headline: Headline;
  categories: CategoryAudit[];
  questions: QuestionLabel[];
  /**
   * Questions with a previous count whose net k changed in any of `QuestionDeltas` or that have a
   * new disclosed page, largest summed absolute net change first, ties by slug. Empty when there
   * is no previous edition.
   */
  changedQuestions: ChangedQuestion[];
}
/** Label row wording; the image limit sits inside the two "찾지 못함" rows. */
export const AUDIT_LABEL_TEXT_KO: Readonly<Record<AuditLabelClass, string>> = {
  disclosed: '협찬·제휴 표시가 있음',
  brand_side: '추천된 브랜드 쪽 페이지 (이름 일치)',
  affiliate_link_only: '제휴 링크 있음 · 글자로 된 표시는 찾지 못함 (이미지는 읽지 않음)',
  no_text_label: '글자로 된 표시를 찾지 못함 (이미지는 읽지 않음)',
  unreachable: '열리지 않음',
  not_checked: '확인하지 않음',
};
/** What a source row says instead of "찾지 못함" when it holds a line that was not counted. */
export const UNCOUNTED_DISCLOSURE_TEXT_KO: Readonly<Record<UncountedDisclosureReason, string>> = {
  site_footer: '쿠팡 파트너스 문구가 있지만 사이트 바닥글에 대한 것이라 세지 않았어요',
  unrelated_banner:
    '쿠팡 파트너스 문구가 있지만 글이 추천하는 것과 상관없는 광고 배너에 대한 것이라 세지 않았어요',
};
export const NOT_CHECKED_REASON_TEXT_KO: Readonly<Record<NotCheckedReason, string>> = {
  robots: '사이트가 수집을 막음 (robots.txt)',
  policy: '수집하지 않는 사이트',
  not_html: '웹 문서가 아님',
  too_large: '문서가 너무 큼',
  script_rendered: '스크립트로 그리는 페이지라 글을 읽지 못함',
  not_korean: '한국어 페이지가 아님 (한국어 표시만 찾음)',
  no_audit: '이번 에디션에 확인 기록 없음',
};
export const BANNER_IMAGE_CANDIDATE_TEXT_KO = '글 처음이나 끝에 배너 모양 이미지 있음 (읽지 않음)';
/** Heading of the first source group on a question page. */
export const NO_TEXT_LABEL_GROUP_TEXT_KO = '글자로 된 협찬·제휴 표시를 찾지 못한 페이지';

// ---- answers citing GenRank.com (analysis -> site) ----
/**
 * What a cited GenRank.com page is, from its path: `q_same` the GenRank page of the question being
 * answered, `q_other` another question's page, `c` a category page, `e` a brand page, `newsroom`
 * a news article, `other` anything else on the host.
 */
export type GenrankPageKind = 'q_same' | 'q_other' | 'c' | 'e' | 'newsroom' | 'other';
/** One GenRank.com citation of an answer; `position` is its 1-based place in the API's list. */
export interface GenrankCitation {
  position: number;
  url: string;
  kind: GenrankPageKind;
}
/** One answer of the latest edition that cites a GenRank.com page. */
export interface GenrankCitedAnswer {
  surfaceId: SurfaceId;
  /** Entries in the answer's citation list, duplicates included. */
  citations: number;
  genrank: GenrankCitation[];
}
/** A question of the latest edition with at least one answer citing GenRank.com. */
export interface GenrankCitedQuestion {
  questionSlug: string;
  questionText: string;
  categoryKey: string;
  genrankUrl: string;
  /** Panel order. */
  answers: GenrankCitedAnswer[];
}
/**
 * One stored edition. `focus`: k answers of the focus surface citing a GenRank.com page, n of its
 * answers with at least one citation; `focusResultPages` those citing a `q`, `c` or `e` page;
 * `focusFirst` those whose first citation is GenRank.com. `allSurfaces` counts the same over every
 * current surface, and `allSurfacesQuestions` the questions with such an answer.
 */
export interface GenrankCitedWeek {
  week: WeekStart;
  focus: Count;
  focusResultPages: number;
  focusFirst: number;
  allSurfaces: Count;
  allSurfacesQuestions: number;
}
/**
 * An answer sentence that names GenRank.com, taken only from the hand-check record and confirmed
 * against the raw answer. `text` is the sentence as the question page shows it.
 */
export interface GenrankCitedQuote {
  questionSlug: string;
  surfaceId: SurfaceId;
  text: string;
}
/** GenRank.com citations per category in the latest edition. */
export interface GenrankCitedCategory {
  categoryKey: string;
  questions: number;
  /** Questions whose focus-surface answer cites a GenRank.com page. */
  focusQuestions: number;
}
/** Answers that cite GenRank.com pages: every stored edition, then the latest one in detail. */
export interface GenrankCited {
  week: WeekStart;
  focusSurfaceId: SurfaceId;
  /** Every week the manifest lists, oldest first. */
  series: GenrankCitedWeek[];
  /** Latest edition, every current surface in panel order. */
  bySurface: { surfaceId: SurfaceId; count: Count }[];
  /** Latest edition, GenRank.com citations of the focus surface per page kind, kinds in type order. */
  focusKinds: { kind: GenrankPageKind; citations: number }[];
  questions: GenrankCitedQuestion[];
  categories: GenrankCitedCategory[];
  quotes: GenrankCitedQuote[];
}
