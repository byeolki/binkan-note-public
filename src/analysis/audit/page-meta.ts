/**
 * Page facts the label needs besides disclosures: page type, publish date and staleness, whether
 * the text could be read (script-rendered, Korean), a content hash, and banner-image candidates.
 */
import { createHash } from 'node:crypto';
import type { AuditPageType, PageLanguage, WeekStart } from '@contracts/types.ts';
import { staleBefore } from '@contracts/audit-schemas.ts';
import { htmlToText } from '../../pipeline/pagecheck.ts';
import { NON_CONTENT_ELEMENT } from './html.ts';

const BLOG_HOSTS =
  /(^|\.)(blog\.naver\.com|tistory\.com|brunch\.co\.kr|velog\.io|blogspot\.com|wordpress\.com|egloos\.com|medium\.com|post\.naver\.com|blog\.daum\.net|postype\.com)$/;
const COMMUNITY_HOSTS =
  /(^|\.)(cafe\.naver\.com|cafe\.daum\.net|reddit\.com|clien\.net|a-ha\.io|ruliweb\.com|dcinside\.com|theqoo\.net|fmkorea\.com|ppomppu\.co\.kr|linkareer\.com|kin\.naver\.com|quora\.com|bobaedream\.co\.kr|82cook\.com|instiz\.net|todayhumor\.co\.kr|mlbpark\.donga\.com|blind\.com|teamblind\.com|threads\.net|x\.com|twitter\.com|facebook\.com|instagram\.com)$/;
const VIDEO_HOSTS = /(^|\.)(youtube\.com|youtu\.be|tv\.naver\.com|tiktok\.com)$/;
const TISTORY_MARKER = /tt_article_useless_p_margin|tistory\.com\/|TistoryBlog/i;
const WORDPRESS_MARKER = /wp-content/i;
const ARTICLE_OG_TYPE = /og:type"\s+content="article"/i;
const WORDPRESS_POST_LINK = /\/20\d\d\/\d\d\/|\/\?p=\d+/;

const GENRANK_TYPE_TO_PAGE_TYPE: Readonly<Record<string, AuditPageType>> = {
  community: 'community',
  social: 'community',
  media: 'media',
  shopping: 'shopping',
  directory: 'directory',
  public: 'official',
  reference: 'official',
};

/**
 * Page type from the host first, then engine markers that reveal a blog on its own domain (a
 * Tistory skin, a WordPress article), then GenRank's domain type.
 *
 * @param host the URL's hostname without a leading `www.`.
 * @param genrankType the citation's `type` from GenRank, if any.
 * @param html the fetched page, or null when it was not fetched.
 */
export function pageType(
  host: string,
  genrankType: string | null,
  html: string | null,
): AuditPageType {
  if (BLOG_HOSTS.test(host)) return 'blog';
  if (COMMUNITY_HOSTS.test(host)) return 'community';
  if (VIDEO_HOSTS.test(host)) return 'video';
  if (html !== null) {
    if (TISTORY_MARKER.test(html)) return 'blog';
    if (
      WORDPRESS_MARKER.test(html) &&
      ARTICLE_OG_TYPE.test(html) &&
      WORDPRESS_POST_LINK.test(html)
    ) {
      return 'blog';
    }
  }
  return (genrankType === null ? undefined : GENRANK_TYPE_TO_PAGE_TYPE[genrankType]) ?? 'other';
}

const DATE_PATTERNS: readonly RegExp[] = [
  /article:published_time"\s+content="(\d{4}-\d{2}-\d{2})/i,
  /"datePublished"\s*:\s*"(\d{4}-\d{2}-\d{2})/i,
  /"publishDate"\s*:\s*"(\d{4}-\d{2}-\d{2})/i,
  /class="blog_date">\s*<span[^>]*>\s*(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\./i,
  /class="se_publishDate[^"]*">\s*(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\./i,
];

