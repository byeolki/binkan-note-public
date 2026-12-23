/*
 * Marks the words of one sentence of a copied pair that the other sentence does not share, so the
 * pairs table can grey them out and leave the shared text in ink. Words are compared whole, after
 * trimming punctuation at their ends; this is a reading aid, not the similarity measure (that is
 * the trigram Jaccard computed at fetch time).
 */

export interface DiffPart {
  text: string;
  isShared: boolean;
}

const EDGE_PUNCTUATION = /^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu;

function wordKey(word: string): string {
  return word.replace(EDGE_PUNCTUATION, '').normalize('NFC');
}

/** The parts of `sentence`, split at spaces, each marked shared when `other` has the same word. */
export function diffParts(sentence: string, other: string): DiffPart[] {
  const otherWords = new Set(
    other
      .split(/\s+/u)
      .map(wordKey)
      .filter((key) => key !== ''),
  );
  const parts: DiffPart[] = [];
  for (const token of sentence.split(/(\s+)/u)) {
    if (token === '') continue;
    const isSpace = /^\s+$/u.test(token);
    const key = wordKey(token);
    const isShared = isSpace || key === '' || otherWords.has(key);
    const last = parts.at(-1);
    // Spaces join the run before them, so a run of greyed words reads as one span.
    if (last !== undefined && (last.isShared === isShared || isSpace)) {
      last.text += token;
    } else {
      parts.push({ text: token, isShared });
    }
  }
  return parts;
}
