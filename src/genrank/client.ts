/**
 * Paced, quota-aware client for the GenRank API v2. It never throws for an API or transport
 * failure: every call resolves to an `ApiResult` whose `meta.errorCode` says what went wrong, so
 * the prefetch can record the outcome and move on. Storage is not its concern.
 */
import { z } from 'zod';
import {
  ApiErrorBodySchema,
  BulkResultsResponseSchema,
  CategoryCitationsResponseSchema,
  CategoryGraphResponseSchema,
  CategoryHistoryResponseSchema,
  CategoryMatrixResponseSchema,
  CategoryQuestionsResponseSchema,
  CategoryRankingsResponseSchema,
  EntityDetailResponseSchema,
  EntityRedirectSchema,
  ModelsResponseSchema,
  QuestionResultsResponseSchema,
  RunsResponseSchema,
} from '../contracts/index.ts';
import type {
  ApiMeta,
  ApiResult,
  BulkResultsResponse,
  CategoryCitationsResponse,
  CategoryGraphResponse,
  CategoryHistoryResponse,
  CategoryMatrixResponse,
  CategoryQuestionsResponse,
  CategoryRankingsResponse,
  EntityDetailResponse,
  EntityRedirect,
  ModelsResponse,
  QuestionResultsResponse,
  RunsResponse,
  WeekStart,
} from '../contracts/index.ts';
import { readQuotaHeaders, readRetryAfterMs } from './headers.ts';

export const DEFAULT_BASE_URL = 'https://www.genrank.com/api/v2';
export const REQUEST_TIMEOUT_MS = 20_000;
/** The API accepts at most this many slugs in one `/questions/results` call. */
export const BULK_SLUG_LIMIT = 50;
/** `ApiMeta.status` when there is no HTTP response: the call was refused locally or the request failed. */
export const NO_RESPONSE_STATUS = 0;

/** Error codes the client sets itself, next to the API's own `code` values. */
export const CLIENT_ERROR_CODES = {
  schemaMismatch: 'SCHEMA_MISMATCH',
  budgetReserve: 'BUDGET_RESERVE',
  quotaExceeded: 'QUOTA_EXCEEDED',
  tooManySlugs: 'TOO_MANY_SLUGS',
  noSlugs: 'NO_SLUGS',
  timeout: 'TIMEOUT',
  networkError: 'NETWORK_ERROR',
  unexpectedStatus: 'UNEXPECTED_STATUS',
} as const;

const RATE_LIMITED_CODE = 'RATE_LIMITED';
/**
 * API codes after which no later call can succeed in this run: the quota is spent, or the key is
 * missing, revoked or not allowed. Repeating the call would only burn per-minute slots.
 */
const STOPPING_CODES: ReadonlySet<string> = new Set([
  CLIENT_ERROR_CODES.quotaExceeded,
  'UNAUTHORIZED',
  'FORBIDDEN',
]);
const StaleHeaderSchema = z.iso.datetime({ offset: true });
/** Limit assumed until the first `X-RateLimit-Limit` header arrives (the base key's per-minute limit). */
const DEFAULT_RATE_LIMIT_PER_MINUTE = 10;
/** Pacing uses only this share of the per-minute limit, leaving headroom for clock skew between servers. */
const PACING_SHARE = 0.8;
const MS_PER_MINUTE = 60_000;
const DEFAULT_RATE_LIMITED_WAIT_MS = 60_000;
/** Each refused attempt still counts toward the minute, so the retries are bounded. */
const MAX_RATE_LIMITED_RETRIES = 5;
const MAX_UNAVAILABLE_RETRIES = 3;
const UNAVAILABLE_BACKOFF_BASE_MS = 5_000;

const HTTP_OK = 200;
const HTTP_MOVED_PERMANENTLY = 301;
const HTTP_NOT_MODIFIED = 304;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_SERVICE_UNAVAILABLE = 503;
const HTTP_FIRST_ERROR_STATUS = 400;

