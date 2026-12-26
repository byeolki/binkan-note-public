/**
 * Since when an AI service has named a brand for one question, each service against its own
 * earlier answers only. A week counts as named when GenRank's list for the answer holds the brand
 * or the answer text surely names it; that sets the run and the week count. Before the run a
 * looser test applies, so a start is never claimed for a name an earlier answer held in any form:
 * the brand's own terms alone (no rival can hide them), stoplist-only matches included, or an
 * entity of the same name under another id in the list. A service that missed a kept week makes no
 * claim, and neither does one whose start week is its first under a new model. A page "arrived"
 * with the brand when the service first cited it for the question in the start week; that is the
 * same week, nothing more.
 */
import type {
  BrandPageClass,
  BrandStart,
  EntityId,
  SurfaceId,
  WeekStart,
} from '@contracts/types.ts';
import type { CitationIndex } from './cited-weeks.ts';
import { matchBrands, prepareText, type BrandTerms } from './mention.ts';
import type { QuestionWeeks, SurfaceAnswer } from './missing.ts';
import { textNamesBrand } from './text-mentions.ts';

export interface BrandStartContext {
  question: QuestionWeeks;
  /** The kept weeks up to the edition, oldest first; the last one is the edition week. */
  weeks: readonly WeekStart[];
  /** The question's citations over `weeks`, keyed by page (`pageKeyOf`). */
  citations: CitationIndex;
  pageKeyOf: (url: string) => string;
  /** Every brand of the category, so a name inside a longer rival name does not count. */
  brands: readonly BrandTerms[];
  /** What counts as the brand held in an earlier week's answer. */
  ownNamesOf: (entityId: EntityId) => OwnNames;
}

/** The brand alone, for the test that no week before a start held it. */
export interface OwnNames {
  /**
   * The brand's name and API aliases plus the names of entity ids merged into it, matched with no
   * rival list.
   */
  terms: BrandTerms;
  /** Keeper ids whose presence in GenRank's list counts as the brand: its own and same-name ids. */
  listIds: ReadonlySet<EntityId>;
}

export interface BrandStartRow {
  entityId: EntityId;
  /** Surfaces whose edition answer lists the brand, in panel order. */
  namedBy: readonly SurfaceId[];
  pages: readonly { url: string; pageClass: BrandPageClass }[];
}

type Answered = Extract<SurfaceAnswer, { state: 'answered' }>;

interface WeekState {
  /** GenRank's list or a sure text match: the run and the week count. */
  named: boolean;
  /** Any trace of the brand: what no week before a start may show. */
  held: boolean;
  modelId: string;
  citedUrls: readonly string[];
}

/**
 * The loose test: the answer's GenRank list holds one of the brand's list ids, or its text holds
 * the brand's own terms with no rival list. Used wherever "not found" must mean not found in any
 * form.
 */
export function holds(answer: Answered, own: OwnNames): boolean {
  if ([...own.listIds].some((id) => answer.entityIds.has(id))) return true;
  const text = answer.response.response_text ?? '';
  return (matchBrands(prepareText(text), [own.terms]).get(own.terms.id)?.matchedChars ?? 0) > 0;
}

function citedUrlsOf(answer: Answered): string[] {
  return (answer.response.citations ?? []).flatMap((citation) =>
    citation.url === null || citation.url === undefined ? [] : [citation.url],
  );
}

/** Each week's state for one surface, or null when the surface missed a kept week. */
function weekStates(
  context: BrandStartContext,
  surfaceId: SurfaceId,
  entityId: EntityId,
): WeekState[] | null {
  const own = context.ownNamesOf(entityId);
  const states: WeekState[] = [];
  for (const week of context.weeks) {
    const answer = context.question.weeks.get(week)?.get(surfaceId);
    if (answer?.state !== 'answered') return null;
    const named =
      answer.entityIds.has(entityId) ||
      textNamesBrand(answer.response.response_text ?? '', entityId, context.brands);
    states.push({
      named,
      held: named || holds(answer, own),
      modelId: answer.response.model_id,
      citedUrls: citedUrlsOf(answer),
    });
  }
  return states;
}

