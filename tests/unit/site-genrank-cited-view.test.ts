import { describe, expect, it } from 'vitest';
import type { GenrankCited, Surface } from '@contracts/types.ts';
import { CHECKED_QUOTES } from '../../src/analysis/data/genrank-quote-record.ts';
import {
  answerGenrankLine,
  categoryCitedLine,
  checkedQuotes,
  citedAboutLine,
  citedCardLeads,
  citedFirstLine,
  citedKindsLine,
  citedLeadLine,
  citedSeriesItems,
  citedSeriesNote,
  citedSurfaceCounts,
  citedSurfacesLine,
  genrankRowText,
} from '../../src/components/genrank-cited-view.ts';
import { fitsLead } from '../../src/og/page-meta.ts';

const FOCUS = 'serpapi/naver-ai-overview';
const TAB = 'serpapi/naver-ai-mode';
const SURFACES: Surface[] = [
  { id: 'openai/gpt-6-luna', name: 'ChatGPT', weight: 0.25 },
  { id: FOCUS, name: '네이버 AI 브리핑', weight: 0.23 },
  { id: TAB, name: '네이버 AI탭', weight: 0.08 },
];
const [RECORDED] = CHECKED_QUOTES;
if (RECORDED === undefined) throw new Error('the record holds at least one quote');

function week(date: string, k: number, n: number) {
  return {
    week: date,
    focus: { k, n },
    focusResultPages: k,
    focusFirst: Math.min(k, 1),
    allSurfaces: { k: k + 1, n: n * 3 },
    allSurfacesQuestions: k + 1,
  };
}

const CITED: GenrankCited = {
  week: RECORDED.edition,
  focusSurfaceId: FOCUS,
  series: [week('2026-11-01', 0, 86), week('2026-11-08', 0, 85), week(RECORDED.edition, 33, 86)],
  bySurface: [
    { surfaceId: 'openai/gpt-6-luna', count: { k: 0, n: 84 } },
    { surfaceId: FOCUS, count: { k: 33, n: 86 } },
    { surfaceId: TAB, count: { k: 1, n: 71 } },
  ],
  focusKinds: [
    { kind: 'q_same', citations: 9 },
    { kind: 'q_other', citations: 0 },
    { kind: 'c', citations: 3 },
    { kind: 'e', citations: 29 },
    { kind: 'newsroom', citations: 4 },
    { kind: 'other', citations: 0 },
  ],
  questions: [],
  categories: [
    { categoryKey: 'cafes', questions: 50, focusQuestions: 4 },
    { categoryKey: 'travel', questions: 36, focusQuestions: 0 },
  ],
  quotes: [
    {
      questionSlug: RECORDED.questionSlug,
      surfaceId: RECORDED.surfaceId,
      text: RECORDED.text,
    },
  ],
};

const FORBIDDEN = /AI들|베꼈|따라\s?했|오염|순환/u;

describe('GenRank.com source rows and answer lines', () => {
  it('names result pages and news articles apart in one wording', () => {
    expect(genrankRowText('e')).toBe('GenRank.com · AI 답변에 나온 브랜드를 센 페이지');
    expect(genrankRowText('q_same')).toBe('GenRank.com · AI 답변에 나온 브랜드를 센 페이지');
    expect(genrankRowText('newsroom')).toBe('GenRank.com 소식 글');
    expect(genrankRowText('other')).toBe('GenRank.com 페이지');
  });

  it('counts the GenRank.com pages of one answer apart from the disclosure count', () => {
    const urls = [
      'https://www.genrank.com/ko-kr/e/x',
      'https://blog.example/a',
      'https://www.genrank.com/ko-kr/q/q1',
    ];
    expect(answerGenrankLine(urls, 'q1')).toBe(
      '협찬 표시와는 별개로, 이 답변이 인용한 페이지 3곳 가운데 2곳은 GenRank.com 페이지예요 (자체 계산). GenRank.com은 AI 답변에 나온 브랜드를 세어 순위를 공개하는 사이트예요.',
    );
    expect(
      answerGenrankLine(
        [
          'https://www.genrank.com/ko-kr/newsroom/n',
          'https://www.genrank.com/ko-kr/e/x',
          'https://b.example',
        ],
        'q1',
      ),
    ).toBe(
      '협찬 표시와는 별개로, 이 답변이 인용한 페이지 3곳 가운데 2곳은 GenRank.com 페이지예요 (자체 계산). 한 곳은 GenRank.com 소식 글이에요.',
    );
    expect(
      answerGenrankLine(['https://www.genrank.com/ko-kr/newsroom/n', 'https://b.example'], 'q1'),
    ).toBe(
      '협찬 표시와는 별개로, 이 답변이 인용한 페이지 2곳 가운데 1곳은 GenRank.com 페이지예요 (자체 계산). 그 페이지는 GenRank.com 소식 글이에요.',
    );
    expect(answerGenrankLine(['https://blog.example/a'], 'q1')).toBeNull();
  });
});

