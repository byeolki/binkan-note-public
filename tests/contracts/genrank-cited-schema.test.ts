import { describe, expect, it } from 'vitest';
import { GenrankCitedSchema, DerivedSiteSchema } from '@contracts/index';
import { loadDerivedSite } from '@contracts/load-derived-site.ts';

const SNAPSHOT = 'fixtures/snapshot/site-derived.json';

const WEEK = {
  week: '2026-12-20',
  focus: { k: 1, n: 2 },
  focusResultPages: 1,
  focusFirst: 1,
  allSurfaces: { k: 1, n: 4 },
  allSurfacesQuestions: 1,
};
const URL_E = 'https://www.genrank.com/ko-kr/e/x';
const VALID = {
  week: '2026-12-20',
  focusSurfaceId: 'serpapi/naver-ai-overview',
  series: [WEEK],
  bySurface: [
    { surfaceId: 'serpapi/naver-ai-overview', count: { k: 1, n: 2 } },
    { surfaceId: 'openai/gpt', count: { k: 0, n: 2 } },
  ],
  focusKinds: [{ kind: 'e', citations: 1 }],
  questions: [
    {
      questionSlug: 'q1',
      questionText: '질문',
      categoryKey: 'cafes',
      genrankUrl: 'https://www.genrank.com/ko-kr/q/q1',
      answers: [
        {
          surfaceId: 'serpapi/naver-ai-overview',
          citations: 2,
          genrank: [{ position: 1, url: URL_E, kind: 'e' }],
        },
      ],
    },
  ],
  categories: [{ categoryKey: 'cafes', questions: 3, focusQuestions: 1 }],
  quotes: [
    {
      questionSlug: 'q1',
      surfaceId: 'serpapi/naver-ai-overview',
      text: 'GenRank.com 순위에서 높은 점수를 받았습니다.',
    },
  ],
};

describe('GenrankCitedSchema', () => {
  it('accepts a consistent block', () => {
    expect(() => GenrankCitedSchema.parse(VALID)).not.toThrow();
  });

  it('rejects counts that do not add up', () => {
    expect(() =>
      GenrankCitedSchema.parse({ ...VALID, series: [{ ...WEEK, focus: { k: 3, n: 2 } }] }),
    ).toThrow();
    expect(() =>
      GenrankCitedSchema.parse({ ...VALID, series: [{ ...WEEK, focusFirst: 2 }] }),
    ).toThrow();
    expect(() => GenrankCitedSchema.parse({ ...VALID, questions: [] })).toThrow(/agree/u);
  });

  it('rejects a quote from an answer that is not listed', () => {
    const [quote] = VALID.quotes;
    expect(() =>
      GenrankCitedSchema.parse({ ...VALID, quotes: [{ ...quote, surfaceId: 'openai/gpt' }] }),
    ).toThrow(/every quote/u);
  });

  it('rejects a quote whose sentence does not name GenRank.com', () => {
    const [quote] = VALID.quotes;
    expect(() =>
      GenrankCitedSchema.parse({ ...VALID, quotes: [{ ...quote, text: '문장입니다.' }] }),
    ).toThrow();
  });

  it('rejects a position outside the citation list and unknown fields', () => {
    const [question] = VALID.questions;
    const [answer] = question?.answers ?? [];
    expect(() =>
      GenrankCitedSchema.parse({
        ...VALID,
        questions: [{ ...question, answers: [{ ...answer, citations: 0 }] }],
      }),
    ).toThrow();
    expect(() => GenrankCitedSchema.parse({ ...VALID, extra: 1 })).toThrow();
  });

  it('is optional on the derived site, and the fixture site carries it', () => {
    const site = loadDerivedSite(SNAPSHOT);
    expect(site.genrankCited).toBeDefined();
    const withoutCited = Object.fromEntries(
      Object.entries(site).filter(([key]) => key !== 'genrankCited'),
    );
    expect(() => DerivedSiteSchema.parse(withoutCited)).not.toThrow();
  });
});