/** First publish date found in common metadata, as YYYY-MM-DD, or null. */
export function publishDate(html: string): string | null {
  for (const pattern of DATE_PATTERNS) {
    const match = pattern.exec(html);
    if (match === null) continue;
    const [, year, month, day] = match;
    if (month === undefined || day === undefined) return year ?? null;
    return `${year ?? ''}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }
  return null;
}

/** Stale: published more than two years before the edition's week, as in the first page audit. */
export function isStale(date: string | null, week: WeekStart): boolean {
  return date !== null && date < staleBefore(week);
}

/** Below this many visible characters a fetched page is treated as script-rendered. */
export const SCRIPT_RENDERED_MAX_CHARS = 200;

/** Visible characters of a text, whitespace removed: `PageAudit.textChars`. */
export function visibleChars(text: string): number {
  return text.replace(/\s/g, '').length;
}

export function isScriptRendered(textChars: number): boolean {
  return textChars < SCRIPT_RENDERED_MAX_CHARS;
}

const HANGUL_SYLLABLES = /[가-힣]/g;
const LATIN_LETTERS = /[A-Za-z]/g;
/**
 * Korean prose keeps well over this share of Hangul among its letters even when it names many
 * Latin brands; an English page with a Korean menu stays far under it.
 */
const KOREAN_MIN_HANGUL_SHARE = 0.3;

/**
 * `ko` when Hangul makes up enough of the letters for the Korean rules to apply.
 *
 * @param text the same cited-unit text the disclosure rules read (`pageText(contentHtml(...))`).
 * @returns null when the text is too short to read (script-rendered): that page is already set
 *   aside as script-rendered and must not count as not Korean as well.
 */
export function pageLanguage(text: string): PageLanguage | null {
  if (isScriptRendered(visibleChars(text))) return null;
  const hangul = text.match(HANGUL_SYLLABLES)?.length ?? 0;
  const latin = text.match(LATIN_LETTERS)?.length ?? 0;
  if (hangul === 0) return 'other';
  return hangul / (hangul + latin) >= KOREAN_MIN_HANGUL_SHARE ? 'ko' : 'other';
}

/**
 * SHA-1 of the text with Unicode and whitespace normalized, so a re-encoded or re-wrapped page
 * hashes the same and a changed one does not.
 */
export function contentHash(text: string): string {
  const normalized = text.normalize('NFC').replace(/\s+/g, ' ').trim();
  return createHash('sha1').update(normalized, 'utf8').digest('hex');
}

/** Visible characters of text that count as "the post has started" before or after an image. */
const IMAGE_EDGE_TEXT_CHARS = 100;
const IMAGE_TAG_SPLIT = /(<img\b[^>]*>)/i;
const IMAGE_TAG = /^<img\b/i;
const ICON_IMAGE =
  /(?:width|height)\s*=\s*["']?(?:[0-3]?\d)(?:px)?["'\s>]|profile|emoticon|emoji|icon|blank\.gif|spacer/i;
/** Disclosure banners are wide strips; photos are near square. Naver stickers count too. */
const BANNER_ASPECT = 2.5;
const NAVER_STICKER = /class="[^"]*se-sticker-image/i;
const IMAGE_WIDTH = /(?:data-)?width\s*=\s*["']?(\d+)/i;
const IMAGE_HEIGHT = /(?:data-)?height\s*=\s*["']?(\d+)/i;

export interface ImageEdges {
  opensWithImage: boolean;
  endsWithImage: boolean;
  /** An image at the top or end that is shaped like a disclosure banner or is a sticker. */
  bannerShapedAtEdge: boolean;
}

function isBannerShaped(tag: string): boolean {
  if (NAVER_STICKER.test(tag)) return true;
  const width = Number(IMAGE_WIDTH.exec(tag)?.[1] ?? 0);
  const height = Number(IMAGE_HEIGHT.exec(tag)?.[1] ?? 0);
  return width > 0 && height > 0 && width / height >= BANNER_ASPECT;
}

/**
 * Whether the post body opens or ends with an image, within IMAGE_EDGE_TEXT_CHARS of text: the
 * places where Naver bloggers put a disclosure banner or sticker that text rules cannot read.
 * `bannerShapedAtEdge` is `PageAudit.bannerImageCandidate`.
 */
export function imageEdges(contentSlice: string): ImageEdges {
  const tokens = contentSlice.replace(NON_CONTENT_ELEMENT, ' ').split(IMAGE_TAG_SPLIT);
  const images: { at: number; bannerShaped: boolean }[] = [];
  let textChars = 0;
  for (const token of tokens) {
    if (IMAGE_TAG.test(token)) {
      if (!ICON_IMAGE.test(token))
        images.push({ at: textChars, bannerShaped: isBannerShaped(token) });
      continue;
    }
    textChars += visibleChars(htmlToText(token));
  }
  const atTop = images.filter((image) => image.at <= IMAGE_EDGE_TEXT_CHARS);
  const atEnd = images.filter((image) => image.at >= textChars - IMAGE_EDGE_TEXT_CHARS);
  return {
    opensWithImage: atTop.length > 0,
    endsWithImage: atEnd.length > 0,
    bannerShapedAtEdge: [...atTop, ...atEnd].some((image) => image.bannerShaped),
  };
}
