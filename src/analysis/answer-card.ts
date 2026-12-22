/**
 * Picks the one answer an audit opens with: the strongest honest example of a gap, an answer in
 * the latest week that lists rivals and leaves the brand out, both by GenRank's list and by its
 * own text. The card shows the brand as a blank, so it is stricter than the counts: any trace of
 * the brand in the text or in a listed name rules the answer out.
 */
import type { QuestionResult } from '@contracts/api-schemas.ts';
import {
  ANSWER_CARD_MAX_LISTED,
  type AnswerCard,
  type Count,
  type EntityId,
  type GapItem,
  type MentionGridRow,
  type Surface,
  type WeekStart,
} from '@contracts/types.ts';
import { aliasTerms, matchBrands, prepareText, type BrandTerms } from './mention.ts';
import type { QuestionWeeks } from './missing.ts';

type QuestionResponse = QuestionResult['responses'][number];

/**
 * Fewest listed brands for the first pass: a card naming one or two rivals reads as a weak
 * example, so such an answer is used only when no answer anywhere lists this many.
 */
export const ANSWER_CARD_MIN_LISTED = 3;

export type AnswerCardGap = Pick<GapItem, 'verdict' | 'brandRate'> & {
  question: Pick<GapItem['question'], 'slug'>;
  benchmark: { rate: Count };
};

export interface AnswerCardInputs {
  brandId: EntityId;
  week: WeekStart;
  /** In display order. */
  gaps: readonly AnswerCardGap[];
  grid: readonly Pick<MentionGridRow, 'questionSlug' | 'bySurface'>[];
  surfaces: readonly Surface[];
  questions: ReadonlyMap<string, QuestionWeeks>;
  /** The brand's own match terms, for the text and listed-name checks. */
  brandTerms: BrandTerms;
  keeperOf: (id: EntityId) => EntityId;
  brandName: (id: EntityId) => string;
  /** GenRank's API aliases of an entity, for the listed-name check. */
  brandAliases: (id: EntityId) => readonly string[];
}

/** Share for ordering; a count without answers sorts as if it had no share at all. */
function share(count: Count, empty: number): number {
  return count.n === 0 ? empty : count.k / count.n;
}

function latestCells(row: AnswerCardInputs['grid'][number] | undefined, week: WeekStart) {
  return (row?.bySurface ?? []).map((surface) => ({
    surfaceId: surface.surfaceId,
    cell: surface.weeks.find((cell) => cell.week === week),
  }));
}

/**
 * Clear gaps in order, then possible gaps in order. Within each verdict: no surface naming the
 * brand in the latest week first, then lowest brand share, then highest benchmark share, then
 * display order.
 */
export function orderCandidateGaps(inputs: AnswerCardInputs): AnswerCardGap[] {
  const rows = new Map(inputs.grid.map((row) => [row.questionSlug, row]));
  const brandNamedLatest = (gap: AnswerCardGap) =>
    latestCells(rows.get(gap.question.slug), inputs.week).some(
      ({ cell }) => cell?.state === 'mentioned',
    )
      ? 1
      : 0;
  const ordered = (verdict: AnswerCardGap['verdict']) =>
    inputs.gaps
      .map((gap, index) => ({ gap, index }))
      .filter((entry) => entry.gap.verdict === verdict)
      .sort(
        (a, b) =>
          brandNamedLatest(a.gap) - brandNamedLatest(b.gap) ||
          share(a.gap.brandRate, Number.POSITIVE_INFINITY) -
            share(b.gap.brandRate, Number.POSITIVE_INFINITY) ||
          share(b.gap.benchmark.rate, Number.NEGATIVE_INFINITY) -
            share(a.gap.benchmark.rate, Number.NEGATIVE_INFINITY) ||
          a.index - b.index,
      )
      .map((entry) => entry.gap);
  return [...ordered('clear'), ...ordered('possible')];
}

type ListedBrand = AnswerCard['listed'][number] & { id: EntityId };

/**
 * GenRank's listed brands for one answer, in GenRank's rank order (unranked last, then list
 * order), one entry per keeper id, without the brand.
 */
