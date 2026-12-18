import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  aliasTerms,
  brandTerms,
  hasUsableTerms,
  matchBrands,
  normalizeForMatch,
  prepareTerms,
  prepareText,
  type BrandTerms,
  type MentionMatch,
} from '../../src/analysis/mention.ts';

function terms(name: string, aliases: string[] = []) {
  return prepareTerms(aliasTerms({ name, aliases }));
}

function brand(id: string, rawTerms: string[]): BrandTerms {
  return { id, terms: prepareTerms(rawTerms) };
}

function matchOne(text: string, matchTerms: BrandTerms['terms']): MentionMatch {
  const result = matchBrands(prepareText(text), [{ id: 'b', terms: matchTerms }]).get('b');
  if (!result) throw new Error('missing brand');
  return result;
}

function mentions(text: string, matchTerms: BrandTerms['terms']): boolean {
  return matchOne(text, matchTerms).matchedChars > 0;
}

describe('alias terms', () => {
  it('adds the name without its parenthetical qualifier', () => {
    expect(aliasTerms({ name: '청년다방 (떡볶이 프랜차이즈)' })).toEqual([
      '청년다방 (떡볶이 프랜차이즈)',
      '청년다방',
    ]);
  });

  it('strips 주식회사, ㈜ and (주) and keeps API aliases', () => {
    expect(aliasTerms({ name: '㈜이디야', aliases: ['주식회사 이디야', 'EDIYA'] })).toEqual([
      '㈜이디야',
      '이디야',
      '주식회사 이디야',
      'EDIYA',
    ]);
  });

  it('always keeps the name first, even a short one', () => {
    expect(aliasTerms({ name: 'CU', aliases: null })[0]).toBe('CU');
  });
});

describe('normalization', () => {
  it('applies NFKC, lowercase and strips spaces and punctuation', () => {
    expect(normalizeForMatch('Paul  Bassett·폴 바셋!')).toBe('paulbassett폴바셋');
    expect(normalizeForMatch('ＡＢＣ')).toBe('abc');
  });
});

describe('matcher', () => {
  it('matches Hangul aliases regardless of spacing', () => {
    const merged = terms('성심당');
    expect(mentions('대전 성심 당 본점에 가 보세요', merged)).toBe(true);
    expect(mentions('대전의 이성당', merged)).toBe(false);
  });

  it('matches parenthetical names by their plain part', () => {
    expect(mentions('청년다방 떡볶이가 인기', terms('청년다방 (떡볶이 프랜차이즈)'))).toBe(true);
  });

  it('needs ASCII word boundaries for Latin aliases', () => {
    const latin = terms('폴바셋', ['Paul Bassett']);
    expect(mentions('I like Paul Bassett coffee', latin)).toBe(true);
    expect(mentions('paul-bassett.example', latin)).toBe(true);
    const ediya = terms('이디야', ['EDIYA']);
    expect(mentions('EDIYA커피', ediya)).toBe(true);
    expect(mentions('remediyable', ediya)).toBe(false);
  });

  it('drops aliases shorter than 2 Hangul syllables or 3 Latin letters', () => {
    expect(prepareTerms(['CU', '빽', 'GS25']).map((term) => term.term)).toEqual(['GS25']);
    expect(mentions('CU 편의점 앞', terms('CU'))).toBe(false);
  });

  it('flags a brand found only through stoplisted aliases as ambiguous', () => {
    const toss = terms('토스', ['Toss']);
    expect(matchOne('토스 앱으로 송금', toss)).toMatchObject({ matchedChars: 2, ambiguous: true });
    const kyochon = prepareTerms(['교촌치킨', '교촌']);
    expect(matchOne('교촌치킨 허니콤보', kyochon)).toMatchObject({
      matchedChars: 4,
      ambiguous: false,
    });
    expect(matchOne('교촌 허니콤보', kyochon).ambiguous).toBe(true);
  });

  it('flags a term made only of stoplist entries, alone or run together', () => {
    const flags = prepareTerms(['토스', '삼성 하나', '토스뱅크', 'Max', 'Maxim']).map((term) => [
      term.term,
      term.isStoplisted,
    ]);
    expect(flags).toEqual([
      ['토스', true],
      ['삼성 하나', true],
      ['토스뱅크', false],
      ['Max', true],
      ['Maxim', false],
    ]);
  });

  it('counts each matched letter once, across overlapping Latin and Hangul terms', () => {
    const overlapping = prepareTerms(['스타벅스', '스타벅스코리아']);
    expect(matchOne('스타벅스 코리아와 스타벅스', overlapping).matchedChars).toBe(11);
    expect(matchOne('관련 없음', overlapping)).toMatchObject({ matchedChars: 0, ambiguous: false });
    expect(matchOne('BBQ치킨 황금올리브', prepareTerms(['BBQ치킨', 'BBQ'])).matchedChars).toBe(5);
  });

  it('keeps a multi-word Latin name inside one phrase', () => {
    const paris = terms('파리바게뜨', ['Paris Baguette']);
    expect(mentions('Paris Baguette 매장', paris)).toBe(true);
    expect(mentions('parisbaguette.co.kr', paris)).toBe(true);
    expect(mentions('Paris 여행 중에 먹은 프랑스 baguette', paris)).toBe(false);
    expect(mentions('In Paris.\n\n다음 문단에서 baguette 이야기', paris)).toBe(false);
    expect(mentions('Paris\nBaguette', paris)).toBe(false);
    const innOut = terms('인앤아웃', ['In-N-Out Burger']);
    expect(mentions('In-N-Out Burger is in LA', innOut)).toBe(true);
    expect(mentions('in n out burger', innOut)).toBe(true);
    expect(mentions('the inn outburger', innOut)).toBe(false);
  });

  it('needs digit boundaries for digit-only aliases', () => {
    const digits = prepareTerms(['1588']);
    expect(mentions('대표번호 1588 안내', digits)).toBe(true);
    expect(mentions('15880000번', digits)).toBe(false);
    expect(mentions('전화 21588', digits)).toBe(false);
  });
});

