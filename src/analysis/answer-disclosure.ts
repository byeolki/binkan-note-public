/**
 * Where an AI answer uses a disclosure word at all. There is no reading of meaning here on
 * purpose: a word in any sense ("광고 없는 요금제", "협찬은 받지 않았습니다", "제휴카드") counts as a
 * mention. Earlier phrase rules could not tell a remark about paid sources from denials and general
 * talk with the same words, so the measure only states which words appear. A broad list can then
 * only shrink the set of answers with no mention, which keeps "no listed word in this answer" a
 * literal, checkable statement.
 */

import type { DisclosureWordMention } from '@contracts/types.ts';

/**
 * Korean words matched anywhere, also inside longer words (광고형, 제휴카드, 홍보성), since every
 * occurrence is a mention: 협찬, 광고, 제휴, 파트너스, 수수료, 체험단, 원고료, 대가, 스폰서, 후원,
 * 홍보, 유료, 커미션, the phrase 밀기 위한 ("특정 상품을 밀기 위한 글", a 2026-12-20 answer that
 * calls its sources promotional without any of the words), and the common review wording for
 * free products, fees and link income: 제공받, 지원받, 지원을 받, 소정의, 내돈내산, 리워드, 판매 수익,
 * 수익금. Shopping words such as 쿠팡 or 구매 링크 stay out, because they name a store rather
 * than a payment or a promotion. Latin words (PPL, affiliate, sponsor, ad and their usual
 * inflections) match case-insensitively as whole words only, so "ad" is not found in "advice",
 * "read" or "iPad". 대가 alone matches only at the start of a word: "그 대가로" and "대가를 받고"
 * count, but 가격대가, 연령대가 and 응대가 (a noun ending in 대 plus the particle 가) do not. A
 * sentence with several listed words gives one mention per word, in list order.
 */
export const DISCLOSURE_WORDS: readonly string[] = [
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
];

const LATIN_WORD = /^[A-Za-z]+$/u;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

// Korean words that are common endings of other words plus a particle (가격대 + 가), where
// matching inside a word would mark letters that hold the word in no sense.
const WORD_START_ONLY: ReadonlySet<string> = new Set(['대가']);

/**
 * How a listed word is found in an NFKC-normalized sentence. The question page marks a mention
 * with this same pattern, so the marked letters are always the ones that were counted.
 */
export function disclosureWordPattern(word: string): RegExp {
  const escaped = escapeRegExp(word);
  // A Latin word must not touch another Latin letter or digit; Hangul right after it is a
  // particle ("PPL로"), so the word still stands on its own.
  if (LATIN_WORD.test(word)) return new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, 'iu');
  return WORD_START_ONLY.has(word)
    ? new RegExp(`(?<![가-힣])${escaped}`, 'u')
    : new RegExp(escaped, 'u');
}

const WORD_PATTERNS: readonly { word: string; pattern: RegExp }[] = DISCLOSURE_WORDS.map(
  (word) => ({ word, pattern: disclosureWordPattern(word) }),
);

/** The listed words one sentence contains, in list order. */
export function disclosureWordsIn(sentence: string): string[] {
  const text = sentence.normalize('NFKC');
  return WORD_PATTERNS.filter(({ pattern }) => pattern.test(text)).map(({ word }) => word);
}

/**
 * Every listed word in an answer, sentence by sentence; empty when the answer uses none.
 *
 * @param sentences The answer's display sentences (`answerSentences`), so each index points at
 *   the sentence the question page shows and `quote` is that sentence verbatim.
 */
export function findDisclosureWords(sentences: readonly string[]): DisclosureWordMention[] {
  return sentences.flatMap((quote, sentenceIndex) =>
    disclosureWordsIn(quote).map((word) => ({ sentenceIndex, word, quote })),
  );
}
