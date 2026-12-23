/*
 * What an answer's own text holds of the disclosure word list, as the site writes it. The list is
 * matched as plain words, so every line states only which words the text contains, never what the
 * answer meant, did or left out.
 */
import type { AnswerView, Count, DisclosureWordMention } from '@contracts/types.ts';
import { quotedWord } from './copy.ts';
import { floorCount } from './label-copy.ts';

/** The three words that stand for the whole list; the middle dots must not break. */
export const ANSWER_WORDS_TERM = '협찬·광고·제휴';

export type AnswerWords =
  { kind: 'silent' } | { kind: 'mention'; mention: DisclosureWordMention; word: string };

/**
 * The answer's words, for an answer citing a page with a disclosure; null for any other answer,
 * which the measure does not cover.
 */
export function answerWords(
  answer: Pick<AnswerView, 'disclosureWordMentions'>,
): AnswerWords | null {
  const mentions = answer.disclosureWordMentions;
  if (mentions === null) return null;
  const [first] = mentions;
  if (first === undefined) return { kind: 'silent' };
  return { kind: 'mention', mention: first, word: quotedWord(first.word) };
}

/** The question page line under an answer's header. */
export function answerWordsLine(words: AnswerWords): string {
  return words.kind === 'silent'
    ? `답변에 ${ANSWER_WORDS_TERM} 같은 말이 없어요`
    : `답변에 ${words.word} 말이 있어요`;
}

/** The short form after the speaker of the landing's struck sentence. */
export function answerWordsNote(words: AnswerWords): string {
  return words.kind === 'silent'
    ? `답변에 ${ANSWER_WORDS_TERM} 같은 말 없음`
    : `답변에 ${words.word} 말 있음`;
}

/**
 * The silent count after a statement that already names the answers citing a disclosed page; null
 * when it is zero, since "최소 0개" says nothing.
 */
export function silentAfterLine(silent: Count): string | null {
  if (silent.k === 0) return null;
  return `그중 ${floorCount(silent.k, '개')}는 답변 어디에도 ${ANSWER_WORDS_TERM} 같은 말이 없었어요.`;
}

/** The edition-wide silent count as one sentence; null when it is zero. */
export function silentAllLine(silent: Count): string | null {
  if (silent.k === 0) return null;
  return `협찬·제휴 표시가 있는 페이지를 인용한 AI 답변 ${String(silent.n)}개 중 ${floorCount(silent.k, '개')}는 답변 어디에도 ${ANSWER_WORDS_TERM} 같은 말이 없었어요.`;
}

const LATIN_WORD = /^[A-Za-z]+$/u;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/**
 * The quoted sentence split around the first place the word occurs, matched as the finder matches
 * it (NFKC, a Latin word in any case and only as a whole word), so the word can be marked inside
 * the sentence as written; null when it cannot be placed on the written text.
 */
export function splitAtWord(
  quote: string,
  word: string,
): { before: string; word: string; after: string } | null {
  const normalized = quote.normalize('NFKC');
  // An index into the normalized text is only valid on the written one when the lengths agree.
  if (normalized.length !== quote.length) return null;
  const escaped = escapeRegExp(word);
  const pattern = LATIN_WORD.test(word)
    ? new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, 'iu')
    : new RegExp(escaped, 'u');
  const at = pattern.exec(normalized)?.index;
  if (at === undefined) return null;
  return {
    before: quote.slice(0, at),
    word: quote.slice(at, at + word.length),
    after: quote.slice(at + word.length),
  };
}
