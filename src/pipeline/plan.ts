/**
 * Request planning for one prefetch run. Pure: it reads a snapshot of the store and lists every
 * request still needed, with its quota cost, then trims to the budget. Latest-week reads come
 * first, then the one-off backfill, then entity details, so a short budget trims entity details
 * and backfill before it touches the latest week (design 3, prefetch pipeline).
 */
import {
  CATEGORY_KINDS,
  type CategoryKind,
  type CuratedConfig,
  type EntityId,
  type RawWeekBundle,
  type RunsResponse,
  type WeekStart,
} from '../contracts/index.ts';
import { isSettled } from './store-writer.ts';
import { addWeeks } from './weeks.ts';

export const REQUEST_PARAMS = {
  runsWeeks: 12,
  rankingsLimit: 100,
  matrixLimit: 50,
  citationsLimit: 50,
  citationsUrls: 10,
  historyWeeks: 26,
  historyTop: 50,
  graphDomains: 30,
} as const;
/** The API accepts at most 50 slugs per bulk read. */
export const BULK_MAX_SLUGS = 50;
export const ENTITY_REFRESH_DAYS = 28;
export const DEFAULT_BACKFILL_WEEKS = 7;
export const QUOTA_RESERVE_FRACTION = 0.1;
/** Cost estimate for a category whose question list is not stored yet (7.2 caps a leaf at 8). */
export const ASSUMED_QUESTIONS_PER_CATEGORY = 8;
/**
 * A newest run with fewer questions than this share of the previous week's run is not used: a
 * week that sealed on it would hold almost every question as WEEK_NOT_MEASURED, and a sealed
 * week cannot be undone.
 */
export const MIN_RUN_SHARE_OF_PREVIOUS = 0.5;
const DAY_MS = 24 * 60 * 60 * 1000;
const COMPLETED = 'completed';

export interface TargetRun {
  week: WeekStart;
  runId: string;
  completedAt: string | null;
}

/**
 * The best completed run per week: a week can list several completed runs, and the one with
 * the most questions is the full weekly run (design 0.1).
 */
export function completedRunsByWeek(runs: RunsResponse): Map<WeekStart, TargetRun> {
  return new Map([...bestRunsByWeek(runs)].map(([week, entry]) => [week, entry.run]));
}

function bestRunsByWeek(runs: RunsResponse): Map<WeekStart, { run: TargetRun; questions: number }> {
  const best = new Map<WeekStart, { run: TargetRun; questions: number }>();
  for (const run of runs.runs) {
    if (run.status !== COMPLETED) continue;
    const questions = run.questions_completed ?? run.questions_total ?? 0;
    const current = best.get(run.week_start);
    if (current && current.questions >= questions) continue;
    best.set(run.week_start, {
      run: { week: run.week_start, runId: run.id, completedAt: run.completed_at ?? null },
      questions,
    });
  }
  return best;
}

export interface TargetChoice {
  target: TargetRun | null;
  /** Newer runs passed over because they were far smaller than the week before them. */
  refused: TargetRun[];
}

/**
 * The newest week whose completed run has at least half the questions of the previous week's
 * run (`MIN_RUN_SHARE_OF_PREVIOUS`); newer, smaller runs are listed as refused.
 */
export function chooseTargetRun(runs: RunsResponse): TargetChoice {
  const best = bestRunsByWeek(runs);
  const weeks = [...best.keys()].sort().reverse();
  const refused: TargetRun[] = [];
  for (const [index, week] of weeks.entries()) {
    const current = best.get(week);
    if (!current) continue;
    const previousWeek = weeks[index + 1];
    const previous = previousWeek === undefined ? undefined : best.get(previousWeek);
    if (previous && current.questions < previous.questions * MIN_RUN_SHARE_OF_PREVIOUS) {
      refused.push(current.run);
      continue;
    }
    return { target: current.run, refused };
  }
  return { target: null, refused };
}

/** The target `chooseTargetRun` picks, or null. */
export function pickTargetRun(runs: RunsResponse): TargetRun | null {
  return chooseTargetRun(runs).target;
}

export interface PlannedQuestion {
  slug: string;
  firstMeasuredWeek: string | null;
}

