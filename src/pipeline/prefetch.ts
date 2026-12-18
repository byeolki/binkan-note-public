/**
 * One prefetch run: read /runs, plan, execute the scheduled requests through the client port,
 * write every response to the raw store, seal weeks that are complete and refresh the manifest.
 * Safe to re-run at any point: stored requests are never fetched again.
 */
import {
  BULK_RESULTS_KEY,
  BulkResultsResponseSchema,
  CategoryCitationsResponseSchema,
  CategoryQuestionsResponseSchema,
  CategoryRankingsResponseSchema,
  QuestionResultsResponseSchema,
  RunsResponseSchema,
  bulkQuestionKey,
  categoryRequestKey,
  findCategoryRecord,
  globalKey,
  weekQuestionKey,
  type ApiResult,
  type CategoryKind,
  type CuratedConfig,
  type EntityId,
  type RawWeekBundle,
  type RunsResponse,
  type WeekStart,
} from '../contracts/index.ts';
import { isKstSunday } from '../genrank/kst.ts';
import {
  REQUEST_PARAMS,
  budgetOf,
  buildPlan,
  chooseTargetRun,
  completedRunsByWeek,
  questionsMeasuredBy,
  reserveOf,
  type Plan,
  type PlannedQuestion,
  type PlannedRequest,
  type PlanningState,
  type RequestSpec,
  type TargetRun,
} from './plan.ts';
import type { Clock, GenRankClientPort, Sleep } from './ports.ts';
import {
  RawStoreWriter,
  UNKNOWN_METHODOLOGY,
  blockingRecords,
  storeFiles,
  type BlockingRecord,
  type WeekRequirements,
} from './store-writer.ts';
import { addWeeks } from './weeks.ts';

const QUOTA_EXCEEDED = 'QUOTA_EXCEEDED';
/** Refused by the client before any request was sent. */
const BUDGET_RESERVE = 'BUDGET_RESERVE';
/** The key is missing, revoked or not allowed; no later call can succeed. */
const AUTH_CODES: readonly (string | null)[] = ['UNAUTHORIZED', 'FORBIDDEN'];
/** Client codes for a request that got no answer at all. */
const NO_ANSWER_CODES: readonly (string | null)[] = ['TIMEOUT', 'NETWORK_ERROR'];
const HTTP_SERVICE_UNAVAILABLE = 503;
/**
 * Consecutive unanswered or 503 results that end the run. The client already retries each 503
 * for about 35 s, so a longer outage would only run into the job timeout.
 */
export const OUTAGE_STREAK_LIMIT = 5;
/** A read answered for another week than the one asked for; retried on the next run. */
const WEEK_MISMATCH = 'WEEK_MISMATCH';
/** A body the contract schema refuses; stored as a retryable failure. */
const SCHEMA_MISMATCH = 'SCHEMA_MISMATCH';
const STALE_RUNS_RETRY_MS = 60_000;
const ACTIVE = 'active';
/** Each round runs what became plannable after the previous one stored its inputs. */
const MAX_PLAN_ROUNDS = 4;

export interface PrefetchOptions {
  client: GenRankClientPort;
  dataDir: string;
  curated: CuratedConfig;
  now: Clock;
  sleep: Sleep;
  maxUnits: number | null;
  backfillWeeks: number;
  /** Run on a KST Sunday anyway. */
  force: boolean;
}

export type PrefetchStop =
  | 'kst_sunday'
  | 'runs_unavailable'
  | 'runs_stale'
  | 'no_completed_run'
  | 'quota_stopped'
  | 'auth_failed'
  | 'outage'
  | 'done';

export interface UnsealedWeek {
  week: WeekStart;
  blocking: BlockingRecord[];
}

export interface PrefetchSummary {
  stop: PrefetchStop;
  calls: number;
  unitsSpent: number;
  target: TargetRun | null;
  /** Newer runs not used as the target because they were far smaller than the week before. */
  refusedRuns: TargetRun[];
  sealedWeeks: WeekStart[];
  targetSealed: boolean;
  /** True when the budget, not a failure, kept a latest-week request from running. */
  budgetLimited: boolean;
  unsealedWeeks: UnsealedWeek[];
  lastPlan: Plan | null;
}

