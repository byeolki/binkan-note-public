/**
 * Korean sponsorship and affiliate disclosure rules for one cited page, as the first hand-run
 * page audit (2026-12-13 edition) applied them: text rules with negation, context and post-level
 * checks, Korean news-footer skips, review-platform banners and affiliate link hosts.
 */
import {
  DISCLOSURE_QUOTE_MAX_CHARS,
  type DisclosureClass,
  type DisclosureItem,
} from '@contracts/types.ts';
import { disclosureClassOfRule, maskContactDetails } from '@contracts/audit-schemas.ts';
import { linkAndAltText } from './html.ts';

interface Rule {
  name: string;
  /** Matched against text with all whitespace removed, which makes the rules spacing-tolerant. */
  pattern: RegExp;
  /** When set, the hit counts only if this also appears within CONTEXT_WINDOW characters of it. */
  context?: RegExp;
  /** Look for `context` after the hit too, not only before it. */
  contextAfter?: boolean;
  /**
   * The hit must be about this post: a post-subject phrase nearby, or a position at the top or end
   * of the body. A 체험단 aside inside a self-paid roundup is neither.
   */
  postLevel?: boolean;
  /** A hit on a line matching this is skipped, and the next match of the rule is tried. */
  excludeLine?: RegExp;
}

const CONTEXT_WINDOW = 80;
/** Words that make a disclosure about the cited post or video itself. */
const POST_SUBJECT =
  /(?:본|이|위|해당|아래)(?:포스팅|포스트|게시글|게시물|글|리뷰|후기|영상|콘텐츠|컨텐츠|방송)|작성(?:한|된|하였|했|되었|합니다|하였습니다)|후기입니다|리뷰입니다/;
const POST_SUBJECT_WINDOW = 60;
/** The top and the end of a post body, where Korean bloggers put the disclosure line. */
const EDGE_HEAD_CHARS = 500;
const EDGE_TAIL_CHARS = 800;
const EDGE_SHARE = 0.1;
/** An affiliate programme name only discloses when the sentence says what it pays. */
const AFFILIATE_TERMS = /활동|일환|수수료|커미션|제공받|지급받|수익/;

/**
 * A line on selling account access or a terms-of-service breach uses 대가를 받고 for a warning
 * to readers, not for the post's own tie. Tested with whitespace removed.
 */
export const CONSIDERATION_NOT_DISCLOSURE = /이용약관|약관위반|판매하는행위/;

const TEXT_RULES: readonly Rule[] = [
  {
    name: 'coupang_partners',
    pattern: /쿠팡파트너스/g,
    context: AFFILIATE_TERMS,
    contextAfter: true,
  },
  {
    name: 'shopping_connect',
    pattern: /(?:네이버)?(?:쇼핑|여행)커넥트/g,
    context: AFFILIATE_TERMS,
    contextAfter: true,
  },
  {
    name: 'experience_group',
    pattern: /체험단(?:으로|에선정|에당첨|활동|에참여|때문에방문|자격으로)/g,
    postLevel: true,
  },
  {
    name: 'manuscript_fee',
    pattern: /원고료/g,
    postLevel: true,
    // Korean news sites ask readers for 원고료 (donations, paid tip-offs) in a footer; that is not a disclosure.
    excludeLine:
      /원고료로응원|원고료응원|기사제보|기사화될경우|기사화되면|원고료를드립니다|원고료를드려요/,
  },
  {
    name: 'commission',
    pattern:
      /소정의수수료|수수료를(?:제공|지급)받|소정의수익|커미션(?:을|를)?(?:제공|지급)(?:받|됩|될)/g,
    // Fees for paperwork or transfers use the same words; an affiliate note mentions links or a programme.
    context: /링크|구매|제휴|활동|파트너스|광고주|커미션|포스팅|커넥트/,
    contextAfter: true,
  },
  {
    name: 'affiliate_marketing',
    pattern:
      /제휴마케팅(?:이포함|을통해|의일환|활동|으로|링크|포함)|제휴링크(?:가|를|를통해|포함)/g,
    postLevel: true,
  },
  {
    name: 'provided_by_company',
    pattern: /업체(?:로부터|에서|측으로부터|측에서).{0,20}(?:제공|지원)받/g,
    postLevel: true,
  },
  {
    name: 'product_provided',
    pattern:
      /(?:제품|상품|서비스|이용권|체험권)(?:을|를|과|및|만)?(?:무상|무료)?(?:으로|로)?(?:제공|지원|협찬)받(?:아|았|은|고|으며)/g,
    postLevel: true,
  },
  {
    name: 'course_pass_provided',
    pattern: /수강권(?:을|를)?(?:무상|무료)?(?:으로|로)?(?:제공|지원)받(?:아|았|은|고|으며)/g,
    postLevel: true,
  },
  {
    name: 'sponsored',
    pattern: /협찬(?:을|를)?(?:받아|받았|받고|받은|받음|으로작성|으로진행|제품을|품을)/g,
    postLevel: true,
  },
  {
    name: 'paid_ad',
    pattern:
      /유료광고(?:를)?포함|광고(?:를)?포함(?:하고있|되어있|된글|된포스팅|하여작성)|#광고(?![가-힣])/g,
    postLevel: true,
  },
  {
    name: 'consideration',
    pattern: /대가를(?:지급)?받(?:고|아|았|으며)/g,
    postLevel: true,
    excludeLine: CONSIDERATION_NOT_DISCLOSURE,
  },
  {
    name: 'free_provided',
    pattern: /(?:무상|무료)(?:로|으로)?(?:제공|지원)받(?:아|았|은|고)/g,
    postLevel: true,
  },
];