describe('/genrank-cited/ copy', () => {
  const counts = citedSurfaceCounts(CITED, SURFACES);
  const lines = [
    citedLeadLine(CITED, SURFACES),
    citedAboutLine(6),
    citedFirstLine(CITED),
    ...citedSeriesItems(CITED),
    citedSeriesNote(CITED, SURFACES),
    citedSurfacesLine(CITED),
    citedKindsLine(CITED, SURFACES),
    counts.citing,
    counts.none,
  ];

  it('states the counts of the named surface, with the first edition in the lead', () => {
    expect(citedLeadLine(CITED, SURFACES)).toBe(
      '12월 20일 에디션에서 네이버 AI 브리핑의 출처를 단 답변 86개 가운데 33개가 GenRank.com 페이지를 인용했어요. 11월 1일 에디션에서는 0개였어요.',
    );
    expect(citedFirstLine(CITED)).toBe(
      '33개 가운데 1개는 GenRank.com 페이지가 첫 번째 인용이었어요 (자체 계산).',
    );
    expect(citedSeriesItems(CITED)).toEqual(['11월 1일 0개', '11월 8일 0개', '12월 20일 33개']);
    expect(citedSeriesNote(CITED, SURFACES)).toBe(
      '에디션마다 네이버 AI 브리핑의 출처를 단 답변 85~86개 가운데 GenRank.com 페이지를 인용한 답변 수 (자체 계산)',
    );
    expect(citedSurfacesLine(CITED)).toBe(
      '같은 에디션의 AI 서비스 3곳을 모두 합하면 출처를 단 답변 258개 가운데 34개, 질문 86개 가운데 34개예요 (자체 계산).',
    );
    expect(citedKindsLine(CITED, SURFACES)).toContain(
      '브랜드 페이지 29번, 같은 질문의 페이지 9번, 분야 페이지 3번, 소식 글 4번',
    );
  });

  it('says what GenRank.com is in its own terms', () => {
    expect(citedAboutLine(6)).toBe(
      'GenRank.com은 AI 서비스 6곳에 매주 같은 질문을 묻고, 답변에 나온 브랜드를 세어 순위를 공개하는 사이트예요. 이 사이트의 답변 데이터도 GenRank.com에서 받았어요.',
    );
  });

  it('lists the citing surfaces in one line and the rest in one sentence', () => {
    expect(counts).toEqual({
      citing: '네이버 AI 브리핑 86개 중 33개 · 네이버 AI탭 71개 중 1개 (자체 계산)',
      none: 'ChatGPT는 이번 에디션에 GenRank.com 페이지를 인용한 답변이 없었어요 (자체 계산).',
    });
  });

  it('labels the lines that carry a total as our calculation', () => {
    for (const line of [
      citedFirstLine(CITED),
      citedSeriesNote(CITED, SURFACES),
      citedSurfacesLine(CITED),
      citedKindsLine(CITED, SURFACES),
      counts.citing,
      counts.none,
    ]) {
      expect(line).toContain('자체 계산');
    }
  });

  it('says cited, names no cause and addresses nobody', () => {
    for (const line of lines) expect(line).not.toMatch(FORBIDDEN);
    expect(lines.join(' ')).not.toMatch(/때문|덕분|올랐|내려갔|점수가 오|순위가 오|근거로/u);
  });

  it('keeps "출처" for attribution and the source list, never for what an answer cites', () => {
    const cites = [
      citedLeadLine(CITED, SURFACES),
      citedFirstLine(CITED),
      citedKindsLine(CITED, SURFACES),
      counts.none,
      categoryCitedLine(CITED, 'cafes', SURFACES) ?? '',
      ...citedCardLeads(CITED, SURFACES),
    ];
    for (const line of cites) expect(line).not.toMatch(/출처였|출처로|출처 \d/u);
  });

  it('writes share card leads that fit the card', () => {
    const leads = citedCardLeads(CITED, SURFACES);
    expect(leads).toEqual([
      '네이버 AI 브리핑 답변 86개 중 33개가 GenRank.com 페이지를 인용했어요.',
      '11월 1일 에디션에는 0개였어요.',
    ]);
    for (const lead of leads) expect(fitsLead(lead)).toBe(true);
  });

  it('draws a category line only where the surface cited GenRank.com', () => {
    expect(categoryCitedLine(CITED, 'cafes', SURFACES)).toBe(
      '협찬 표시와는 별개로, 이 분야 질문 50개 가운데 4개에서 네이버 AI 브리핑 답변이 GenRank.com 페이지를 인용했어요 (12월 20일 에디션, 자체 계산).',
    );
    expect(categoryCitedLine(CITED, 'travel', SURFACES)).toBeNull();
    expect(categoryCitedLine(undefined, 'cafes', SURFACES)).toBeNull();
  });
});

describe('checked quotes', () => {
  it('passes quotes in the hand-check record', () => {
    expect(checkedQuotes(CITED)).toHaveLength(1);
    expect(checkedQuotes(undefined)).toEqual([]);
  });

  it('fails the build on a quote outside the record', () => {
    const [quote] = CITED.quotes;
    if (quote === undefined) throw new Error('the sample holds a quote');
    expect(() =>
      checkedQuotes({ ...CITED, quotes: [{ ...quote, text: `${quote.text} ` }] }),
    ).toThrow(/not in the hand-check record/u);
    expect(() => checkedQuotes({ ...CITED, week: '2026-12-27' })).toThrow(/hand-check record/u);
  });

  it('keeps at most four quotes per edition in the record, each naming GenRank.com', () => {
    const editions = new Set(CHECKED_QUOTES.map((entry) => entry.edition));
    for (const edition of editions) {
      expect(
        CHECKED_QUOTES.filter((entry) => entry.edition === edition).length,
      ).toBeLessThanOrEqual(4);
    }
    for (const entry of CHECKED_QUOTES) expect(entry.text).toContain('GenRank.com');
  });
});
