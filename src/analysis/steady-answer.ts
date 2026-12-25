/**
 * Steady answers: a question's surface that listed the same brand first in every kept week while
 * citing pages each week, and how many of those pages it cited in more than one week. Pages are
 * documents by the page identity the citation indexes use, so twin URLs of one page count once;
 * variant URLs the identity rule does not join still count apart, which can only lower the
 * many-week counts, so those are lower bounds and the address total is only an address count.
 */
import { STEADY_ANSWER_WEEKS, STEADY_FOUR_WEEKS, STEADY_TWO_WEEKS } from '@contracts/types.ts';
import type { EntityId, SteadyTotals, SurfaceId, WeekStart } from '@contracts/types.ts';
import { firstBrandOf } from './agreement.ts';
import { answersOver, citationIndex, type CitationIndex } from './cited-weeks.ts';
import type { QuestionWeeks, SurfaceAnswer } from './missing.ts';

type AnsweredResponse = Extract<SurfaceAnswer, { state: 'answered' }>['response'];

export interface SteadyInputs {
  /** The kept weeks up to the edition, oldest first. */
  weeks: readonly WeekStart[];
  /** The document key of a cited URL (`PageIdentity.keyOf`). */
  keyOf: (url: string) => string;
  keeperOf: (id: EntityId) => EntityId;
}

/** One week of one surface's answer to a question. */
export type SurfaceWeek =
  | { week: WeekStart; state: 'not_measured' | 'no_answer' }
  | {
      week: WeekStart;
      state: 'answered';
      modelId: SurfaceId;
      firstBrand: EntityId | null;
      /** Cited URLs, each once, in citation order. */
      citedUrls: string[];
    };

/** The page of a steady case cited in the most weeks. */
export interface SteadyLongestPage {
  key: string;
  /** The URL the surface cited for the page in the last week it cited it. */
  citedUrl: string;
  /** That citation's title, or null when it gives none. */
  citationTitle: string | null;
  weeks: WeekStart[];
}

/** A steady answer before the edition's names, classes and notes are attached. */
export interface SteadyCase {
  surfaceId: SurfaceId;
  brandId: EntityId;
  weeks: WeekStart[];
  citations: number;
  addresses: number;
  inTwoWeeks: number;
  inFourWeeks: number;
  longestPage: SteadyLongestPage;
  modelChangeWeek: WeekStart | null;
}

/** Distinct (surface, page) citations over the weeks, and those cited in four or more weeks. */
export interface CitedRows {
  rows: number;
  rowsInFourWeeks: number;
}

function citedUrlsOf(response: AnsweredResponse): string[] {
  const urls = (response.citations ?? []).flatMap((citation) =>
    citation.url === null || citation.url === undefined ? [] : [citation.url],
  );
  return [...new Set(urls)];
}

/**
 * Per week of `weeks` (oldest first), what one surface's answer was: not measured, not answered,
 * or answered under a model id with its first brand and cited URLs.
 */
export function surfaceWeeks(
  question: QuestionWeeks,
  surfaceId: SurfaceId,
  inputs: Pick<SteadyInputs, 'weeks' | 'keeperOf'>,
): SurfaceWeek[] {
  return [...inputs.weeks].sort().map((week): SurfaceWeek => {
    const answer = question.weeks.get(week)?.get(surfaceId);
    if (answer === undefined) return { week, state: 'not_measured' };
    if (answer.state === 'no_answer') return { week, state: 'no_answer' };
    return {
      week,
      state: 'answered',
      modelId: answer.response.model_id,
      firstBrand: firstBrandOf(answer.response.entities ?? [], inputs.keeperOf),
      citedUrls: citedUrlsOf(answer.response),
    };
  });
}

type AnsweredWeek = Extract<SurfaceWeek, { state: 'answered' }>;

/** The one first brand of every week, when every week answered, named one and cited a page. */
function steadyBrandOf(weeks: readonly SurfaceWeek[]): EntityId | null {
  const answered = weeks.filter((week): week is AnsweredWeek => week.state === 'answered');
  if (answered.length !== weeks.length) return null;
  const brands = new Set(answered.map((week) => week.firstBrand));
  const [brand] = brands;
  const citesEveryWeek = answered.every((week) => week.citedUrls.length > 0);
  return brands.size === 1 && brand !== undefined && brand !== null && citesEveryWeek
    ? brand
    : null;
}

/**
 * The week after the last week answered under an older model id, the handover week as the surface
 * map defines it; null when every week used the surface's own id or the last week still used an
 * older one. Taking the week after the last old week, not the first week under the current id,
 * keeps the result after every old week even if an old id answered once more after a current one.
 */
