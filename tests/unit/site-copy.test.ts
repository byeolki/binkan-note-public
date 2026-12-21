import { describe, expect, it } from 'vitest';
import { RANKING_WORDS, classifyPage } from '../../src/analysis/actionability.ts';
import { isRankMoveWithinNoise } from '../../src/analysis/stats.ts';
import {
  HOST_DELAY_MS,
  PAGE_CACHE_DAYS,
  PAGE_MAX_BYTES,
  PAGE_RETRY_DAYS,
  PAGE_TIMEOUT_MS,
} from '../../src/pipeline/pagecheck.ts';
import { RANKING_WORDS_SHOWN, pageCheckFetchLine } from '../../src/components/about-copy.ts';
import {
  NEXT_STEP,
  changeCountsLine,
  FINDING_QUESTION_MAX_CHARS,
  GAP_MARK_LABEL,
  cappedQuestion,
  findingSentence,
  gridMarkLabel,
  actionTextBody,
  isWebUrl,
  nextStepFor,
  rankMove,
  rankMoveLine,
  readableUrl,
  rivalCountLine,
  statLineParts,
  stripStateText,
  stripTotalParts,
  suggestionTail,
  textMentionsLine,
  topGapSentence,
} from '../../src/components/copy.ts';
import { isGapMark, printHref, rivalMarkState } from '../../src/components/site-data.ts';

const QUESTION = '비상주 사무실 어디가 좋아?';
const COUNTS = {
  questionText: QUESTION,
  brandRate: { k: 0, n: 23 },
  benchmarkRate: { k: 17, n: 23 },
};

describe('landing stat line', () => {
  it('counts clear and possible gaps out of the questions', () => {
    expect(statLineParts({ questions: 6, clearGaps: 4, possibleGaps: 2 })).toEqual([
      '질문 6개 중 분명한 격차 4개',
      '격차 가능성 2개',
    ]);
    expect(statLineParts({ questions: 6, clearGaps: 4, possibleGaps: 0 })).toEqual([
      '질문 6개 중 분명한 격차 4개',
    ]);
    expect(statLineParts({ questions: 5, clearGaps: 0, possibleGaps: 2 })).toEqual([
      '질문 5개 중 격차 가능성 2개',
    ]);
    expect(statLineParts({ questions: 5, clearGaps: 0, possibleGaps: 0 })).toEqual([
      '질문 5개 중 격차 없음',
    ]);
  });
});

describe('finding sentence (B integration item 12)', () => {
  it('states clear gaps and names possible ones as possibilities', () => {
    expect(
      findingSentence({
        brand: '구름다방',
        questions: 5,
        clearGaps: 3,
        possibleGaps: 1,
        topGap: { verdict: 'clear', ...COUNTS },
      }),
    ).toBe(
      '구름다방은 질문 5개 중 3개에서 분명한 격차, 1개에서 격차 가능성이 보였습니다. 「비상주 사무실 어디가 좋아?」 질문에서 비교 브랜드 가운데 값은 답변 23개 중 17개, 구름다방은 0개입니다.',
    );
  });

  it('is the lead sentence plus the top-gap sentence', () => {
    const lead = '구름다방은 질문 5개 중 3개에서 분명한 격차, 1개에서 격차 가능성이 보였습니다.';
    const topGap = topGapSentence({ brand: '구름다방', topGap: { verdict: 'clear', ...COUNTS } });
    expect(topGap).toBe(
      '「비상주 사무실 어디가 좋아?」 질문에서 비교 브랜드 가운데 값은 답변 23개 중 17개, 구름다방은 0개입니다.',
    );
    expect(
      findingSentence({
        brand: '구름다방',
        questions: 5,
        clearGaps: 3,
        possibleGaps: 1,
        topGap: { verdict: 'clear', ...COUNTS },
      }),
    ).toBe(`${lead} ${topGap}`);
  });

  it('never states a possible-only case as a fact', () => {
    const sentence = findingSentence({
      brand: '구름다방',
      questions: 5,
      clearGaps: 0,
      possibleGaps: 2,
      topGap: { verdict: 'possible', ...COUNTS },
    });
    expect(sentence).toContain('격차 가능성이 보였습니다. 분명한 격차로 판정된 질문은 없습니다.');
    expect(sentence).toContain(`격차 가능성이 있는 「${QUESTION}」 질문에서`);
    expect(sentence).not.toContain('분명한 격차,');
  });

  it('caps a long question text at a character boundary', () => {
    const long = `${'가'.repeat(FINDING_QUESTION_MAX_CHARS)}나다라`;
    const sentence = findingSentence({
      brand: '구름다방',
      questions: 5,
      clearGaps: 1,
      possibleGaps: 0,
      topGap: { verdict: 'clear', ...COUNTS, questionText: long },
    });
    expect(sentence).toContain(`「${'가'.repeat(FINDING_QUESTION_MAX_CHARS)}…」 질문에서`);
    expect(sentence).not.toContain('나다라');
  });

  it('keeps a question text at the cap whole and counts emoji as one character', () => {
    const atCap = '가'.repeat(FINDING_QUESTION_MAX_CHARS);
    expect(cappedQuestion(atCap)).toBe(atCap);
    const emoji = `${'😀'.repeat(FINDING_QUESTION_MAX_CHARS)}😀`;
    expect(cappedQuestion(emoji)).toBe(`${'😀'.repeat(FINDING_QUESTION_MAX_CHARS)}…`);
  });

  it('cuts between visible characters, not inside a joined emoji or a decomposed syllable', () => {
    const coder = '👩‍💻';
    const joined = coder.repeat(FINDING_QUESTION_MAX_CHARS + 1);
    expect(cappedQuestion(joined)).toBe(`${coder.repeat(FINDING_QUESTION_MAX_CHARS)}…`);
    const decomposed = '가'.normalize('NFD');
    expect(cappedQuestion(decomposed.repeat(FINDING_QUESTION_MAX_CHARS))).toBe(
      decomposed.repeat(FINDING_QUESTION_MAX_CHARS),
    );
    expect(cappedQuestion(decomposed.repeat(FINDING_QUESTION_MAX_CHARS + 1))).toBe(
      `${decomposed.repeat(FINDING_QUESTION_MAX_CHARS)}…`,
    );
  });
});