/** What the planner knows about the store; `null` lists mean "not stored yet". */
export interface PlanningState {
  bundles: ReadonlyMap<WeekStart, RawWeekBundle>;
  /** Category key -> active questions, from the target week's stored questions body. */
  questions: ReadonlyMap<string, readonly PlannedQuestion[] | null>;
  /** Category key -> ranked entity ids, from the target week's stored rankings body. */
  rankings: ReadonlyMap<string, readonly { id: EntityId; rank: number }[] | null>;
  /** Entity id -> fetchedAt of its stored file. Absent ids have no file. */
  entityFetchedAt: ReadonlyMap<EntityId, string>;
  idAlias: Readonly<Record<EntityId, EntityId>>;
}

export type RequestSpec =
  | { type: 'models' }
  | { type: 'category'; categoryKey: string; kind: CategoryKind }
  | { type: 'bulk'; slugs: readonly string[] }
  | { type: 'week'; slug: string; week: WeekStart }
  | { type: 'entity'; id: EntityId }
  /** Stands in for requests whose inputs (question list, rankings) are not stored yet. */
  | { type: 'pending'; categoryKey: string; what: 'questions' | 'backfill' | 'entities' };

export type Priority = 'latest' | 'backfill' | 'entity';

export interface PlannedRequest {
  spec: RequestSpec;
  week: WeekStart | null;
  priority: Priority;
  cost: number;
  /** True for `pending` stand-ins: the cost is a guess and the request cannot run yet. */
  estimated: boolean;
  /** `skipped`: the request would write into a sealed week, which never changes. */
  status: 'scheduled' | 'trimmed' | 'skipped';
}

export interface Plan {
  target: TargetRun;
  updatedSince: string | null;
  requests: PlannedRequest[];
  scheduledCost: number;
  trimmedCost: number;
  skippedCost: number;
  /** Units the run may spend; null when unknown (no quota headers and no --max-units). */
  budget: number | null;
  blockedReason: 'kst_sunday' | null;
}

export interface PlanInput {
  target: TargetRun;
  /** `completed_at` of the week before the target; bulk reads skip questions unchanged since. */
  updatedSince: string | null;
  /** Weeks with a completed run, used to give backfilled weeks their run id. */
  runsByWeek: ReadonlyMap<WeekStart, TargetRun>;
  curated: CuratedConfig;
  state: PlanningState;
  budget: number | null;
  backfillWeeks: number;
  now: Date;
  isSunday: boolean;
  force: boolean;
}

function settledIn(bundle: RawWeekBundle | undefined, categoryKey: string, key: string): boolean {
  return isSettled(bundle?.categories[categoryKey]?.find((record) => record.key === key));
}

function latestWeekRequests(input: PlanInput): Omit<PlannedRequest, 'status'>[] {
  const { target, curated, state } = input;
  const bundle = state.bundles.get(target.week);
  const latest = (spec: RequestSpec, cost = 1, estimated = false) => ({
    spec,
    week: target.week,
    priority: 'latest' as const,
    cost,
    estimated,
  });
  const requests: Omit<PlannedRequest, 'status'>[] = [];
  if (!isSettled(bundle?.globals.find((record) => record.key === 'models'))) {
    requests.push(latest({ type: 'models' }));
  }
  for (const { key } of curated.categories) {
    for (const kind of CATEGORY_KINDS) {
      if (!settledIn(bundle, key, `categories/${key}/${kind}`)) {
        requests.push(latest({ type: 'category', categoryKey: key, kind }));
      }
    }
  }
  const freshSlugs: string[] = [];
  for (const { key } of curated.categories) {
    const questions = state.questions.get(key);
    if (!questions) {
      requests.push(
        latest(
          { type: 'pending', categoryKey: key, what: 'questions' },
          ASSUMED_QUESTIONS_PER_CATEGORY,
          true,
        ),
      );
      continue;
    }
    for (const { slug } of questions) {
      const record = bundle?.questions[slug];
      if (isSettled(record)) continue;
      // A slug that already has an unsettled record is a repeat read: a bulk read would only
      // list it as unchanged, so it goes straight to a single-week read.
      if (record) requests.push(latest({ type: 'week', slug, week: target.week }));
      else freshSlugs.push(slug);
    }
  }
  for (let start = 0; start < freshSlugs.length; start += BULK_MAX_SLUGS) {
    const slugs = freshSlugs.slice(start, start + BULK_MAX_SLUGS);
    requests.push(latest({ type: 'bulk', slugs }, slugs.length));
  }
  return requests;
}

