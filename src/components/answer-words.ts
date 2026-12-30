/*
 * What an answer's own text holds of the disclosure word list, as the site writes it. The list is
 * matched as plain words, so every line states only which words the text contains, never what the
 * answer meant, did or left out.
 */
import type { AnswerView, Count, DisclosureWordMention } from '@contracts/types.ts';
import { disclosureWordPattern } from '../analysis/answer-disclosure.ts';
import { withSubject } from './copy.ts';
import { floorCount } from './label-copy.ts';

/** The three words that stand for the whole list; the middle dots must not break. */
export const ANSWER_WORDS_TERM = '협찬·광고·제휴';

/** The words that link to the list on /about, right after the term. */
export const ANSWER_WORDS_LINK_TEXT = '같은 말';

/** The section of /about that gives the word list and how it is matched. */
export const ANSWER_WORDS_PATH = '/about/#answer-words';

/** The link after a quoted mention: a listed word counts whatever it means in the sentence. */
export const ANSWER_WORDS_MEANING_NOTE = '뜻은 가리지 않아요';

/** The note after the speaker of the landing's struck sentence, for an answer with no listed word. */
export const SCENE_SILENT_NOTE = `${ANSWER_WORDS_TERM} 같은 말 없음`;

export type AnswerWords =
  { kind: 'silent' } | { kind: 'mention'; mention: DisclosureWordMention; word: string };

const LATIN_WORD = /^[A-Za-z]+$/u;

/*
 * Whether the Korean reading of each listed Latin word ends in a consonant, which picks 이 or 가
 * after it (PPL is read 피피엘, ad 애드). Keyed by the list's own spelling, the form a mention
 * carries.
 */
const LATIN_READING_ENDS_IN_CONSONANT: Readonly<Record<string, boolean>> = {
  PPL: true,
  affiliate: false,
  affiliates: false,
  affiliated: false,
  sponsor: false,
  sponsors: false,
  sponsored: false,
  sponsorship: true,
  ad: false,
  ads: false,
  advertisement: false,
  advertising: true,
};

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
  return { kind: 'mention', mention: first, word: quotedWithSubject(first.word) };
}

/**
 * "'대가'가" / "'PPL'이": a listed word in quotes with the subject particle it takes.
 *
 * @throws Error for a Latin word without a reading in the table, so a new list word cannot ship
 *   with a guessed particle.
 */
export function quotedWithSubject(word: string): string {
  if (!LATIN_WORD.test(word)) return `'${word}'${withSubject(word).slice(word.length)}`;
  const endsInConsonant = LATIN_READING_ENDS_IN_CONSONANT[word];
  if (endsInConsonant === undefined) throw new Error(`no Korean reading for the word '${word}'`);
  return `'${word}'${endsInConsonant ? '이' : '가'}`;
}

/**
 * The question page line under an answer's header. A mention is matched as letters, also inside a
 * longer word, so the line claims only a sentence the letters stand in, not the word itself.
 */
export function answerWordsLine(words: AnswerWords): string {
  return words.kind === 'silent'
    ? `답변에 ${ANSWER_WORDS_TERM} 같은 말이 없어요`
    : `답변에 ${words.word} 들어간 문장이 있어요`;
}

/** The per-surface cell on /about: n is the answers citing a page where the site found a mark. */
export function silentSurfaceCell({ k, n }: Count): string {
  return n === 0
    ? '표시를 찾은 페이지를 인용한 답변 없음'
    : `${String(n)}개 중 ${floorCount(k, '개')}`;
}

/**
 * The silent count after a statement that already names the answers citing a disclosed page; null
 * when it is zero, since "최소 0개" says nothing.
 */
export function silentAfterLine(silent: Count): string | null {
  if (silent.k === 0) return null;
  return `그중 ${floorCount(silent.k, '개')}는 답변 어디에도 ${ANSWER_WORDS_TERM} 같은 말이 없었어요.`;
}

/**
 * The edition-wide silent count as one sentence; null when it is zero. It opens with its scope
 * because it follows a category's line on the landing card, and it stays short enough for the
 * landing description to hold both lines.
 */
export function silentAllLine(silent: Count): string | null {
  if (silent.k === 0) return null;
  return `전체 분야에서 협찬·제휴 표시가 있는 페이지를 인용한 답변 ${String(silent.n)}개 중 ${floorCount(silent.k, '개')}는 답변 어디에도 ${ANSWER_WORDS_TERM} 같은 말이 없었어요.`;
}

/** The landing's edition-wide fact about answers citing a marked page, cut where it is styled. */
export interface LandingFact {
  /** The scope above the sentence, since the count over it covers one question only. */
  scope: string;
  lead: string;
  /** The bold part: "79개 중 최소 58개". */
  count: string;
  middle: string;
  /** The term that must not break at its middle dots. */
  term: string;
  /** The words that link to the list on /about. */
  link: string;
  end: string;
  /** The whole sentence, the parts above joined. */
  sentence: string;
}

/**
 * The fact inside each landing result: of the answers citing a page with a disclosure, at least k
 * hold none of the listed words. Null when k is zero, since "최소 0개" says nothing.
 */
export function landingFact(silent: Count, questionCount: number): LandingFact | null {
  if (silent.k === 0) return null;
  const lead = '표시가 있는 페이지를 인용한 AI 답변 ';
  const count = `${String(silent.n)}개 중 ${floorCount(silent.k, '개')}`;
  const middle = '에는 ';
  const end = '이 없었어요.';
  return {
    scope: `질문 ${String(questionCount)}개 전체에서`,
    lead,
    count,
    middle,
    term: ANSWER_WORDS_TERM,
    link: ANSWER_WORDS_LINK_TEXT,
    end,
    sentence: `${lead}${count}${middle}${ANSWER_WORDS_TERM} ${ANSWER_WORDS_LINK_TEXT}${end}`,
  };
}

/**
 * The quoted sentence split around the first place the word occurs, matched with the finder's own
 * pattern on the NFKC text, so the word can be marked inside
 * the sentence as written; null when it cannot be placed on the written text.
 */
export function splitAtWord(
  quote: string,
  word: string,
): { before: string; word: string; after: string } | null {
  const normalized = quote.normalize('NFKC');
  // An index into the normalized text is only valid on the written one when the lengths agree.
  if (normalized.length !== quote.length) return null;
  const match = disclosureWordPattern(word).exec(normalized);
  if (match === null) return null;
  const at = match.index;
  // Equal lengths can still hide a shift (one character expands, a later one composes).
  if (
    quote
      .slice(at, at + word.length)
      .normalize('NFKC')
      .toLowerCase() !== match[0].toLowerCase()
  ) {
    return null;
  }
  return {
    before: quote.slice(0, at),
    word: quote.slice(at, at + word.length),
    after: quote.slice(at + word.length),
  };
}
