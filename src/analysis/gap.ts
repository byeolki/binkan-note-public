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
import { pooledCount, surfaceCount, type QuestionWeeks } from './missing.ts';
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
    /** Up to five other brands with k > 0, most-mentioned first (ties: id order). */
    brandIds: EntityId[];
    /** Median count of the benchmark brands; may end in .5. */
    kRef: number;
    /** Reference rate of the median count, rounded half up to a whole count for display. */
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
 * `clear`: rivals named on >= 3 surfaces and the brand on <= 1. `possible`: not clear, the
 * benchmark rate exceeds the brand rate by >= 0.25 and k_ref >= 6. Otherwise, and always without
 * a benchmark or answers, `none`.
 */
export function gapVerdict(input: GapVerdictInput): GapVerdict {
  if (!input.hasBenchmark || input.n === 0) return 'none';
  if (
    input.rivalSurfaces >= CLEAR_MIN_RIVAL_SURFACES &&
    input.brandSurfaces <= CLEAR_MAX_BRAND_SURFACES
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

function pickBenchmark(counts: ReadonlyMap<EntityId, number>, brandId: EntityId): EntityId[] {
  return [...counts]
    .filter(([id, k]) => id !== brandId && k > 0)
    .sort(([idA, kA], [idB, kB]) => kB - kA || (idA < idB ? -1 : idA > idB ? 1 : 0))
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

/**
 * Assesses one in-scope question for one brand over the window and the current surfaces.
 *
 * @param surfaceIds the current surfaces, in display order (gap answers follow week, then this order).
 * @param windowWeeks the window's weeks, oldest first.
 */
export function assessGap(
  question: QuestionWeeks,
  brandId: EntityId,
  surfaceIds: readonly SurfaceId[],
  windowWeeks: readonly WeekStart[],
): GapAssessment {
  const brandCount = pooledCount(question, surfaceIds, brandId, windowWeeks);
  const { n } = brandCount;
  const counts = entityCounts(question, surfaceIds, windowWeeks);
  const benchmark = pickBenchmark(counts, brandId);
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
    benchmark: { brandIds: benchmark, kRef, rate: wilson({ k: Math.round(kRef), n }) },
    rivalSurfaces,
    brandSurfaces,
    verdict,
    gapAnswers: collectGapAnswers(question, surfaceIds, windowWeeks, brandId, benchmark),
  };
}
