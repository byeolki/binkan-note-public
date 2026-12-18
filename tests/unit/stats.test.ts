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

const TEN_WEEKS = ['2026-10-11', '2026-10-18', ...WEEKS];

/** A question with one [k, n] pair per week of `weeks`; null leaves that week unmeasured. */
function series(slug: string, counts: ([number, number] | null)[], weeks = WEEKS) {
  const entries = counts.flatMap((count, index) => {
    const week = weeks[index];
    return count === null || week === undefined
      ? []
      : [[week, { k: count[0], n: count[1] }] as const];
  });
  return { slug, counts: new Map(entries) };
}

function constant(count: [number, number], length = 8): [number, number][] {
  return new Array<[number, number]>(length).fill(count);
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
    const change = changeTest(WEEKS, [
      series('q1', [
        [2, 24],
        [3, 24],
        [2, 24],
        [3, 24],
        [10, 24],
        [11, 24],
        [12, 24],
        [10, 24],
      ]),
    ]);
    expect(change.verdict).toBe('real_change');
    expect(change.pValue).toBeCloseTo(2 / 70, 12);
    expect(change.previous.map((week) => week.week)).toEqual(WEEKS.slice(0, 4));
    expect(change.current.map((week) => week.week)).toEqual(WEEKS.slice(4));
  });

  it('reports within_noise for a constant series', () => {
    const change = changeTest(WEEKS, [series('q1', constant([6, 24]))]);
    expect(change.verdict).toBe('within_noise');
    expect(change.pValue).toBe(1);
  });

  it('reports within_noise for ties across the halves (p = 8/70)', () => {
    const change = changeTest(WEEKS, [
      series(
        'q1',
        [1, 1, 1, 2, 2, 2, 2, 3].map((k): [number, number] => [k, 24]),
      ),
    ]);
    expect(change.pValue).toBeCloseTo(8 / 70, 12);
    expect(change.verdict).toBe('within_noise');
  });

  it('reports insufficient_data for 7 weeks', () => {
    const seven = changeTest(WEEKS.slice(1), [series('q1', constant([6, 24], 7), WEEKS.slice(1))]);
    expect(seven.verdict).toBe('insufficient_data');
    expect(seven.pValue).toBeNull();
  });

  it('pools only questions answered in all eight weeks', () => {
    const stable = series('stable', constant([6, 24]));
    const arrivesLate = series('late', [
      null,
      null,
      null,
      null,
      [24, 24],
      [24, 24],
      [24, 24],
      [24, 24],
    ]);
    const emptyWeek = series('empty', [...constant([0, 24], 7), [0, 0]]);
    const change = changeTest(WEEKS, [stable, arrivesLate, emptyWeek]);
    expect(change.verdict).toBe('within_noise');
    expect(change.pooledQuestions).toBe(1);
    expect(change.excludedQuestions).toBe(2);
    expect(change.current[0]?.count).toEqual({ k: 6, n: 24 });
  });

  it('reports insufficient_data, with the counts, when no question spans all eight weeks', () => {
    const change = changeTest(WEEKS, [series('late', [null, ...constant([6, 24], 7)])]);
    expect(change.verdict).toBe('insufficient_data');
    expect(change.pooledQuestions).toBe(0);
    expect(change.excludedQuestions).toBe(1);
    expect(change.previous).toHaveLength(4);
    expect(change.current).toHaveLength(4);
  });

  it('uses only the last eight weeks', () => {
    const change = changeTest(TEN_WEEKS, [
      series('q1', [null, null, ...constant([6, 24])], TEN_WEEKS),
    ]);
    expect(change.verdict).toBe('within_noise');
    expect(change.previous.map((week) => week.week)).toEqual(WEEKS.slice(0, 4));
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
