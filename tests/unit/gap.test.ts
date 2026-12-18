import { describe, expect, it } from 'vitest';
import { assessGap, gapVerdict } from '../../src/analysis/gap.ts';
import { SURFACES, WINDOW, question, uniformQuestion } from './helpers.ts';

const BASE = { hasBenchmark: true, kBrand: 0, kRef: 2, n: 24 };

describe('gap verdict boundaries', () => {
  it('needs rivals on 3 surfaces, not 2, for clear', () => {
    expect(gapVerdict({ ...BASE, rivalSurfaces: 3, brandSurfaces: 0 })).toBe('clear');
    expect(gapVerdict({ ...BASE, rivalSurfaces: 2, brandSurfaces: 0 })).toBe('none');
  });

  it('allows the brand on 1 surface, not 2, for clear', () => {
    expect(gapVerdict({ ...BASE, rivalSurfaces: 4, brandSurfaces: 1 })).toBe('clear');
    expect(gapVerdict({ ...BASE, rivalSurfaces: 4, brandSurfaces: 2 })).toBe('none');
  });

  it('needs a rate gap of 0.25 and k_ref >= 6 for possible', () => {
    const notClear = { ...BASE, rivalSurfaces: 2, brandSurfaces: 2 };
    expect(gapVerdict({ ...notClear, kRef: 6, kBrand: 0 })).toBe('possible');
    expect(gapVerdict({ ...notClear, kRef: 8, kBrand: 2 })).toBe('possible');
    expect(gapVerdict({ ...notClear, kRef: 8, kBrand: 3 })).toBe('none');
    expect(gapVerdict({ ...notClear, kRef: 5.5, kBrand: 0, n: 12 })).toBe('none');
  });

  it('needs k_ref above k_b for clear', () => {
    const outMentions = { ...BASE, rivalSurfaces: 3, brandSurfaces: 1, kRef: 2, kBrand: 4 };
    expect(gapVerdict(outMentions)).toBe('none');
    expect(gapVerdict({ ...outMentions, kRef: 4 })).toBe('none');
    expect(gapVerdict({ ...outMentions, kRef: 4.5 })).toBe('clear');
  });

  it('is none without a benchmark or without answers', () => {
    expect(gapVerdict({ ...BASE, hasBenchmark: false, rivalSurfaces: 6, brandSurfaces: 0 })).toBe(
      'none',
    );
    expect(gapVerdict({ ...BASE, n: 0, rivalSurfaces: 6, brandSurfaces: 0 })).toBe('none');
  });
});

describe('assessGap', () => {
  it('finds a clear gap and the gap answers', () => {
    const q = uniformQuestion({
      s1: ['r1', 'r2'],
      s2: ['r1'],
      s3: ['r1', 'b'],
      s4: ['r2'],
      s5: [],
      s6: null,
    });
    const gap = assessGap(q, { brandId: 'b', surfaceIds: SURFACES, windowWeeks: WINDOW });
    expect(gap.brandRate).toMatchObject({ k: 4, n: 20 });
    expect(gap.benchmark.brandIds).toEqual(['r1', 'r2']);
    expect(gap.benchmark.kRef).toBe(10);
    expect(gap.rivalSurfaces).toBe(4);
    expect(gap.brandSurfaces).toBe(1);
    expect(gap.verdict).toBe('clear');
    expect(gap.gapAnswers).toHaveLength(12);
    expect(gap.gapAnswers[0]).toMatchObject({
      surfaceId: 's1',
      week: WINDOW[0],
      rivalIds: ['r1', 'r2'],
    });
    expect(gap.gapAnswers.some((answer) => answer.surfaceId === 's3')).toBe(false);
  });

  it('keeps at most five benchmark brands, most-mentioned first', () => {
    const q = question({
      [WINDOW[0]]: { s1: ['a', 'b', 'c', 'd', 'e', 'f'], s2: ['a', 'b', 'c', 'd', 'e'] },
      [WINDOW[1]]: { s1: ['a', 'b', 'c', 'd'], s2: ['a'] },
    });
    const gap = assessGap(q, { brandId: 'x', surfaceIds: SURFACES, windowWeeks: WINDOW });
    expect(gap.benchmark.brandIds).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(gap.benchmark.kRef).toBe(3);
  });

  it('breaks benchmark ties by GenRank rank, then by id', () => {
    const q = question({ [WINDOW[0]]: { s1: ['a', 'b', 'c', 'd', 'e', 'f'] } });
    const options = { brandId: 'x', surfaceIds: SURFACES, windowWeeks: WINDOW };
    const ranks = new Map([
      ['f', 1],
      ['d', 2],
    ]);
    expect(assessGap(q, { ...options, ranks }).benchmark.brandIds).toEqual([
      'f',
      'd',
      'a',
      'b',
      'c',
    ]);
    expect(assessGap(q, options).benchmark.brandIds).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('works with fewer than five benchmark brands and uses the median count', () => {
    const q = question({
      [WINDOW[0]]: { s1: ['a', 'c'], s2: ['a'] },
      [WINDOW[1]]: { s1: ['a', 'c'] },
    });
    const gap = assessGap(q, { brandId: 'x', surfaceIds: SURFACES, windowWeeks: WINDOW });
    expect(gap.benchmark.brandIds).toEqual(['a', 'c']);
    expect(gap.benchmark.kRef).toBe(2.5);
    // Shown rounded down, so the displayed benchmark never exceeds the measured median.
    expect(gap.benchmark.rate.k).toBe(2);
  });

  it('gives none and no gap answers without a benchmark brand', () => {
    const q = uniformQuestion({ s1: ['b'], s2: [] });
    const gap = assessGap(q, { brandId: 'b', surfaceIds: SURFACES, windowWeeks: WINDOW });
    expect(gap.benchmark.brandIds).toEqual([]);
    expect(gap.verdict).toBe('none');
    expect(gap.gapAnswers).toEqual([]);
  });

  it('counts a rival surface only with 2 named weeks', () => {
    const q = question({
      [WINDOW[0]]: { s1: ['r'], s2: ['r'], s3: ['r'] },
      [WINDOW[1]]: { s1: ['r'], s2: ['r'], s3: [] },
    });
    expect(
      assessGap(q, { brandId: 'b', surfaceIds: SURFACES, windowWeeks: WINDOW }).rivalSurfaces,
    ).toBe(2);
  });
});
