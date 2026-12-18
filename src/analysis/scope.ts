/**
 * Question scope for one brand (design 2.3 as reduced by 0.1): a question is in scope when the
 * brand was named on a current surface in any kept week. `topic` is null on every question, so
 * the topic clause never adds anything and is not implemented.
 */
import type { EntityId, WeekStart } from '@contracts/types.ts';
import type { QuestionWeeks } from './missing.ts';

/**
 * Whether the brand was named in the question in any of `keptWeeks`. Week answers hold current
 * surfaces only, so a mention on a retired surface never puts a question in scope.
 */
export function isInScope(
  question: QuestionWeeks,
  brandId: EntityId,
  keptWeeks: readonly WeekStart[],
): boolean {
  return keptWeeks.some((week) => {
    const answers = question.weeks.get(week);
    if (!answers) return false;
    return [...answers.values()].some(
      (answer) => answer.state === 'answered' && answer.entityIds.has(brandId),
    );
  });
}

/** Splits a category's questions into in-scope ones (input order kept) and the out-of-scope count. */
export function partitionScope(
  questions: readonly QuestionWeeks[],
  brandId: EntityId,
  keptWeeks: readonly WeekStart[],
): { inScope: QuestionWeeks[]; outOfScopeCount: number } {
  const inScope = questions.filter((question) => isInScope(question, brandId, keptWeeks));
  return { inScope, outOfScopeCount: questions.length - inScope.length };
}
