/**
 * Page text extraction for the source audit: the cited post's own body, without site chrome,
 * comment threads or link previews that quote other pages.
 */
import { htmlToText } from '../../pipeline/pagecheck.ts';

const BLOCK_TAG =
  /<\/?(?:br|p|div|li|ul|ol|h[1-6]|tr|td|section|article|blockquote|figure)\b[^>]*>/gi;
/** A `<select>` holds every option at once; a shop's country list is not text a reader sees. */
export const NON_CONTENT_ELEMENT =
  /<(nav|header|footer|aside|form|noscript|svg|select)\b[\s\S]*?<\/\1>/gi;
/**
 * Code and templates. Removed before the body is located: a script that holds markup in a string
 * ('<article ...>') would otherwise start the body slice inside the script, and its code would
 * read as page text.
 */
const NON_RENDERED_ELEMENT = /<(script|style|template)\b[\s\S]*?<\/\1\s*>/gi;
/** Naver link-preview cards quote another page's summary, including that page's disclosure. */
const LINK_PREVIEW = /<div class="se-oglink-info-container">[\s\S]*?<\/div>/gi;
/** Where a post's own body starts on the blog engines that dominate the citations. */
const CONTENT_START = [
  'se-main-container',
  'id="postViewArea"',
  'tt_article_useless_p_margin',
  'class="entry-content',
  'class="wrap_body',
  '<article',
];
/** Comment threads and related-post lists that follow the body; text after them is not the post. */
const CONTENT_END = [
  'id="naverComment',
  'class="comment_area',
  'class="related_post',
  'id="comments"',
  'class="comments-area',
  'tt-comment-cont',
  'class="another_category',
];

/** The post-body slice of an HTML page without scripts and styles, else the whole page. */
export function contentHtml(html: string): string {
  const page = html.replace(NON_RENDERED_ELEMENT, ' ');
  const starts = CONTENT_START.map((marker) => page.indexOf(marker)).filter((i) => i >= 0);
  if (starts.length === 0) return page;
  const start = Math.min(...starts);
  const ends = CONTENT_END.map((marker) => page.indexOf(marker, start)).filter((i) => i > start);
  return page.slice(start, ends.length > 0 ? Math.min(...ends) : page.length);
}

/** Visible text with block boundaries kept as newlines, so sentences do not run together. */
export function pageText(html: string): string {
  const withoutChrome = html.replace(NON_CONTENT_ELEMENT, ' ').replace(LINK_PREVIEW, ' ');
  return htmlToText(withoutChrome.replace(BLOCK_TAG, '\n'))
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n');
}

/** Naver prints platform labels (the 쇼핑 커넥트 commission notice) above `se-main-container`. */
const NAVER_LINE_BANNER = /<div class="se-[a-z-]*line-banner">([\s\S]*?)<\/div>/gi;

/**
 * Text of the labels Naver puts above a post body, which the content slice does not include. Each
 * label is one line, so a label wrapped in the markup is still quoted whole.
 */
export function naverHeaderLabels(html: string): string {
  return [...html.matchAll(NAVER_LINE_BANNER)]
    .map((match) =>
      htmlToText(match[1] ?? '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((text) => text !== '')
    .join('\n');
}

const YOUTUBE_DESCRIPTION = /"shortDescription":"((?:[^"\\]|\\.)*)"/;

/** YouTube keeps the description only in inline JSON, which `htmlToText` drops with the scripts. */
export function youtubeDescription(html: string): string {
  const escaped = YOUTUBE_DESCRIPTION.exec(html)?.[1];
  if (escaped === undefined) return '';
  try {
    const value: unknown = JSON.parse(`"${escaped}"`);
    return typeof value === 'string' ? value : '';
  } catch (error) {
    if (error instanceof SyntaxError) return '';
    throw error;
  }
}

const KIN_HOST = /(^|\.)kin\.naver\.com$/;
const KIN_ANSWER_ANCHOR = /id="answer_\d+"/g;

/**
 * On Q&A pages the cited unit is one answer, not the thread: another answerer's affiliate note
 * says nothing about the cited answer. Returns the cited answer's block, else the input.
 */
export function citedUnitHtml(url: string, html: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch (error) {
    if (error instanceof TypeError) return html;
    throw error;
  }
  if (!KIN_HOST.test(parsed.hostname)) return html;
  const answerNo = parsed.searchParams.get('answerNo');
  if (answerNo === null) return html;
  const start = html.indexOf(`id="answer_${answerNo}"`);
  if (start < 0) return html;
  const anchor = new RegExp(KIN_ANSWER_ANCHOR.source, 'g');
  anchor.lastIndex = start + 1;
  const next = anchor.exec(html);
  return html.slice(start, next === null ? html.length : next.index);
}

const LINK_ATTRIBUTE =
  /(?:href|src|data-linkdata|data-url|data-lazy-src|data-src)\s*=\s*["']([^"']+)["']/gi;
const ALT_ATTRIBUTE = /alt\s*=\s*["']([^"']+)["']/gi;

/** Link targets and image alt texts of an HTML slice, one per line. */
export function linkAndAltText(html: string): string {
  const links = [...html.matchAll(LINK_ATTRIBUTE)].map((match) => match[1] ?? '');
  const alts = [...html.matchAll(ALT_ATTRIBUTE)].map((match) => match[1] ?? '');
  return [...links, ...alts].join('\n');
}
