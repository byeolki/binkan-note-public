import { describe, expect, it } from 'vitest';
import {
  copiedPairs,
  indexPage,
  isPairable,
  pairableSentences,
  splitSentences,
  trigramJaccard,
} from '../../src/analysis/audit/sentences.ts';
import {
  COPIED_PAIR_MIN_JACCARD,
  MAX_PAIRS_PER_PAGE_ANSWER,
  PAIR_SENTENCE_MAX_CHARS,
} from '../../src/contracts/types.ts';

const ANSWER = { questionSlug: 'mattress-best-value', surfaceId: 'openai/gpt-5.5' };

describe('splitSentences', () => {
  it('splits Korean prose after ending punctuation followed by a space', () => {
    expect(
      splitSentences('스프링이 단단합니다. 폼은 부드러워요! 어떤 걸 고를까요? 둘 다 좋아요'),
    ).toEqual(['스프링이 단단합니다.', '폼은 부드러워요!', '어떤 걸 고를까요?', '둘 다 좋아요']);
  });

  it('splits after 다. even without a space', () => {
    expect(splitSentences('가격이 저렴합니다.배송도 빠릅니다.')).toEqual([
      '가격이 저렴합니다.',
      '배송도 빠릅니다.',
    ]);
  });

  it('keeps each list item on its own, without bullets, numbers or markdown marks', () => {
    const text =
      '## 추천 제품\n- **A 매트리스**: 단단함\n* B 토퍼\n• C 베개\n1. 첫째 이유\n12. 열두째 이유';
    expect(splitSentences(text)).toEqual([
      '추천 제품',
      'A 매트리스: 단단함',
      'B 토퍼',
      'C 베개',
      '첫째 이유',
      '열두째 이유',
    ]);
  });

  it('does not split inside numbers or at a dot without a following space', () => {
    expect(splitSentences('가격은 1.5배 비쌉니다')).toEqual(['가격은 1.5배 비쌉니다']);
  });

  it('drops empty pieces', () => {
    expect(splitSentences('\n\n  \n')).toEqual([]);
  });
});

describe('isPairable', () => {
  it('needs at least 25 non-space characters', () => {
    expect(isPairable('가'.repeat(24))).toBe(false);
    expect(isPairable('가'.repeat(25))).toBe(true);
    expect(isPairable(`${'가 '.repeat(24)}`)).toBe(false);
  });

  it('excludes citation lines and bare links', () => {
    expect(isPairable('자세한 내용은 [샘플 블로그](https://example.com)에서 확인하세요')).toBe(
      false,
    );
    expect(isPairable('자세한 내용은 https://example.com/post 페이지에서 확인할 수 있습니다')).toBe(
      false,
    );
  });
});

describe('trigramJaccard', () => {
  it('is 1 for sentences that differ only in spacing, case and punctuation', () => {
    expect(trigramJaccard('Hybrid 매트리스, 추천!', 'hybrid매트리스 추천')).toBe(1);
  });

  it('is 0 when a side has no trigram', () => {
    expect(trigramJaccard('가나', '가나다라')).toBe(0);
  });

  it('measures shared trigrams over the union', () => {
    // abcd -> abc, bcd; abce -> abc, bce: one shared of three.
    expect(trigramJaccard('abcd', 'abce')).toBeCloseTo(1 / 3);
  });
});

describe('copiedPairs', () => {
  const near = '독립 스프링 구조라 옆 사람이 뒤척여도 진동이 거의 전해지지 않습니다.';
  const nearPage = '독립 스프링 구조라서 옆 사람이 뒤척여도 진동이 거의 전해지지 않아요.';

  it('pairs an answer sentence with its most similar page sentence at Jaccard >= 0.5', () => {
    const page = indexPage(
      pairableSentences(`관련 없는 문장이 하나 길게 이어지고 있습니다.\n${nearPage}`),
    );
    const pairs = copiedPairs({ ...ANSWER, text: `짧은 첫 문장.\n${near}` }, page);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({
      ...ANSWER,
      answerSentenceIndex: 1,
      answerSentence: near,
      pageSentence: nearPage,
    });
    expect(pairs[0]?.jaccard).toBeGreaterThanOrEqual(COPIED_PAIR_MIN_JACCARD);
    expect(splitSentences(`짧은 첫 문장.\n${near}`)[1]).toBe(near);
  });

  it('drops a best match below the threshold', () => {
    const answer = '메모리폼 매트리스는 몸의 굴곡을 따라 눌려 허리 부담을 줄여 줍니다.';
    const page = '메모리폼 제품은 체온에 반응해서 천천히 모양이 바뀌는 소재로 만듭니다.';
    expect(trigramJaccard(answer, page)).toBeLessThan(COPIED_PAIR_MIN_JACCARD);
    expect(copiedPairs({ ...ANSWER, text: answer }, indexPage(pairableSentences(page)))).toEqual(
      [],
    );
  });

  it('keeps a pair exactly at the threshold and drops one just under it', () => {
    // a..z has 24 trigrams; a..n shares all its 12, a..m its 11.
    const answer = 'abcdefghijklmnopqrstuvwxyz';
    expect(trigramJaccard(answer, 'abcdefghijklmn')).toBe(COPIED_PAIR_MIN_JACCARD);
    expect(copiedPairs({ ...ANSWER, text: answer }, indexPage(['abcdefghijklmn']))).toHaveLength(1);
    expect(copiedPairs({ ...ANSWER, text: answer }, indexPage(['abcdefghijklm']))).toEqual([]);
  });

  it('ignores short sentences and link lines on the answer side', () => {
    const sentence = '자세한 비교는 https://example.com/review 에서 확인할 수 있습니다';
    expect(copiedPairs({ ...ANSWER, text: sentence }, indexPage([sentence]))).toEqual([]);
    expect(
      copiedPairs({ ...ANSWER, text: '짧은 문장입니다.' }, indexPage(['짧은 문장입니다.'])),
    ).toEqual([]);
  });

  it('keeps at most three pairs per page per answer, the most similar, in answer order', () => {
    const sentences = [
      '첫째 문장은 매트리스의 스프링 구조와 내구성에 대해 길게 설명합니다.',
      '둘째 문장은 토퍼의 두께와 밀도 차이에 대해 자세하게 설명합니다.',
      '셋째 문장은 베개의 높이와 목 건강의 관계를 차근차근 설명합니다.',
      '넷째 문장은 침대 프레임의 소음과 조립 방법을 꼼꼼하게 설명합니다.',
    ];
    const page = indexPage([
      sentences[0] ?? '',
      `${sentences[1] ?? ''} 덧붙임`,
      sentences[2] ?? '',
      sentences[3] ?? '',
    ]);
    const pairs = copiedPairs({ ...ANSWER, text: sentences.join('\n') }, page);
    expect(pairs).toHaveLength(MAX_PAIRS_PER_PAGE_ANSWER);
    expect(pairs.map((pair) => pair.answerSentenceIndex)).toEqual([0, 2, 3]);
  });

  it('cuts both stored sentences to the contract length', () => {
    const long = `${'매트리스 스프링 비교 '.repeat(30)}끝입니다.`;
    const [pair] = copiedPairs({ ...ANSWER, text: long }, indexPage(pairableSentences(long)));
    expect(pair?.answerSentence).toHaveLength(PAIR_SENTENCE_MAX_CHARS);
    expect(pair?.pageSentence).toHaveLength(PAIR_SENTENCE_MAX_CHARS);
    expect(pair?.jaccard).toBe(1);
  });
});
