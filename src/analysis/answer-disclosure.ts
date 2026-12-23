/**
 * Whether an AI answer itself tells the reader that its sources are sponsored, affiliate or
 * advertising. A strict rule over the answer's display sentences: a sentence counts only when it
 * holds a tell phrase, names a source medium and points at the answer's own sources (위, 인용한,
 * 일부 기사 …; SOURCE_REFERENCE). A count built on it aims at a lower bound of the answers that
 * tell, and it misses by design:
 * - generic cautions with no pointer ("광고성 글도 섞여 있으니 순위만 보고 결정하지 마세요"), even
 *   when they are about the answer's sources;
 * - a sentence that refers to a source named in an earlier sentence ("다만 협찬 영상이라는 점을
 *   감안하세요"), since each sentence is read alone;
 * - paraphrases outside the phrase list.
 * It still counts general talk about sponsored posts that happens to carry a pointer ("일부 블로그는
 * 협찬을 받고 글을 씁니다"); derive logs every counted sentence for that reason.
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

/**
 * The end of a medium word: the sentence ends, a non-letter follows, or a particle, the plural
 * suffix or a copula starts (글이, 기사들, 블로그나, 평가로, 후기일, 콘텐츠여서, 후기입니다). Any
 * other letter means a longer word that only starts with the medium (기사님, 영상통화, 평가판,
 * 리뷰어, 글자, 글씨).
 */
const WORD_END = '(?=$|[^\\p{L}]|[들이가은는을를도의과와에만나라로으일인임입였여예다])';

/**
 * 글 as a word of its own or at the end of 비교글, 순위글, 소개글, 추천글 or 블로그글, so 구글 (a
 * letter before it) and 글로벌 (로벌 after it) are not 글.
 */
const GEUL = `(?:(?<!\\p{L})|비교|순위|소개|추천|블로그)글(?!로벌)${WORD_END}`;

/** A medium word written right after a trigger word (협찬 영상, 광고성 블로그). */
const SOURCE_WORD = `(?:${GEUL}|(?:후기|리뷰|기사|블로그|포스팅|게시물|게시글|콘텐츠|영상|평가|리포트)${WORD_END})`;

/** The medium words a source can be named by, each ending at a word end. */
const MEDIUM_NOUN = `(?:${GEUL}|(?:(?:후기|리뷰)(?! ?이벤트)|기사|블로그|포스팅|게시물|게시글|콘텐츠|영상|평가|리포트|보도|출처|자료|목록|순위|링크|비교 ?사이트)${WORD_END})`;

/**
 * A source medium named anywhere in the sentence: the medium words of SOURCE_WORD plus 보도,
 * 출처, 자료, 목록, 순위, 링크 and 비교 사이트, each only where the word ends (WORD_END), so 기사님,
 * 영상통화, 평가판, 리뷰어, 글자, 글씨 and 글로벌 do not count. Bare 사이트 is left out because 예약
 * 사이트 and 쇼핑 사이트 are shops, not sources. 글 counts only as its own word or in 비교글,
 * 순위글, 소개글, 추천글 and 블로그글 (not in 구글), and 리뷰 or 후기 not before 이벤트, which is a
 * shop promotion.
 */
const SOURCE_MEDIUM = new RegExp(MEDIUM_NOUN, 'u');

/** A medium named after 이 or 해당: MEDIUM_NOUN, 비교 글 with a space, and 조사 ("이 조사는"). */
const REFERRED_MEDIUM = `(?:${MEDIUM_NOUN}|비교 글|조사${WORD_END})`;

/**
 * One word without a particle before a medium word (추천 글, 비교 블로그): a word ending in 은, 는,
 * 이, 가, 을, 를, 의, 에 or 도 is a phrase of its own ("일부 매장은 블로그"), not a modifier.
 */
const NOUN_MODIFIER = '\\p{L}+(?<![은는이가을를의에도]) ';