/** One HTTP request the client sent. Holds no key and no request headers. */
export interface LedgerEntry {
  route: string;
  /** Query parameters as sent: `language`, limits, week, and question slugs for bulk reads. */
  params: Record<string, string>;
  status: number;
  errorCode: string | null;
  /** Quota units this request most likely used; a bulk read is charged per question returned. */
  costEstimate: number;
  quotaRemaining: number | null;
  quotaMonthRemaining: number | null;
  rateLimitLimit: number | null;
  stale: boolean;
  time: string;
}

export interface GenRankClientOptions {
  apiKey: string;
  baseUrl?: string;
  language: 'ko';
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  ledger?: (entry: LedgerEntry) => void;
  /**
   * Quota units to keep unspent. A call is refused without a request when the lower of the known
   * daily and monthly remaining quota, minus the call's planned cost, would fall below it.
   * Defaults to 0, which still stops a bulk read the API would refuse whole.
   */
  reserve?: number;
}

/**
 * Calls on one instance are serialized internally: overlapping calls are safe, but they run one
 * at a time, so pacing, the reserve check and the stop state always see the previous response.
 */
export interface GenRankClient {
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
  /** `entity` adds that entity's rows to the top-N series (the API's `entity` parameter). */
  getHistory(
    key: string,
    options: { weeks: number; top: number; entity?: string },
  ): Promise<ApiResult<CategoryHistoryResponse>>;
  getGraph(key: string, options: { domains: number }): Promise<ApiResult<CategoryGraphResponse>>;
  /**
   * Planned cost is one unit per distinct slug; duplicates are dropped. Refused without a request
   * for zero slugs or above `BULK_SLUG_LIMIT` distinct slugs.
   */
  getQuestionResultsBulk(
    slugs: readonly string[],
    options?: { updatedSince?: string },
  ): Promise<ApiResult<BulkResultsResponse>>;
  getQuestionResultsWeek(
    slug: string,
    week: WeekStart,
  ): Promise<ApiResult<QuestionResultsResponse>>;
  /** A 301 (merged entity) is not followed: `data` is then the `EntityRedirect` body. */
  getEntity(id: string): Promise<ApiResult<EntityDetailResponse | EntityRedirect>>;
  /** The last quota headers seen; null until a response carried them. */
  quota(): { remaining: number | null; monthRemaining: number | null };
  /**
   * True once the API answered `QUOTA_EXCEEDED`, `UNAUTHORIZED` or `FORBIDDEN`; every later call
   * then returns that code without a request.
   */
  isStopped(): boolean;
}

interface RequestTarget {
  route: string;
  params: Record<string, string>;
}

interface RequestSpec<T> extends RequestTarget {
  schema: z.ZodType<T>;
  /** Schema for a 301 body; routes without one treat a 301 as an unexpected status. */
  redirectSchema?: z.ZodType<T>;
  plannedCost: number;
  /** Units a successful response used, when it differs from one. */
  chargedCost?: (data: T) => number;
}

interface ParsedResponse<T> {
  data: T | null;
  errorCode: string | null;
}

const NOT_JSON = Symbol('not-json');

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    // A body that is not JSON is reported through the result's errorCode by the caller.
    return NOT_JSON;
  }
}

function errorCodeOf(status: number, body: unknown): string {
  const parsed = ApiErrorBodySchema.safeParse(body);
  return parsed.success ? parsed.data.code : `HTTP_${String(status)}`;
}

function transportErrorCode(error: unknown): string {
  const isTimeout =
    error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
  return isTimeout ? CLIENT_ERROR_CODES.timeout : CLIENT_ERROR_CODES.networkError;
}

function parseSuccess<T>(schema: z.ZodType<T>, body: unknown): ParsedResponse<T> {
  const parsed = schema.safeParse(body);
  return parsed.success
    ? { data: parsed.data, errorCode: null }
    : { data: null, errorCode: CLIENT_ERROR_CODES.schemaMismatch };
}

