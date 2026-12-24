/**
 * How long answers have leaned on one cited page: the kept weeks in which answers cited it, per
 * question and across questions. Cited URLs arrive normalized from the raw view, so a page is the
 * same string in every week; only current surfaces are in `QuestionWeeks`, so retired surfaces
 * never add a week.
 */
import type { CitedWeek, SurfaceId, WeekStart } from '@contracts/types.ts';
import type { QuestionWeeks, SurfaceAnswer } from './missing.ts';

type AnsweredResponse = Extract<SurfaceAnswer, { state: 'answered' }>['response'];

/** Per cited URL, the weeks one question's answers cited it, oldest first. */
export type CitationIndex = ReadonlyMap<string, readonly CitedWeek[]>;

/** One page's citations summed over several questions. */
export interface PageFootprint {
  url: string;
  weeks: WeekStart[];
  questions: number;
  answers: number;
  surfaces: SurfaceId[];
}

function citedUrlsOf(response: AnsweredResponse, identityOf: (url: string) => string): Set<string> {
  return new Set(
    (response.citations ?? []).flatMap((citation) =>
      citation.url === null || citation.url === undefined ? [] : [identityOf(citation.url)],
    ),
  );
}

/**
 * Indexes one question's citations over `weeks` (oldest first), with surfaces in `surfaceIds`
 * order. A week enters a URL's list only when an answered response that week cites it; an answer
 * citing a URL twice counts once.
 *
 * @param identityOf names each cited URL by its document, so an answer citing two twin URLs of
 *   one page counts once for that page; by default every URL is its own document.
 */
export function citationIndex(
  question: QuestionWeeks,
  weeks: readonly WeekStart[],
  surfaceIds: readonly SurfaceId[],
  identityOf: (url: string) => string = (url) => url,
): CitationIndex {
  const index = new Map<string, CitedWeek[]>();
  for (const week of [...weeks].sort()) {
    const answers = question.weeks.get(week);
    if (answers === null || answers === undefined) continue;
    for (const surfaceId of surfaceIds) {
      const answer = answers.get(surfaceId);
      if (answer?.state !== 'answered') continue;
      for (const url of citedUrlsOf(answer.response, identityOf)) {
        const entries = index.get(url) ?? [];
        const last = entries.at(-1);
        if (last?.week === week) {
          last.answers += 1;
          last.surfaces.push(surfaceId);
        } else {
          entries.push({ week, answers: 1, surfaces: [surfaceId] });
        }
        index.set(url, entries);
      }
    }
  }
  return index;
}

/** The weeks of `url` in one index, as fresh objects; empty when the question never cited it. */
export function citedWeeksOf(index: CitationIndex, url: string): CitedWeek[] {
  return (index.get(url) ?? []).map((entry) => ({ ...entry, surfaces: [...entry.surfaces] }));
}

/**
 * `url` summed over the questions' indexes: the union of weeks, the questions citing it at all,
 * every citing answer, and the surfaces in `surfaceIds` order.
 */
export function pageFootprint(
  indexes: Iterable<CitationIndex>,
  url: string,
  surfaceIds: readonly SurfaceId[],
): PageFootprint {
  const weeks = new Set<WeekStart>();
  const surfaces = new Set<SurfaceId>();
  let questions = 0;
  let answers = 0;
  for (const index of indexes) {
    const entries = index.get(url);
    if (entries === undefined || entries.length === 0) continue;
    questions += 1;
    for (const entry of entries) {
      weeks.add(entry.week);
      answers += entry.answers;
      for (const surfaceId of entry.surfaces) surfaces.add(surfaceId);
    }
  }
  return {
    url,
    weeks: [...weeks].sort(),
    questions,
    answers,
    surfaces: surfaceIds.filter((surfaceId) => surfaces.has(surfaceId)),
  };
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** Most weeks first, then most answers, most questions, URL. */
export function compareFootprints(a: PageFootprint, b: PageFootprint): number {
  return (
    b.weeks.length - a.weeks.length ||
    b.answers - a.answers ||
    b.questions - a.questions ||
    compareText(a.url, b.url)
  );
}

/** Answers summed over one question's weeks. */
export function answersOver(weeks: readonly CitedWeek[]): number {
  return weeks.reduce((sum, entry) => sum + entry.answers, 0);
}