/**
 * Review platforms that recruit sponsored posts. Their link or campaign image marks such a post;
 * the bare name does not, since it also turns up in ad cards, unrelated titles and hashtags.
 */
const REVIEW_PLATFORMS: readonly { name: string; text: RegExp; link: RegExp }[] = [
  { name: 'revu', text: /레뷰/g, link: /revu\.net/i },
  { name: 'reviewnote', text: /리뷰노트/g, link: /reviewnote\.co\.kr/i },
  { name: 'gangnam_matzip', text: /강남맛집/g, link: /xn--939au0g4vj8sq\.net|강남맛집\.net/i },
  { name: 'dinnerqueen', text: /디너의여왕/g, link: /dinnerqueen\.net/i },
  { name: 'mrblog', text: /미블(?![가-힣])/g, link: /mrblog\.net/i },
  { name: 'seoulouba', text: /서울오빠/g, link: /seoulouba\.co\.kr/i },
  { name: 'ringble', text: /링블/g, link: /ringble\.co\.kr/i },
  { name: 'reviewplace', text: /리뷰플레이스/g, link: /reviewplace\.co\.kr/i },
  { name: 'cloudreview', text: /클라우드리뷰/g, link: /cloudreview\.co\.kr/i },
  { name: 'chvu', text: /체험뷰/g, link: /chvu\.co\.kr/i },
  { name: 'tble', text: /티블(?![가-힣])/g, link: /tble\.kr/i },
  { name: '4blog', text: /포블로그/g, link: /4blog\.net/i },
];

export const AFFILIATE_LINK_RULE = 'affiliate_link';
export const PLATFORM_RULE_PREFIX = 'platform_';
const AFFILIATE_LINK =
  /https?:\/\/(?:link\.coupang\.com|coupa\.ng|s\.click\.aliexpress\.com|click\.linkprice\.com|linkmoa\.kr|app\.ac|amzn\.to|ali\.ski|ad\.adpick\.co\.kr)[^\s"'<>]*/i;

/** Self-paid or "not sponsored" markers; a hit with one of these nearby is not a disclosure. */
const NEGATION =
  /내돈내산|협찬(?:아님|아닌|아니|없|받지않|X|x|❌)|광고(?:아님|아닌|아니|가아닌|X)|노협찬|비협찬|직접구매|직접구입|제공받지않|지원받지않|대가없이작성|자비로|받지않|없이|아니라|않고|않았|않은|여부/;
const NEGATION_WINDOW = 25;
/** How much of the quote comes before the hit when a sentence is longer than the quote limit. */
const QUOTE_LEAD = 40;
const SENTENCE_END = /(?<=[.!?。])\s+/g;

/** Text without whitespace plus, for each kept character, its index in the original text. */
function compact(text: string): { flat: string; origin: number[] } {
  const origin: number[] = [];
  let flat = '';
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i] ?? '';
    if (/\s/.test(char)) continue;
    flat += char;
    origin.push(i);
  }
  return { flat, origin };
}

