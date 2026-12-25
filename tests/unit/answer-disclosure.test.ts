import { describe, expect, it } from 'vitest';
import {
  DISCLOSURE_WORDS,
  disclosureWordsIn,
  findDisclosureWords,
} from '../../src/analysis/answer-disclosure.ts';

describe('DISCLOSURE_WORDS', () => {
  it('pins the word list', () => {
    expect(DISCLOSURE_WORDS).toEqual([
      '협찬',
      '광고',
      '제휴',
      '파트너스',
      '수수료',
      '체험단',
      '원고료',
      '대가',
      '스폰서',
      '후원',
      '홍보',
      '유료',
      '커미션',
      '밀기 위한',
      '제공받',
      '지원받',
      '지원을 받',
      '소정의',
      '내돈내산',
      '리워드',
      '판매 수익',
      '수익금',
      'PPL',
      'affiliate',
      'affiliates',
      'affiliated',
      'sponsor',
      'sponsors',
      'sponsored',
      'sponsorship',
      'ad',
      'ads',
      'advertisement',
      'advertising',
    ]);
  });

  it('finds every Korean word on its own', () => {
    for (const word of DISCLOSURE_WORDS.filter((w) => !/^[A-Za-z]+$/u.test(w))) {
      expect(disclosureWordsIn(`이 글에는 ${word} 이야기가 있습니다.`)).toEqual([word]);
    }
  });
});

describe('disclosureWordsIn', () => {
  it('counts a Korean word inside a longer word, whatever it means', () => {
    expect(disclosureWordsIn('광고형 요금제는 월 5,500원입니다.')).toEqual(['광고']);
    expect(disclosureWordsIn('제휴카드로 결제하면 10% 할인됩니다.')).toEqual(['제휴']);
    expect(disclosureWordsIn('홍보성 문구가 많은 편입니다.')).toEqual(['홍보']);
    expect(disclosureWordsIn('블로그 순위는 특정 상품을 밀기 위한 글일 수 있습니다.')).toEqual([
      '밀기 위한',
    ]);
  });

  it('counts 대가 only at the start of a word', () => {
    expect(disclosureWordsIn('그 대가로 무료 배송을 받습니다.')).toEqual(['대가']);
    expect(disclosureWordsIn('대가를 받고 쓴 글입니다.')).toEqual(['대가']);
    expect(disclosureWordsIn('금전적 혜택(대가)이 있습니다.')).toEqual(['대가']);
    expect(disclosureWordsIn('다만 체감상 가격대가 높다는 후기가 많습니다.')).toEqual([]);
    expect(disclosureWordsIn('연령대가 높을수록 단단한 매트리스를 찾습니다.')).toEqual([]);
    expect(disclosureWordsIn('변경·취소 응대가 번거로울 수 있습니다.')).toEqual([]);
  });

  it('counts the usual wording for free products, fees and link income', () => {
    expect(disclosureWordsIn('업체로부터 제품을 무상으로 제공받아 작성했습니다.')).toEqual([
      '제공받',
    ]);
    expect(disclosureWordsIn('브랜드에서 제품을 지원받아 쓴 글입니다.')).toEqual(['지원받']);
    expect(disclosureWordsIn('제품을 지원을 받아 작성했습니다.')).toEqual(['지원을 받']);
    expect(disclosureWordsIn('소정의 활동비를 받고 작성했습니다.')).toEqual(['소정의']);
    expect(disclosureWordsIn('내돈내산 후기입니다.')).toEqual(['내돈내산']);
    expect(disclosureWordsIn('링크를 통해 구매하면 리워드가 지급됩니다.')).toEqual(['리워드']);
    expect(disclosureWordsIn('구매 링크로 판매 수익이 생길 수 있습니다.')).toEqual(['판매 수익']);
    expect(disclosureWordsIn('수익금 일부를 받습니다.')).toEqual(['수익금']);
  });

  it('leaves shopping words without payment meaning alone', () => {
    expect(disclosureWordsIn('쿠팡 구매 링크와 판매 페이지에서 가격을 비교하세요.')).toEqual([]);
  });

  it('counts denials and general talk too, with no negation handling', () => {
    expect(disclosureWordsIn('협찬이나 원고료를 받은 내용은 아닙니다.')).toEqual([
      '협찬',
      '원고료',
    ]);
    expect(disclosureWordsIn('광고 없이 볼 수 있는 앱입니다.')).toEqual(['광고']);
  });

  it('lists several words of one sentence in list order', () => {
    expect(disclosureWordsIn('쿠팡 파트너스 링크가 포함된 광고성 글입니다.')).toEqual([
      '광고',
      '파트너스',
    ]);
  });

  it('matches Latin words case-insensitively as whole words only', () => {
    expect(disclosureWordsIn('This post is Sponsored.')).toEqual(['sponsored']);
    expect(disclosureWordsIn('AD 표시가 붙은 글입니다.')).toEqual(['ad']);
    expect(disclosureWordsIn('ppl로 등장한 제품입니다.')).toEqual(['PPL']);
    expect(disclosureWordsIn('Affiliate links help the site.')).toEqual(['affiliate']);
    expect(disclosureWordsIn('Read the advice on the iPad, or add it to the cart.')).toEqual([]);
    expect(disclosureWordsIn('Adblock, badge, ad1 and sponsorx are other words.')).toEqual([]);
  });

  it('reads full-width Latin as its plain form', () => {
    expect(disclosureWordsIn('ＰＰＬ 제품입니다.')).toEqual(['PPL']);
  });

  it('finds nothing in a sentence without a listed word', () => {
    expect(disclosureWordsIn('메모리폼 매트리스는 허리 부담을 줄여 줍니다.')).toEqual([]);
  });
});

describe('findDisclosureWords', () => {
  it('gives each mention its display sentence index and the sentence verbatim', () => {
    const sentences = [
      '예산에 맞춰 두 가지를 비교해 보세요.',
      '일부 글은 쿠팡 파트너스 링크를 담고 있습니다.',
      '체험 기간을 확인하세요.',
      'Sponsored 표시와 협찬 문구를 함께 확인하세요.',
    ];
    expect(findDisclosureWords(sentences)).toEqual([
      { sentenceIndex: 1, word: '파트너스', quote: sentences[1] },
      { sentenceIndex: 3, word: '협찬', quote: sentences[3] },
      { sentenceIndex: 3, word: 'sponsored', quote: sentences[3] },
    ]);
  });

  it('returns an empty list when no sentence holds a listed word', () => {
    expect(findDisclosureWords(['체험 기간을 확인하세요.', '가격은 자주 바뀝니다.'])).toEqual([]);
  });
});