function backfillRequests(input: PlanInput): Omit<PlannedRequest, 'status'>[] {
  const { target, curated, state, runsByWeek } = input;
  const requests: Omit<PlannedRequest, 'status'>[] = [];
  for (let offset = 1; offset <= input.backfillWeeks; offset += 1) {
    const week = addWeeks(target.week, -offset);
    const bundle = state.bundles.get(week);
    if (!runsByWeek.has(week)) continue;
    for (const { key } of curated.categories) {
      const questions = state.questions.get(key);
      if (!questions) {
        requests.push({
          spec: { type: 'pending', categoryKey: key, what: 'backfill' },
          week,
          priority: 'backfill',
          cost: ASSUMED_QUESTIONS_PER_CATEGORY,
          estimated: true,
        });
        continue;
      }
      for (const question of questionsMeasuredBy(questions, week)) {
        if (isSettled(bundle?.questions[question.slug])) continue;
        requests.push({
          spec: { type: 'week', slug: question.slug, week },
          week,
          priority: 'backfill',
          cost: 1,
          estimated: false,
        });
      }
    }
  }
  return requests;
}

/** Questions first measured on or before `week`; a read before that would be WEEK_NOT_MEASURED. */
export function questionsMeasuredBy(
  questions: readonly PlannedQuestion[],
  week: WeekStart,
): PlannedQuestion[] {
  return questions.filter(
    (question) => question.firstMeasuredWeek === null || question.firstMeasuredWeek <= week,
  );
}

/** The top `coveredTopN` ranked ids per category, deduplicated across categories. */
export function coveredEntityIds(
  curated: CuratedConfig,
  rankings: PlanningState['rankings'],
): { ids: EntityId[]; unknownCategories: string[] } {
  const ids = new Set<EntityId>();
  const unknownCategories: string[] = [];
  for (const { key, coveredTopN } of curated.categories) {
    const ranked = rankings.get(key);
    if (!ranked) {
      unknownCategories.push(key);
      continue;
    }
    [...ranked]
      .sort((a, b) => a.rank - b.rank)
      .slice(0, coveredTopN)
      .forEach(({ id }) => ids.add(id));
  }
  return { ids: [...ids], unknownCategories };
}

function entityRequests(input: PlanInput): Omit<PlannedRequest, 'status'>[] {
  const { curated, state, now } = input;
  const { ids, unknownCategories } = coveredEntityIds(curated, state.rankings);
  const refreshBefore = now.getTime() - ENTITY_REFRESH_DAYS * DAY_MS;
  const due = ids.filter((id) => {
    if (Object.hasOwn(state.idAlias, id)) return false;
    const fetchedAt = state.entityFetchedAt.get(id);
    return fetchedAt === undefined || Date.parse(fetchedAt) < refreshBefore;
  });
  return [
    ...due.map((id) => ({
      spec: { type: 'entity' as const, id },
      week: null,
      priority: 'entity' as const,
      cost: 1,
      estimated: false,
    })),
    ...unknownCategories.map((categoryKey) => ({
      spec: { type: 'pending' as const, categoryKey, what: 'entities' as const },
      week: null,
      priority: 'entity' as const,
      cost: curated.categories.find((category) => category.key === categoryKey)?.coveredTopN ?? 0,
      estimated: true,
    })),
  ];
}

/** Splits a bulk read so its first part costs at most `units`; other requests stay whole. */
function splitToFit(
  request: Omit<PlannedRequest, 'status'>,
  units: number,
): [Omit<PlannedRequest, 'status'>, Omit<PlannedRequest, 'status'>] | null {
  if (request.spec.type !== 'bulk' || units < 1 || units >= request.cost) return null;
  const { slugs } = request.spec;
  return [
    { ...request, spec: { type: 'bulk', slugs: slugs.slice(0, units) }, cost: units },
    { ...request, spec: { type: 'bulk', slugs: slugs.slice(units) }, cost: slugs.length - units },
  ];
}

/**
 * Lists every request the store still needs for the target week, its backfill and entity
 * details, and marks the ones that fit the budget as scheduled. The cut is strict: once one
 * request does not fit, it and everything after it are trimmed, so a lower priority never runs
 * while a higher one waits. A bulk read that does not fit is first split to use what is left.
 * Requests into a sealed week are listed as skipped and cost nothing.
 */
