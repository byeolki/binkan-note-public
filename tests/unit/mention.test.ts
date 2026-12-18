import { describe, expect, it } from 'vitest';
import {
  aliasTerms,
  matchMention,
  mentions,
  normalizeForMatch,
  prepareTerms,
} from '../../src/analysis/mention.ts';

function terms(name: string, aliases: string[] = []) {
  return prepareTerms(aliasTerms({ name, aliases }));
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
    const coffee = terms('커피', ['The Coffee']);
    expect(matchMention('커피 한 잔', coffee)).toEqual({ matchedChars: 2, ambiguous: true });
    const mixed = prepareTerms(['카페', '카페베네']);
    expect(matchMention('카페베네 매장', mixed)).toEqual({ matchedChars: 4, ambiguous: false });
  });

  it('counts each matched character once', () => {
    const overlapping = prepareTerms(['스타벅스', '스타벅스코리아']);
    expect(matchMention('스타벅스 코리아와 스타벅스', overlapping).matchedChars).toBe(11);
    expect(matchMention('관련 없음', overlapping)).toEqual({ matchedChars: 0, ambiguous: false });
  });
});
