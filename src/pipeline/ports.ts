/**
 * The pipeline's view of its collaborators. Prefetch codes only against these ports, so it can
 * run against a fake client in tests and against the real `GenRankClient` (src/genrank) in
 * production. Method names match the client exactly.
 */
import type {
  ApiResult,
  BulkResultsResponse,
  CategoryCitationsResponse,
  CategoryGraphResponse,
  CategoryHistoryResponse,
  CategoryMatrixResponse,
  CategoryQuestionsResponse,
  CategoryRankingsResponse,
  EntityDetailResponse,
  EntityId,
  EntityRedirect,
  ModelsResponse,
  QuestionResultsResponse,
  RunsResponse,
  WeekStart,
} from '../contracts/index.ts';

/**
 * The subset of `GenRankClient` that prefetch calls. Calls never throw for HTTP errors: the
 * error arrives as `meta.errorCode` with `data: null`, as does a body that failed the schema
 * (`SCHEMA_MISMATCH`, possibly with status 200). `QUOTA_EXCEEDED` and `BUDGET_RESERVE` also
 * arrive that way. `isStopped()` turns true after `UNAUTHORIZED`, `FORBIDDEN` or a
 * `QUOTA_EXCEEDED` that leaves no quota; a bulk read refused whole as larger than the remaining
 * quota answers `QUOTA_EXCEEDED` while `isStopped()` stays false.
 */
export interface GenRankClientPort {
  getRuns(options: { weeks: number }): Promise<ApiResult<RunsResponse>>;
  getModels(): Promise<ApiResult<ModelsResponse>>;
  getCategoryQuestions(key: string): Promise<ApiResult<CategoryQuestionsResponse>>;
  getRankings(
    key: string,
    options: { limit: number },
  ): Promise<ApiResult<CategoryRankingsResponse>>;
  getMatrix(key: string, options: { limit: number }): Promise<ApiResult<CategoryMatrixResponse>>;
  getCitations(
    key: string,
    options: { limit: number; urls: number },
  ): Promise<ApiResult<CategoryCitationsResponse>>;
  getHistory(
    key: string,
    options: { weeks: number; top: number },
  ): Promise<ApiResult<CategoryHistoryResponse>>;
  getGraph(key: string, options: { domains: number }): Promise<ApiResult<CategoryGraphResponse>>;
  getQuestionResultsBulk(
    slugs: readonly string[],
    options: { updatedSince?: string },
  ): Promise<ApiResult<BulkResultsResponse>>;
  getQuestionResultsWeek(
    slug: string,
    week: WeekStart,
  ): Promise<ApiResult<QuestionResultsResponse>>;
  getEntity(id: EntityId): Promise<ApiResult<EntityDetailResponse | EntityRedirect>>;
  quota(): { remaining: number | null; monthRemaining: number | null };
  isStopped(): boolean;
}

/** One brand the page check evaluates, with its unfiltered term list (`BrandIndexEntry.aliases`). */
export interface BrandTerms {
  id: EntityId;
  aliases: readonly string[];
}

export interface BrandMatch {
  matchedChars: number;
  /** True when only stoplisted aliases matched ("언급 추정"); implies `matchedChars > 0`. */
  ambiguous: boolean;
}

/**
 * Matches brand terms in page text. The implementation is `src/analysis/mention.ts` (Part B),
 * which applies the design 2.6 normalisation, length and stoplist rules; the pipeline injects it
 * so it never keeps a copy of those rules. Returns an entry for every brand passed in.
 */
export type MatchBrands = (
  text: string,
  brands: readonly BrandTerms[],
) => Record<EntityId, BrandMatch>;

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;
export type Sleep = (ms: number) => Promise<void>;
export type Clock = () => Date;