/**
 * Words that point at the answer's own sources, required on top of a tell phrase and a medium:
 * - 위, 위의, 위에, 아래, 아래의 or 아래에 as a word of its own (not 순위, 위치, 위생, 위에서);
 * - 앞서 as a word of its own; 검색된 or 검색한; 인용한, 참고한, 찾은 or 찾아본; 출처;
 * - 이 or 해당 as a word of its own followed by a space and REFERRED_MEDIUM (a determiner, so
 *   the subject particle in 제품이 영상 does not count);
 * - 일부, 대부분, 상당수 or 다수 (optionally with 의, 가, 이, 는 or 도) as a word of its own right
 *   before a medium word, or with one NOUN_MODIFIER between (일부 기사, 다수의 블로그, 일부 추천
 *   글, 일부는 광고성 후기), or 몇 with an optional counter (개, 편, 건, 곳) right before one (몇
 *   편의 영상);
 * - a medium word or 검색 결과 right before 일부, 대부분, 상당수, 다수 or 몇, optionally with 들,
 *   a particle and 중, 중에는 or 중에서 between (자료 대부분, 출처 중 일부, 검색 결과 중 일부);
 *   this is the only place 검색 결과 counts.
 * A generic caution with none of these ("광고성 글도 섞여 있으니 순위만 보고 결정하지 마세요")
 * does not count, even when it is about the answer's sources; that is an accepted under-count.
 * Not seen either: a quantifier with more than one word, or a word with a particle, between it
 * and the medium ("대부분 판매 페이지나 광고성 비교글"), 이 with a word before the medium ("이 렌탈
 * 비교 글"), and pointers outside the list (이런, 여기서 본, 상위, 앞에서, bare 검색 결과).
 */
const SOURCE_REFERENCE = new RegExp(
  [
    '(?<!\\p{L})(?:위|아래)(?:의|에)?(?!\\p{L})',
    '(?<!\\p{L})앞서(?!\\p{L})',
    '검색(?:된|한)',
    '인용한|참고한|찾은|찾아본',
    '출처',
    `(?<!\\p{L})(?:이|해당) ${REFERRED_MEDIUM}`,
    `(?<!\\p{L})(?:일부|대부분|상당수|다수)(?:의|가|이|는|도)? ?(?:${NOUN_MODIFIER})?${MEDIUM_NOUN}`,
    `(?<!\\p{L})몇 ?(?:개|편|건|곳)?(?:의)? ?${MEDIUM_NOUN}`,
    `(?:${MEDIUM_NOUN}|검색 ?결과)(?:들)?(?:이|가|은|는|의)? ?(?:중(?:에는|에서)? ?)?(?:일부|대부분|상당수|다수|몇)`,
  ].join('|'),
  'u',
);

/**
 * A sentence about ads a service shows or how to control them (settings, blocking, opt-in,
 * ad-free plans, ads that disappear): those are the service's own ads, not the answer's sources.
 */
const AD_EXPOSURE_CONTROL = /설정|차단|수신|요금제|프리미엄|시청|노출|사라지|사라집/u;

/**
 * Phrases that, in a Korean answer, say a source is paid for or advertising. A sentence counts
 * only when it names a source medium (SOURCE_MEDIUM) and points at the answer's sources
 * (SOURCE_REFERENCE) as well as holding one of these phrases, so every trigger word needs a
 * source in the same sentence: 협찬, 체험단, 쿠팡 파트너스, 수수료, 원고료, 업체로부터 and
 * 업체에서 alone also name event sponsors, free trials, side jobs, platform fees and quotes.
 * 광고성 counts only before a medium or a word that describes content (an allow list) or as a
 * predicate (광고성인, 광고성으로, 광고성이 짙), since it also describes opt-in marketing, banners
 * and app ads. 제휴 and "광고" alone mostly mean card partnerships and ad-supported plans, so
 * neither is a rule.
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
  if (
    !SOURCE_MEDIUM.test(text) ||
    !SOURCE_REFERENCE.test(text) ||
    AD_EXPOSURE_CONTROL.test(text) ||
    MARKDOWN_LINK.test(text)
  ) {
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
