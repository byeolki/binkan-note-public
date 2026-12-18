import { describe, expect, it } from 'vitest';
import {
  hostLabels,
  partialSearchKeys,
  searchBrands,
  searchKeys,
  singleDestination,
  type SearchEntry,
  type SearchIndex,
} from '../../src/components/search.ts';

function entry(id: string, name: string, hosts: string[] = []): SearchEntry {
  const input = { name, aliases: [name], hosts };
  return {
    id,
    name,
    keys: searchKeys(input),
    partialKeys: partialSearchKeys(input),
    hosts,
    categories: [{ key: 'cafes', nameKo: '카페', rank: 1, path: `/b/${id}/cafes/` }],
  };
}

// The brands of the earlier hand-made fixture the review tried the uncovered state on.
const INDEX: SearchIndex = {
  entries: [
    entry('s1', '달빛제과', ['dalbit-bakery.co.kr']),
    entry('s2', '소금빵공방', ['sogeum-workshop.com']),
    entry('s3', '모퉁이커피'),
    entry('s4', '구름다방', ['gureum-dabang.co.kr']),
    entry('s5', '별빛젤라또'),
    entry('s6', '숲속베이글', ['supsok-bagel.kr']),
  ],
  categories: [{ key: 'cafes', nameKo: '카페 및 베이커리', brandCount: 6 }],
  coveredTopN: 30,
};

function nearestNames(query: string): string[] {
  const result = searchBrands(INDEX, query);
  if (result.kind !== 'uncovered') throw new Error(`expected uncovered, got ${result.kind}`);
  return result.nearest.map((item) => item.name);
}

describe('uncovered state (D3)', () => {
  it.each(['이디야커피', '메가커피', '런던베이글'])(
    '%s suggests no brand that only shares a generic suffix',
    (query) => {
      expect(nearestNames(query)).toEqual([]);
    },
  );

  it('a one-edit near miss suggests the brand', () => {
    expect(nearestNames('구름다빵')).toEqual(['구름다방']);
  });

  it('a one-character query asks for two characters, even when a brand contains it', () => {
    expect(searchBrands(INDEX, '빵')).toEqual({ kind: 'too_short' });
  });
});

describe('category names and empty queries (C5)', () => {
  it.each(['카페', '베이커리', ' 카페 '])('"%s" names a covered category, not a brand', (query) => {
    expect(searchBrands(INDEX, query)).toEqual({
      kind: 'category',
      categories: [{ key: 'cafes', nameKo: '카페 및 베이커리', brandCount: 6 }],
    });
  });

  it('a brand match wins over a category match', () => {
    expect(searchBrands(INDEX, '구름다방').kind).toBe('match');
  });

  it('a brand match on a query that also names a category carries the category (F6)', () => {
    const index: SearchIndex = { ...INDEX, entries: [...INDEX.entries, entry('s7', '카페온')] };
    const result = searchBrands(index, '카페');
    if (result.kind !== 'match') throw new Error(`expected match, got ${result.kind}`);
    expect(result.entries.map((item) => item.name)).toEqual(['카페온']);
    expect(result.categories).toEqual([
      { key: 'cafes', nameKo: '카페 및 베이커리', brandCount: 6 },
    ]);
    expect(singleDestination(result)).toBeNull();
  });

  it('a brand match without a category name carries none and can jump to the brand', () => {
    const result = searchBrands(INDEX, '구름다방');
    if (result.kind !== 'match') throw new Error(`expected match, got ${result.kind}`);
    expect(result.categories).toEqual([]);
    expect(singleDestination(result)).toBe('/b/s4/cafes/');
  });

  it('an empty or blank query is empty', () => {
    expect(searchBrands(INDEX, '')).toEqual({ kind: 'empty' });
    expect(searchBrands(INDEX, '   ')).toEqual({ kind: 'empty' });
  });
});

describe('host keys (V6)', () => {
  it('drops the public suffix from partial keys and keeps the full host for exact keys', () => {
    expect(hostLabels('www.gureum-dabang.co.kr')).toBe('gureum-dabang');
    expect(hostLabels('m.shop.example.com')).toBe('m.shop.example');
    expect(hostLabels('co.kr')).toBe('');
    const gureum = INDEX.entries[3];
    expect(gureum?.keys).toContain('gureumdabangcokr');
    expect(gureum?.partialKeys).not.toContain('gureumdabangcokr');
    expect(gureum?.partialKeys).toContain('gureumdabang');
  });

  it.each(['co', 'kr', 'com'])('a suffix piece "%s" matches no brand', (query) => {
    expect(searchBrands(INDEX, query).kind).toBe('uncovered');
  });

  it('a bare suffix shares no host, a full host still matches exactly', () => {
    expect(nearestNames('co.kr')).toEqual([]);
    const exact = searchBrands(INDEX, 'https://www.gureum-dabang.co.kr/menu');
    expect(exact.kind === 'match' && exact.entries.map((item) => item.id)).toEqual(['s4']);
  });

  it('a partial host label still matches', () => {
    const partial = searchBrands(INDEX, 'supsok');
    expect(partial.kind === 'match' && partial.entries.map((item) => item.id)).toEqual(['s6']);
  });

  it.each(['gureum.co', 'gureum-dabang.co', 'www.gureum-dabang.co'])(
    'a partly typed host "%s" matches live through its labels',
    (query) => {
      const result = searchBrands(INDEX, query);
      expect(result.kind === 'match' && result.entries.map((item) => item.id)).toEqual(['s4']);
    },
  );

  it('another host on a brand domain is suggested as the same host', () => {
    expect(nearestNames('order.gureum-dabang.co.kr')).toEqual(['구름다방']);
  });
});
