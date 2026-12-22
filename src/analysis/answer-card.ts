/**
 * Picks the one answer an audit opens with: the strongest honest example of a gap, an answer in
 * the latest week that lists rivals and leaves the brand out, both by GenRank's list and by its
 * own text.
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
import type { BrandTerms } from './mention.ts';
import type { QuestionWeeks } from './missing.ts';
import { textNamesBrand } from './text-mentions.ts';

type QuestionResponse = QuestionResult['responses'][number];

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
  /** Every brand of the category, the brand included, for the text check. */
  brands: readonly BrandTerms[];
  keeperOf: (id: EntityId) => EntityId;
  brandName: (id: EntityId) => string;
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
 * Clear gaps, or possible ones when there is no clear gap, ordered: no surface naming the brand
 * in the latest week first, then lowest brand share, then highest benchmark share, then display
 * order.
 */
export function orderCandidateGaps(inputs: AnswerCardInputs): AnswerCardGap[] {
  const clear = inputs.gaps.filter((gap) => gap.verdict === 'clear');
  const pool = clear.length > 0 ? clear : inputs.gaps.filter((gap) => gap.verdict === 'possible');
  const rows = new Map(inputs.grid.map((row) => [row.questionSlug, row]));
  const brandNamedLatest = (gap: AnswerCardGap) =>
    latestCells(rows.get(gap.question.slug), inputs.week).some(
      ({ cell }) => cell?.state === 'mentioned',
    )
      ? 1
      : 0;
  return pool
    .map((gap, index) => ({ gap, index }))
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
}

/**
 * GenRank's listed brands for one answer, in GenRank's rank order (unranked last, then list
 * order), one entry per keeper id, without the brand.
 */
export function listedBrands(
  response: QuestionResponse,
  inputs: Pick<AnswerCardInputs, 'brandId' | 'keeperOf' | 'brandName'>,
): AnswerCard['listed'] {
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
  const listed: AnswerCard['listed'] = [];
  for (const entry of ranked) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    listed.push({ name: inputs.brandName(entry.id), rank: entry.rank });
  }
  return listed;
}

function surfacesByWeight(surfaces: readonly Surface[]): Surface[] {
  return [...surfaces].sort(
    (a, b) => b.weight - a.weight || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

function cardForGap(
  inputs: AnswerCardInputs,
  gap: AnswerCardGap,
  surfaces: readonly Surface[],
): AnswerCard | undefined {
  const slug = gap.question.slug;
  const row = inputs.grid.find((candidate) => candidate.questionSlug === slug);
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
    if (listed.length === 0) continue;
    if (textNamesBrand(answer.response.response_text ?? '', inputs.brandId, inputs.brands)) {
      continue;
    }
    return {
      questionSlug: slug,
      surfaceId: surface.id,
      week: inputs.week,
      listed: listed.slice(0, ANSWER_CARD_MAX_LISTED),
      listedMore: Math.max(0, listed.length - ANSWER_CARD_MAX_LISTED),
    };
  }
  return undefined;
}

/** The audit's answer card, or undefined when no candidate answer qualifies. */
export function pickAnswerCard(inputs: AnswerCardInputs): AnswerCard | undefined {
  const surfaces = surfacesByWeight(inputs.surfaces);
  for (const gap of orderCandidateGaps(inputs)) {
    const card = cardForGap(inputs, gap, surfaces);
    if (card !== undefined) return card;
  }
  return undefined;
}