describe('change counts (V2)', () => {
  it('names the pool of questions answered in all eight weeks', () => {
    const week = (n: number) => ({ week: '2026-12-13', count: { k: 1, n } });
    expect(changeCountsLine({ current: [week(18), week(18)], previous: [week(18)] })).toBe(
      '8주 모두 답한 질문 기준: 최근 2주 답변 36개 중 2개 · 이전 1주 답변 18개 중 1개',
    );
    expect(changeCountsLine({ current: [week(18)], previous: [] })).toBe(
      '8주 모두 답한 질문 기준: 최근 1주 답변 18개 중 1개 · 이전 기간 기록 없음',
    );
  });
});

describe('rank move (V4, V5)', () => {
  const series = (...ranks: (number | null)[]) => ranks.map((rank) => ({ rank }));

  it('uses the analysis rule and reads with direction', () => {
    const move = rankMove(series(12, 10, 9), 1);
    expect(move).toEqual({ previous: 10, latest: 9, within: isRankMoveWithinNoise(-1, 1) });
    expect(move && rankMoveLine(move, 1)).toBe(
      '이번 주 순위 변화는 흔들림 범위 안: 10위 → 9위 (1계단), 흔들림 범위 ±1계단',
    );
    const big = rankMove(series(4, 9), 1);
    expect(big && rankMoveLine(big, 1)).toBe(
      '이번 주 순위 변화가 흔들림 범위보다 큼: 4위 → 9위 (5계단), 흔들림 범위 ±1계단',
    );
  });

  it('is null without a band or either of the last two ranks', () => {
    expect(rankMove(series(3, 4), null)).toBeNull();
    expect(rankMove(series(3, null), 1)).toBeNull();
    expect(rankMove(series(null, 4), 1)).toBeNull();
  });
});

describe('text mentions (B integration item 15)', () => {
  it('reports the count without claiming evidence was removed', () => {
    const line = textMentionsLine(2);
    expect(line).toBe(
      '답변 2개는 본문에 브랜드 이름이 있으나 GenRank.com 집계에는 없습니다 (근거로 쓰지 않음)',
    );
    expect(line).not.toMatch(/뺐|제외했/);
  });
});

