/**
 * Whether an AI answer itself tells the reader that its sources are sponsored, affiliate or
 * advertising. A strict phrase rule over the answer's display sentences: it can miss a paraphrase
 * but should not fire on everyday words such as 제휴카드, 광고형 요금제 or 가격대가, so a count built
 * on it is a lower bound of the answers that tell.
 */

/**
 * Phrases that, in a Korean answer, say a source is paid for or promotional. Kept narrow on
 * purpose: 제휴 and 광고 alone mostly mean card partnerships and ad-supported plans, and "제휴 상품"
 * also names a shop's partner products, so none of them is a rule on its own.
 */
const TELL_PHRASES: readonly RegExp[] = [
  /협찬/u,
  /쿠팡\s?파트너스/u,
  // The programme named without 쿠팡; the lookbehind keeps brand names such as 마이파트너스 out.
  /(?<!\p{L})파트너스 (?:추천 )?(?:글|링크)/u,
  /광고성|광고 성격|광고 리포트|광고와 섞/u,
  /원고료/u,
  /체험단/u,
  /수수료를 받/u,
  /소정의/u,
  /업체로부터/u,
  /홍보성/u,
  // "a post written to push one product": the same warning as 광고성 without the word.
  /특정 (?:상품|제품|브랜드|업체|플랫폼|회사)[을를]? ?(?:밀|띄우)/u,
];

/** The first display sentence of an answer that tells the reader its sources are paid for. */
export interface DisclosureTell {
  sentenceIndex: number;
  /** The whole sentence, verbatim. */
  quote: string;
}

/** Whether one answer sentence tells the reader that a source is sponsored or advertising. */
export function isDisclosureTell(sentence: string): boolean {
  const text = sentence.normalize('NFKC');
  return TELL_PHRASES.some((phrase) => phrase.test(text));
}

/**
 * The first sentence that tells, or null when none does.
 *
 * @param sentences The answer's display sentences (`answerSentences`), so the index points at the
 *   sentence the question page shows.
 */
export function findDisclosureTell(sentences: readonly string[]): DisclosureTell | null {
  const sentenceIndex = sentences.findIndex(isDisclosureTell);
  const quote = sentences[sentenceIndex];
  return quote === undefined ? null : { sentenceIndex, quote };
}
