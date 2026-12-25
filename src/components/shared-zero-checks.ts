/*
 * Questions whose zero shared pages were checked by hand: every cited URL of the question side by
 * side, matched on a loose URL key, on titles and on the page audit's content hash, with no twin
 * found. The derive's identity rule can miss twins (an unread permalink of a fetched post, an `m.`
 * host), so a zero is printed as a zero only for a question listed here, for the same edition and
 * the same number of cited pages; any other zero reads "찾지 못했어요".
 */
import { z } from 'zod';
import { WeekStartSchema } from '@contracts/schema-primitives.ts';
import records from './data/shared-zero-checks.json' with { type: 'json' };

const ZeroCheckSchema = z.strictObject({
  week: WeekStartSchema,
  questionSlug: z.string().min(1),
  /** Cited pages at the time of the check; a later count with other pages is not covered. */
  pages: z.number().int().nonnegative(),
});

const ZeroChecksSchema = z.strictObject({ checks: z.array(ZeroCheckSchema) });

export type ZeroCheck = z.infer<typeof ZeroCheckSchema>;

export const ZERO_CHECKS: readonly ZeroCheck[] = ZeroChecksSchema.parse(records).checks;

/** Whether a hand check covers a zero of this question in this edition with this page count. */
export function hasZeroCheck(
  checks: readonly ZeroCheck[],
  question: { week: string; questionSlug: string; pages: number },
): boolean {
  return checks.some(
    (check) =>
      check.week === question.week &&
      check.questionSlug === question.questionSlug &&
      check.pages === question.pages,
  );
}

/** The checks of one edition, for the method page. */
export function zeroChecksOf(checks: readonly ZeroCheck[], week: string): ZeroCheck[] {
  return checks.filter((check) => check.week === week);
}
