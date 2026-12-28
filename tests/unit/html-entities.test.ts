import { describe, expect, it } from 'vitest';
import { citedTitle } from '../../src/components/cited-title.ts';
import { decodeEntities } from '../../src/components/html-entities.ts';

describe('citedTitle', () => {
  it('decodes named entities', () => {
    expect(citedTitle('라프텔&middot;넷플릭스&middot;티빙 비교')).toBe('라프텔·넷플릭스·티빙 비교');
    expect(citedTitle('&lsquo;가성비&rsquo; 순위 &rarr; 1위 &bull; 2위&hellip;')).toBe(
      '‘가성비’ 순위 → 1위 • 2위…',
    );
  });

  it('decodes the Greek letter names a blog title uses as a separator', () => {
    expect(citedTitle('일본어공부앱추천&Iota;만화원서로 일본어 공부')).toBe(
      '일본어공부앱추천Ι만화원서로 일본어 공부',
    );
    expect(citedTitle('&Alpha;&Rho;&Sigma;&Omega; &alpha;&rho;&sigmaf;&sigma;&omega;')).toBe(
      'ΑΡΣΩ αρςσω',
    );
  });

  it('decodes decimal and hex entities', () => {
    expect(citedTitle('&#8216;추천&#8217; &#x2F; &#X2013;')).toBe('‘추천’ / –');
  });

  it('decodes &amp; last so an escaped entity stays as text', () => {
    expect(citedTitle('A &amp; B')).toBe('A & B');
    expect(citedTitle('&amp;lt;b&amp;gt; &amp;middot;')).toBe('&lt;b&gt; &middot;');
    expect(citedTitle('&amp;#39;')).toBe('&#39;');
  });

  it('keeps unknown entities, out-of-range code points and a lone ampersand as written', () => {
    expect(citedTitle('리뷰 & 비교 &unknown; &#0; &#x110000;')).toBe(
      '리뷰 & 비교 &unknown; &#0; &#x110000;',
    );
  });

  it('keeps pictographs, which only the steady block drops', () => {
    expect(citedTitle('✈️ 항공권 싸게 사는 법!')).toBe('✈️ 항공권 싸게 사는 법!');
  });

  it('leaves a missing title missing', () => {
    expect(citedTitle(null)).toBeNull();
    expect(citedTitle(undefined)).toBeNull();
  });
});

describe('decodeEntities on answer and pair sentences', () => {
  it('decodes the entities cited pages keep in pair sentences', () => {
    expect(decodeEntities("정부의 '실손24' 데이터를 연계&middot;분석하는")).toBe(
      "정부의 '실손24' 데이터를 연계·분석하는",
    );
    expect(decodeEntities("'365일&middot;24시간 실시간 보상 체계'")).toBe(
      "'365일·24시간 실시간 보상 체계'",
    );
    expect(decodeEntities('&lsquo;2026 한국소비자만족지수 1위&rsquo; 프랜차이즈')).toBe(
      '‘2026 한국소비자만족지수 1위’ 프랜차이즈',
    );
  });

  it('decodes the &amp; an answer text carries', () => {
    expect(decodeEntities('ScratchJr, Print &amp; Fridge · 코딩 입문')).toBe(
      'ScratchJr, Print & Fridge · 코딩 입문',
    );
    expect(decodeEntities('프리미엄 티 &amp; 디저트 브랜드')).toBe('프리미엄 티 & 디저트 브랜드');
  });

  it('decodes one level only, so &amp;amp; ends as the text &amp;', () => {
    expect(decodeEntities('티 &amp;amp; 디저트')).toBe('티 &amp; 디저트');
  });

  it('leaves plain text unchanged', () => {
    const text = '연계·분석하는 자동 산출 시스템 & 지급 속도';
    expect(decodeEntities(text)).toBe(text);
  });
});