export function buildPlan(input: PlanInput): Plan {
  const wanted = [
    ...latestWeekRequests(input),
    ...backfillRequests(input),
    ...entityRequests(input),
  ];
  const blockedReason = input.isSunday && !input.force ? 'kst_sunday' : null;
  let spent = 0;
  let cut = blockedReason !== null;
  const requests = wanted.flatMap((request): PlannedRequest[] => {
    if (request.week !== null && input.state.bundles.get(request.week)?.sealed) {
      return [{ ...request, status: 'skipped' }];
    }
    if (!cut && (input.budget === null || spent + request.cost <= input.budget)) {
      spent += request.cost;
      return [{ ...request, status: 'scheduled' }];
    }
    const split = cut || input.budget === null ? null : splitToFit(request, input.budget - spent);
    cut = true;
    if (split) {
      spent += split[0].cost;
      return [
        { ...split[0], status: 'scheduled' },
        { ...split[1], status: 'trimmed' },
      ];
    }
    return [{ ...request, status: 'trimmed' }];
  });
  const costOf = (status: PlannedRequest['status']) =>
    requests
      .filter((request) => request.status === status)
      .reduce((sum, request) => sum + request.cost, 0);
  return {
    target: input.target,
    updatedSince: input.updatedSince,
    requests,
    scheduledCost: costOf('scheduled'),
    trimmedCost: costOf('trimmed'),
    skippedCost: costOf('skipped'),
    budget: input.budget,
    blockedReason,
  };
}

/**
 * Units the run may spend: the known remaining quota (daily and monthly, whichever is lower)
 * minus the reserve, capped by `--max-units` minus what the run already spent.
 */
export function budgetOf(options: {
  remaining: number | null;
  reserve: number;
  maxUnits: number | null;
  spent: number;
}): number | null {
  const limits: number[] = [];
  if (options.remaining !== null) limits.push(options.remaining - options.reserve);
  if (options.maxUnits !== null) limits.push(options.maxUnits - options.spent);
  return limits.length === 0 ? null : Math.max(0, Math.min(...limits));
}

export function reserveOf(quota: { remaining: number | null; monthRemaining: number | null }) {
  const known = [quota.remaining, quota.monthRemaining].filter(
    (value): value is number => value !== null,
  );
  if (known.length === 0) return { remaining: null, reserve: 0 };
  const remaining = Math.min(...known);
  return { remaining, reserve: Math.ceil(remaining * QUOTA_RESERVE_FRACTION) };
}

function describe(spec: RequestSpec): string {
  switch (spec.type) {
    case 'models':
      return 'GET /models';
    case 'category':
      return `GET /categories/${spec.categoryKey}/${spec.kind}`;
    case 'bulk':
      return `GET /questions/results (${String(spec.slugs.length)} slugs)`;
    case 'week':
      return `GET /questions/${spec.slug}/results?week=${spec.week}`;
    case 'entity':
      return `GET /entities/${spec.id}`;
    case 'pending':
      return `(${spec.what} for ${spec.categoryKey}, known after its reads are stored)`;
  }
}

/** Human-readable plan for `--dry-run`. */
export function formatPlan(plan: Plan): string {
  const lines = [
    `target week ${plan.target.week}, run ${plan.target.runId}`,
    `budget ${plan.budget === null ? 'unknown' : String(plan.budget)} units; scheduled ${String(plan.scheduledCost)}, trimmed ${String(plan.trimmedCost)}, skipped (sealed week) ${String(plan.skippedCost)}`,
  ];
  if (plan.blockedReason === 'kst_sunday') lines.push('KST Sunday: nothing is scheduled');
  if (plan.updatedSince !== null) lines.push(`bulk reads use updated_since=${plan.updatedSince}`);
  for (const request of plan.requests) {
    const cost = `${request.estimated ? '~' : ''}${String(request.cost)}`;
    const week = request.week ?? '-';
    lines.push(
      `${request.status.padEnd(9)} ${request.priority.padEnd(8)} ${week.padEnd(10)} ${cost.padStart(4)}  ${describe(request.spec)}`,
    );
  }
  return lines.join('\n');
}
