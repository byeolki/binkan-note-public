import { describe, expect, it } from 'vitest';
import {
  changeTest,
  isRankMoveWithinNoise,
  median,
  permutationPValue,
  rankNoiseBand,
  wilson,
} from '../../src/analysis/stats.ts';

const WEEKS = [
  '2026-10-25',
  '2026-11-01',
  '2026-11-08',
  '2026-11-15',
  '2026-11-22',
  '2026-11-29',
  '2026-12-06',
  '2026-12-13',
];

function weekly(counts: [number, number][]) {
  return counts.map(([k, n], index) => ({
    week: WEEKS[index] ?? `w${String(index)}`,
    count: { k, n },
  }));
}

describe('wilson', () => {
  it('gives 0 to 0.138 for 0/24', () => {
    const rate = wilson({ k: 0, n: 24 });
    expect(rate.low).toBe(0);
    expect(rate.high).toBeCloseTo(0.138, 3);
  });

  it('matches a known interval for 3/24', () => {
    const rate = wilson({ k: 3, n: 24 });
    expect(rate.low).toBeCloseTo(0.0434, 3);
    expect(rate.high).toBeCloseTo(0.3102, 3);
  });

  it('is symmetric and gives the whole range for n = 0', () => {
    const low = wilson({ k: 5, n: 20 });
    const high = wilson({ k: 15, n: 20 });
    expect(low.low).toBeCloseTo(1 - high.high, 10);
    expect(wilson({ k: 0, n: 0 })).toEqual({ k: 0, n: 0, low: 0, high: 1 });
  });
});

describe('permutation test', () => {
  it('gives p = 2/70 when the two halves fully separate', () => {
    expect(permutationPValue([0.1, 0.12, 0.11, 0.13, 0.3, 0.32, 0.31, 0.33])).toBeCloseTo(
      2 / 70,
      12,
    );
    expect(permutationPValue([0.3, 0.32, 0.31, 0.33, 0.1, 0.12, 0.11, 0.13])).toBeCloseTo(
      2 / 70,
      12,
    );
  });

  it('gives p = 1 for a constant series', () => {
    expect(permutationPValue(new Array<number>(8).fill(0.25))).toBe(1);
  });

  it('rejects an odd number of rates', () => {
    expect(() => permutationPValue([0.1, 0.2, 0.3])).toThrow();
  });
});

describe('change test', () => {
  it('reports real_change on full separation', () => {
    const change = changeTest(
      weekly([
        [2, 24],
        [3, 24],
        [2, 24],
        [3, 24],
        [10, 24],
        [11, 24],
        [12, 24],
        [10, 24],
      ]),
      { unstablePoolShare: 0 },
    );
    expect(change.verdict).toBe('real_change');
    expect(change.pValue).toBeCloseTo(2 / 70, 12);
    expect(change.previous.map((week) => week.week)).toEqual(WEEKS.slice(0, 4));
    expect(change.current.map((week) => week.week)).toEqual(WEEKS.slice(4));
  });

  it('reports within_noise for a constant series', () => {
    const change = changeTest(weekly(new Array(8).fill([6, 24])), { unstablePoolShare: 0 });
    expect(change.verdict).toBe('within_noise');
    expect(change.pValue).toBe(1);
  });

  it('reports insufficient_data for 7 usable weeks', () => {
    const seven = changeTest(weekly(new Array(7).fill([6, 24])), { unstablePoolShare: 0 });
    expect(seven.verdict).toBe('insufficient_data');
    expect(seven.pValue).toBeNull();
    const withEmptyWeek = changeTest(
      weekly([...new Array(7).fill([6, 24]), [0, 0]] as [number, number][]),
      { unstablePoolShare: 0 },
    );
    expect(withEmptyWeek.verdict).toBe('insufficient_data');
  });

  it('reports insufficient_data when replaced questions make up most of the pool', () => {
    const change = changeTest(weekly(new Array(8).fill([6, 24])), { unstablePoolShare: 0.6 });
    expect(change.verdict).toBe('insufficient_data');
  });

  it('uses only the last eight weeks', () => {
    const change = changeTest(weekly(new Array(10).fill([6, 24])), { unstablePoolShare: 0 });
    expect(change.previous).toHaveLength(4);
    expect(change.current).toHaveLength(4);
  });
});

describe('rank noise band', () => {
  it('is the median absolute week-to-week move, skipping unranked weeks', () => {
    expect(rankNoiseBand([10, 12, 11, null, 15, 14])).toBe(1);
    expect(rankNoiseBand([10, 14, 11, 12])).toBe(3);
    expect(rankNoiseBand([null, 5, null])).toBeNull();
  });

  it('labels a move inside the band as noise', () => {
    expect(isRankMoveWithinNoise(-2, 2)).toBe(true);
    expect(isRankMoveWithinNoise(3, 2)).toBe(false);
    expect(isRankMoveWithinNoise(0, null)).toBe(false);
  });

  it('computes medians of odd and even lists', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});