/** The index of the first week of the named run that ends at the last week. */
function runStart(named: readonly boolean[]): number {
  let start = named.length;
  while (start > 0 && named[start - 1] === true) start -= 1;
  return start;
}

function firstCitedBy(
  context: BrandStartContext,
  pageKey: string,
  surfaceId: SurfaceId,
): WeekStart | null {
  const entries = context.citations.get(pageKey) ?? [];
  return entries.find((entry) => entry.surfaces.includes(surfaceId))?.week ?? null;
}

function citedBy(
  context: BrandStartContext,
  pageKey: string,
  surfaceId: SurfaceId,
  week: WeekStart,
): boolean {
  return (context.citations.get(pageKey) ?? []).some(
    (entry) => entry.week === week && entry.surfaces.includes(surfaceId),
  );
}

/**
 * Two addresses of one document that the page identity cannot join: the same host without www./m.
 * and the same path, and no query parameter both carry with different values. An event page cited
 * once without one of its parameters meets its twin; two videos under `watch?v=` do not.
 */
function isLooseTwin(a: string, b: string): boolean {
  if (!URL.canParse(a) || !URL.canParse(b)) return false;
  const [left, right] = [new URL(a), new URL(b)];
  const hostOf = (url: URL): string => url.hostname.replace(/^(?:www|m)\./u, '');
  if (hostOf(left) !== hostOf(right) || left.pathname !== right.pathname) return false;
  return [...left.searchParams.keys()].every(
    (key) =>
      !right.searchParams.has(key) || right.searchParams.get(key) === left.searchParams.get(key),
  );
}

function arrivalUrls(
  context: BrandStartContext,
  row: BrandStartRow,
  surfaceId: SurfaceId,
  start: { week: WeekStart; earlierUrls: readonly string[] },
): string[] {
  const edition = context.weeks.at(-1);
  if (edition === undefined) return [];
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const page of row.pages) {
    if (page.pageClass === 'not_read') continue;
    const key = context.pageKeyOf(page.url);
    if (seen.has(key)) continue;
    seen.add(key);
    if (!citedBy(context, key, surfaceId, edition)) continue;
    if (firstCitedBy(context, key, surfaceId) !== start.week) continue;
    if (start.earlierUrls.some((url) => isLooseTwin(url, page.url))) continue;
    urls.push(page.url);
  }
  return urls;
}

/** The index of the start week, or null when the run ending at the edition is no start. */
function startIndex(states: readonly WeekState[]): number | null {
  const start = runStart(states.map((state) => state.named));
  if (start === 0 || start === states.length) return null;
  if (states.slice(0, start).some((state) => state.held)) return null;
  // The first answer of a new model is no change in what the service recommends.
  if (states[start]?.modelId !== states[start - 1]?.modelId) return null;
  return start;
}

/**
 * One entry per surface in `row.namedBy` that answered the question in every one of
 * `context.weeks`, in that order. `startWeek` is set only when the run ending at the edition
 * starts after the first kept week, no week before it held the brand and the surface's model is
 * the same as the week before.
 */
export function brandStarts(context: BrandStartContext, row: BrandStartRow): BrandStart[] {
  return row.namedBy.flatMap((surfaceId): BrandStart[] => {
    const states = weekStates(context, surfaceId, row.entityId);
    if (states === null || states.length === 0) return [];
    const start = startIndex(states);
    const startWeek = start === null ? null : (context.weeks[start] ?? null);
    const earlierUrls = states.slice(0, start ?? 0).flatMap((state) => state.citedUrls);
    return [
      {
        surfaceId,
        weeksNamed: states.filter((state) => state.named).length,
        weeksAnswered: states.length,
        startWeek,
        arrivalUrls:
          startWeek === null
            ? []
            : arrivalUrls(context, row, surfaceId, { week: startWeek, earlierUrls }),
      },
    ];
  });
}