function parseResponse<T>(status: number, text: string, spec: RequestSpec<T>): ParsedResponse<T> {
  if (status === HTTP_NOT_MODIFIED) return { data: null, errorCode: null };
  const body = parseJson(text);
  if (status === HTTP_OK) return parseSuccess(spec.schema, body);
  if (status === HTTP_MOVED_PERMANENTLY && spec.redirectSchema !== undefined) {
    return parseSuccess(spec.redirectSchema, body);
  }
  if (status >= HTTP_FIRST_ERROR_STATUS) {
    return { data: null, errorCode: errorCodeOf(status, body) };
  }
  return { data: null, errorCode: CLIENT_ERROR_CODES.unexpectedStatus };
}

/**
 * A malformed stale header must not reach `meta.staleAt` (it would fail the store schema), yet
 * the answer must still count as stale, so the response time stands in for it.
 */
function staleAtOf(header: string | null, fetchedAt: string): string | null {
  if (header === null) return null;
  return StaleHeaderSchema.safeParse(header).success ? header : fetchedAt;
}

/**
 * The API refuses a bulk read larger than the remaining quota whole, with `QUOTA_EXCEEDED`, while
 * smaller calls still succeed. Only a refusal that leaves no quota ends the run.
 */
function shouldStop<T>(spec: RequestSpec<T>, meta: ApiMeta): boolean {
  if (meta.errorCode === null || !STOPPING_CODES.has(meta.errorCode)) return false;
  if (meta.errorCode !== CLIENT_ERROR_CODES.quotaExceeded) return true;
  const isOversizedBulk =
    spec.plannedCost > 1 && meta.quotaRemaining !== null && meta.quotaRemaining > 0;
  return !isOversizedBulk;
}

function unavailableBackoffMs(retry: number): number {
  return UNAVAILABLE_BACKOFF_BASE_MS * 2 ** (retry - 1);
}

/**
 * A 200 whose body fails the schema was still charged; for a bulk read that is up to one unit per
 * slug, so the planned cost is the best estimate.
 */
function costEstimateOf<T>(spec: RequestSpec<T>, status: number, data: T | null): number {
  if (data === null) return status === HTTP_OK ? spec.plannedCost : 1;
  return spec.chargedCost === undefined ? 1 : spec.chargedCost(data);
}

function categoryRoute(key: string, kind: string): string {
  return `/categories/${encodeURIComponent(key)}/${kind}`;
}