function lineSpan(text: string, index: number): { start: number; end: number } {
  const start = text.lastIndexOf('\n', index - 1) + 1;
  const end = text.indexOf('\n', index);
  return { start, end: end < 0 ? text.length : end };
}

/** The sentence of `line` that holds `offset`, as a span of `line`. */
function sentenceSpan(line: string, offset: number): { start: number; end: number } {
  let start = 0;
  for (const boundary of line.matchAll(SENTENCE_END)) {
    const next = boundary.index + boundary[0].length;
    if (next > offset) return { start, end: boundary.index };
    start = next;
  }
  return { start, end: line.length };
}

/**
 * The quote for a hit at `index` of `text`: its line, else its sentence when the line is too long,
 * else a window of that sentence around the hit. Contact details are masked before cutting, so a
 * cut never leaves part of a phone number in the clear.
 */
export function disclosureQuote(text: string, index: number): string {
  const line = lineSpan(text, index);
  const lineText = text.slice(line.start, line.end);
  let segment = lineText;
  let offset = index - line.start;
  if (maskContactDetails(segment).trim().length > DISCLOSURE_QUOTE_MAX_CHARS) {
    const sentence = sentenceSpan(lineText, offset);
    segment = lineText.slice(sentence.start, sentence.end);
    offset -= sentence.start;
  }
  const masked = maskContactDetails(segment);
  const hitAt = maskContactDetails(segment.slice(0, offset)).length;
  const start =
    masked.length <= DISCLOSURE_QUOTE_MAX_CHARS
      ? 0
      : Math.max(0, Math.min(hitAt - QUOTE_LEAD, masked.length - DISCLOSURE_QUOTE_MAX_CHARS));
  return masked
    .slice(start, start + DISCLOSURE_QUOTE_MAX_CHARS)
    .replace(/\s+/g, ' ')
    .trim();
}

function isPostLevel(flat: string, at: number, length: number): boolean {
  const near = flat.slice(Math.max(0, at - POST_SUBJECT_WINDOW), at + length + POST_SUBJECT_WINDOW);
  if (POST_SUBJECT.test(near)) return true;
  const head = Math.max(EDGE_HEAD_CHARS, flat.length * EDGE_SHARE);
  const tail = Math.max(EDGE_TAIL_CHARS, flat.length * EDGE_SHARE);
  return at < head || at > flat.length - tail;
}

function hasContext(flat: string, at: number, length: number, rule: Rule): boolean {
  if (rule.context === undefined) return true;
  if (rule.context.test(flat.slice(Math.max(0, at - CONTEXT_WINDOW), at))) return true;
  return (
    rule.contextAfter === true &&
    rule.context.test(flat.slice(at + length, at + length + CONTEXT_WINDOW))
  );
}

function compactLine(text: string, index: number): string {
  const span = lineSpan(text, index);
  return text.slice(span.start, span.end).replace(/\s/g, '');
}

function item(rule: string, quote: string): DisclosureItem {
  return { rule, class: disclosureClassOfRule(rule), quote };
}

/** At most one hit per rule: the first match that passes every check. */
function textHits(text: string, rules: readonly Rule[]): DisclosureItem[] {
  const { flat, origin } = compact(text);
  const hits: DisclosureItem[] = [];
  for (const rule of rules) {
    for (const match of flat.matchAll(rule.pattern)) {
      const at = match.index;
      const length = match[0].length;
      const window = flat.slice(Math.max(0, at - NEGATION_WINDOW), at + length + NEGATION_WINDOW);
      if (NEGATION.test(window)) continue;
      if (!hasContext(flat, at, length, rule)) continue;
      if (rule.postLevel === true && !isPostLevel(flat, at, length)) continue;
      const textIndex = origin[at] ?? 0;
      if (rule.excludeLine?.test(compactLine(text, textIndex)) === true) continue;
      const quote = disclosureQuote(text, textIndex);
      if (quote !== '') hits.push(item(rule.name, quote));
      break;
    }
  }
  return hits;
}

