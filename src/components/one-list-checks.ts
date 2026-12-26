/*
 * Cases of the one-list rule checked by hand: the shown page fetched once and read, every listed
 * name looked for in its main text (not a menu, sidebar or comment). The matcher reads the whole
 * page, so a name in a side menu can make a case it should not; only a case recorded here with
 * every name in the main text may stand on the landing or in the README. A case recorded with a
 * name outside the main text is left off the /one-list/ route as well.
 */
import { z } from 'zod';
import { WeekStartSchema } from '@contracts/schema-primitives.ts';
import records from './data/one-list-checks.json' with { type: 'json' };

const NameCheckSchema = z.strictObject({
  name: z.string().min(1),
  /** Where in the main text the name was found, in a few words; never the page's own text. */
  foundIn: z.string().min(1),
});

const OneListCheckSchema = z.strictObject({
  week: WeekStartSchema,
  questionSlug: z.string().min(1),
  surfaceId: z.string().min(1),
  url: z.string().min(1),
  /**
   * `main_text`: every name is in the main text. `outside_main_text`: at least one name is only in
   * a menu, sidebar, comment or nowhere. `not_opened`: the page could not be fetched or read.
   */
  result: z.enum(['main_text', 'outside_main_text', 'not_opened']),
  names: z.array(NameCheckSchema),
  checkedOn: z.iso.date(),
});

const OneListChecksSchema = z.strictObject({ checks: z.array(OneListCheckSchema) });

export type OneListCheck = z.infer<typeof OneListCheckSchema>;

export const ONE_LIST_CHECKS: readonly OneListCheck[] = OneListChecksSchema.parse(records).checks;

/**
 * What identifies one case: the edition, the question, the answering surface, the shown page and
 * the names looked for, so a list that gains a name after a new derive is no longer the one checked.
 */
export interface OneListCaseKey {
  week: string;
  questionSlug: string;
  surfaceId: string;
  url: string;
  names: readonly string[];
}

function hasSameNames(check: OneListCheck, names: readonly string[]): boolean {
  const checked = new Set(check.names.map((entry) => entry.name));
  const wanted = new Set(names);
  return checked.size === wanted.size && [...wanted].every((name) => checked.has(name));
}

function checkOf(checks: readonly OneListCheck[], key: OneListCaseKey): OneListCheck | undefined {
  return checks.find(
    (check) =>
      check.week === key.week &&
      check.questionSlug === key.questionSlug &&
      check.surfaceId === key.surfaceId &&
      check.url === key.url &&
      hasSameNames(check, key.names),
  );
}

/** Whether a hand check found every name of this case in its page's main text. */
export function isCheckedInMainText(checks: readonly OneListCheck[], key: OneListCaseKey): boolean {
  return checkOf(checks, key)?.result === 'main_text';
}

/** Whether a hand check found a name of this case outside its page's main text. */
export function isCheckedOutsideMainText(
  checks: readonly OneListCheck[],
  key: OneListCaseKey,
): boolean {
  return checkOf(checks, key)?.result === 'outside_main_text';
}

/**
 * Fails the build when the record holds no check for the edition's week. Called when a landing chip
 * could show a case: the chips would silently fall back to the agreement sentence, so a refresh
 * build of an unchecked edition stops here and the live build stays up until its cases are checked.
 *
 * @throws Error naming the week without a record entry.
 */
export function assertWeekChecked(checks: readonly OneListCheck[], week: string): void {
  if (checks.some((check) => check.week === week)) return;
  throw new Error(`one-list hand-check record has no entry for week ${week}`);
}
