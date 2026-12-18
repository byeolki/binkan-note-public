/**
 * One prefetch run: read /runs, plan, execute the scheduled requests through the client port,
 * write every response to the raw store, seal weeks that are complete and refresh the manifest.
 * Safe to re-run at any point: stored requests are never fetched again.
 */
import {
  BULK_RESULTS_KEY,
  BulkResultsResponseSchema,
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
import {
  REQUEST_PARAMS,
  budgetOf,
  buildPlan,
  completedRunsByWeek,
  pickTargetRun,
  questionsMeasuredBy,
  reserveOf,
  type Plan,
  type PlannedQuestion,
  type PlanningState,
  type RequestSpec,
  type TargetRun,
} from './plan.ts';
import type { Clock, GenRankClientPort, Sleep } from './ports.ts';
import {
  RawStoreWriter,
  UNKNOWN_METHODOLOGY,
  storeFiles,
  type WeekRequirements,
} from './store-writer.ts';
import { addWeeks, isKstSunday } from './weeks.ts';

/** errorCodes after which the client makes no further requests this run. */
const STOP_CODES: readonly (string | null)[] = ['QUOTA_EXCEEDED', 'BUDGET_RESERVE'];
/** Refused by the client before any request was sent, so nothing reaches the ledger. */
const CLIENT_SIDE_CODES: readonly (string | null)[] = ['BUDGET_RESERVE'];
/** A single-week read answered for another week; retried on the next run. */
const WEEK_MISMATCH = 'WEEK_MISMATCH';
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
  /** Also run the backfill and entity reads when the latest week is already sealed. */
  backfill: boolean;
  /** Run on a KST Sunday anyway. */
  force: boolean;
}

export type PrefetchStop =
  | 'kst_sunday'
  | 'runs_unavailable'
  | 'runs_stale'
  | 'no_completed_run'
  | 'no_unseen_run'
  | 'quota_stopped'
  | 'done';

export interface PrefetchSummary {
  stop: PrefetchStop;
  calls: number;
  unitsSpent: number;
  target: TargetRun | null;
  sealedWeeks: WeekStart[];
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

class QuotaStop extends Error {
  constructor() {
    super('the client stopped on quota');
    this.name = 'QuotaStop';
  }
}

class PrefetchRun {
  private calls = 0;
  private unitsSpent = 0;
  private readonly attempted = new Set<string>();
  private readonly writer: RawStoreWriter;
  private target: TargetRun | null = null;
  private updatedSince: string | null = null;
  private runsByWeek = new Map<WeekStart, TargetRun>();
  private reserve = 0;
  private lastPlan: Plan | null = null;

  constructor(private readonly options: PrefetchOptions) {
    this.writer = new RawStoreWriter(options.dataDir, options.now);
  }

  private summary(stop: PrefetchStop): PrefetchSummary {
    return {
      stop,
      calls: this.calls,
      unitsSpent: this.unitsSpent,
      target: this.target,
      sealedWeeks: this.writer.sealedWeeks().map((bundle) => bundle.week),
      lastPlan: this.lastPlan,
    };
  }

