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
  /** Kept for the record only: repeat reads send no If-None-Match (design 0.1), so no logic reads it. */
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
 * `not_modified` stays in the enum for 304 responses, but the pipeline sends no If-None-Match
 * (design 0.1), so no code needs to produce or special-case it.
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
   * The design 2.6 term list for this brand (entity name, name without a parenthetical qualifier,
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
 * `src/analysis/mention.ts` (imported, never copied), which applies the design 2.6 length and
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
 * The analysis entry point (Part B). Pure: everything it reads arrives in `inputs`.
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
