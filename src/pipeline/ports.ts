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

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;
export type Sleep = (ms: number) => Promise<void>;
export type Clock = () => Date;