/** Reads what the planner needs from the store for `week`. */
export function readPlanningState(
  writer: RawStoreWriter,
  curated: CuratedConfig,
  week: WeekStart,
): PlanningState {
  const bundles = new Map<WeekStart, RawWeekBundle>();
  for (const bundleWeek of writer.bundleWeeks()) {
    const bundle = writer.bundle(bundleWeek);
    if (bundle) bundles.set(bundleWeek, bundle);
  }
  const target = bundles.get(week);
  const questions = new Map<string, PlannedQuestion[] | null>();
  const rankings = new Map<string, { id: EntityId; rank: number }[] | null>();
  const entityFetchedAt = new Map<EntityId, string>();
  for (const { key } of curated.categories) {
    const questionsFile = target && findCategoryRecord(target, key, 'questions')?.file;
    const questionsBody = questionsFile
      ? writer.readData(questionsFile, CategoryQuestionsResponseSchema)
      : null;
    questions.set(
      key,
      questionsBody?.questions
        .filter((question) => question.status === ACTIVE)
        .map((question) => ({
          slug: question.slug,
          firstMeasuredWeek: question.first_measured_week ?? null,
        })) ?? null,
    );
    const rankingsFile = target && findCategoryRecord(target, key, 'rankings')?.file;
    const rankingsBody = rankingsFile
      ? writer.readData(rankingsFile, CategoryRankingsResponseSchema)
      : null;
    rankings.set(key, rankingsBody?.rankings.map(({ id, rank }) => ({ id, rank })) ?? null);
    for (const entry of rankings.get(key) ?? []) {
      const meta = writer.entityFile(entry.id)?.meta;
      if (meta) entityFetchedAt.set(entry.id, meta.fetchedAt);
    }
  }
  return { bundles, questions, rankings, entityFetchedAt, idAlias: writer.idAlias() };
}

/** What `week` must hold before it seals; null while a needed question list is not stored. */
export function weekRequirements(
  state: PlanningState,
  curated: CuratedConfig,
  week: WeekStart,
  targetWeek: WeekStart,
): WeekRequirements | null {
  const slugs: string[] = [];
  for (const { key } of curated.categories) {
    const questions = state.questions.get(key);
    if (!questions) return null;
    const measured = week === targetWeek ? questions : questionsMeasuredBy(questions, week);
    slugs.push(...measured.map((question) => question.slug));
  }
  if (week !== targetWeek) return { globals: [], categories: {}, questionSlugs: slugs };
  return {
    globals: [globalKey('runs'), globalKey('models')],
    categories: Object.fromEntries(
      curated.categories.map(({ key }) => [
        key,
        (['questions', 'rankings', 'matrix', 'citations', 'history', 'graph'] as const).map(
          (kind) => categoryRequestKey(key, kind),
        ),
      ]),
    ),
    questionSlugs: slugs,
  };
}

type RunStopReason = Extract<PrefetchStop, 'quota_stopped' | 'auth_failed' | 'outage'>;

class RunStop extends Error {
  constructor(readonly reason: RunStopReason) {
    super(`prefetch stopped: ${reason}`);
    this.name = 'RunStop';
  }
}

/** A failed answer standing in for a body the run cannot use. */
function failedResult<T>(result: ApiResult<unknown>, errorCode: string): ApiResult<T> {
  return { data: null, meta: { ...result.meta, errorCode } };
}

/** `checked` unless its body answers for another week than `week`. */
function forWeek<T extends { week_start?: string | null | undefined }>(
  answer: ApiResult<unknown>,
  checked: ApiResult<T>,
  week: WeekStart,
): ApiResult<T> {
  return checked.data !== null && checked.data.week_start !== week
    ? failedResult(answer, WEEK_MISMATCH)
    : checked;
}

/** Narrows a body with `schema`; a body it refuses becomes a SCHEMA_MISMATCH failure. */
function checkedResult<T>(
  result: ApiResult<unknown>,
  schema: { safeParse(x: unknown): { success: true; data: T } | { success: false } },
): ApiResult<T> {
  if (result.data === null) return failedResult(result, result.meta.errorCode ?? SCHEMA_MISMATCH);
  const parsed = schema.safeParse(result.data);
  return parsed.success
    ? { data: parsed.data, meta: result.meta }
    : failedResult(result, SCHEMA_MISMATCH);
}