function modelChangeWeekOf(weeks: readonly AnsweredWeek[], surfaceId: SurfaceId): WeekStart | null {
  const lastOld = weeks.findLastIndex((week) => week.modelId !== surfaceId);
  if (lastOld === -1) return null;
  return weeks[lastOld + 1]?.week ?? null;
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** Most weeks, then the latest last week, then key. */
function longestKey(index: CitationIndex): string | undefined {
  const lastWeek = (key: string) => index.get(key)?.at(-1)?.week ?? '';
  const length = (key: string) => index.get(key)?.length ?? 0;
  return [...index.keys()].sort(
    (a, b) => length(b) - length(a) || compareText(lastWeek(b), lastWeek(a)) || compareText(a, b),
  )[0];
}

function citedUrlFor(
  question: QuestionWeeks,
  surfaceId: SurfaceId,
  week: WeekStart,
  match: { key: string; keyOf: (url: string) => string },
): { url: string; title: string | null } | null {
  const answer = question.weeks.get(week)?.get(surfaceId);
  if (answer?.state !== 'answered') return null;
  const citation = (answer.response.citations ?? []).find(
    (item) => item.url !== null && item.url !== undefined && match.keyOf(item.url) === match.key,
  );
  if (citation?.url === null || citation?.url === undefined) return null;
  const title = citation.title ?? null;
  return { url: citation.url, title: title === '' ? null : title };
}

function countAtLeast(index: CitationIndex, weeks: number): number {
  return [...index.values()].filter((entries) => entries.length >= weeks).length;
}

/**
 * The steady case of one surface, or null when the rule does not hold: `inputs.weeks` holds
 * `STEADY_ANSWER_WEEKS` weeks and in each the surface answered, cited at least one page and gave
 * the same first brand (`firstBrandOf`, merged ids). Answers under an old model id of the surface
 * are already the surface's in `question`.
 */
export function steadyAnswerOf(
  question: QuestionWeeks,
  surfaceId: SurfaceId,
  inputs: SteadyInputs,
): SteadyCase | null {
  if (inputs.weeks.length !== STEADY_ANSWER_WEEKS) return null;
  const weeks = surfaceWeeks(question, surfaceId, inputs);
  const brandId = steadyBrandOf(weeks);
  if (brandId === null) return null;
  const answered = weeks.filter((week): week is AnsweredWeek => week.state === 'answered');
  const ordered = answered.map((week) => week.week);
  const index = citationIndex(question, ordered, [surfaceId], inputs.keyOf);
  const key = longestKey(index);
  const longestWeeks = key === undefined ? [] : (index.get(key) ?? []).map((entry) => entry.week);
  const lastWeek = longestWeeks.at(-1);
  if (key === undefined || lastWeek === undefined) return null;
  const cited = citedUrlFor(question, surfaceId, lastWeek, { key, keyOf: inputs.keyOf });
  if (cited === null) throw new Error(`steady page ${key} has no citation in ${lastWeek}`);
  return {
    surfaceId,
    brandId,
    weeks: ordered,
    citations: [...index.values()].reduce((sum, entries) => sum + answersOver(entries), 0),
    addresses: index.size,
    inTwoWeeks: countAtLeast(index, STEADY_TWO_WEEKS),
    inFourWeeks: countAtLeast(index, STEADY_FOUR_WEEKS),
    longestPage: { key, citedUrl: cited.url, citationTitle: cited.title, weeks: longestWeeks },
    modelChangeWeek: modelChangeWeekOf(answered, surfaceId),
  };
}

/** The case a question page shows: most citations, then the first in `surfaceOrder`. */
export function pickSteady(
  cases: readonly SteadyCase[],
  surfaceOrder: readonly SurfaceId[],
): SteadyCase | null {
  const position = (surfaceId: SurfaceId) => {
    const at = surfaceOrder.indexOf(surfaceId);
    return at === -1 ? Number.POSITIVE_INFINITY : at;
  };
  const ordered = [...cases].sort(
    (a, b) => b.citations - a.citations || position(a.surfaceId) - position(b.surfaceId),
  );
  return ordered[0] ?? null;
}

/** Every surface's distinct cited pages over `inputs.weeks`, steady or not: the base rate. */
export function citedRowsOf(
  question: QuestionWeeks,
  surfaceIds: readonly SurfaceId[],
  inputs: Pick<SteadyInputs, 'weeks' | 'keyOf'>,
): CitedRows {
  return surfaceIds.reduce<CitedRows>(
    (sum, surfaceId) => {
      const index = citationIndex(question, inputs.weeks, [surfaceId], inputs.keyOf);
      return {
        rows: sum.rows + index.size,
        rowsInFourWeeks: sum.rowsInFourWeeks + countAtLeast(index, STEADY_FOUR_WEEKS),
      };
    },
    { rows: 0, rowsInFourWeeks: 0 },
  );
}

/** The headline totals over every question's steady cases and cited rows. */
export function steadyTotals(
  questions: readonly { cases: readonly SteadyCase[]; rows: CitedRows }[],
): SteadyTotals {
  const cases = questions.flatMap((question) => question.cases);
  return {
    pairs: cases.length,
    questions: questions.filter((question) => question.cases.length > 0).length,
    addresses: cases.reduce((sum, entry) => sum + entry.addresses, 0),
    inFourWeeks: cases.reduce((sum, entry) => sum + entry.inFourWeeks, 0),
    rows: questions.reduce((sum, question) => sum + question.rows.rows, 0),
    rowsInFourWeeks: questions.reduce((sum, question) => sum + question.rows.rowsInFourWeeks, 0),
  };
}
