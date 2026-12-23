/**
 * Quotes and attribute tags from answer text (design 2.7). A quote's `start`/`end` mark a raw span
 * of `response_text` and its text is that span with Markdown markup removed, so
 * `cleanQuote(source.slice(start, end)) === text` always holds.
 */
import type { EntityId } from '@contracts/types.ts';
import { normalizeUrlsIn } from './cited-url.ts';
import { MIN_QUOTE_CONTENT_LETTERS, QUOTE_MAX_CHARS } from './constants.ts';
import { ATTRIBUTE_LEXICON } from './data/attribute-lexicon.ts';
import {
  matchBrands,
  prepareText,
  type BrandTerms,
  type MentionMatch,
  type PreparedText,
} from './mention.ts';

/** A span of a source text: `text` is `source.slice(start, end)`, or its `cleanQuote` for a quote. */
export interface TextSpan {
  text: string;
  start: number;
  end: number;
}

type LineKind = 'heading' | 'table' | 'link' | 'text';

interface Line extends TextSpan {
  kind: LineKind;
}

interface Segment extends TextSpan {
  lineIndex: number;
  kind: LineKind;
}

const LIST_MARKER = /^(?:[-*•·]|\d{1,2}[.)])\s+/u;
const SENTENCE_END = /[.!?。]+(?=\s|$)/gu;
const CLAUSE_END = /[,;·]\s+|\s+[-–]\s+/gu;
const LEADING_SPACE = /^\s+/u;
const TRAILING_SPACE = /\s+$/u;
const WHITESPACE = /\s/u;
const HEADING = /^#{1,6}\s/u;
const TABLE_ROW = /^\|/u;
const LINK_ONLY = /^(?:\[[\d,\s]+\]\s*)*(?:\[[^\]]*\]\([^)]*\)[\s,.;]*)+$|^<?https?:\/\/\S+>?$/u;
const LINK_TARGET = /\]\([^)]*\)/gu;
const BARE_URL = /https?:\/\/\S+/gu;
const LETTER = /\p{L}/gu;
// A backslash escape keeps its character; other emphasis and inline-code markers go.
const ESCAPE_OR_EMPHASIS = /\\([\\`*_~#|\-[\]()!.+{}>])|\*\*|__|[*`]/gu;
// The target may hold one level of balanced parentheses, as Wikipedia URLs do, and a "title".
const MARKDOWN_LINK = /(?<!\\)!?\[([^\]]*)\]\((?:[^()\s]|\([^()\s]*\))*(?:\s+"[^"]*")?\)/gu;
// A quote cut at its length limit can end inside a link target.
const CUT_LINK = /(?<!\\)!?\[([^\]]*)\]\([^)\s]*$/u;
const LINE_START_MARKER = /^[ \t]*(?:#{1,6}[ \t]+|(?:[-*•·]|\d{1,2}[.)])[ \t]+)/gmu;
// Google AI Overview scraper tokens: "[강조 표시 시작]" markers and ids like "_o3Yda9D6BIPR5NoPzP226Aw_29".
const ARTEFACT_SOURCE = String.raw`\[강조 표시 (?:시작|끝)\]|(?<![\p{L}\p{N}])_[A-Za-z0-9_-]{12,}_\d{1,3}(?![\p{L}\p{N}])`;
const ARTEFACT = new RegExp(ARTEFACT_SOURCE, 'u');
const ARTEFACTS = new RegExp(ARTEFACT_SOURCE, 'gu');
const LEADING_ARTEFACT = new RegExp(String.raw`^(?:${ARTEFACT_SOURCE})`, 'u');
const TRAILING_ARTEFACT = new RegExp(String.raw`(?:${ARTEFACT_SOURCE})\s*[.,]?$`, 'u');

function span(source: string, start: number, end: number): TextSpan | null {
  const raw = source.slice(start, end);
  const lead = LEADING_SPACE.exec(raw)?.[0].length ?? 0;
  const trail = TRAILING_SPACE.exec(raw)?.[0].length ?? 0;
  const from = start + lead;
  const to = Math.max(from, end - trail);
  return from === to ? null : { text: source.slice(from, to), start: from, end: to };
}

function splitAt(source: string, piece: TextSpan, separator: RegExp): TextSpan[] {
  const parts: TextSpan[] = [];
  let from = 0;
  for (const match of piece.text.matchAll(separator)) {
    const to = match.index + match[0].length;
    const part = span(source, piece.start + from, piece.start + to);
    if (part) parts.push(part);
    from = to;
  }
  const rest = span(source, piece.start + from, piece.end);
  if (rest) parts.push(rest);
  return parts;
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

/**
 * The last cut position in (from, limit]: just before whitespace when there is some, else
 * `limit` moved back off a surrogate pair.
 */
function cutPosition(source: string, from: number, limit: number): number {
  for (let index = limit; index > from; index -= 1) {
    if (WHITESPACE.test(source.charAt(index))) return index;
  }
  return isHighSurrogate(source.charCodeAt(limit - 1)) ? limit - 1 : limit;
}

function chunk(source: string, piece: TextSpan): TextSpan[] {
  const chunks: TextSpan[] = [];
  let from = piece.start;
  while (piece.end - from > QUOTE_MAX_CHARS) {
    const cut = cutPosition(source, from, from + QUOTE_MAX_CHARS);
    const part = span(source, from, cut);
    if (part) chunks.push(part);
    from = cut;
  }
  const rest = span(source, from, piece.end);
  if (rest) chunks.push(rest);
  return chunks;
}

/** Splits an over-long piece at clause marks, then at whitespace, so every span fits. */
function fitLength(source: string, piece: TextSpan): TextSpan[] {
  if (piece.text.length <= QUOTE_MAX_CHARS) return [piece];
  return splitAt(source, piece, CLAUSE_END).flatMap((part) =>
    part.text.length <= QUOTE_MAX_CHARS ? [part] : chunk(source, part),
  );
}

/** Whether a line holds only links or a bare URL, such as a reference list entry. */
export function isLinkOnlyLine(text: string): boolean {
  return LINK_ONLY.test(text.trim().replace(LIST_MARKER, ''));
}

/** Removes scraper tokens (Google AI Overview highlight markers and ids), which carry no text. */
export function stripScraperTokens(text: string): string {
  return text.replace(ARTEFACTS, ' ');
}

function lineKind(text: string): LineKind {
  if (HEADING.test(text)) return 'heading';
  if (TABLE_ROW.test(text)) return 'table';
  if (LINK_ONLY.test(text.replace(LIST_MARKER, ''))) return 'link';
  return 'text';
}

function splitLines(source: string): (Line | null)[] {
  const lines: (Line | null)[] = [];
  let lineStart = 0;
  for (const raw of source.split('\n')) {
    const lineSpan = span(source, lineStart, lineStart + raw.length);
    lineStart += raw.length + 1;
    lines.push(lineSpan ? { ...lineSpan, kind: lineKind(lineSpan.text) } : null);
  }
  return lines;
}

function lineSegments(source: string, line: Line): TextSpan[] {
  if (line.kind !== 'text') return [line];
  const marker = LIST_MARKER.exec(line.text);
  if (marker) {
    const item = span(source, line.start + marker[0].length, line.end);
    return item ? [item] : [];
  }
  return splitAt(source, line, SENTENCE_END);
}

function segmentsOf(source: string, lines: readonly (Line | null)[]): Segment[] {
  return lines.flatMap((line, lineIndex) =>
    line === null
      ? []
      : lineSegments(source, line)
          .flatMap((piece) => fitLength(source, piece))
          .map((piece) => ({ ...piece, lineIndex, kind: line.kind })),
  );
}

/**
 * Splits an answer into list items and sentences, each at most 200 characters, with verbatim text and offsets into
 * the source. A list item, heading or table row is one segment; other lines split after
 * sentence-ending punctuation.
 */
export function segmentAnswer(source: string): TextSpan[] {
  return segmentsOf(source, splitLines(source)).map(({ text, start, end }) => ({
    text,
    start,
    end,
  }));
}

/**
 * Like `segmentAnswer` without the length limit: list items, headings, table rows and sentences
 * whole, for showing an answer sentence by sentence.
 */
export function segmentAnswerWhole(source: string): TextSpan[] {
  return splitLines(source).flatMap((line) => (line === null ? [] : lineSegments(source, line)));
}

/**
 * Moves leading and trailing scraper tokens out of the span. null when one sits inside it, since
 * a verbatim quote cannot drop it.
 */
function withoutArtefacts(source: string, piece: TextSpan): TextSpan | null {
  let current: TextSpan | null = piece;
  for (;;) {
    if (current === null) return null;
    const lead = LEADING_ARTEFACT.exec(current.text);
    const trail = TRAILING_ARTEFACT.exec(current.text);
    if (lead) current = span(source, current.start + lead[0].length, current.end);
    else if (trail) current = span(source, current.start, current.start + trail.index);
    else break;
  }
  return ARTEFACT.test(current.text) ? null : current;
}

/**
 * A heading quote runs on over the text block below it: up to the next heading, the first table
 * row, the first blank line after some text (blank lines right under the heading are skipped) and
 * 200 characters. A table or a later paragraph often belongs to other brands.
 */
function extendHeading(source: string, lines: readonly (Line | null)[], index: number): TextSpan {
  const heading = lines[index];
  if (!heading) throw new Error(`line ${String(index)} is not a heading`);
  const limit = heading.start + QUOTE_MAX_CHARS;
  let end = heading.end;
  for (const line of lines.slice(index + 1)) {
    if (line === null) {
      if (end > heading.end) break;
      continue;
    }
    if (line.kind === 'heading' || line.kind === 'table' || ARTEFACT.test(line.text)) break;
    if (line.end <= limit) {
      end = line.end;
      continue;
    }
    if (line.start < limit) end = Math.max(end, cutPosition(source, line.start, limit));
    break;
  }
  return span(source, heading.start, end) ?? heading;
}

function maskedText(prepared: PreparedText, matches: Iterable<MentionMatch>): string {
  const chars = prepared.normalized.split('');
  for (const match of matches) {
    for (const range of match.spans) chars.fill(' ', range.start, range.end);
  }
  return chars.join('');
}

function contentLetters(prepared: PreparedText, matches: Iterable<MentionMatch>): number {
  const rest = maskedText(prepared, matches)
    .replace(LINK_TARGET, ']')
    .replace(BARE_URL, ' ')
    .replace(ARTEFACTS, ' ');
  return rest.match(LETTER)?.length ?? 0;
}

interface QuoteCandidate {
  span: TextSpan;
  /** 0 is best: a sure match with content; then sure without content, ambiguous with, without. */
  tier: number;
}

/**
 * Display text of a raw quote span, since the site shows quotes as plain text: heading and list
 * markers at the start of each line go, a Markdown link (even one cut off at the end) shows only
 * its link text, bare URLs are
 * normalized (`normalizeCitedUrl`, so no share token or tracking parameter is quoted), a backslash
 * escape keeps its character and emphasis and inline-code markers go. Never longer than `raw`.
 */
export function cleanQuote(raw: string): string {
  const plain = raw
    .replace(LINE_START_MARKER, '')
    .replace(MARKDOWN_LINK, (_link, text: string) => text)
    .replace(CUT_LINK, (_link, text: string) => text);
  return normalizeUrlsIn(plain)
    .replace(ESCAPE_OR_EMPHASIS, (_marker, escaped: string | undefined) => escaped ?? '')
    .trim();
}

function candidateFor(
  source: string,
  lines: readonly (Line | null)[],
  segment: Segment,
  brandId: EntityId,
  brands: readonly BrandTerms[],
): QuoteCandidate | null {
  // A table row is a cell list, not a statement about the brand.
  if (segment.kind === 'table') return null;
  const own = matchBrands(prepareText(segment.text), brands).get(brandId);
  if (own === undefined || own.matchedChars === 0) return null;
  const extended =
    segment.kind === 'heading' ? extendHeading(source, lines, segment.lineIndex) : segment;
  const quote = withoutArtefacts(source, extended);
  if (quote === null) return null;
  const prepared = prepareText(quote.text);
  const matches = matchBrands(prepared, brands);
  const ownInQuote = matches.get(brandId);
  if (
    ownInQuote === undefined ||
    contentLetters(prepared, [ownInQuote]) < MIN_QUOTE_CONTENT_LETTERS
  ) {
    return null;
  }
  const text = cleanQuote(quote.text);
  if (text === '') return null;
  const hasContent =
    segment.kind !== 'link' &&
    contentLetters(prepared, matches.values()) >= MIN_QUOTE_CONTENT_LETTERS;
  return {
    span: { text, start: quote.start, end: quote.end },
    tier: (own.ambiguous ? 2 : 0) + (hasContent ? 0 : 1),
  };
}

/**
 * The quote for one brand: the first segment naming it that says something beyond brand names
 * and markup. A sure match beats a stoplist-only one; link lines and lists of brand names are used
 * only when nothing better names the brand. Table rows and segments that hold little besides the
 * brand's own name are never quoted, nor are segments with a scraper token inside. A heading quote
 * extends over the lines below it. The returned text is cleaned (`cleanQuote`); `start`/`end` mark
 * the raw span.
 *
 * @param brands every covered brand of the category, the quoted one included, so a name inside a
 *   longer rival name does not count.
 */
export function findQuote(
  source: string,
  brandId: EntityId,
  brands: readonly BrandTerms[],
): TextSpan | null {
  const lines = splitLines(source);
  let best: QuoteCandidate | null = null;
  for (const segment of segmentsOf(source, lines)) {
    const candidate = candidateFor(source, lines, segment, brandId, brands);
    if (candidate === null || (best !== null && candidate.tier >= best.tier)) continue;
    best = candidate;
    if (best.tier === 0) break;
  }
  return best?.span ?? null;
}

const REGEX_SPECIAL = /[.*+?^${}()|[\]\\/]/gu;

function keywordPattern(keyword: string | RegExp): RegExp {
  if (keyword instanceof RegExp) return keyword;
  const escaped = keyword.normalize('NFKC').toLowerCase().replace(REGEX_SPECIAL, '\\$&');
  return new RegExp(escaped.replace(/ /gu, '\\s*'), 'u');
}

const COMPILED_LEXICON = ATTRIBUTE_LEXICON.map((family) => ({
  label: family.label,
  patterns: family.keywords.map(keywordPattern),
}));

/**
 * Attribute-family labels whose keywords occur in the text, in lexicon order. Brand names are
 * masked first, so 텐퍼센트스페셜티커피 or 배달의민족 never tag on their own name.
 */
export function attributeTags(text: string, brands: readonly BrandTerms[]): string[] {
  const prepared = prepareText(text);
  const masked = maskedText(prepared, matchBrands(prepared, brands).values());
  return COMPILED_LEXICON.filter((family) =>
    family.patterns.some((pattern) => pattern.test(masked)),
  ).map((family) => family.label);
}
