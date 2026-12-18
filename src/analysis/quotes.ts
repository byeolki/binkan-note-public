/**
 * Quotes and attribute tags from answer text (design 2.7). Quotes are verbatim substrings of
 * `response_text`, so `text === source.slice(start, end)` always holds.
 */
import { QUOTE_MAX_CHARS } from './constants.ts';
import { ATTRIBUTE_LEXICON } from './data/attribute-lexicon.ts';
import { mentions, normalizeForMatch, type MatchTerm } from './mention.ts';

/** A verbatim span of a source text. */
export interface TextSpan {
  text: string;
  start: number;
  end: number;
}

const LIST_MARKER = /^(?:[-*•·]|\d{1,2}[.)])\s+/u;
const SENTENCE_END = /[.!?。]+(?=\s|$)/gu;
const CLAUSE_END = /[,;·]\s+|\s+[-–]\s+/gu;
const LEADING_SPACE = /^\s+/u;
const TRAILING_SPACE = /\s+$/u;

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

function chunk(source: string, piece: TextSpan): TextSpan[] {
  const chunks: TextSpan[] = [];
  for (let from = piece.start; from < piece.end; from += QUOTE_MAX_CHARS) {
    const part = span(source, from, Math.min(piece.end, from + QUOTE_MAX_CHARS));
    if (part) chunks.push(part);
  }
  return chunks;
}

/** Splits an over-long piece at clause marks, then into fixed chunks, so every span fits. */
function fitLength(source: string, piece: TextSpan): TextSpan[] {
  if (piece.text.length <= QUOTE_MAX_CHARS) return [piece];
  return splitAt(source, piece, CLAUSE_END).flatMap((part) =>
    part.text.length <= QUOTE_MAX_CHARS ? [part] : chunk(source, part),
  );
}

function lineSegments(source: string, line: TextSpan): TextSpan[] {
  const marker = LIST_MARKER.exec(line.text);
  if (marker) {
    const item = span(source, line.start + marker[0].length, line.end);
    return item ? [item] : [];
  }
  return splitAt(source, line, SENTENCE_END);
}

/**
 * Splits an answer into list items and sentences, each at most 200 characters, with offsets into
 * the source. A list item is one segment; other lines split after sentence-ending punctuation.
 */
export function segmentAnswer(source: string): TextSpan[] {
  const segments: TextSpan[] = [];
  let lineStart = 0;
  for (const line of source.split('\n')) {
    const lineSpan = span(source, lineStart, lineStart + line.length);
    lineStart += line.length + 1;
    if (!lineSpan) continue;
    for (const segment of lineSegments(source, lineSpan)) {
      segments.push(...fitLength(source, segment));
    }
  }
  return segments;
}

/** The first segment of the answer that mentions one of the terms, or null. */
export function findQuote(source: string, terms: readonly MatchTerm[]): TextSpan | null {
  return segmentAnswer(source).find((segment) => mentions(segment.text, terms)) ?? null;
}

const NORMALIZED_LEXICON = ATTRIBUTE_LEXICON.map((family) => ({
  label: family.label,
  keywords: family.keywords.map(normalizeForMatch),
}));

/** Attribute-family labels whose keywords occur in the text, in lexicon order. */
export function attributeTags(text: string): string[] {
  const normalized = normalizeForMatch(text);
  return NORMALIZED_LEXICON.filter((family) =>
    family.keywords.some((keyword) => normalized.includes(keyword)),
  ).map((family) => family.label);
}