describe('several brands at once', () => {
  it('drops a match inside a longer match of another brand', () => {
    const brands = [brand('ma', ['마라공방']), brand('ra', ['라공방'])];
    const result = matchBrands(prepareText('마라공방 신메뉴'), brands);
    expect(result.get('ma')?.matchedChars).toBe(4);
    expect(result.get('ra')?.matchedChars).toBe(0);
    const alone = matchBrands(prepareText('라공방 본점'), brands);
    expect(alone.get('ra')?.matchedChars).toBe(3);
  });

  it('keeps both brands when their terms are the same length', () => {
    const result = matchBrands(prepareText('카페 A'), [
      brand('one', ['카페']),
      brand('two', ['카페']),
    ]);
    expect(result.get('one')?.matchedChars).toBe(2);
    expect(result.get('two')?.matchedChars).toBe(2);
  });

  it('returns spans that index the normalized text, spaces included', () => {
    const prepared = prepareText('대전 성심 당 본점');
    const match = matchBrands(prepared, [brand('s', ['성심당'])]).get('s');
    const range = match?.spans[0];
    expect(range && prepared.normalized.slice(range.start, range.end)).toBe('성심 당');
  });

  it('reports a brand without usable terms', () => {
    expect(hasUsableTerms(brandTerms({ id: 'a', name: '합' }))).toBe(false);
    expect(hasUsableTerms(brandTerms({ id: 'b', name: '뮬(MULE)' }))).toBe(false);
    expect(hasUsableTerms(brandTerms({ id: 'c', name: '성심당' }))).toBe(true);
  });
});

function entityNames(value: unknown, names: Set<string>): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) entityNames(item, names);
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, child] of Object.entries(value)) {
      if (key === 'entities' && Array.isArray(child)) {
        for (const entity of child as unknown[]) {
          // Question results hold entity records; the real-answers fixture holds bare names.
          const name =
            typeof entity === 'string' ? entity : (entity as { name?: unknown } | null)?.name;
          if (typeof name === 'string') names.add(name);
        }
      }
      entityNames(child, names);
    }
  }
  return names;
}

function jsonFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return jsonFiles(path);
    return entry.name.endsWith('.json') ? [path] : [];
  });
}

describe('stoplist review', () => {
  it('lists short prepared terms from the fixtures for hand review', () => {
    const names = new Set<string>();
    for (const file of [
      ...jsonFiles('fixtures/raw/raw'),
      'tests/unit/fixtures/real-answers.json',
    ]) {
      entityNames(JSON.parse(readFileSync(file, 'utf8')), names);
    }
    const short = [...names]
      .flatMap((name) => prepareTerms(aliasTerms({ name })))
      .filter(
        (term) =>
          (term.kind === 'hangul' && term.normalized.length === 2) ||
          (term.kind === 'latin' && term.normalized.length === 3),
      )
      .map((term) => `${term.term}${term.isStoplisted ? ' (stoplisted)' : ''}`);
    console.info(`Short terms for stoplist review (${String(short.length)}):\n${short.join('\n')}`);
    expect(names.size).toBeGreaterThan(0);
  });
});