export function listedBrands(
  response: QuestionResponse,
  inputs: Pick<AnswerCardInputs, 'brandId' | 'keeperOf' | 'brandName'>,
): ListedBrand[] {
  const ranked = (response.entities ?? [])
    .map((entity, index) => ({
      id: inputs.keeperOf(entity.id),
      rank: entity.rank ?? null,
      index,
    }))
    .sort(
      (a, b) =>
        (a.rank ?? Number.POSITIVE_INFINITY) - (b.rank ?? Number.POSITIVE_INFINITY) ||
        a.index - b.index,
    );
  const seen = new Set<EntityId>([inputs.brandId]);
  const listed: ListedBrand[] = [];
  for (const entry of ranked) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    listed.push({ id: entry.id, name: inputs.brandName(entry.id), rank: entry.rank });
  }
  return listed;
}

/**
 * Whether any term of the brand appears in `text`, matched on its own. Unlike the count's text
 * check, a match inside a longer name of another brand still counts ("이마트·피코크" names 피코크
 * although "이마트 피코크" is a separate entity), and so does a stoplisted term (삼성): a card may
 * lose a fair example this way, but it never shows the brand as a blank next to its own name.
 */
export function namesBrandAnywhere(text: string, brand: BrandTerms): boolean {
  return (matchBrands(prepareText(text), [brand]).get(brand.id)?.matchedChars ?? 0) > 0;
}

/**
 * Whether a listed brand carries the brand's name in its own name or API aliases, such as a
 * product line ("지누스 그린티 토퍼") or a parent listed under another spelling ("Samsung
 * Electronics", alias 삼성전자). Such a card would show the brand while calling it absent.
 */
function listedNamesBrand(
  listed: readonly ListedBrand[],
  brand: BrandTerms,
  inputs: Pick<AnswerCardInputs, 'brandName' | 'brandAliases'>,
): boolean {
  return listed.some((entry) =>
    aliasTerms({ name: inputs.brandName(entry.id), aliases: inputs.brandAliases(entry.id) }).some(
      (name) => namesBrandAnywhere(name, brand),
    ),
  );
}

function surfacesByWeight(surfaces: readonly Surface[]): Surface[] {
  return [...surfaces].sort(
    (a, b) => b.weight - a.weight || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

interface CardSearch {
  inputs: AnswerCardInputs;
  surfaces: readonly Surface[];
  rows: ReadonlyMap<string, AnswerCardInputs['grid'][number]>;
}

function cardForGap(
  { inputs, surfaces, rows }: CardSearch,
  gap: AnswerCardGap,
  minListed: number,
): AnswerCard | undefined {
  const slug = gap.question.slug;
  const row = rows.get(slug);
  const cells = new Map(
    latestCells(row, inputs.week).map(({ surfaceId, cell }) => [surfaceId, cell]),
  );
  const answers = inputs.questions.get(slug)?.weeks.get(inputs.week);
  for (const surface of surfaces) {
    const cell = cells.get(surface.id);
    if (cell?.state !== 'not_mentioned' || cell.rivalNamed !== true) continue;
    const answer = answers?.get(surface.id);
    if (answer?.state !== 'answered') continue;
    const listed = listedBrands(answer.response, inputs);
    if (listed.length < minListed) continue;
    if (namesBrandAnywhere(answer.response.response_text ?? '', inputs.brandTerms)) continue;
    if (listedNamesBrand(listed, inputs.brandTerms, inputs)) continue;
    return {
      questionSlug: slug,
      surfaceId: surface.id,
      week: inputs.week,
      listed: listed.slice(0, ANSWER_CARD_MAX_LISTED).map(({ name, rank }) => ({ name, rank })),
      listedMore: Math.max(0, listed.length - ANSWER_CARD_MAX_LISTED),
    };
  }
  return undefined;
}

/**
 * The audit's answer card, or undefined when no candidate answer qualifies. A first pass over all
 * candidates asks for at least ANSWER_CARD_MIN_LISTED listed brands; only when none qualifies does
 * a second pass accept a single one.
 */
export function pickAnswerCard(inputs: AnswerCardInputs): AnswerCard | undefined {
  const search: CardSearch = {
    inputs,
    surfaces: surfacesByWeight(inputs.surfaces),
    rows: new Map(inputs.grid.map((row) => [row.questionSlug, row])),
  };
  const candidates = orderCandidateGaps(inputs);
  for (const minListed of [ANSWER_CARD_MIN_LISTED, 1]) {
    for (const gap of candidates) {
      const card = cardForGap(search, gap, minListed);
      if (card !== undefined) return card;
    }
  }
  return undefined;
}
