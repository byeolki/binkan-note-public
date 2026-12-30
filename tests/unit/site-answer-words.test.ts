import { describe, expect, it } from 'vitest';
import { DISCLOSURE_WORDS } from '../../src/analysis/answer-disclosure.ts';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import type { DisclosureWordMention } from '../../src/contracts/types.ts';
import {
  ANSWER_WORDS_TERM,
  answerWords,
  SCENE_SILENT_NOTE,
  answerWordsLine,
  landingFact,
  quotedWithSubject,
  silentAfterLine,
  silentAllLine,
  silentSurfaceCell,
  splitAtWord,
} from '../../src/components/answer-words.ts';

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
    expect(SCENE_SILENT_NOTE).toBe(`${ANSWER_WORDS_TERM} 같은 말 없음`);
  });

  it('names the first mention and quotes its sentence as written', () => {
    const first = mention('광고', '이 링크는 광고를 포함해요.');
    const words = answerWords({
      disclosureWordMentions: [first, mention('파트너스', '쿠팡 파트너스 링크예요.')],
    });
    expect(words).toEqual({ kind: 'mention', mention: first, word: "'광고'가" });
    if (words === null) return;
    expect(answerWordsLine(words)).toBe("답변에 '광고'가 들어간 문장이 있어요");
  });

  // A Korean word is matched as letters ('광고' in '광고형'), so the line claims a sentence the
  // letters stand in, never that the answer used the word.
  it('says only that the letters stand in a sentence', () => {
    const words = answerWords({
      disclosureWordMentions: [mention('광고', '광고형 요금제는 월 5,500원이에요.')],
    });
    if (words === null) throw new Error('a mention is not null');
    expect(answerWordsLine(words)).toBe("답변에 '광고'가 들어간 문장이 있어요");
    expect(answerWordsLine(words)).not.toMatch(/라는 말/u);
  });

  it('picks the subject particle from the last Hangul syllable', () => {
    expect(quotedWithSubject('협찬')).toBe("'협찬'이");
    expect(quotedWithSubject('제휴')).toBe("'제휴'가");
    expect(quotedWithSubject('밀기 위한')).toBe("'밀기 위한'이");
    expect(quotedWithSubject('지원을 받')).toBe("'지원을 받'이");
  });

  it('picks the particle of a Latin word from its Korean reading', () => {
    expect(quotedWithSubject('PPL')).toBe("'PPL'이");
    expect(quotedWithSubject('ad')).toBe("'ad'가");
    const expected: Record<string, string> = {
      PPL: '이',
      affiliate: '가',
      affiliates: '가',
      affiliated: '가',
      sponsor: '가',
      sponsors: '가',
      sponsored: '가',
      sponsorship: '이',
      ad: '가',
      ads: '가',
      advertisement: '가',
      advertising: '이',
    };
    const latin = DISCLOSURE_WORDS.filter((word) => /^[A-Za-z]+$/u.test(word));
    expect(latin).toEqual(Object.keys(expected));
    for (const word of latin) {
      expect(quotedWithSubject(word), word).toBe(`'${word}'${expected[word] ?? ''}`);
    }
  });

  it('refuses a Latin word it has no reading for', () => {
    expect(() => quotedWithSubject('promo')).toThrow(/promo/u);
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
      SCENE_SILENT_NOTE,
      silentAfterLine({ k: 3, n: 4 }),
      silentAllLine({ k: 59, n: 94 }),
      landingFact({ k: 58, n: 79 }, 93)?.sentence,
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
      `전체 분야에서 협찬·제휴 표시가 있는 페이지를 인용한 답변 94개 중 최소 59개는 답변 어디에도 ${ANSWER_WORDS_TERM} 같은 말이 없었어요.`,
    );
  });

  it('is null at zero, which would be a zero of a lower bound', () => {
    expect(silentAfterLine({ k: 0, n: 5 })).toBeNull();
    expect(silentAllLine({ k: 0, n: 5 })).toBeNull();
  });
});

describe('landingFact', () => {
  it('states the edition-wide silent count with its scope, 최소 and the total', () => {
    const fact = landingFact({ k: 58, n: 79 }, 93);
    expect(fact?.scope).toBe('질문 93개 전체에서');
    expect(fact?.count).toBe('79개 중 최소 58개');
    expect(fact?.sentence).toBe(
      `표시가 있는 페이지를 인용한 AI 답변 79개 중 최소 58개에는 ${ANSWER_WORDS_TERM} 같은 말이 없었어요.`,
    );
  });

  it('takes the scope from the question count it is given', () => {
    expect(landingFact({ k: 1, n: 2 }, 12)?.scope).toBe('질문 12개 전체에서');
  });

  it('joins its styled parts into the sentence, with one space before the link', () => {
    const fact = landingFact({ k: 3, n: 4 }, 5);
    expect(fact).not.toBeNull();
    if (fact === null) return;
    expect(`${fact.lead}${fact.count}${fact.middle}${fact.term} ${fact.link}${fact.end}`).toBe(
      fact.sentence,
    );
    expect(fact.term).toBe(ANSWER_WORDS_TERM);
    expect(fact.link).toBe('같은 말');
  });

  it('is null at zero, which would be a zero of a lower bound', () => {
    expect(landingFact({ k: 0, n: 79 }, 93)).toBeNull();
  });
});

describe('silentSurfaceCell', () => {
  it('writes the silent count with 최소 after its total', () => {
    expect(silentSurfaceCell({ k: 17, n: 21 })).toBe('21개 중 최소 17개');
  });

  // A surface can cite many pages and still have no answer citing one where the site found a mark.
  it('names the condition when no answer of the surface cites a page with a found mark', () => {
    expect(silentSurfaceCell({ k: 0, n: 0 })).toBe('표시를 찾은 페이지를 인용한 답변 없음');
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

  it('is null when equal lengths hide a shifted index', () => {
    // 'ﬁ' expands to two letters and 'e' with a combining accent composes to one.
    expect(splitAtWord('ﬁ광고e\u0301', '광고')).toBeNull();
  });

  it('marks 대가 at the start of a word, not the letters inside 가격대가', () => {
    expect(splitAtWord('가격대가 높은 편이라 그 대가로 혜택이 커요.', '대가')).toEqual({
      before: '가격대가 높은 편이라 그 ',
      word: '대가',
      after: '로 혜택이 커요.',
    });
  });

  it('is null when the word is not in the sentence', () => {
    expect(splitAtWord('가격이 좋아요.', '협찬')).toBeNull();
  });
});
