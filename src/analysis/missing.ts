/**
 * Missing-data rules (design 2.2 with the 0.1 overrides), applied before any statistic.
 *
 * Counts come from stored responses only: n is the number of answered weeks, never `trials`,
 * and `cells_4w` is not read, so a brand absent from it has k = 0 and retired-surface cells
 * never enter a count.
 */
import type { QuestionResult } from '@contracts/api-schemas.ts';
import type {
  CellState,
  Count,
  EntityId,
  QuestionState,
  RawRequestRecord,
  SurfaceId,
  WeekStart,
} from '@contracts/types.ts';
import { resolveSurface, type SurfaceAliasMap } from './continuity.ts';

type QuestionResponse = QuestionResult['responses'][number];

/** One current surface's answer to one question in one week. */
export type SurfaceAnswer =
  | { state: 'answered'; entityIds: ReadonlySet<EntityId>; response: QuestionResponse }
  | { state: 'no_answer' };

/** Answers of one measured week, keyed by current surface; an absent surface was not measured. */
export type WeekAnswers = ReadonlyMap<SurfaceId, SurfaceAnswer>;

/** One question's answers per week; a week that is absent or null was not measured. */
export interface QuestionWeeks {
  slug: string;
  weeks: ReadonlyMap<WeekStart, WeekAnswers | null>;
}

const ANSWERED_STATUS = 'ok';

/**
 * Whether a question record's body may be counted. `stale` bodies never count (they are refetched),
 * and `missing` / `failed` records have no body; such a week is `not_measured`.
 */
export function isCountableRecord(record: RawRequestRecord): boolean {
  return record.outcome === 'ok' || record.outcome === 'not_modified';
}

/**
 * Follows `idAlias` to the final keeper, so a redirect followed by a merge (A -> B -> C) lands on
 * C. The one resolver for entity ids: answers, rankings, history, graph links and names all go
 * through it. @throws Error when the aliases form a cycle.
 */
export function resolveEntity(
  idAlias: Readonly<Record<EntityId, EntityId>>,
  id: EntityId,
): EntityId {
  const seen = new Set<EntityId>([id]);
  let current = id;
  for (let next = idAlias[current]; next !== undefined; next = idAlias[current]) {
    if (seen.has(next))
      throw new Error(`idAlias has a cycle through ${[...seen, next].join(' -> ')}`);
    seen.add(next);
    current = next;
  }
  return current;
}

function toSurfaceAnswer(
  response: QuestionResponse,
  idAlias: Readonly<Record<EntityId, EntityId>>,
): SurfaceAnswer {
  if (response.status !== ANSWERED_STATUS) return { state: 'no_answer' };
  const entityIds = new Set((response.entities ?? []).map((e) => resolveEntity(idAlias, e.id)));
  return { state: 'answered', entityIds, response };
}

/**
 * Maps one week's question result onto the current surfaces.
 *
 * Old model ids go through the surface-alias map, retired surfaces are dropped, merged entity ids
 * go through `idAlias` (old id -> keeper), and `empty` / `failed` responses become `no_answer`.
 * When two responses land on one surface, an answered one wins.
 */
export function weekAnswersFrom(
  result: QuestionResult,
  surfaces: SurfaceAliasMap,
  idAlias: Readonly<Record<EntityId, EntityId>>,
): WeekAnswers {
  const answers = new Map<SurfaceId, SurfaceAnswer>();
  for (const response of result.responses) {
    const surfaceId = resolveSurface(surfaces, response.model_id);
    if (surfaceId === null) continue;
    const answer = toSurfaceAnswer(response, idAlias);
    if (answers.get(surfaceId)?.state !== 'answered') answers.set(surfaceId, answer);
  }
  return answers;
}

/** Grid cell state of one brand on one surface in one week. */
export function cellState(
  week: WeekAnswers | null | undefined,
  surfaceId: SurfaceId,
  brandId: EntityId,
): CellState {
  const answer = week?.get(surfaceId);
  if (answer === undefined) return 'not_measured';
  if (answer.state === 'no_answer') return 'no_answer';
  return answer.entityIds.has(brandId) ? 'mentioned' : 'not_mentioned';
}

/**
 * k and n of one brand on one surface over `weeks`: n counts answered weeks only, so `no_answer`
 * and `not_measured` weeks drop out, and a brand never named has k = 0.
 */
export function surfaceCount(
  question: QuestionWeeks,
  surfaceId: SurfaceId,
  brandId: EntityId,
  weeks: readonly WeekStart[],
): Count {
  let k = 0;
  let n = 0;
  for (const week of weeks) {
    const state = cellState(question.weeks.get(week), surfaceId, brandId);
    if (state === 'mentioned' || state === 'not_mentioned') n += 1;
    if (state === 'mentioned') k += 1;
  }
  return { k, n };
}

/** Sum of counts over the given surfaces; a surface with n = 0 adds nothing to the pool. */
export function pooledCount(
  question: QuestionWeeks,
  surfaceIds: readonly SurfaceId[],
  brandId: EntityId,
  weeks: readonly WeekStart[],
): Count {
  return surfaceIds.reduce<Count>(
    (total, surfaceId) => {
      const count = surfaceCount(question, surfaceId, brandId, weeks);
      return { k: total.k + count.k, n: total.n + count.n };
    },
    { k: 0, n: 0 },
  );
}

/** What the analysis needs from `/categories/{key}/questions` to place a question. */
export interface QuestionStatusInput {
  status: string | null | undefined;
  /** First week the question has a result; null when it was never measured. */
  firstMeasuredWeek: WeekStart | null;
}

/**
 * Question state for the grid. A retired question stays `retired`. A question first measured after
 * the window's first week (a replacement of a retired question, or a 7.2 reader question) is a
 * `new_question`; once the window has moved past its first week it is `active`. Old and new are
 * never pooled: every count is keyed by slug, and a retired question's `replaced_by` is never
 * followed.
 *
 * @param windowStart the first week of the current window, not the first stored week.
 */
export function questionState(
  question: QuestionStatusInput,
  windowStart: WeekStart,
): QuestionState {
  if (question.status === 'retired') return 'retired';
  const isMeasuredLate =
    question.firstMeasuredWeek === null || question.firstMeasuredWeek > windowStart;
  return isMeasuredLate ? 'new_question' : 'active';
}