describe('/about values come from the code (V1)', () => {
  it('quotes the page-check limits from the pipeline constants', () => {
    const line = pageCheckFetchLine();
    expect(line).toContain(`${String(HOST_DELAY_MS / 1000)}초 간격`);
    expect(line).toContain(`${String(PAGE_TIMEOUT_MS / 1000)}초 안에`);
    expect(line).toContain(`${String(PAGE_MAX_BYTES / 1024 / 1024)}MB까지`);
    expect(line).toContain(`${String(PAGE_CACHE_DAYS)}일 동안 다시 확인하지 않고 씁니다`);
    expect(line).toContain(`${String(PAGE_RETRY_DAYS)}일 뒤 다시 시도합니다`);
  });

  // A word added to the regex without being listed on /about fails here.
  it('lists every word in the rule 7 regex', () => {
    const regexWords = RANKING_WORDS.source
      .replace(/\(\?<?[!=][^)]*\)/gu, '')
      .replace(/\(\?:|\)/gu, '')
      .split('|')
      .map((word) => word.toLowerCase())
      .sort();
    const shownWords = RANKING_WORDS_SHOWN.map((word) => word.toLowerCase()).sort();
    expect(shownWords).toEqual(regexWords);
  });

  it.each(RANKING_WORDS_SHOWN)('rule 7 matches the listed word "%s"', (word) => {
    const page = {
      url: 'https://shop.example/list',
      title: `카페 ${word} 모음`,
      genrankType: 'other',
    };
    const context = {
      brandId: 'b',
      categoryBrandIds: [],
      brandHosts: { schemaVersion: 2 as const, brands: {} },
    };
    expect(classifyPage(page, context).label).toBe('comparison_site');
  });
});

describe('checklist print helpers (V7, D2)', () => {
  it('gives every actionable label one next step and none to the others', () => {
    expect(Object.keys(NEXT_STEP).sort()).toEqual([
      'community',
      'comparison_site',
      'directory_listing',
      'media',
      'own_site',
      'review_platform',
    ]);
    expect(nextStepFor('media')).toBe(NEXT_STEP.media);
    expect(nextStepFor('out_of_reach')).toBeNull();
    expect(nextStepFor('unclassified')).toBeNull();
  });

  it('splits the 왜 and 방법 labels off action text and keeps unlabelled text whole (C7)', () => {
    expect(actionTextBody('왜: 경쟁사만 나온 답변 3개가 이 페이지를 인용했습니다.', '왜')).toBe(
      '경쟁사만 나온 답변 3개가 이 페이지를 인용했습니다.',
    );
    expect(actionTextBody('방법: 운영자에게 요청합니다.', '방법')).toBe('운영자에게 요청합니다.');
    expect(actionTextBody('운영자에게 요청합니다.', '방법')).toBe('운영자에게 요청합니다.');
  });

  it('prints absolute addresses only with a configured site', () => {
    expect(printHref('/b/x/cafes/q/a/#sources', new URL('https://example.org'))).toBe(
      'https://example.org/b/x/cafes/q/a/#sources',
    );
    expect(printHref('/b/x/', undefined)).toBeUndefined();
  });

  it('picks the object particle for the suggestion line', () => {
    expect(suggestionTail('구름다방')).toBe('을 찾으셨나요?');
    expect(suggestionTail('모퉁이커피')).toBe('를 찾으셨나요?');
  });
});

describe('grid rival side copy', () => {
  const week = '2026-12-13';

  it('reads both sides of an answered week', () => {
    expect(gridMarkLabel('ChatGPT', { week, state: 'not_mentioned', rivalNamed: true })).toBe(
      'ChatGPT, 12월 13일 주: 이 브랜드 없음, 비교 브랜드 나옴',
    );
    expect(gridMarkLabel('Claude', { week, state: 'mentioned', rivalNamed: false })).toBe(
      'Claude, 12월 13일 주: 이 브랜드 나옴, 비교 브랜드 없음',
    );
  });

  it('keeps the state word when the cell has no rival side', () => {
    expect(gridMarkLabel('Claude', { week, state: 'mentioned' })).toBe(
      'Claude, 12월 13일 주: 언급됨',
    );
    expect(gridMarkLabel('Claude', { week, state: 'no_answer' })).toBe(
      'Claude, 12월 13일 주: 답변 없음',
    );
  });

  it('words the pooled rival count', () => {
    expect(rivalCountLine(3)).toBe('비교 브랜드 3회');
  });

  it('fills the comparison row only where a comparison brand was named', () => {
    expect(rivalMarkState({ week, state: 'not_mentioned', rivalNamed: true })).toBe('mentioned');
    expect(rivalMarkState({ week, state: 'mentioned', rivalNamed: false })).toBe('not_mentioned');
    expect(rivalMarkState({ week, state: 'no_answer' })).toBe('no_answer');
    expect(rivalMarkState({ week, state: 'not_measured' })).toBe('not_measured');
  });

  it('draws a gap mark only for a missed week in a question with a gap verdict', () => {
    const missed = { week, state: 'not_mentioned', rivalNamed: true } as const;
    expect(isGapMark('clear', missed)).toBe(true);
    expect(isGapMark('possible', missed)).toBe(true);
    expect(isGapMark('none', missed)).toBe(false);
    expect(isGapMark(undefined, missed)).toBe(false);
    expect(isGapMark('clear', { week, state: 'not_mentioned', rivalNamed: false })).toBe(false);
    expect(isGapMark('clear', { week, state: 'not_mentioned' })).toBe(false);
    expect(isGapMark('clear', { week, state: 'mentioned', rivalNamed: true })).toBe(false);
  });

  it('builds the legend label from the comparison term', () => {
    expect(GAP_MARK_LABEL).toBe('격차 질문: 비교 브랜드만 나옴');
  });

  it('names both sides of a strip week', () => {
    expect(stripStateText({ week, state: 'not_mentioned', rivalNamed: true })).toBe(
      '비교 브랜드만 나옴',
    );
    expect(stripStateText({ week, state: 'mentioned', rivalNamed: true })).toBe('둘 다 나옴');
    expect(stripStateText({ week, state: 'mentioned', rivalNamed: false })).toBe(
      '이 브랜드만 나옴',
    );
    expect(stripStateText({ week, state: 'not_mentioned', rivalNamed: false })).toBe('둘 다 없음');
    expect(stripStateText({ week, state: 'no_answer' })).toBe('답변 없음');
    expect(stripStateText({ week, state: 'not_measured' })).toBe('측정 전');
    expect(stripStateText({ week, state: 'mentioned' })).toBe('언급됨');
  });

  it('adds the rival count to the strip total only when there is one', () => {
    expect(stripTotalParts(4, { k: 0, n: 4 }, 4)).toEqual(['4주 중 0회', '비교 브랜드 4회']);
    expect(stripTotalParts(4, { k: 2, n: 4 }, undefined)).toEqual(['4주 중 2회']);
    expect(stripTotalParts(4, { k: 0, n: 0 }, 0)).toEqual(['답변 없음']);
  });
});