/** A sponsorship word that makes a platform name a disclosure when it follows the name. */
const PLATFORM_SPONSOR_AFTER = /협찬|제공(?:을|를)?받|지원(?:을|를)?받/;
/** Or a sponsor field right before the name, as in "협찬: 레뷰". */
const PLATFORM_SPONSOR_BEFORE = /(?:협찬|제공|지원)[:：]$/;
const PLATFORM_SPONSOR_WINDOW = 30;

/** Whether the word holding `index` starts with `#`, so the match sits inside a hashtag. */
function isInHashtag(text: string, index: number): boolean {
  let start = index;
  while (start > 0 && !/\s/.test(text[start - 1] ?? '')) start -= 1;
  return text.slice(start, index + 1).includes('#');
}

/**
 * A platform name in the text counts only beside a sponsorship word on the same line, never in a
 * hashtag: "레뷰를 통해 제품을 제공받아" is a disclosure, a Revu ad card ("협찬의 즐거움, 레뷰로
 * 초대합니다"), an anime title (레뷰스타) and "#강남맛집" are not.
 */
function platformTextHit(text: string, name: string, pattern: RegExp): DisclosureItem | null {
  const { flat, origin } = compact(text);
  for (const match of flat.matchAll(pattern)) {
    const at = match.index;
    const length = match[0].length;
    const textIndex = origin[at] ?? 0;
    if (isInHashtag(text, textIndex)) continue;
    const window = flat.slice(Math.max(0, at - NEGATION_WINDOW), at + length + NEGATION_WINDOW);
    if (NEGATION.test(window)) continue;
    const line = lineSpan(text, textIndex);
    const before = text.slice(line.start, textIndex).replace(/\s/g, '');
    const after = text
      .slice(textIndex, line.end)
      .replace(/\s/g, '')
      .slice(length, length + PLATFORM_SPONSOR_WINDOW);
    if (!PLATFORM_SPONSOR_AFTER.test(after) && !PLATFORM_SPONSOR_BEFORE.test(before)) continue;
    const quote = disclosureQuote(text, textIndex);
    if (quote !== '') return item(name, quote);
  }
  return null;
}

function platformHit(
  text: string,
  markup: string,
  platform: (typeof REVIEW_PLATFORMS)[number],
): DisclosureItem | null {
  const name = `${PLATFORM_RULE_PREFIX}${platform.name}`;
  const inText = platformTextHit(text, name, platform.text);
  if (inText !== null) return inText;
  const link = platform.link.exec(markup);
  if (link === null) return null;
  const quote = disclosureQuote(markup, link.index);
  return quote === '' ? null : item(name, quote);
}

function affiliateLinkHit(text: string, markup: string): DisclosureItem | null {
  const link = AFFILIATE_LINK.exec(`${markup}\n${text}`);
  if (link === null) return null;
  return item(
    AFFILIATE_LINK_RULE,
    maskContactDetails(link[0]).slice(0, DISCLOSURE_QUOTE_MAX_CHARS),
  );
}

/**
 * Disclosure items for one page: at most one per rule, each with a short verbatim quote.
 *
 * @param text the visible text of the cited unit, with Naver's header labels (`naverHeaderLabels`)
 *   on the first lines so the 쇼핑 커넥트 notice counts as a text label.
 * @param html the content slice (`contentHtml`), read for link targets and image alt text.
 */
export function detectDisclosures(text: string, html: string): DisclosureItem[] {
  const markup = linkAndAltText(html);
  const hits = textHits(text, TEXT_RULES);
  for (const platform of REVIEW_PLATFORMS) {
    const hit = platformHit(text, markup, platform);
    if (hit !== null) hits.push(hit);
  }
  const affiliate = affiliateLinkHit(text, markup);
  if (affiliate !== null) hits.push(affiliate);
  return hits;
}

/** A disclosure a reader can see: a label sentence or a review-platform banner. */
export function isVisibleDisclosure(disclosure: { class: DisclosureClass }): boolean {
  return disclosure.class === 'label_text' || disclosure.class === 'banner';
}
