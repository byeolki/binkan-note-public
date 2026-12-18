import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadPageChecks, loadRaw, type GapVerdict, type Worklist } from '@contracts/index';
import { assembleSite } from '../../src/analysis/derive.ts';
import { FeaturedGateError, pickFeatured } from '../../src/analysis/featured.ts';
import {
  BRAND,
  CATEGORY,
  SAMPLE_BRAND_HOSTS,
  sampleCurated,
  sampleSpec,
  writeStore,
} from './derive-store.ts';

let dir: string;
let template: Worklist;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'bn-featured-'));
  writeStore(dir, sampleSpec());
  const site = assembleSite({
    raw: loadRaw(dir),
    pageChecks: loadPageChecks(join(dir, 'pagecheck')),
    curated: sampleCurated(),
    brandHosts: SAMPLE_BRAND_HOSTS,
  });
  const found = site.worklists.find((w) => w.brand.id === BRAND.id);
  if (found === undefined) throw new Error('sample has the brand worklist');
  template = found;
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** A copy of the sample worklist for another brand, with gaps of the given verdicts. */
function worklist(id: string, verdicts: GapVerdict[]): Worklist {
  const [gap] = template.gaps;
  if (gap === undefined) throw new Error('sample worklist has gaps');
  return {
    ...template,
    brand: { ...template.brand, id },
    gaps: verdicts.map((verdict) => ({ ...gap, verdict })),
  };
}

const entry = (entityId: string) => ({ entityId, categoryKey: CATEGORY });

describe('pickFeatured', () => {
  it('takes the first entry with three clear gaps, even after a possible-tier entry', () => {
    const worklists = [
      worklist('a', ['clear', 'possible', 'possible']),
      worklist('b', ['clear', 'clear', 'clear']),
    ];
    expect(pickFeatured([entry('a'), entry('b')], worklists)).toEqual({
      ...entry('b'),
      gate: 'clear',
    });
  });

  it('falls back to the first entry with three clear + possible gaps', () => {
    const worklists = [
      worklist('a', ['clear', 'clear']),
      worklist('b', ['clear', 'possible', 'possible']),
      worklist('c', ['possible', 'possible', 'possible']),
    ];
    expect(pickFeatured([entry('a'), entry('b'), entry('c')], worklists)).toEqual({
      ...entry('b'),
      gate: 'possible',
    });
  });

  it('skips shortlist entries without a worklist', () => {
    const worklists = [worklist('b', ['clear', 'clear', 'clear'])];
    expect(pickFeatured([entry('missing'), entry('b')], worklists).entityId).toBe('b');
  });

  it('matches the category as well as the brand', () => {
    const worklists = [worklist('b', ['clear', 'clear', 'clear'])];
    expect(() => pickFeatured([{ entityId: 'b', categoryKey: 'other' }], worklists)).toThrow(
      FeaturedGateError,
    );
  });

  it('needs a quote and two checklist items as well as three gaps', () => {
    const noQuotes = worklist('a', ['clear', 'clear', 'clear']);
    noQuotes.gaps = noQuotes.gaps.map((gap) => ({ ...gap, quotes: [] }));
    const oneAction = {
      ...worklist('b', ['clear', 'clear', 'clear']),
      actions: template.actions.slice(0, 1),
    };
    const fine = worklist('c', ['possible', 'possible', 'possible']);
    const skipped: [string, string][] = [];
    const pick = pickFeatured(
      [entry('missing'), entry('a'), entry('b'), entry('c')],
      [noQuotes, oneAction, fine],
      (skippedEntry, reason) => skipped.push([skippedEntry.entityId, reason]),
    );
    expect(pick).toEqual({ ...entry('c'), gate: 'possible' });
    expect(skipped).toEqual([
      ['missing', 'not_covered'],
      ['a', 'no_quote'],
      ['b', 'too_few_actions'],
    ]);
  });

  it('never counts a retired question toward the gate', () => {
    const retiredOne = worklist('a', ['clear', 'clear', 'clear']);
    const [first, ...rest] = retiredOne.gaps;
    if (first === undefined) throw new Error('worklist has gaps');
    retiredOne.gaps = [{ ...first, question: { ...first.question, state: 'retired' } }, ...rest];
    const skipped: string[] = [];
    expect(() =>
      pickFeatured([entry('a')], [retiredOne], (_, reason) => skipped.push(reason)),
    ).toThrow(FeaturedGateError);
    expect(skipped).toEqual(['too_few_gaps']);
  });

  it('throws a typed error when nothing passes', () => {
    const worklists = [worklist('a', ['clear', 'possible']), worklist('b', [])];
    expect(() => pickFeatured([entry('a'), entry('b')], worklists)).toThrow(FeaturedGateError);
    expect(() => pickFeatured([], worklists)).toThrow(/featured-case gate failed/u);
  });
});
