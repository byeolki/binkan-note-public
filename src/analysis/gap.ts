/**
 * Gap detection for one brand in one in-scope question (design 2.3).
 */
import type { QuestionResult } from '@contracts/api-schemas.ts';
import type { Count, EntityId, GapVerdict, Rate, SurfaceId, WeekStart } from '@contracts/types.ts';
import {
  BENCHMARK_SIZE,
  BRAND_SURFACE_MIN_WEEKS,
  CLEAR_MAX_BRAND_SURFACES,
  CLEAR_MIN_RIVAL_SURFACES,
  POSSIBLE_MIN_K_REF,
  POSSIBLE_MIN_RATE_GAP,
  RIVAL_SURFACE_MIN_WEEKS,
} from './constants.ts';
import { pooledCount, surfaceCount, type QuestionWeeks, type WeekAnswers } from './missing.ts';
import { median, wilson } from './stats.ts';

type QuestionResponse = QuestionResult['responses'][number];

/** An answer in the window that names a benchmark brand and not the brand. */
export interface GapAnswer {
  surfaceId: SurfaceId;
  week: WeekStart;
  response: QuestionResponse;
  /** Benchmark brands this answer names, in benchmark order. */
  rivalIds: EntityId[];
}

export interface GapAssessment {
  brandRate: Rate;
  benchmark: {
    /** Up to five other brands with k > 0, most-mentioned first (ties: GenRank rank, then id). */
    brandIds: EntityId[];
    /** Median count of the benchmark brands; may end in .5. */
    kRef: number;
    /**
     * Reference rate of the median count, rounded down to a whole count for display, so a median
     * of 6.5 shows as 6 and the shown gap never exceeds the measured one.
     */
    rate: Rate;
  };
  rivalSurfaces: number;
  brandSurfaces: number;
  verdict: GapVerdict;
  gapAnswers: GapAnswer[];
}

/** The numbers the verdict rule reads. */
export interface GapVerdictInput {
  hasBenchmark: boolean;
  rivalSurfaces: number;
  brandSurfaces: number;
  kBrand: number;
  kRef: number;
  n: number;
}

/**
 * `clear`: rivals named on >= 3 surfaces, the brand on <= 1, and k_ref > k_b (a brand that
 * out-mentions its benchmark has no clear gap). `possible`: not clear, the benchmark rate exceeds
 * the brand rate by >= 0.25 and k_ref >= 6. Otherwise, and always without a benchmark or answers,
 * `none`.
 */
export function gapVerdict(input: GapVerdictInput): GapVerdict {
  if (!input.hasBenchmark || input.n === 0) return 'none';
  if (
    input.rivalSurfaces >= CLEAR_MIN_RIVAL_SURFACES &&
    input.brandSurfaces <= CLEAR_MAX_BRAND_SURFACES &&
    input.kRef > input.kBrand
  ) {
    return 'clear';
  }
  const rateGap = (input.kRef - input.kBrand) / input.n;
  if (rateGap >= POSSIBLE_MIN_RATE_GAP && input.kRef >= POSSIBLE_MIN_K_REF) return 'possible';
  return 'none';
}

