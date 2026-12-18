/**
 * An in-memory stand-in for the GenRank client. Bodies come from the trimmed real responses in
 * fixtures/raw; scenarios override single answers. It never touches the network.
 */
import { readFileSync } from 'node:fs';
import type { ApiMeta, ApiResult, WeekStart } from '../../src/contracts/index.ts';
import type { LedgerEntry } from '../../src/genrank/index.ts';
import type { GenRankClientPort } from '../../src/pipeline/ports.ts';

type Port = GenRankClientPort;

const FIXTURE_WEEK_DIR = 'fixtures/raw/raw/2026-12-13';
export const LATEST_WEEK = '2026-12-13';
export const CATEGORY = 'places-cafes';
export const SLUGS = [
  'cafes-best-general',
  'cafes-best-general-5',
  'cafes-transactional-general',
  'cafes-best-general-3',
  'cafes-best-general-4',
  'cafes-best-general-7',
  'cafes-best-general-6',
  'cafes-best-general-2',
];
export const BACKFILL_WEEKS = [
  '2026-12-06',
  '2026-11-29',
  '2026-11-22',
  '2026-11-15',
  '2026-11-08',
  '2026-11-01',
  '2026-10-25',
];

type Json = Record<string, unknown>;

function fixtureData(file: string): Json {
  const envelope = JSON.parse(readFileSync(`${FIXTURE_WEEK_DIR}/${file}`, 'utf8')) as {
    data: Json;
  };
  return envelope.data;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

export function methodologyOf(week: WeekStart): string {
  if (week >= '2026-12-13') return '7.1';
  if (week >= '2026-12-06') return '7.0';
  return '4.3';
}

export interface CallLog {
  method: string;
  args: unknown[];
}

/** One scripted answer: replaces the default body, status or headers of a call. */
export interface Override {
  status?: number;
  errorCode?: string;
  staleAt?: string;
  data?: unknown;
}

export interface FakeScenario {
  /** Bulk: slugs listed under `missing`. */
  bulkMissing?: string[];
  /** Bulk: slugs listed under `unchanged`. */
  bulkUnchanged?: string[];
  /** Bulk: slugs whose result carries another week_start. */
  bulkWrongWeek?: string[];
  /** Answers by call key (`getRankings:places-cafes`, `getQuestionResultsWeek:slug:week`, ...); consumed in order. */
  overrides?: Record<string, Override[]>;
  /** The call number (1-based) from which every call answers 429 QUOTA_EXCEEDED. */
  quotaExceededFromCall?: number;
  quotaRemaining?: number | null;
  monthRemaining?: number | null;
  /** Receives one entry per answered call, like the real client's ledger hook. */
  ledger?: (entry: LedgerEntry) => void;
}

/** Codes after which the real client refuses every later call with the same code. */
const STOPPING_OVERRIDE_CODES = ['UNAUTHORIZED', 'FORBIDDEN'];

export class FakeClient implements GenRankClientPort {
  readonly calls: CallLog[] = [];
  private stopCode: string | null = null;
  private remaining: number | null;
  private monthRemaining: number | null;
  private readonly bulkTemplate = fixtureData('questions-results.json');

  constructor(
    private readonly scenario: FakeScenario = {},
    private readonly clockIso = '2026-12-14T20:10:00.000Z',
  ) {
    this.remaining = scenario.quotaRemaining === undefined ? 1000 : scenario.quotaRemaining;
    this.monthRemaining = scenario.monthRemaining === undefined ? 10000 : scenario.monthRemaining;
  }

  quota() {
    return { remaining: this.remaining, monthRemaining: this.monthRemaining };
  }

  isStopped(): boolean {
    return this.stopCode !== null;
  }

  callKeys(): string[] {
    return this.calls.map((call) => [call.method, ...call.args.map(String)].join(':'));
  }

  private respond<T>(
    method: string,
    args: unknown[],
    route: string,
    params: Record<string, string>,
    cost: number,
    body: () => unknown,
  ): Promise<ApiResult<T>> {
    this.calls.push({ method, args });
    const meta: ApiMeta = {
      route,
      params: { language: 'ko', ...params },
      fetchedAt: this.clockIso,
      status: 200,
      errorCode: null,
      etag: null,
      staleAt: null,
      quotaRemaining: null,
      quotaMonthRemaining: null,
    };
    const quotaFrom = this.scenario.quotaExceededFromCall;
    if (this.stopCode !== null) {
      return Promise.resolve({
        data: null,
        meta: { ...meta, status: 0, errorCode: this.stopCode },
      });
    }
    if (quotaFrom !== undefined && this.calls.length >= quotaFrom) {
      this.stopCode = 'QUOTA_EXCEEDED';
      return this.answer<T>({
        data: null,
        meta: { ...meta, status: 429, errorCode: 'QUOTA_EXCEEDED' },
      });
    }
    if (this.remaining !== null) this.remaining -= cost;
    if (this.monthRemaining !== null) this.monthRemaining -= cost;
    meta.quotaRemaining = this.remaining;
    meta.quotaMonthRemaining = this.monthRemaining;
    const key = [method, ...args.map((arg) => (Array.isArray(arg) ? arg.join(',') : String(arg)))]
      .slice(0, method === 'getQuestionResultsBulk' ? 1 : undefined)
      .join(':');
    const override = this.scenario.overrides?.[key]?.shift();
    if (override) {
      const status = override.status ?? 200;
      if (override.errorCode && STOPPING_OVERRIDE_CODES.includes(override.errorCode)) {
        this.stopCode = override.errorCode;
      }
      return this.answer({
        data: (override.data === undefined ? (status < 400 ? body() : null) : override.data) as T,
        meta: {
          ...meta,
          status,
          errorCode: override.errorCode ?? null,
          staleAt: override.staleAt ?? null,
        },
      });
    }
    return this.answer({ data: body() as T, meta });
  }

  private answer<T>(result: ApiResult<T>): Promise<ApiResult<T>> {
    const { meta } = result;
    this.scenario.ledger?.({
      route: meta.route,
      params: meta.params,
      status: meta.status,
      errorCode: meta.errorCode,
      costEstimate: 1,
      quotaRemaining: meta.quotaRemaining,
      quotaMonthRemaining: meta.quotaMonthRemaining,
      rateLimitLimit: null,
      stale: meta.staleAt !== null,
      time: meta.fetchedAt,
    });
    return Promise.resolve(result);
  }

  getRuns(options: { weeks: number }): ReturnType<Port['getRuns']> {
    return this.respond('getRuns', [], '/runs', { weeks: String(options.weeks) }, 1, () =>
      fixtureData('runs.json'),
    );
  }

  getModels(): ReturnType<Port['getModels']> {
    return this.respond('getModels', [], '/models', {}, 1, () => fixtureData('models.json'));
  }

  private category<T>(
    method: string,
    key: string,
    kind: string,
    params: Record<string, string>,
  ): Promise<ApiResult<T>> {
    return this.respond(method, [key], `/categories/${key}/${kind}`, params, 1, () =>
      fixtureData(`${CATEGORY}/${kind}.json`),
    );
  }

  getCategoryQuestions(key: string): ReturnType<Port['getCategoryQuestions']> {
    return this.category('getCategoryQuestions', key, 'questions', {});
  }
  getRankings(key: string, options: { limit: number }): ReturnType<Port['getRankings']> {
    return this.category('getRankings', key, 'rankings', { limit: String(options.limit) });
  }
  getMatrix(key: string, options: { limit: number }): ReturnType<Port['getMatrix']> {
    return this.category('getMatrix', key, 'matrix', { limit: String(options.limit) });
  }
  getCitations(
    key: string,
    options: { limit: number; urls: number },
  ): ReturnType<Port['getCitations']> {
    return this.category('getCitations', key, 'citations', {
      limit: String(options.limit),
      urls: String(options.urls),
    });
  }
  getHistory(key: string, options: { weeks: number; top: number }): ReturnType<Port['getHistory']> {
    return this.category('getHistory', key, 'history', {
      weeks: String(options.weeks),
      top: String(options.top),
    });
  }
  getGraph(key: string, options: { domains: number }): ReturnType<Port['getGraph']> {
    return this.category('getGraph', key, 'graph', { domains: String(options.domains) });
  }

  /** A result for `slug` in `week`, built from a real fixture result. */
  resultFor(slug: string, week: WeekStart): Json {
    const results = this.bulkTemplate['results'] as Json[];
    const template =
      results.find((result) => (result['question'] as Json)['slug'] === slug) ?? results[0];
    const result = clone(template) as Json;
    result['question'] = { ...(result['question'] as Json), slug };
    result['week_start'] = week;
    result['methodology_version'] = methodologyOf(week);
    return result;
  }

  getQuestionResultsBulk(
    slugs: readonly string[],
    options: { updatedSince?: string },
  ): ReturnType<Port['getQuestionResultsBulk']> {
    const params: Record<string, string> = { slugs: slugs.join(',') };
    if (options.updatedSince !== undefined) params['updated_since'] = options.updatedSince;
    const missing = slugs.filter((slug) => this.scenario.bulkMissing?.includes(slug));
    const unchanged = slugs.filter((slug) => this.scenario.bulkUnchanged?.includes(slug));
    return this.respond(
      'getQuestionResultsBulk',
      [slugs],
      '/questions/results',
      params,
      Math.max(1, slugs.length - missing.length - unchanged.length),
      () => ({
        meta: { methodology_version: '7.1', week_start: LATEST_WEEK },
        results: slugs
          .filter((slug) => !missing.includes(slug) && !unchanged.includes(slug))
          .map((slug) =>
            this.resultFor(
              slug,
              this.scenario.bulkWrongWeek?.includes(slug) ? '2026-12-06' : LATEST_WEEK,
            ),
          ),
        missing,
        unchanged,
      }),
    );
  }

  getQuestionResultsWeek(
    slug: string,
    week: WeekStart,
  ): ReturnType<Port['getQuestionResultsWeek']> {
    return this.respond(
      'getQuestionResultsWeek',
      [slug, week],
      `/questions/${slug}/results`,
      { week },
      1,
      () => ({ meta: { methodology_version: methodologyOf(week) }, ...this.resultFor(slug, week) }),
    );
  }

  getEntity(id: string): ReturnType<Port['getEntity']> {
    return this.respond('getEntity', [id], `/entities/${id}`, {}, 1, () => ({
      meta: { methodology_version: '7.1' },
      entity: {
        id,
        slug: `entity-${id.slice(0, 8)}`,
        name: `브랜드 ${id.slice(0, 4)}`,
        aliases: [],
      },
    }));
  }
}