function isNoAnswer(result: ApiResult<unknown>): boolean {
  return (
    result.meta.status === HTTP_SERVICE_UNAVAILABLE ||
    NO_ANSWER_CODES.includes(result.meta.errorCode)
  );
}

class PrefetchRun {
  private calls = 0;
  private unitsSpent = 0;
  private outageStreak = 0;
  private budgetLimitedAtRun = false;
  private readonly attempted = new Set<string>();
  private readonly writer: RawStoreWriter;
  private target: TargetRun | null = null;
  private refusedRuns: TargetRun[] = [];
  private updatedSince: string | null = null;
  private runsByWeek = new Map<WeekStart, TargetRun>();
  private reserve = 0;
  private lastPlan: Plan | null = null;

  constructor(private readonly options: PrefetchOptions) {
    this.writer = new RawStoreWriter(options.dataDir, options.now);
  }

  private summary(stop: PrefetchStop): PrefetchSummary {
    const targetWeek = this.target?.week ?? null;
    const latestTrimmed =
      this.lastPlan?.requests.some(
        (request) => request.status === 'trimmed' && request.priority === 'latest',
      ) ?? false;
    return {
      stop,
      calls: this.calls,
      unitsSpent: this.unitsSpent,
      target: this.target,
      refusedRuns: this.refusedRuns,
      sealedWeeks: this.writer.sealedWeeks().map((bundle) => bundle.week),
      targetSealed: targetWeek !== null && this.writer.bundle(targetWeek)?.sealed === true,
      budgetLimited: this.budgetLimitedAtRun || latestTrimmed,
      unsealedWeeks: targetWeek === null ? [] : this.unsealedWeeks(targetWeek),
      lastPlan: this.lastPlan,
    };
  }

  private unsealedWeeks(targetWeek: WeekStart): UnsealedWeek[] {
    const { curated } = this.options;
    const state = readPlanningState(this.writer, curated, targetWeek);
    return [...state.bundles.values()]
      .filter((bundle) => !bundle.sealed)
      .map((bundle) => {
        const requirements = weekRequirements(state, curated, bundle.week, targetWeek);
        const blocking: BlockingRecord[] = requirements
          ? blockingRecords(bundle, requirements)
          : [{ key: 'category question lists', outcome: 'absent', errorCode: null }];
        if (bundle.methodologyVersion === UNKNOWN_METHODOLOGY) {
          blocking.push({ key: 'methodology version', outcome: 'absent', errorCode: null });
        }
        return { week: bundle.week, blocking };
      });
  }

  /**
   * Sends one request and counts it. Returns null when the API refused an oversized bulk read
   * whole while quota remains, so the caller stores nothing and the request waits for a later run.
   * Throws RunStop when no later request can succeed: quota spent, key refused, or an outage.
   */
  private async call<T>(
    cost: number,
    request: () => Promise<ApiResult<T>>,
  ): Promise<ApiResult<T> | null> {
    const { client } = this.options;
    const result = await request();
    const code = result.meta.errorCode;
    if (code !== BUDGET_RESERVE && code !== QUOTA_EXCEEDED) {
      this.calls += 1;
      this.unitsSpent += cost;
    }
    if (AUTH_CODES.includes(code)) throw new RunStop('auth_failed');
    if (code === QUOTA_EXCEEDED && !client.isStopped()) {
      this.budgetLimitedAtRun = true;
      return null;
    }
    if (code === QUOTA_EXCEEDED || code === BUDGET_RESERVE || client.isStopped()) {
      throw new RunStop('quota_stopped');
    }
    this.outageStreak = isNoAnswer(result) ? this.outageStreak + 1 : 0;
    if (this.outageStreak >= OUTAGE_STREAK_LIMIT) throw new RunStop('outage');
    return result;
  }

  private budget(): number | null {
    const { remaining } = reserveOf(this.options.client.quota());
    return budgetOf({
      remaining,
      reserve: this.reserve,
      maxUnits: this.options.maxUnits,
      spent: this.unitsSpent,
    });
  }

