import { describe, expect, it } from 'vitest';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import type { DisclosureWordMention } from '../../src/contracts/types.ts';
import {
  ANSWER_WORDS_TERM,
  answerWords,
  answerWordsLine,
  answerWordsNote,
  silentAfterLine,
  silentAllLine,
  splitAtWord,
} from '../../src/components/answer-words.ts';
import { quotedWord } from '../../src/components/copy.ts';

const mention = (word: string, quote: string): DisclosureWordMention => ({
  sentenceIndex: 2,
  word,
  quote,
});

// Copy may state only what the text contains, never what an answer or a service did.
const CLAIMS = /숨|감추|감췄|지우|지웠|빼먹|빠뜨|알리지 않|말하지 않|누락/u;

describe('answerWords', () => {
  it('is null for an answer that cites no page with a disclosure', () => {
    expect(answerWords({ disclosureWordMentions: null })).toBeNull();
  });

  it('calls an answer with no listed word silent', () => {
    const words = answerWords({ disclosureWordMentions: [] });
    expect(words).toEqual({ kind: 'silent' });
    if (words === null) return;
    expect(answerWordsLine(words)).toBe(`답변에 ${ANSWER_WORDS_TERM} 같은 말이 없어요`);
    expect(answerWordsNote(words)).toBe(`답변에 ${ANSWER_WORDS_TERM} 같은 말 없음`);
  });

  it('names the first mention and quotes its sentence as written', () => {
    const first = mention('광고', '이 링크는 광고를 포함해요.');
    const words = answerWords({
      disclosureWordMentions: [first, mention('파트너스', '쿠팡 파트너스 링크예요.')],
    });
    expect(words).toEqual({ kind: 'mention', mention: first, word: "'광고'라는" });
    if (words === null) return;
    expect(answerWordsLine(words)).toBe("답변에 '광고'라는 말이 있어요");
    expect(answerWordsNote(words)).toBe("답변에 '광고'라는 말 있음");
  });

  it('picks the quotative particle from the last syllable', () => {
    expect(quotedWord('협찬')).toBe("'협찬'이라는");
    expect(quotedWord('제휴')).toBe("'제휴'라는");
    expect(quotedWord('밀기 위한')).toBe("'밀기 위한'이라는");
  });

  it('reads the fixture answers as the contract sets them', () => {
    const lines = SITE_AUDIT_FIXTURE.questions
      .flatMap((label) => label.answers)
      .map(answerWords)
      .filter((words) => words !== null);
    expect(lines.some((words) => words.kind === 'silent')).toBe(true);
    expect(lines.some((words) => words.kind === 'mention')).toBe(true);
  });

  it('never says what an answer did, only what its text holds', () => {
    const texts = [
      answerWordsLine({ kind: 'silent' }),
      answerWordsNote({ kind: 'silent' }),
      silentAfterLine({ k: 3, n: 4 }),
      silentAllLine({ k: 59, n: 94 }),
    ];
    for (const text of texts) expect(text).not.toMatch(CLAIMS);
  });
});

describe('silent count lines', () => {
  it('writes the silent count with 최소 and its total as a denominator', () => {
    expect(silentAfterLine({ k: 18, n: 25 })).toBe(
      `그중 최소 18개는 답변 어디에도 ${ANSWER_WORDS_TERM} 같은 말이 없었어요.`,
    );
    expect(silentAllLine({ k: 59, n: 94 })).toBe(
      `협찬·제휴 표시가 있는 페이지를 인용한 AI 답변 94개 중 최소 59개는 답변 어디에도 ${ANSWER_WORDS_TERM} 같은 말이 없었어요.`,
    );
  });

  it('is null at zero, which would be a zero of a lower bound', () => {
    expect(silentAfterLine({ k: 0, n: 5 })).toBeNull();
    expect(silentAllLine({ k: 0, n: 5 })).toBeNull();
  });
});

describe('splitAtWord', () => {
  it('splits a Korean word inside a longer word', () => {
    expect(splitAtWord('광고형 요금제가 있어요.', '광고')).toEqual({
      before: '',
      word: '광고',
      after: '형 요금제가 있어요.',
    });
  });

  it('finds a Latin word only as a whole word, in any case', () => {
    expect(splitAtWord('Some advice: this Ad is paid.', 'ad')).toEqual({
      before: 'Some advice: this ',
      word: 'Ad',
      after: ' is paid.',
    });
  });

  it('finds full-width Latin as the finder does', () => {
    expect(splitAtWord('ＰＰＬ 제품이에요', 'PPL')).toEqual({
      before: '',
      word: 'ＰＰＬ',
      after: ' 제품이에요',
    });
  });

  it('is null when the word is not in the sentence', () => {
    expect(splitAtWord('가격이 좋아요.', '협찬')).toBeNull();
  });
});
