/**
 * Answer text as the question page shows it, sentence by sentence, and the lookup that puts a
 * stored copied pair on one of those sentences.
 */
import { COPIED_PAIR_MIN_JACCARD } from '@contracts/types.ts';
import { cleanQuote, isLinkOnlyLine, segmentAnswerWhole, stripScraperTokens } from './quotes.ts';

const CITATION_MARKER = /\s*\[\d+(?:\s*,\s*\d+)*\]/gu;
const EMPTY_PARENS = /\(\s*\)/gu;
const TABLE_CELL = /\|/u;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const NOT_LETTER_OR_DIGIT = /[^\p{L}\p{N}]/gu;
const RUN_OF_SPACES = /\s{2,}/gu;
const AFTER_SENTENCE_END = /(?<=[.!?。])\s+/u;
const ORDINAL_ONLY = /^\d{1,2}[.)]$/u;
/** A source name in brackets left over from an inline citation link, such as "(example.com)". */
const BRACKETED_DOMAIN = /^\(\s*[\w.-]+\.[a-z]{2,}\s*\)$/iu;
const TRIGRAM = 3;
/** Shorter normalized pair sentences are too generic to place by containment alone. */
const MIN_CONTAINED_CHARS = 10;

function tableRowText(text: string): string {
  return text
    .split(TABLE_CELL)
    .map((cell) => cell.trim())
    .filter((cell) => cell !== '')
    .join(' · ');
}

function displayText(segment: string): string {
  // Scraper ids are wrapped in underscores, which cleanQuote would take for emphasis markers.
  const cleaned = cleanQuote(stripScraperTokens(segment))
    .replace(CITATION_MARKER, '')
    .replace(EMPTY_PARENS, '');
  const flat = TABLE_CELL.test(cleaned) ? tableRowText(cleaned) : cleaned;
  return flat.replace(RUN_OF_SPACES, ' ').trim();
}

/**
 * The answer as display sentences: list items, headings, table rows (cells joined by " · ") and
 * sentences (a list item or heading with several sentences gives several), Markdown removed, citation markers such as "[1, 2]" and scraper tokens dropped.
 * Reference lines that hold only links and pieces without a letter or digit (rules, table
 * separators) are left out, since the cited pages are listed separately.
 */
export function answerSentences(responseText: string): string[] {
  const pieces = segmentAnswerWhole(responseText)
    .filter((segment) => !isLinkOnlyLine(segment.text))
    .flatMap((segment) => displayText(segment.text).split(AFTER_SENTENCE_END));
  return joinOrdinals(pieces).filter(
    (text) => LETTER_OR_DIGIT.test(text) && !BRACKETED_DOMAIN.test(text),
  );
}

/**
 * Keeps a lone ordinal such as "1." with the text after it. Cleaned text is split at sentence
 * ends once more because in the raw text a period followed by "**" is no sentence end to
 * `segmentAnswerWhole`, while "**1. Title**" is split after the ordinal.
 */
function joinOrdinals(pieces: readonly string[]): string[] {
  const joined: string[] = [];
  for (const piece of pieces) {
    const last = joined.at(-1);
    if (last !== undefined && ORDINAL_ONLY.test(last))
      joined[joined.length - 1] = `${last} ${piece}`;
    else joined.push(piece);
  }
  return joined;
}

function normalized(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(NOT_LETTER_OR_DIGIT, '');
}

function trigrams(text: string): Set<string> {
  const grams = new Set<string>();
  for (let i = 0; i + TRIGRAM <= text.length; i += 1) grams.add(text.slice(i, i + TRIGRAM));
  return grams;
}

/** Character-trigram Jaccard of the letters and digits of two texts. */
export function trigramJaccard(a: string, b: string): number {
  const left = trigrams(normalized(a));
  const right = trigrams(normalized(b));
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const gram of left) if (right.has(gram)) shared += 1;
  return shared / (left.size + right.size - shared);
}

function placementScore(sentence: string, pairSentence: string): number {
  const pair = normalized(pairSentence);
  if (pair.length >= MIN_CONTAINED_CHARS && normalized(sentence).includes(pair)) return 1;
  return trigramJaccard(sentence, pairSentence);
}

/**
 * Index of the display sentence a stored pair's answer sentence belongs to, or null when none is
 * close enough. Matched by text, not by the stored index: the crawl splits sentences its own way
 * (dropping short ones and cutting long ones), so its index need not point at the same display
 * sentence. The best match wins; the first one on a tie.
 */
export function findPairedSentence(
  sentences: readonly string[],
  pairSentence: string,
): number | null {
  let bestIndex: number | null = null;
  let bestScore = COPIED_PAIR_MIN_JACCARD;
  for (const [index, sentence] of sentences.entries()) {
    const score = placementScore(sentence, pairSentence);
    if (score > bestScore || (bestIndex === null && score === bestScore)) {
      bestIndex = index;
      bestScore = score;
    }
  }
  return bestIndex;
}