/** Creates a client; each instance keeps its own pacing, quota view and stop state. */
export function createGenRankClient(options: GenRankClientOptions): GenRankClient {
  const baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = options.now ?? (() => new Date());
  const reserve = options.reserve ?? 0;

  let rateLimitPerMinute = DEFAULT_RATE_LIMIT_PER_MINUTE;
  let lastRequestAt: number | null = null;
  let quotaRemaining: number | null = null;
  let quotaMonthRemaining: number | null = null;
  let stopCode: string | null = null;
  // Settles after the previous call, error or not, so each call starts from the last response.
  let queue: Promise<unknown> = Promise.resolve();

  function withLanguage(params: Record<string, string> = {}): Record<string, string> {
    return { language: options.language, ...params };
  }

  function buildMeta(
    spec: RequestTarget,
    fields: Pick<ApiMeta, 'fetchedAt' | 'status' | 'errorCode'> & Partial<ApiMeta>,
  ): ApiMeta {
    return {
      route: spec.route,
      params: spec.params,
      etag: null,
      staleAt: null,
      quotaRemaining: null,
      quotaMonthRemaining: null,
      ...fields,
    };
  }

  function refuse<T>(spec: RequestSpec<T>, errorCode: string): ApiResult<T> {
    return {
      data: null,
      meta: buildMeta(spec, {
        fetchedAt: now().toISOString(),
        status: NO_RESPONSE_STATUS,
        errorCode,
      }),
    };
  }

  function wouldBreachReserve(cost: number): boolean {
    const known = [quotaRemaining, quotaMonthRemaining].filter((value) => value !== null);
    if (known.length === 0) return false;
    return Math.min(...known) - cost < reserve;
  }

  async function pace(): Promise<void> {
    if (lastRequestAt !== null) {
      const intervalMs = MS_PER_MINUTE / (PACING_SHARE * rateLimitPerMinute);
      const waitMs = intervalMs - (now().getTime() - lastRequestAt);
      if (waitMs > 0) await sleep(waitMs);
    }
    lastRequestAt = now().getTime();
  }

  async function send<T>(
    spec: RequestSpec<T>,
  ): Promise<{ result: ApiResult<T>; retryAfterMs: number | null }> {
    await pace();
    const fetchedAt = now().toISOString();
    const url = `${baseUrl}${spec.route}?${new URLSearchParams(spec.params).toString()}`;
    let response: Response;
    let text: string;
    try {
      response = await fetchImpl(url, {
        headers: { Authorization: `Bearer ${options.apiKey}`, Accept: 'application/json' },
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      // The timeout signal also covers the body, so a stalled body read lands in this catch.
      text = await response.text();
    } catch (error) {
      const errorCode = transportErrorCode(error);
      writeLedger(spec, { status: NO_RESPONSE_STATUS, errorCode, costEstimate: 1, fetchedAt });
      return { result: refuse(spec, errorCode), retryAfterMs: null };
    }

    const parsed = parseResponse(response.status, text, spec);
    // A 304 carries no quota headers; report unknown rather than reuse an older reading.
    const isNotModified = response.status === HTTP_NOT_MODIFIED;
    const quotaHeaders = readQuotaHeaders(response.headers);
    if (quotaHeaders.rateLimitLimit !== null && quotaHeaders.rateLimitLimit > 0) {
      rateLimitPerMinute = quotaHeaders.rateLimitLimit;
    }
    if (!isNotModified) {
      if (quotaHeaders.quotaRemaining !== null) quotaRemaining = quotaHeaders.quotaRemaining;
      if (quotaHeaders.quotaMonthRemaining !== null) {
        quotaMonthRemaining = quotaHeaders.quotaMonthRemaining;
      }
    }
    const meta = buildMeta(spec, {
      fetchedAt,
      status: response.status,
      errorCode: parsed.errorCode,
      etag: response.headers.get('ETag'),
      staleAt: staleAtOf(response.headers.get('X-GenRank-Stale'), fetchedAt),
      quotaRemaining: isNotModified ? null : quotaHeaders.quotaRemaining,
      quotaMonthRemaining: isNotModified ? null : quotaHeaders.quotaMonthRemaining,
    });
    writeLedger(spec, {
      status: meta.status,
      errorCode: meta.errorCode,
      costEstimate: costEstimateOf(spec, response.status, parsed.data),
      fetchedAt,
      quotaRemaining: meta.quotaRemaining,
      quotaMonthRemaining: meta.quotaMonthRemaining,
      rateLimitLimit: quotaHeaders.rateLimitLimit,
      stale: meta.staleAt !== null,
    });
    return {
      result: { data: parsed.data, meta },
      retryAfterMs: readRetryAfterMs(response.headers),
    };
  }

  function writeLedger(
    spec: RequestTarget,
    fields: Pick<LedgerEntry, 'status' | 'errorCode' | 'costEstimate'> & {
      fetchedAt: string;
    } & Partial<
        Pick<LedgerEntry, 'quotaRemaining' | 'quotaMonthRemaining' | 'rateLimitLimit' | 'stale'>
      >,
  ): void {
    options.ledger?.({
      route: spec.route,
      params: spec.params,
      status: fields.status,
      errorCode: fields.errorCode,
      costEstimate: fields.costEstimate,
      quotaRemaining: fields.quotaRemaining ?? null,
      quotaMonthRemaining: fields.quotaMonthRemaining ?? null,
      rateLimitLimit: fields.rateLimitLimit ?? null,
      stale: fields.stale ?? false,
      time: fields.fetchedAt,
    });
  }

  function request<T>(spec: RequestSpec<T>): Promise<ApiResult<T>> {
    const run = queue.then(() => runRequest(spec));
    queue = run.catch(() => undefined);
    return run;
  }

  async function runRequest<T>(spec: RequestSpec<T>): Promise<ApiResult<T>> {
    if (stopCode !== null) return refuse(spec, stopCode);
    if (wouldBreachReserve(spec.plannedCost)) return refuse(spec, CLIENT_ERROR_CODES.budgetReserve);

    let rateLimitedRetries = 0;
    let unavailableRetries = 0;
    for (;;) {
      const { result, retryAfterMs } = await send(spec);
      const { status, errorCode } = result.meta;
      if (status === HTTP_TOO_MANY_REQUESTS && errorCode === RATE_LIMITED_CODE) {
        if (rateLimitedRetries >= MAX_RATE_LIMITED_RETRIES) return result;
        rateLimitedRetries += 1;
        await sleep(retryAfterMs ?? DEFAULT_RATE_LIMITED_WAIT_MS);
        continue;
      }
      if (status === HTTP_SERVICE_UNAVAILABLE) {
        if (unavailableRetries >= MAX_UNAVAILABLE_RETRIES) return result;
        unavailableRetries += 1;
        await sleep(retryAfterMs ?? unavailableBackoffMs(unavailableRetries));
        continue;
      }
      if (shouldStop(spec, result.meta)) stopCode = errorCode;
      return result;
    }
  }

  function single<T>(
    route: string,
    schema: z.ZodType<T>,
    params?: Record<string, string>,
  ): Promise<ApiResult<T>> {
    return request({ route, params: withLanguage(params), schema, plannedCost: 1 });
  }

  return {
    getRuns: ({ weeks }) => single('/runs', RunsResponseSchema, { weeks: String(weeks) }),
    getModels: () => single('/models', ModelsResponseSchema),
    getCategoryQuestions: (key) =>
      single(categoryRoute(key, 'questions'), CategoryQuestionsResponseSchema),
    getRankings: (key, { limit }) =>
      single(categoryRoute(key, 'rankings'), CategoryRankingsResponseSchema, {
        limit: String(limit),
      }),
    getMatrix: (key, { limit }) =>
      single(categoryRoute(key, 'matrix'), CategoryMatrixResponseSchema, { limit: String(limit) }),
    getCitations: (key, { limit, urls }) =>
      single(categoryRoute(key, 'citations'), CategoryCitationsResponseSchema, {
        limit: String(limit),
        urls: String(urls),
      }),
    getHistory: (key, { weeks, top, entity }) =>
      single(categoryRoute(key, 'history'), CategoryHistoryResponseSchema, {
        weeks: String(weeks),
        top: String(top),
        ...(entity === undefined ? {} : { entity }),
      }),
    getGraph: (key, { domains }) =>
      single(categoryRoute(key, 'graph'), CategoryGraphResponseSchema, {
        domains: String(domains),
      }),
    getQuestionResultsBulk: (slugs, { updatedSince } = {}) => {
      const distinctSlugs = [...new Set(slugs)];
      const spec: RequestSpec<BulkResultsResponse> = {
        route: '/questions/results',
        params: withLanguage({
          slugs: distinctSlugs.join(','),
          ...(updatedSince === undefined ? {} : { updated_since: updatedSince }),
        }),
        schema: BulkResultsResponseSchema,
        plannedCost: distinctSlugs.length,
        // An all-`unchanged` answer still costs one unit; `missing` slugs cost nothing.
        chargedCost: (data) => Math.max(1, data.results.length),
      };
      if (distinctSlugs.length === 0) {
        return Promise.resolve(refuse(spec, CLIENT_ERROR_CODES.noSlugs));
      }
      if (distinctSlugs.length > BULK_SLUG_LIMIT) {
        return Promise.resolve(refuse(spec, CLIENT_ERROR_CODES.tooManySlugs));
      }
      return request(spec);
    },
    getQuestionResultsWeek: (slug, week) =>
      single(`/questions/${encodeURIComponent(slug)}/results`, QuestionResultsResponseSchema, {
        week,
      }),
    getEntity: (id) =>
      request<EntityDetailResponse | EntityRedirect>({
        route: `/entities/${encodeURIComponent(id)}`,
        params: withLanguage(),
        schema: EntityDetailResponseSchema,
        redirectSchema: EntityRedirectSchema,
        plannedCost: 1,
      }),
    quota: () => ({ remaining: quotaRemaining, monthRemaining: quotaMonthRemaining }),
    isStopped: () => stopCode !== null,
  };
}