  private async readRuns(): Promise<ApiResult<RunsResponse> | null> {
    const { client, sleep } = this.options;
    const weeks = REQUEST_PARAMS.runsWeeks;
    let result = await this.call(1, () => client.getRuns({ weeks }));
    // A stale /runs may still show a finished week as running (API reference, stale answers).
    if (result !== null && result.meta.staleAt !== null) {
      await sleep(STALE_RUNS_RETRY_MS);
      result = await this.call(1, () => client.getRuns({ weeks }));
    }
    return result === null ? null : checkedResult(result, RunsResponseSchema);
  }

  async run(): Promise<PrefetchSummary> {
    const { options } = this;
    if (isKstSunday(options.now()) && !options.force) return this.summary('kst_sunday');
    try {
      return await this.runFromRuns();
    } catch (error) {
      if (error instanceof RunStop) {
        this.sealAndPublish();
        return this.summary(error.reason);
      }
      throw error;
    }
  }

  private async runFromRuns(): Promise<PrefetchSummary> {
    const runsResult = await this.readRuns();
    if (runsResult === null || runsResult.data === null) return this.summary('runs_unavailable');
    if (runsResult.meta.staleAt !== null) return this.summary('runs_stale');
    const runs = runsResult.data;
    const { target, refused } = chooseTargetRun(runs);
    this.refusedRuns = refused;
    if (target === null) return this.summary('no_completed_run');
    this.target = target;
    this.runsByWeek = completedRunsByWeek(runs);
    const previous = this.runsByWeek.get(addWeeks(target.week, -1));
    this.updatedSince = previous?.completedAt ?? null;
    this.reserve = reserveOf(this.options.client.quota()).reserve;

    const bundle = this.writer.ensureBundle(
      target.week,
      target.runId,
      runs.meta?.methodology_version ?? UNKNOWN_METHODOLOGY,
    );
    if (!bundle.sealed && !bundle.globals.some((record) => record.key === globalKey('runs'))) {
      this.writer.storeResponse(
        target.week,
        { section: 'globals' },
        globalKey('runs'),
        storeFiles.global(target.week, 'runs'),
        runsResult,
      );
    }

    for (let round = 0; round < MAX_PLAN_ROUNDS; round += 1) {
      const plan = this.plan(target);
      const runnable = plan.requests.filter(
        (request) =>
          request.status === 'scheduled' &&
          !request.estimated &&
          !this.attempted.has(JSON.stringify(request.spec)),
      );
      if (runnable.length === 0) break;
      for (const request of runnable) {
        this.attempted.add(JSON.stringify(request.spec));
        const spec = this.fitToBudget(request);
        if (spec !== null) await this.execute(spec, target.week);
      }
      this.sealAndPublish();
    }
    this.sealAndPublish();
    return this.summary('done');
  }

  /**
   * Re-checks the budget right before a request: reads made since the plan (bulk follow-ups,
   * charges that differ from the estimate) may have used it up. A bulk read shrinks to what
   * still fits; any other request that does not fit is skipped until a later run.
   */
  private fitToBudget(request: PlannedRequest): RequestSpec | null {
    const budget = this.budget();
    if (budget === null || request.cost <= budget) return request.spec;
    this.budgetLimitedAtRun ||= request.priority === 'latest';
    if (request.spec.type === 'bulk' && budget >= 1) {
      return { type: 'bulk', slugs: request.spec.slugs.slice(0, budget) };
    }
    return null;
  }

  private plan(target: TargetRun): Plan {
    const { options } = this;
    const plan = buildPlan({
      target,
      updatedSince: this.updatedSince,
      runsByWeek: this.runsByWeek,
      curated: options.curated,
      state: readPlanningState(this.writer, options.curated, target.week),
      budget: this.budget(),
      backfillWeeks: options.backfillWeeks,
      now: options.now(),
      isSunday: isKstSunday(options.now()),
      force: options.force,
    });
    this.lastPlan = plan;
    return plan;
  }

  private async execute(spec: RequestSpec, targetWeek: WeekStart): Promise<void> {
    switch (spec.type) {
      case 'models':
        await this.readModels(targetWeek);
        return;
      case 'category':
        await this.readCategory(targetWeek, spec.categoryKey, spec.kind);
        return;
      case 'bulk':
        await this.readBulk(targetWeek, spec.slugs);
        return;
      case 'week':
        await this.readWeek(spec.slug, spec.week);
        return;
      case 'entity':
        await this.readEntity(spec.id);
        return;
      case 'pending':
        return;
    }
  }

