import { describe, expect, it } from 'vitest';
import {
  answerSentences,
  findPairedSentence,
  trigramJaccard,
} from '../../src/analysis/answer-sentences.ts';
import { reAskUrl } from '../../src/analysis/re-ask.ts';

describe('answerSentences', () => {
  it('splits a bold sentence from the next one and drops the Markdown', () => {
    expect(answerSentences('**첫 문장은 굵게 썼습니다.** 둘째 문장이 이어집니다.')).toEqual([
      '첫 문장은 굵게 썼습니다.',
      '둘째 문장이 이어집니다.',
    ]);
  });

  it('keeps an ordinal heading whole and gives list items one entry each', () => {
    const text = '**1. 넷플릭스 (해외 영화 위주)**\n- 오리지널이 많습니다.\n* 요금이 올랐습니다.';
    expect(answerSentences(text)).toEqual([
      '1. 넷플릭스 (해외 영화 위주)',
      '오리지널이 많습니다.',
      '요금이 올랐습니다.',
    ]);
  });

  it('joins table cells and drops separator rows, rules and reference lines', () => {
    const text = [
      '| 플랫폼 | 요금 |',
      '|---|---:|',
      '| 티빙 | 5,500원 |',
      '---',
      '[1] [OTT 비교](https://blog.example/1)',
      'https://blog.example/2',
    ].join('\n');
    expect(answerSentences(text)).toEqual(['플랫폼 · 요금', '티빙 · 5,500원']);
  });

  it('drops citation markers, inline source names and scraper tokens', () => {
    const text =
      '티빙은 월 5,500원입니다. [1, 2]\n왓챠가 강점입니다. ([kobis.example](https://kobis.example/?utm_source=x))\n넷플릭스 __K0ma_OcHKWf5NoP2snKmAo_35 는 규모가 큽니다.';
    expect(answerSentences(text)).toEqual([
      '티빙은 월 5,500원입니다.',
      '왓챠가 강점입니다.',
      '넷플릭스 는 규모가 큽니다.',
    ]);
  });

  it('does not cut a long list item at the quote length limit', () => {
    const item = `- ${'가나다라마바사, '.repeat(30)}끝입니다.`;
    const [sentence] = answerSentences(item);
    expect(sentence?.length).toBeGreaterThan(200);
  });

  it('gives an empty answer no sentences', () => {
    expect(answerSentences('')).toEqual([]);
  });
});

describe('findPairedSentence', () => {
  const sentences = [
    '예산에 맞춰 비교해 보세요.',
    '메모리폼 상단층이 몸의 굴곡을 따라 눌려 허리 부담을 줄여 줍니다.',
    '100일 체험 기간이 있습니다.',
  ];

  it('finds the sentence a stored pair sentence came from', () => {
    expect(
      findPairedSentence(
        sentences,
        '메모리폼 상단층이 몸의 굴곡을 따라 눌려 허리 부담을 줄여 줍니다.',
      ),
    ).toBe(1);
  });

  it('finds a pair sentence that is a cut piece of a longer display sentence', () => {
    const long = `${'메모리폼 상단층이 몸의 굴곡을 따라 눌려 허리 부담을 줄여 주고 '.repeat(6)}끝납니다.`;
    expect(findPairedSentence(['짧은 문장입니다.', long], long.slice(0, 200))).toBe(1);
  });

  it('returns null when no sentence is close enough', () => {
    expect(findPairedSentence(sentences, '전혀 다른 내용의 문장이 여기에 있습니다.')).toBeNull();
  });

  it('scores the same letters as 1 regardless of punctuation and spacing', () => {
    expect(trigramJaccard('가나다라 마바사!', '가나다라마바사')).toBe(1);
    expect(trigramJaccard('가나', '가나')).toBe(0);
  });
});

describe('reAskUrl', () => {
  const question = '가성비 좋은 매트리스 추천해줘';

  it('puts the question text, and nothing else, into the surface URL', () => {
    const url = reAskUrl('openai/gpt-6-luna', question);
    expect(url).not.toBeNull();
    const parsed = new URL(url ?? '');
    expect(parsed.origin).toBe('https://chatgpt.com');
    expect([...parsed.searchParams]).toEqual([['q', question]]);
    expect(
      new URL(reAskUrl('serpapi/naver-ai-overview', question) ?? '').searchParams.get('query'),
    ).toBe(question);
  });

  it('gives null for a surface without a known prefilled-query form', () => {
    expect(reAskUrl('google/gemini-3.5-flash-lite', question)).toBeNull();
    expect(reAskUrl('serpapi/naver-ai-mode', question)).toBeNull();
  });
});
