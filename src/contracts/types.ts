/**
 * Shared data contracts. The raw contract describes what the pipeline stores from the
 * GenRank API; the derived contract is the only input the site reads.
 */

import type { EntityDetailResponse } from './api-schemas.ts';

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
  etag: string | null;
  staleAt: string | null;
  quotaRemaining: number | null;
  quotaMonthRemaining: number | null;
}
export interface ApiResult<T> {
  data: T | null;
  meta: ApiMeta;
}
export type RequestOutcome = 'ok' | 'not_modified' | 'missing' | 'failed' | 'stale';
/**
 * One planned request of a week and where its body is stored.
 *
 * `ok`, `not_modified` and `stale` records point at a file; `missing` and `failed` records have
 * `file: null`. On a 304 (`not_modified`) the pipeline copies nothing: `file` points at the stored
 * file that already holds that body, which may sit under an earlier week's folder.
 * Keys come from the builders in `raw-keys.ts`.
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
  categories: Record<string, RawRequestRecord[]>; // questions, rankings, matrix, citations, history, graph
  questions: Record<string, RawRequestRecord>; // slug -> bulk or week read
  sealed: boolean;
  sealedAt: string | null; // never true while any record is 'stale'
}
/** Body of a 301 on an entity route: the entity was merged into `redirected_to`. */
export interface EntityRedirect {
  redirected_to: { id: EntityId; slug: string };
}
/** A stored entity read: the body (detail or merge redirect) and the fetch that produced it. */
export interface StoredEntity {
  data: EntityDetailResponse | EntityRedirect;
  meta: ApiMeta;
}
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
export type ContinuityNote = 'panel_change' | 'entity_merge';

export interface Provenance {
  runId: string;
  fetchedAt: string;
  requestCount: number;
  routes: { route: string; count: number }[];
}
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
  weight: number;
}
export interface BrandRef {
  id: EntityId;
  slug: string;
  name: string;
  genrankUrl: string;
}
export interface BrandIndexEntry extends BrandRef {
  aliases: string[];
  websiteHost: string | null;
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
  pValue: number | null;
  notes: ContinuityNote[]; // pValue is never rendered
}
export interface MentionGridCell {
  week: WeekStart;
  state: CellState;
}
export interface MentionGridRow {
  questionSlug: string;
  questionText: string;
  genrankUrl: string;
  questionState: QuestionState;
  bySurface: { surfaceId: SurfaceId; weeks: MentionGridCell[]; count: Count }[];
}
/**
 * Page-check verdict for one brand on one cited page, derived from the fetch-level record.
 * "언급 추정" is `mentioned` with `ambiguous: true` (only aliases on the common-word stoplist matched).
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
export interface SourcePanel {
  week: WeekStart;
  groups: { label: ActionabilityClass; pages: CitedPage[] }[];
  /** Surfaces whose gap answers cited nothing ("출처 미표시"). */
  uncitedSurfaces: SurfaceId[];
  /** `checked` = reachable + notCheckedPolicy + unreachable. */
  coverage: { checked: number; reachable: number; notCheckedPolicy: number; unreachable: number };
  graphFallback: {
    window: { fromWeek: WeekStart; toWeek: WeekStart };
    domains: DomainFlow[];
  } | null;
}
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
  url?: string;
}
export interface ActionItem {
  id: string;
  templateId: string;
  label: ActionabilityClass;
  pageUrl: string;
  titleKo: string;
  detailKo: string;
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
  actionableShare: Count;
}
export interface Worklist {
  brand: BrandRef;
  category: { key: string; nameKo: string; rank: number; totalRanked: number; genrankUrl: string };
  window: { fromWeek: WeekStart; toWeek: WeekStart };
  notes: ContinuityNote[];
  categoryRate: Rate;
  grid: MentionGridRow[];
  rankSeries: { week: WeekStart; rank: number | null }[];
  rankNoiseBand: number | null;
  change: ChangeResult;
  gaps: GapItem[]; // only `clear` and `possible` items
  questionsWithoutGap: number; // = grid.length - gaps.length
  outOfScopeQuestions: number;
  actions: ActionItem[];
}
export interface DerivedSite {
  manifest: Manifest;
  surfaces: Surface[];
  brands: BrandIndexEntry[]; // every (brand, listed category) pair has a worklist
  featured: { entityId: EntityId; categoryKey: string; gate: 'clear' | 'possible' };
  worklists: Worklist[];
}

// ---- page-check store (pipeline -> analysis) ----
export type PageFetchStatus = 'fetched' | 'unreachable' | 'not_checked';
/**
 * One stored page fetch, covering every brand of the category it was checked for.
 * Holds counts only; page text is never stored.
 *
 * `url` is the cited URL verbatim (not the m.blog.naver.com rewrite). An entity id absent from
 * `matchedChars` was not evaluated on this fetch, and the analysis reports that brand as
 * `not_checked` / `not_run`. `ambiguous[id]` is true when only stoplisted aliases matched.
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

/**
 * The analysis entry point (Part B).
 *
 * Order of work in the pipeline: derive once with an empty PageCheckStore, collect the URLs of
 * every CitedPage in all worklists, check those pages, then derive again with the filled store.
 * Pages without a record come out as `not_checked` / `not_run`.
 */
export type DeriveSite = (
  raw: RawStore,
  pageChecks: PageCheckStore,
  curated: CuratedConfig,
) => DerivedSite;

// ---- brand hosts (config/brand-hosts.json, hand-curated) ----
/** Hosts and host+path prefixes that belong to a covered brand; drives actionability rule 1. */
export interface BrandHostMap {
  schemaVersion: 2;
  brands: Record<EntityId, { hosts: string[]; pathPrefixes: { host: string; prefix: string }[] }>;
}
