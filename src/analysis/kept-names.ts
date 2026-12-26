/**
 * Whether the names last edition's answers gave for a question are found again in this edition's
 * answers. Only services that answered the question in both weeks count, so a service that skipped
 * a week never turns its names into "gone". A previous name is a keeper id in such a service's
 * GenRank list for the previous week; it is held now when any answer this week holds it by the
 * loose test (`holds`): its list or same-name ids, or the brand's own terms in the text. Every
 * answer of this week is searched, so a name only a service new this week gives still counts as
 * found. A name with no searchable term is left out, since the text could
 * never show it. Nothing here says why a name left.
 */
import type { Count, EntityId, WeekStart } from '@contracts/types.ts';
import { holds, type OwnNames } from './brand-starts.ts';
import type { QuestionWeeks, SurfaceAnswer, WeekAnswers } from './missing.ts';

type Answered = Extract<SurfaceAnswer, { state: 'answered' }>;

export interface KeptNamesResult {
  /** The previous kept week the names were read from. */
  previousWeek: WeekStart;
  /** n = previous names, k = those held in this week's answers. */
  kept: Count;
  /**
   * Ids listed in any earlier kept week, in no list of this week under their own or a same-name
   * id, and held in one of this week's answers, so a watched brand can read "only in the text"
   * rather than "gone".
   */
  namesInTextOnly: EntityId[];
}

function answeredOf(week: WeekAnswers | null | undefined): Map<string, Answered> {
  const answered = new Map<string, Answered>();
  for (const [surfaceId, answer] of week ?? []) {
    if (answer.state === 'answered') answered.set(surfaceId, answer);
  }
  return answered;
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function isSearchable(own: OwnNames): boolean {
  return own.terms.terms.length > 0;
}

function keptCount(
  previous: ReadonlyMap<string, Answered>,
  current: ReadonlyMap<string, Answered>,
  ownNamesOf: (entityId: EntityId) => OwnNames,
): Count {
  const both = [...previous.keys()].filter((surfaceId) => current.has(surfaceId));
  const names = new Set<EntityId>(
    both
      .flatMap((surfaceId) => [...(previous.get(surfaceId)?.entityIds ?? [])])
      .filter((id) => isSearchable(ownNamesOf(id))),
  );
  const answers = [...current.values()];
  const held = [...names].filter((id) => answers.some((answer) => holds(answer, ownNamesOf(id))));
  return { n: names.size, k: held.length };
}

function textOnly(
  question: QuestionWeeks,
  earlierWeeks: readonly WeekStart[],
  current: ReadonlyMap<string, Answered>,
  ownNamesOf: (entityId: EntityId) => OwnNames,
): EntityId[] {
  const answers = [...current.values()];
  const listedNow = new Set(answers.flatMap((answer) => [...answer.entityIds]));
  const listedBefore = new Set<EntityId>();
  for (const week of earlierWeeks) {
    for (const answer of answeredOf(question.weeks.get(week)).values()) {
      for (const id of answer.entityIds) listedBefore.add(id);
    }
  }
  return [...listedBefore]
    .filter((id) => {
      const own = ownNamesOf(id);
      return (
        isSearchable(own) &&
        ![...own.listIds].some((listId) => listedNow.has(listId)) &&
        answers.some((answer) => holds(answer, own))
      );
    })
    .sort(compareText);
}

/**
 * For each listed id, the other ids a stored watch may hold for the same brand: ids GenRank merged
 * into it and same-name ids, minus any id listed itself. Only ids that have any are keys.
 *
 * @param mergedInto the ids merged into a keeper, by keeper.
 */
export function otherListIds(
  listed: readonly EntityId[],
  ownNamesOf: (entityId: EntityId) => OwnNames,
  mergedInto: (keeper: EntityId) => readonly EntityId[],
): Record<EntityId, EntityId[]> {
  const listedIds = new Set(listed);
  const entries = listed.flatMap((id): [EntityId, EntityId[]][] => {
    const others = [...new Set([...mergedInto(id), ...ownNamesOf(id).listIds])]
      .filter((other) => !listedIds.has(other))
      .sort(compareText);
    return others.length === 0 ? [] : [[id, others]];
  });
  return Object.fromEntries(entries);
}

/**
 * The question's kept names from the week before the edition to the edition week, or null when the
 * kept weeks hold no week before the edition.
 *
 * @param weeks the kept weeks up to the edition, oldest first; the last one is the edition week.
 */
export function keptNames(
  question: QuestionWeeks,
  weeks: readonly WeekStart[],
  ownNamesOf: (entityId: EntityId) => OwnNames,
): KeptNamesResult | null {
  const edition = weeks.at(-1);
  const previousWeek = weeks.at(-2);
  if (edition === undefined || previousWeek === undefined) return null;
  const current = answeredOf(question.weeks.get(edition));
  return {
    previousWeek,
    kept: keptCount(answeredOf(question.weeks.get(previousWeek)), current, ownNamesOf),
    namesInTextOnly: textOnly(question, weeks.slice(0, -1), current, ownNamesOf),
  };
}