function entityCounts(
  question: QuestionWeeks,
  surfaceIds: readonly SurfaceId[],
  weeks: readonly WeekStart[],
): Map<EntityId, number> {
  const counts = new Map<EntityId, number>();
  for (const week of weeks) {
    const answers = question.weeks.get(week);
    if (!answers) continue;
    for (const surfaceId of surfaceIds) {
      const answer = answers.get(surfaceId);
      if (answer?.state !== 'answered') continue;
      for (const id of answer.entityIds) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return counts;
}

function compareIds(idA: EntityId, idB: EntityId): number {
  if (idA === idB) return 0;
  return idA < idB ? -1 : 1;
}

function compareRanks(rankA: number | undefined, rankB: number | undefined): number {
  if (rankA === undefined || rankB === undefined) {
    return Number(rankA === undefined) - Number(rankB === undefined);
  }
  return rankA - rankB;
}

function pickBenchmark(
  counts: ReadonlyMap<EntityId, number>,
  brandId: EntityId,
  ranks: ReadonlyMap<EntityId, number>,
): EntityId[] {
  return [...counts]
    .filter(([id, k]) => id !== brandId && k > 0)
    .sort(
      ([idA, kA], [idB, kB]) =>
        kB - kA || compareRanks(ranks.get(idA), ranks.get(idB)) || compareIds(idA, idB),
    )
    .slice(0, BENCHMARK_SIZE)
    .map(([id]) => id);
}

function countSurfaces(
  surfaceIds: readonly SurfaceId[],
  isOn: (surfaceId: SurfaceId) => boolean,
): number {
  return surfaceIds.filter(isOn).length;
}

function collectGapAnswers(
  question: QuestionWeeks,
  surfaceIds: readonly SurfaceId[],
  weeks: readonly WeekStart[],
  brandId: EntityId,
  benchmark: readonly EntityId[],
): GapAnswer[] {
  const gapAnswers: GapAnswer[] = [];
  for (const week of weeks) {
    const answers = question.weeks.get(week);
    if (!answers) continue;
    for (const surfaceId of surfaceIds) {
      const answer = answers.get(surfaceId);
      if (answer?.state !== 'answered' || answer.entityIds.has(brandId)) continue;
      const rivalIds = benchmark.filter((id) => answer.entityIds.has(id));
      if (rivalIds.length > 0) {
        gapAnswers.push({ surfaceId, week, response: answer.response, rivalIds });
      }
    }
  }
  return gapAnswers;
}

export interface GapOptions {
  brandId: EntityId;
  /** The current surfaces, in display order (gap answers follow week, then this order). */
  surfaceIds: readonly SurfaceId[];
  /** The window's weeks, oldest first. */
  windowWeeks: readonly WeekStart[];
  /** GenRank category rank per brand, for benchmark ties; brands without a rank sort after. */
  ranks?: ReadonlyMap<EntityId, number>;
}

/** Assesses one in-scope question for one brand over the window and the current surfaces. */
export function assessGap(question: QuestionWeeks, options: GapOptions): GapAssessment {
  const { brandId, surfaceIds, windowWeeks } = options;
  const brandCount = pooledCount(question, surfaceIds, brandId, windowWeeks);
  const { n } = brandCount;
  const counts = entityCounts(question, surfaceIds, windowWeeks);
  const benchmark = pickBenchmark(counts, brandId, options.ranks ?? new Map());
  const kRef = median(benchmark.map((id) => counts.get(id) ?? 0)) ?? 0;
  const weeksOn = (surfaceId: SurfaceId, id: EntityId): Count =>
    surfaceCount(question, surfaceId, id, windowWeeks);
  const rivalSurfaces = countSurfaces(surfaceIds, (surfaceId) =>
    benchmark.some((id) => weeksOn(surfaceId, id).k >= RIVAL_SURFACE_MIN_WEEKS),
  );
  const brandSurfaces = countSurfaces(
    surfaceIds,
    (surfaceId) => weeksOn(surfaceId, brandId).k >= BRAND_SURFACE_MIN_WEEKS,
  );
  const verdict = gapVerdict({
    hasBenchmark: benchmark.length > 0,
    rivalSurfaces,
    brandSurfaces,
    kBrand: brandCount.k,
    kRef,
    n,
  });
  return {
    brandRate: wilson(brandCount),
    benchmark: { brandIds: benchmark, kRef, rate: wilson({ k: Math.floor(kRef), n }) },
    rivalSurfaces,
    brandSurfaces,
    verdict,
    gapAnswers: collectGapAnswers(question, surfaceIds, windowWeeks, brandId, benchmark),
  };
}

/**
 * Whether GenRank listed at least one benchmark brand in one surface-week answer: null when the
 * surface has no answer that week (`no_answer` or `not_measured`), so the grid omits the flag.
 */
export function rivalNamed(
  week: WeekAnswers | null | undefined,
  surfaceId: SurfaceId,
  benchmark: readonly EntityId[],
): boolean | null {
  const answer = week?.get(surfaceId);
  if (answer?.state !== 'answered') return null;
  return benchmark.some((id) => answer.entityIds.has(id));
}

/**
 * The benchmark side of `surfaceCount`: n counts answered weeks, k those listing at least one
 * benchmark brand, so n always equals the brand's n on the same surface.
 */
export function rivalSurfaceCount(
  question: QuestionWeeks,
  surfaceId: SurfaceId,
  benchmark: readonly EntityId[],
  weeks: readonly WeekStart[],
): Count {
  let k = 0;
  let n = 0;
  for (const week of weeks) {
    const named = rivalNamed(question.weeks.get(week), surfaceId, benchmark);
    if (named === null) continue;
    n += 1;
    if (named) k += 1;
  }
  return { k, n };
}
