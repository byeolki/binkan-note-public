/**
 * Shared data contracts. The raw contract describes what the pipeline stores from the
 * GenRank API; the derived contract is the only input the site reads.
 */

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
export interface RawStore {
  // read-only; implemented by loadRaw(dir)
  manifest(): Manifest;
  week(week: WeekStart): RawWeekBundle;
  read<T>(record: RawRequestRecord, schema: { parse(x: unknown): T }): T | null;
  // eslint-disable-next-line @typescript-eslint/no-redundant-type-constituents -- kept verbatim from the design contract: null marks an absent entity file
  entity(id: EntityId): unknown | null;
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
export type PageCheckReason = 'policy' | 'http_error' | 'timeout' | 'not_html' | 'too_large';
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
  questionState: QuestionState;
  bySurface: { surfaceId: SurfaceId; weeks: MentionGridCell[]; count: Count }[];
}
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
  evidenceCount: number;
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
export interface EvidenceRef {
  questionSlug: string;
  week: WeekStart;
  surfaceId?: SurfaceId;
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
  evidence: EvidenceRef[];
  evidenceCount: number; // evidence never empty; max 5 items per worklist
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
  gaps: GapItem[];
  questionsWithoutGap: number;
  outOfScopeQuestions: number;
  actions: ActionItem[];
}
export interface DerivedSite {
  manifest: Manifest;
  surfaces: Surface[];
  brands: BrandIndexEntry[];
  featured: { entityId: EntityId; categoryKey: string; gate: 'clear' | 'possible' };
  worklists: Worklist[];
}

// ---- page-check store (pipeline -> analysis) ----
/** One stored page-check result. Holds counts only; page text is never stored. */
export interface PageCheckRecord {
  schemaVersion: 2;
  url: string;
  status: PageCheckStatus;
  reason?: PageCheckReason;
  checkedAt: string | null;
  matchedChars: Record<EntityId, number>;
  ambiguous: Record<EntityId, boolean>;
}
/** Read-only view over stored page checks; implemented by loadPageChecks(dir). */
export interface PageCheckStore {
  get(url: string): PageCheckRecord | null;
  all(): readonly PageCheckRecord[];
}
