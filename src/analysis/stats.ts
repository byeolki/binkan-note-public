/**
 * Statistics (design 2.3 reference intervals and 2.5 change versus noise).
 */
import type { ChangeResult, ChangeVerdict, Count, Rate, WeeklyRate } from '@contracts/types.ts';
import {
  CHANGE_P_THRESHOLD,
  CHANGE_TEST_WEEKS,
  MAX_UNSTABLE_POOL_SHARE,
  WILSON_Z_95,
  WINDOW_WEEKS,
} from './constants.ts';

// Float sums of the same rates in another order can differ in the last bits; a split whose
// difference ties the observed one must still count as at least as extreme.
const FLOAT_TOLERANCE = 1e-12;

/** Median of a list; null when empty. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? 0;
  if (sorted.length % 2 === 1) return upper;
  return ((sorted[middle - 1] ?? 0) + upper) / 2;
}

/** Wilson 95% score interval, shown as a reference only. n = 0 gives the whole range 0..1. */
export function wilson(count: Count): Rate {
  const { k, n } = count;
  if (n === 0) return { k, n, low: 0, high: 1 };
  const z2 = WILSON_Z_95 * WILSON_Z_95;
  const p = k / n;
  const center = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (WILSON_Z_95 / (1 + z2 / n)) * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
  // At k = 0 or k = n the exact bound is 0 or 1; float rounding would leave a tiny residue.
  const low = k === 0 ? 0 : Math.max(0, center - half);
  const high = k === n ? 1 : Math.min(1, center + half);
  return { k, n, low, high };
}

function* combinations(size: number, choose: number, start = 0): Generator<number[]> {
  if (choose === 0) {
    yield [];
    return;
  }
  for (let index = start; index <= size - choose; index += 1) {
    for (const rest of combinations(size, choose - 1, index + 1)) yield [index, ...rest];
  }
}

function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function halvesDifference(rates: readonly number[], currentIndexes: ReadonlySet<number>): number {
  const current = rates.filter((_, index) => currentIndexes.has(index));
  const previous = rates.filter((_, index) => !currentIndexes.has(index));
  return mean(current) - mean(previous);
}

/**
 * Exact two-sided permutation test of mean(second half) - mean(first half) over every split of
 * the rates into two equal halves (70 splits for 8 weeks).
 *
 * @param rates weekly rates, oldest first; the length must be even and at least 2.
 * @returns the share of splits whose absolute difference is at least the observed one.
 */
export function permutationPValue(rates: readonly number[]): number {
  if (rates.length < 2 || rates.length % 2 !== 0) {
    throw new Error(`permutation test needs an even number of rates, got ${String(rates.length)}`);
  }
  const half = rates.length / 2;
  const observedIndexes = new Set(rates.map((_, index) => index).slice(half));
  const observed = Math.abs(halvesDifference(rates, observedIndexes));
  let extreme = 0;
  let total = 0;
  for (const split of combinations(rates.length, half)) {
    total += 1;
    if (Math.abs(halvesDifference(rates, new Set(split))) >= observed - FLOAT_TOLERANCE) {
      extreme += 1;
    }
  }
  return extreme / total;
}

/** Inputs to the category change test besides the weekly rates. */
export interface ChangeTestOptions {
  /** Share of the pooled n supplied by retired or new questions, 0..1. */
  unstablePoolShare: number;
}

/**
 * Category change verdict over the last eight weeks (design 2.5): weeks are the unit, the latest
 * four against the previous four.
 *
 * `insufficient_data` when fewer than eight weeks are given, any week has n = 0, or retired and
 * new questions make up most of the pool. Continuity notes are added by the caller.
 *
 * @param weekly the kept weeks, oldest first; only the last eight are used.
 */
export function changeTest(
  weekly: readonly WeeklyRate[],
  options: ChangeTestOptions,
): Omit<ChangeResult, 'notes'> {
  const used = weekly.slice(-CHANGE_TEST_WEEKS);
  const splitAt = Math.max(0, used.length - WINDOW_WEEKS);
  const previous = used.slice(0, splitAt);
  const current = used.slice(splitAt);
  const isInsufficient =
    used.length < CHANGE_TEST_WEEKS ||
    used.some((week) => week.count.n === 0) ||
    options.unstablePoolShare > MAX_UNSTABLE_POOL_SHARE;
  if (isInsufficient) {
    return { verdict: 'insufficient_data', previous, current, pValue: null };
  }
  const pValue = permutationPValue(used.map((week) => week.count.k / week.count.n));
  const verdict: ChangeVerdict = pValue <= CHANGE_P_THRESHOLD ? 'real_change' : 'within_noise';
  return { verdict, previous, current, pValue };
}

/**
 * Rank noise band: the median absolute week-to-week rank move over consecutive weeks where both
 * ranks are known. null when no such pair exists.
 *
 * @param ranks one rank per week, oldest first; null where the brand was not ranked.
 */
export function rankNoiseBand(ranks: readonly (number | null)[]): number | null {
  const moves: number[] = [];
  ranks.forEach((rank, index) => {
    const before = index === 0 ? null : (ranks[index - 1] ?? null);
    if (rank !== null && before !== null) moves.push(Math.abs(rank - before));
  });
  return median(moves);
}

/** Whether a rank move is inside the noise band (labelled noise on screen). */
export function isRankMoveWithinNoise(move: number, band: number | null): boolean {
  return band !== null && Math.abs(move) <= band;
}
