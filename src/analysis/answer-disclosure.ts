/**
 * Whether an AI answer itself tells the reader that its sources are sponsored, affiliate or
 * advertising. A strict phrase rule over the answer's display sentences: it can miss a paraphrase
 * and should not fire on everyday shopping text (제휴카드, 광고성 문자, 소정의 위약금, 수수료를 받는
 * 배달앱), so a count built on it aims at a lower bound of the answers that tell. It cannot tell
 * a remark on the answer's own sources from general talk about sponsored posts that names a
 * medium ("체험단 후기를 쓰면 할인해 줍니다"); derive logs every counted sentence for that reason.
 */

interface TellPhrase {
  match: RegExp;
  /**
   * A use of the same words that tells nothing: a negation, a comparison or generic advice. It is
   * tested against the whole sentence, so a negated use early in a sentence also cancels a real
   * use later in it; that errs towards missing a tell.
   */
  unless?: RegExp;
}

/** A medium word written right after a trigger word (협찬 영상, 광고성 블로그). */
const SOURCE_WORD =
  '(?:글|비교글|후기|리뷰|기사|블로그|포스팅|게시물|게시글|콘텐츠|영상|평가|리포트)';

/**
 * A source medium named anywhere in the sentence: the medium words of SOURCE_WORD plus 보도,
 * 출처, 자료, 목록, 순위, 링크 and 비교 사이트. Bare 사이트 is left out because 예약 사이트 and
 * 쇼핑 사이트 are shops, not sources. 글 counts only as its own word or in 비교글, 순위글,
 * 소개글, 추천글 and 블로그글 (not in 구글 or 글로벌), and 리뷰 or 후기 not before 이벤트, which is
 * a shop promotion.
 */
const SOURCE_MEDIUM =
  /(?:(?<!\p{L})|비교|순위|소개|추천|블로그)글|(?:후기|리뷰)(?! ?이벤트)|기사|블로그|포스팅|게시물|게시글|콘텐츠|영상|평가|리포트|보도|출처|자료|목록|순위|링크|비교 ?사이트/u;

/**
 * A sentence about ads a service shows or how to control them (settings, blocking, opt-in,
 * ad-free plans, ads that disappear): those are the service's own ads, not the answer's sources.
 */
const AD_EXPOSURE_CONTROL = /설정|차단|수신|요금제|프리미엄|시청|노출|사라지|사라집/u;

/**
 * Phrases that, in a Korean answer, say a source is paid for or advertising. A sentence counts
 * only when it names a source medium (SOURCE_MEDIUM) as well as one of these phrases, so every
 * trigger word needs a source in the same sentence: 협찬, 체험단, 쿠팡 파트너스, 수수료, 원고료,
 * 업체로부터 and 업체에서 alone also name event sponsors, free trials, side jobs, platform fees
 * and quotes. 광고성 counts only before a medium or a word that describes content (an allow
 * list) or as a predicate (광고성인, 광고성으로), since it also describes opt-in marketing,
 * banners and app ads. 제휴 and "광고" alone mostly mean card partnerships and ad-supported
 * plans, so neither is a rule.
 */
const TELL_PHRASES: readonly TellPhrase[] = [
  {
    match: new RegExp(
      `협찬(?: ?${SOURCE_WORD}(?!보다)| ?제품|이라|성| 영향| ?받|을 받|으로 작성)`,
      'u',
    ),
    unless: /협찬(?:을|이|은|도)? ?(?:없|아닌|아니|받지 않|X)/u,
  },
  {
    match:
      /쿠팡\s?파트너스(?: 등)?(?:가|이)? ?(?:제휴|링크|수수료|수익|추천|활동|포함|광고)|쿠팡\s?파트너스(?:로|를 통해) ?수익/u,
  },
  // The programme named without 쿠팡; the lookbehind keeps brand names such as 마이파트너스 out.
  { match: /(?<!\p{L})파트너스 (?:추천 )?(?:글|링크)/u },
  {
    match: new RegExp(
      `광고성 ?(?:${SOURCE_WORD}|비교|추천|순위|목록|내용|수치|표현|성격|여부|정보(?:일|가|이|로|를 담))|광고성(?:인|으로|이 짙)`,
      'u',
    ),
    // A checklist line ("… 광고성 후기 구분") is advice with no verb, not a remark on the sources.
    unless: new RegExp(
      `광고성 ?${SOURCE_WORD}?(?:이|가)? ?아닌|광고성 ?\\S{0,10}보다|광고성[^.,]{0,16}(?:구분|확인)$`,
      'u',
    ),
  },
  // 광고 성격 and 광고와 섞 count only in the hedged forms (광고 성격이 있다, 광고와 섞일 수):
  // "광고 성격의 중간 광고" and "광고와 섞여 나오는 목록" describe an app.
  { match: /광고 성격이 ?(?:있|섞|짙|강)|광고 리포트|광고와 섞(?:일|여 있|였)/u },
  {
    match: /원고료(?:를|도)? ?(?:받|제공|지급)|원고료가 지급/u,
    unless: /원고료(?:를|는|도|가)? ?(?:받지 않|없이|아닌)/u,
  },
  {
    // 체험단 활동 or 참여 counts only as the basis of a post (…으로, … 조건), not as something to do.
    match: new RegExp(
      `체험단 ?${SOURCE_WORD}|체험단 ?(?:원고|활동|참여)(?:으로|로| 조건|의 일환)|체험단으로 작성`,
      'u',
    ),
    unless: /체험단 ?\S{0,10}(?:이|가)? ?아닌/u,
  },
  { match: /수수료를 받는 (?:곳|글|블로그|사이트|매체)/u },
  { match: /(?:광고비|대가)를 받(?:고|은|아)/u },
  {
    match: /소정의 (?:원고료|수수료|대가|활동비|광고비)|소정의 (?:제품|상품)을? ?(?:제공|지원)받/u,
  },
  {
    match:
      /업체(?:로부터| 측으로부터|에서)[^.]{0,12}(?:제공받|지원받|대가|원고료|받아 작성|받고 작성|받고 쓴)|업체 ?(?:지원|협찬)을 받/u,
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
 * than telling the reader anything about its sources. Anchored to the sentence end, so an answer
 * that reports such a line ("…제공받습니다라는 문구를 달고 있습니다") still counts.
 */
const FIRST_PERSON_DISCLOSURE =
  /(?:받(?:아|고|았으며|았고)[^.]{0,30}(?:작성|체험|사용|리뷰)[^.]{0,6}(?:하였|했)(?:습니다|어요|음)|(?:제공|지급)받(?:습니다|고 있습니다|을 수 있습니다))\.?$/u;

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
  const text = sentence.normalize('NFKC').trim();
  if (!SOURCE_MEDIUM.test(text) || AD_EXPOSURE_CONTROL.test(text) || MARKDOWN_LINK.test(text)) {
    return false;
  }
  if (FIRST_PERSON_DISCLOSURE.test(text)) return false;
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
