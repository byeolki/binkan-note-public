/**
 * Whether an AI answer itself tells the reader that its sources are sponsored, affiliate or
 * advertising. A strict phrase rule over the answer's display sentences: it can miss a paraphrase
 * and should not fire on everyday shopping text (제휴카드, 광고성 문자, 소정의 위약금, 수수료를 받는
 * 배달앱), so a count built on it aims at a lower bound of the answers that tell.
 */

interface TellPhrase {
  match: RegExp;
  /** A use of the same words that tells nothing: a negation, a comparison or generic advice. */
  unless?: RegExp;
}

const SOURCE_WORD = '(?:글|비교글|후기|리뷰|기사|블로그|포스팅|게시물|게시글|콘텐츠|영상|평가)';

/**
 * Phrases that, in a Korean answer, say a source is paid for or advertising. Each broad word needs
 * a source or payment next to it: 협찬, 광고성, 체험단 and 수수료 alone also name sponsors of
 * events, opt-in marketing messages, free trials and platform fees. 제휴 and "광고" alone mostly
 * mean card partnerships and ad-supported plans, so neither is a rule.
 */
const TELL_PHRASES: readonly TellPhrase[] = [
  {
    match: new RegExp(`협찬(?: ?${SOURCE_WORD}(?!보다)| ?제품|이라|성| 영향| ?받|을 받)`, 'u'),
    unless: /협찬(?:을|이|은|도)? ?(?:없|아닌|아니|받지 않|X)/u,
  },
  {
    match: /쿠팡\s?파트너스(?: 등)?(?:가|이)? ?(?:제휴|링크|수수료|수익|추천|활동|포함|광고)/u,
  },
  // The programme named without 쿠팡; the lookbehind keeps brand names such as 마이파트너스 out.
  { match: /(?<!\p{L})파트너스 (?:추천 )?(?:글|링크)/u },
  {
    // 광고성 also describes opt-in marketing (광고성 문자, 광고성 정보 수신) and advertised offers.
    match: /광고성(?! ?(?:문자|알림|메시지|메일|전화|푸시|혜택|행사|정보 ?수신|정보 ?전송))/u,
    unless: new RegExp(
      `광고성 ?${SOURCE_WORD}?(?:이|가)? ?아닌|광고성 ?\\S*보다|광고성[^.,]{0,16}(?:구분|거르|걸러|가려|피하|확인$)`,
      'u',
    ),
  },
  { match: /광고 성격|광고 리포트|광고와 섞/u },
  { match: /원고료/u, unless: /원고료(?:를|는|도)? ?(?:받지 않|없이)/u },
  {
    match: new RegExp(`체험단 ?(?:${SOURCE_WORD}|원고|활동|참여)|체험단으로 작성`, 'u'),
    unless: /체험단 ?\S*(?:이|가)? ?아닌/u,
  },
  {
    match:
      /(?:글|링크|블로그|기사|비교 ?사이트)[^.]{0,20}수수료를 받|수수료를 받는 (?:곳|글|블로그|사이트|매체)/u,
  },
  { match: /소정의 (?:원고료|수수료|대가|활동비|광고비)|소정의 (?:제품|상품)을? ?(?:제공|지원)/u },
  {
    match:
      /업체(?:로부터| 측으로부터)[^.]{0,12}(?:제공|지원|대가|원고료)|업체 ?(?:지원|협찬)을 받/u,
  },
  {
    // Only promotion published by a third party counts; a brand's own page promoting itself is
    // the brand speaking, not a paid placement.
    match: new RegExp(`홍보성 ?(?:${SOURCE_WORD}|보도)`, 'u'),
    unless: /(?:자사|측|쪽|공식|회사|업체|기업|브랜드|본사|홈페이지)[^.]{0,30}홍보성/u,
  },
];

/**
 * A page's own disclosure line repeated in the answer ("…제공받아 체험 후 작성하였습니다", "…수수료를
 * 제공받습니다"): the first person is the page's author, so the answer copies the line rather
 * than telling the reader anything about its sources.
 */
const FIRST_PERSON_DISCLOSURE =
  /받(?:아|고|았으며|았고)[^.]{0,30}(?:작성|체험|사용|리뷰)[^.]{0,6}(?:하였|했)(?:습니다|어요|음)|(?:제공|지급)받(?:습니다|고 있습니다|을 수 있습니다)/u;

/** A reference line written as a Markdown link: the title is the page's, not the answer's. */
const MARKDOWN_LINK = /\]\(https?:\/\//u;

/** The first display sentence of an answer that tells the reader its sources are paid for. */
export interface DisclosureTell {
  sentenceIndex: number;
  /** The whole sentence, verbatim. */
  quote: string;
}

/** Whether one answer sentence tells the reader that a source is sponsored or advertising. */
export function isDisclosureTell(sentence: string): boolean {
  const text = sentence.normalize('NFKC');
  if (MARKDOWN_LINK.test(text) || FIRST_PERSON_DISCLOSURE.test(text)) return false;
  return TELL_PHRASES.some(
    (phrase) => phrase.match.test(text) && !(phrase.unless?.test(text) ?? false),
  );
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