  private async readModels(week: WeekStart): Promise<void> {
    const result = await this.call(1, () => this.options.client.getModels());
    if (result === null) return;
    this.writer.storeResponse(
      week,
      { section: 'globals' },
      globalKey('models'),
      storeFiles.global(week, 'models'),
      result,
    );
  }

  private categoryRequest(
    categoryKey: string,
    kind: CategoryKind,
  ): () => Promise<ApiResult<unknown>> {
    const { client } = this.options;
    const p = REQUEST_PARAMS;
    switch (kind) {
      case 'questions':
        return () => client.getCategoryQuestions(categoryKey);
      case 'rankings':
        return () => client.getRankings(categoryKey, { limit: p.rankingsLimit });
      case 'matrix':
        return () => client.getMatrix(categoryKey, { limit: p.matrixLimit });
      case 'citations':
        return () =>
          client.getCitations(categoryKey, { limit: p.citationsLimit, urls: p.citationsUrls });
      case 'history':
        return () => client.getHistory(categoryKey, { weeks: p.historyWeeks, top: p.historyTop });
      case 'graph':
        return () => client.getGraph(categoryKey, { domains: p.graphDomains });
    }
  }

  private async readCategory(week: WeekStart, categoryKey: string, kind: CategoryKind) {
    const answer = await this.call(1, this.categoryRequest(categoryKey, kind));
    if (answer === null) return;
    let result = answer;
    let methodology: string | null | undefined = null;
    // Rankings and citations answer for the newest edition; a body for another week must not
    // fill the target week.
    if (kind === 'rankings' && answer.data !== null) {
      const rankings = checkedResult(answer, CategoryRankingsResponseSchema);
      result = forWeek(answer, rankings, week);
      methodology = result === rankings ? rankings.data?.methodology_version : null;
    }
    if (kind === 'citations' && answer.data !== null) {
      result = forWeek(answer, checkedResult(answer, CategoryCitationsResponseSchema), week);
    }
    this.writer.storeResponse(
      week,
      { section: 'categories', categoryKey },
      categoryRequestKey(categoryKey, kind),
      storeFiles.category(week, categoryKey, kind),
      result,
    );
    if (result.data !== null && result.meta.staleAt === null) {
      this.writer.noteMethodology(week, methodology);
    }
  }

  /**
   * One bulk read for the target week. A stored, non-stale body for the same request is reused
   * instead of calling again. Slugs listed `missing` get a `missing` record; slugs listed
   * `unchanged`, absent from the body, or answered for another week get a single-week read.
   */
  private async readBulk(week: WeekStart, slugs: readonly string[]): Promise<void> {
    const file = storeFiles.bulk(week, slugs, this.updatedSince);
    const stored = this.writer.envelope(file);
    let answer: ApiResult<unknown> | null;
    if (stored?.meta && stored.data !== null && stored.meta.staleAt === null) {
      answer = { data: stored.data, meta: stored.meta };
    } else {
      const options = this.updatedSince === null ? {} : { updatedSince: this.updatedSince };
      answer = await this.call(slugs.length, () =>
        this.options.client.getQuestionResultsBulk(slugs, options),
      );
    }
    if (answer === null) return;
    const result = checkedResult(answer, BulkResultsResponseSchema);
    const body = result.data;
    if (body === null) {
      for (const slug of slugs) {
        this.writer.upsertRecord(
          week,
          { section: 'questions', slug },
          { key: bulkQuestionKey(slug), file: null, outcome: 'failed', meta: result.meta },
        );
      }
      return;
    }
    this.writer.writeEnvelope(file, BULK_RESULTS_KEY, result);
    const missing = new Set(body.missing ?? []);
    const unchanged = new Set(body.unchanged ?? []);
    const followUps: string[] = [];
    for (const slug of slugs) {
      if (missing.has(slug)) {
        this.writer.recordMissing(week, slug, result.meta);
        continue;
      }
      const found = unchanged.has(slug)
        ? undefined
        : body.results.find((item) => item.question.slug === slug);
      if (found?.week_start !== week) {
        followUps.push(slug);
        continue;
      }
      this.writer.upsertRecord(
        week,
        { section: 'questions', slug },
        {
          key: bulkQuestionKey(slug),
          file,
          outcome: result.meta.staleAt === null ? 'ok' : 'stale',
          meta: result.meta,
        },
      );
      if (result.meta.staleAt === null) {
        this.writer.noteMethodology(week, found.methodology_version);
      }
    }
    for (const slug of followUps) {
      const budget = this.budget();
      if (budget !== null && budget < 1) {
        this.budgetLimitedAtRun = true;
        return;
      }
      this.attempted.add(JSON.stringify({ type: 'week', slug, week }));
      await this.readWeek(slug, week);
    }
  }