describe('readable url (D real-data item 2)', () => {
  it('decodes percent-encoded Korean paths for display', () => {
    expect(readableUrl('https://bluehournews.com/news/%EC%BD%94%EC%9B%8C%ED%82%B9')).toBe(
      'https://bluehournews.com/news/코워킹',
    );
  });

  it('keeps reserved characters encoded so the shown address stays the same address', () => {
    expect(readableUrl('https://a.example/q?x=%26y%3D1')).toBe('https://a.example/q?x=%26y%3D1');
  });

  it('falls back to the raw string when the encoding is malformed', () => {
    expect(readableUrl('https://a.example/%E0%A4%A')).toBe('https://a.example/%E0%A4%A');
  });

  it('leaves plain addresses unchanged', () => {
    expect(readableUrl('https://a.example/path')).toBe('https://a.example/path');
  });

  it('keeps a right-to-left override encoded so the text cannot read backwards', () => {
    expect(readableUrl('https://a.example/%E2%80%AEfdp.exe')).toBe(
      'https://a.example/%E2%80%AEfdp.exe',
    );
  });

  it('keeps a line feed encoded', () => {
    expect(readableUrl('https://a.example/a%0Ab')).toBe('https://a.example/a%0Ab');
  });

  it('encodes a raw right-to-left override when a stray percent sign breaks decoding', () => {
    expect(readableUrl('https://a.example/\u202Efdp.exe?q=100%')).toBe(
      'https://a.example/%E2%80%AEfdp.exe?q=100%',
    );
  });

  it('keeps zero-width and line separator characters encoded next to decoded text', () => {
    expect(readableUrl('https://a.example/%EC%BD%94%E2%80%8B%E2%80%A8')).toBe(
      'https://a.example/코%E2%80%8B%E2%80%A8',
    );
  });
});

describe('web url check for cited links (deploy path review D2)', () => {
  it('accepts http and https addresses', () => {
    expect(isWebUrl('https://a.example/path')).toBe(true);
    expect(isWebUrl('http://a.example/')).toBe(true);
    expect(isWebUrl('HTTPS://A.EXAMPLE/')).toBe(true);
  });

  it('rejects script and data schemes in any spelling', () => {
    expect(isWebUrl('javascript:alert(1)')).toBe(false);
    expect(isWebUrl('JavaScript:alert(1)')).toBe(false);
    expect(isWebUrl(' javascript:alert(1)')).toBe(false);
    expect(isWebUrl('java\tscript:alert(1)')).toBe(false);
    expect(isWebUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
  });

  it('rejects addresses without a scheme', () => {
    expect(isWebUrl('a.example/path')).toBe(false);
    expect(isWebUrl('//a.example/path')).toBe(false);
  });
});
