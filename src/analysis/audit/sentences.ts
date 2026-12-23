/**
 * Sentence split and copied-pair search between an AI answer and a page it cited: character
 * trigram Jaccard on letters and digits, pairs at or above `COPIED_PAIR_MIN_JACCARD`.
 */
import {
  COPIED_PAIR_MIN_JACCARD,
  MAX_PAIRS_PER_PAGE_ANSWER,
  PAIR_SENTENCE_MAX_CHARS,
  type StoredCopiedPair,
  type SurfaceId,
} from '@contracts/types.ts';

/** Bold, code and heading marks, and list bullets or numbers at a line start. */
const MARKDOWN = /\*\*|__|`|^#+\s*|^\s*[-*•·]\s+|^\s*\d+\.\s+/gm;
/** Line breaks (list items, paragraphs), whitespace after ending punctuation, and 다. run-ons. */
const SENTENCE_BREAK = /\n+|(?<=[.!?。])\s+|(?<=다\.)/;

/**
 * The sentences of a text in order, markdown marks removed: split at line breaks (so each list
 * item stands alone), after `.`, `!`, `?` or `。` followed by whitespace, and after `다.` even
 * without a space. `StoredCopiedPair.answerSentenceIndex` indexes this list.
 */
export function splitSentences(text: string): string[] {
  return text
    .replace(MARKDOWN, '')
    .split(SENTENCE_BREAK)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence !== '');
}

/** Shorter sentences match boilerplate by chance. */
const MIN_PAIR_SENTENCE_CHARS = 25;
/** Longer runs are lists that lost their line breaks; they are compared on their start only. */
const MAX_COMPARED_SENTENCE_CHARS = 400;
/** Citation lines and bare links in an answer match page titles; they are not copied prose. */
const LINK_LINE = /\]\(|https?:\/\//;

/** Whether a sentence is long enough and not a link line, so it can be one side of a pair. */
export function isPairable(sentence: string): boolean {
  return sentence.replace(/\s/g, '').length >= MIN_PAIR_SENTENCE_CHARS && !LINK_LINE.test(sentence);
}

/** The sentences of a page text that can be one side of a pair, cut to the compared length. */
export function pairableSentences(text: string): string[] {
  return splitSentences(text)
    .filter(isPairable)
    .map((sentence) => sentence.slice(0, MAX_COMPARED_SENTENCE_CHARS));
}

/** Letters and digits only, lowercased: the form similarity is measured on. */
export function normalizeSentence(sentence: string): string {
  return sentence.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

export function trigrams(normalized: string): Set<string> {
  const grams = new Set<string>();
  for (let i = 0; i + 3 <= normalized.length; i += 1) grams.add(normalized.slice(i, i + 3));
  return grams;
}

function jaccardOf(shared: number, a: number, b: number): number {
  return shared / (a + b - shared);
}

/** Character-trigram Jaccard of two sentences after `normalizeSentence`; 0 when either has none. */
export function trigramJaccard(a: string, b: string): number {
  const left = trigrams(normalizeSentence(a));
  const right = trigrams(normalizeSentence(b));
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const gram of left) if (right.has(gram)) shared += 1;
  return jaccardOf(shared, left.size, right.size);
}

interface IndexedPage {
  sentences: readonly string[];
  grams: readonly Set<string>[];
  /** Trigram to the ids of the page sentences holding it, so long pages stay cheap. */
  index: ReadonlyMap<string, readonly number[]>;
}

/** Builds the trigram index of a page's pairable sentences once, for every answer citing it. */
export function indexPage(pageSentences: readonly string[]): IndexedPage {
  const grams = pageSentences.map((sentence) => trigrams(normalizeSentence(sentence)));
  const index = new Map<string, number[]>();
  grams.forEach((set, id) => {
    for (const gram of set) {
      const ids = index.get(gram);
      if (ids === undefined) index.set(gram, [id]);
      else ids.push(id);
    }
  });
  return { sentences: pageSentences, grams, index };
}

/** The page sentence most similar to `sentence` (ties: the earlier one), with its Jaccard. */
function bestMatch(page: IndexedPage, sentence: string): { id: number; jaccard: number } | null {
  const grams = trigrams(normalizeSentence(sentence));
  if (grams.size === 0) return null;
  const shared = new Map<number, number>();
  for (const gram of grams) {
    for (const id of page.index.get(gram) ?? []) shared.set(id, (shared.get(id) ?? 0) + 1);
  }
  let best: { id: number; jaccard: number } | null = null;
  for (const [id, count] of shared) {
    const jaccard = jaccardOf(count, grams.size, page.grams[id]?.size ?? 0);
    if (best === null || jaccard > best.jaccard || (jaccard === best.jaccard && id < best.id)) {
      best = { id, jaccard };
    }
  }
  return best;
}

export interface PairAnswer {
  questionSlug: string;
  surfaceId: SurfaceId;
  /** The answer's full `response_text`. */
  text: string;
}

/**
 * Copied pairs between one answer and one page: for each pairable answer sentence, its most
 * similar page sentence when the trigram Jaccard is at least `COPIED_PAIR_MIN_JACCARD`. Keeps the
 * `MAX_PAIRS_PER_PAGE_ANSWER` most similar (ties: the earlier answer sentence), in answer order.
 */
export function copiedPairs(answer: PairAnswer, page: IndexedPage): StoredCopiedPair[] {
  const found: StoredCopiedPair[] = [];
  splitSentences(answer.text).forEach((sentence, answerSentenceIndex) => {
    if (!isPairable(sentence)) return;
    const compared = sentence.slice(0, MAX_COMPARED_SENTENCE_CHARS);
    const best = bestMatch(page, compared);
    const pageSentence = best === null ? undefined : page.sentences[best.id];
    if (best === null || pageSentence === undefined || best.jaccard < COPIED_PAIR_MIN_JACCARD)
      return;
    found.push({
      questionSlug: answer.questionSlug,
      surfaceId: answer.surfaceId,
      answerSentenceIndex,
      answerSentence: sentence.slice(0, PAIR_SENTENCE_MAX_CHARS),
      pageSentence: pageSentence.slice(0, PAIR_SENTENCE_MAX_CHARS),
      jaccard: best.jaccard,
    });
  });
  return found
    .toSorted((a, b) => b.jaccard - a.jaccard || a.answerSentenceIndex - b.answerSentenceIndex)
    .slice(0, MAX_PAIRS_PER_PAGE_ANSWER)
    .toSorted((a, b) => a.answerSentenceIndex - b.answerSentenceIndex);
}