  private async readWeek(slug: string, week: WeekStart): Promise<void> {
    const target = this.target;
    const run = this.runsByWeek.get(week) ?? (target?.week === week ? target : undefined);
    if (!run) return;
    const answer = await this.call(1, () => this.options.client.getQuestionResultsWeek(slug, week));
    if (answer === null) return;
    let result = checkedResult(answer, QuestionResultsResponseSchema);
    if (result.data !== null && result.data.week_start !== week) {
      result = failedResult(answer, WEEK_MISMATCH);
    }
    this.writer.ensureBundle(week, run.runId, UNKNOWN_METHODOLOGY);
    this.writer.storeResponse(
      week,
      { section: 'questions', slug },
      weekQuestionKey(slug, week),
      storeFiles.weekQuestion(week, slug),
      result,
    );
    if (result.data !== null && result.meta.staleAt === null) {
      this.writer.noteMethodology(week, result.data.methodology_version);
    }
  }

  private async readEntity(id: EntityId): Promise<void> {
    const result = await this.call(1, () => this.options.client.getEntity(id));
    if (result === null) return;
    this.writer.storeEntity(id, result);
  }

  private sealAndPublish(): void {
    const target = this.target;
    if (target === null) return;
    const { curated } = this.options;
    for (const week of this.writer.bundleWeeks()) {
      if (week !== target.week) this.writer.dropUnsettledNonQuestionRecords(week);
    }
    const state = readPlanningState(this.writer, curated, target.week);
    for (const week of state.bundles.keys()) {
      const requirements = weekRequirements(state, curated, week, target.week);
      if (requirements) this.writer.sealIfComplete(week, requirements);
    }
    this.publishManifest();
  }

  private publishManifest(): void {
    this.writer.updateManifest({
      categories: this.options.curated.categories.map((category) => category.key),
      newerRunWeek: this.target?.week ?? null,
    });
  }
}

/** Stops that mean the job needs attention even though the store stayed consistent. */
const FAILING_STOPS: readonly PrefetchStop[] = ['auth_failed', 'outage', 'runs_unavailable'];

/**
 * The CLI exit code for a run: non-zero when the key was refused, the API was down, a newer run
 * was refused as too small, or the target week stayed unsealed for a reason other than quota.
 */
export function prefetchExitCode(summary: PrefetchSummary): number {
  if (FAILING_STOPS.includes(summary.stop)) return 1;
  if (summary.refusedRuns.length > 0) return 1;
  const unsealedForFailure =
    summary.stop === 'done' &&
    summary.target !== null &&
    !summary.targetSealed &&
    !summary.budgetLimited;
  return unsealedForFailure ? 1 : 0;
}

/** Markdown report of a run: the stop reason, refused runs and what blocks each unsealed week. */
export function formatPrefetchReport(summary: PrefetchSummary): string[] {
  const lines = [
    `prefetch: ${summary.stop}; ${String(summary.calls)} calls, ${String(summary.unitsSpent)} units; ` +
      `target ${summary.target?.week ?? '-'}; sealed ${summary.sealedWeeks.join(', ') || '-'}`,
  ];
  for (const run of summary.refusedRuns) {
    lines.push(
      `refused run ${run.runId} for week ${run.week}: fewer than half the questions of the week before`,
    );
  }
  for (const { week, blocking } of summary.unsealedWeeks) {
    lines.push(`unsealed ${week}: ${String(blocking.length)} blocking`);
    for (const record of blocking) {
      lines.push(
        `- ${record.key}: ${record.outcome}${record.errorCode ? ` (${record.errorCode})` : ''}`,
      );
    }
  }
  return lines;
}

/** Runs one prefetch pass and reports where it stopped. */
export function runPrefetch(options: PrefetchOptions): Promise<PrefetchSummary> {
  return new PrefetchRun(options).run();
}