  /** Counts and logs one client answer; throws QuotaStop when the client refused or stopped. */
  private async call<T>(cost: number, request: () => Promise<ApiResult<T>>) {
    const result = await request();
    const code = result.meta.errorCode;
    if (!CLIENT_SIDE_CODES.includes(code)) {
      this.calls += 1;
      this.unitsSpent += cost;
      this.writer.appendLedger(result.meta);
    }
    if (STOP_CODES.includes(code) || this.options.client.isStopped()) throw new QuotaStop();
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

  private async readRuns(): Promise<ApiResult<RunsResponse>> {
    const { client, sleep } = this.options;
    const weeks = REQUEST_PARAMS.runsWeeks;
    let result = await this.call(1, () => client.getRuns({ weeks }));
    // A stale /runs may still show a finished week as running (API reference, stale answers).
    if (result.meta.staleAt !== null) {
      await sleep(STALE_RUNS_RETRY_MS);
      result = await this.call(1, () => client.getRuns({ weeks }));
    }
    return result;
  }

  async run(): Promise<PrefetchSummary> {
    const { options } = this;
    if (isKstSunday(options.now()) && !options.force) return this.summary('kst_sunday');
    try {
      return await this.runFromRuns();
    } catch (error) {
      if (error instanceof QuotaStop) {
        this.sealAndPublish();
        return this.summary('quota_stopped');
      }
      throw error;
    }
  }

  private async runFromRuns(): Promise<PrefetchSummary> {
    const runsResult = await this.readRuns();
    if (runsResult.data === null) return this.summary('runs_unavailable');
    if (runsResult.meta.staleAt !== null) return this.summary('runs_stale');
    const runs = RunsResponseSchema.parse(runsResult.data);
    const target = pickTargetRun(runs);
    if (target === null) return this.summary('no_completed_run');
    this.target = target;
    this.runsByWeek = completedRunsByWeek(runs);
    const previous = this.runsByWeek.get(addWeeks(target.week, -1));
    this.updatedSince = previous?.completedAt ?? null;
    this.reserve = reserveOf(this.options.client.quota()).reserve;

    if (this.writer.bundle(target.week)?.sealed && !this.options.backfill) {
      return this.summary('no_unseen_run');
    }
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
        await this.execute(request.spec, target.week);
      }
      this.sealAndPublish();
    }
    this.sealAndPublish();
    return this.summary('done');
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
    const result = await this.call(1, this.categoryRequest(categoryKey, kind));
    this.writer.storeResponse(
      week,
      { section: 'categories', categoryKey },
      categoryRequestKey(categoryKey, kind),
      storeFiles.category(week, categoryKey, kind),
      result,
    );
    if (kind === 'rankings' && result.data !== null && result.meta.staleAt === null) {
      const rankings = CategoryRankingsResponseSchema.parse(result.data);
      this.writer.noteMethodology(week, rankings.methodology_version);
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
    let result: ApiResult<unknown>;
    if (stored?.meta && stored.data !== null && stored.meta.staleAt === null) {
      result = { data: stored.data, meta: stored.meta };
    } else {
      const options = this.updatedSince === null ? {} : { updatedSince: this.updatedSince };
      result = await this.call(slugs.length, () =>
        this.options.client.getQuestionResultsBulk(slugs, options),
      );
    }
    if (result.data === null) {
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
    const body = BulkResultsResponseSchema.parse(result.data);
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
      if (budget !== null && budget < 1) return;
      this.attempted.add(JSON.stringify({ type: 'week', slug, week }));
      await this.readWeek(slug, week);
    }
  }

  private async readWeek(slug: string, week: WeekStart): Promise<void> {
    const target = this.target;
    const run = this.runsByWeek.get(week) ?? (target?.week === week ? target : undefined);
    if (!run) return;
    let result = await this.call(1, () => this.options.client.getQuestionResultsWeek(slug, week));
    const body = result.data === null ? null : QuestionResultsResponseSchema.parse(result.data);
    if (body !== null && body.week_start !== week) {
      result = { data: null, meta: { ...result.meta, errorCode: WEEK_MISMATCH } };
    }
    this.writer.ensureBundle(week, run.runId, UNKNOWN_METHODOLOGY);
    this.writer.storeResponse(
      week,
      { section: 'questions', slug },
      weekQuestionKey(slug, week),
      storeFiles.weekQuestion(week, slug),
      result,
    );
    if (body !== null && result.data !== null && result.meta.staleAt === null) {
      this.writer.noteMethodology(week, body.methodology_version);
    }
  }

  private async readEntity(id: EntityId): Promise<void> {
    const result = await this.call(1, () => this.options.client.getEntity(id));
    this.writer.storeEntity(id, result);
  }

  private sealAndPublish(): void {
    const target = this.target;
    if (target === null) return;
    const { curated } = this.options;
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

/** Runs one prefetch pass and reports where it stopped. */
export function runPrefetch(options: PrefetchOptions): Promise<PrefetchSummary> {
  return new PrefetchRun(options).run();
}
