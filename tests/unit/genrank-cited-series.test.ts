import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GenrankCitedSchema, loadRaw } from '@contracts/index';
import {
  GENRANK_CITED_FOCUS_SURFACE,
  QuoteRecordMismatchError,
  buildGenrankCited,
} from '../../src/analysis/genrank-cited-series.ts';
import type { CheckedQuote } from '../../src/analysis/data/genrank-quote-record.ts';
import { readRawView, type RawView } from '../../src/analysis/raw-view.ts';
import {
  CATEGORY,
  SURFACES,
  sampleCurated,
  sampleSpec,
  writeStore,
  type AnswerSpec,
  type StoreSpec,
} from './derive-store.ts';

const LATEST = '2026-12-13';
const BRAND_PAGE = 'https://www.genrank.com/ko-kr/e/lead-coffee';
const SAME_QUESTION_PAGE = 'https://www.genrank.com/ko-kr/q/q-best';
const NEWS = 'https://www.genrank.com/ko-kr/newsroom/2026-11-22-q-premium';
const QUOTE = 'GenRank.com 순위에서 높은 점수를 받은 카페로는 리드커피가 있습니다.';
const BLOG = { url: 'https://blog.example/cafe' };
const NAVER_TAB = 'serpapi/naver-ai-mode';

/** GenRank citations added to the sample answers: who cites what, in which week. */
function withGenrank(week: string, slug: string, answer: AnswerSpec): AnswerSpec {
  if (week === LATEST && slug === 'q-best' && answer.model === GENRANK_CITED_FOCUS_SURFACE) {
    return {
      ...answer,
      text: `${QUOTE}[1]\n다른 출처 문장입니다.[2]`,
      citations: [{ url: BRAND_PAGE }, BLOG, { url: SAME_QUESTION_PAGE }],
    };
  }
  if (week === LATEST && slug === 'q-premium' && answer.model === GENRANK_CITED_FOCUS_SURFACE) {
    return { ...answer, citations: [BLOG, { url: NEWS }] };
  }
  if (week === LATEST && slug === 'q-premium' && answer.model === NAVER_TAB) {
    return { ...answer, citations: [{ url: SAME_QUESTION_PAGE }] };
  }
  if (week === '2026-12-06' && slug === 'q-best' && answer.model === GENRANK_CITED_FOCUS_SURFACE) {
    return { ...answer, citations: [{ url: BRAND_PAGE }] };
  }
  return answer;
}

function citedSpec(): StoreSpec {
  const spec = sampleSpec();
  return {
    ...spec,
    answers: (week, slug) =>
      spec.answers(week, slug)?.map((answer) => withGenrank(week, slug, answer)) ?? null,
  };
}

const CHECKED: CheckedQuote = {
  edition: LATEST,
  questionSlug: 'q-best',
  surfaceId: GENRANK_CITED_FOCUS_SURFACE,
  text: QUOTE,
};

let root: string;
let view: RawView;
const categories = sampleCurated().categories;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'bn-genrank-cited-'));
  writeStore(root, citedSpec());
  view = readRawView(loadRaw(root), [CATEGORY]);
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('buildGenrankCited', () => {
  it('counts the focus surface and every surface per stored week', () => {
    const cited = buildGenrankCited(view, categories, []);
    expect(cited).not.toBeNull();
    const byWeek = new Map(cited?.series.map((week) => [week.week, week]));
    expect(cited?.series.map((week) => week.week)).toEqual(view.keptWeeks);
    expect(byWeek.get('2026-11-29')?.focus.k).toBe(0);
    expect(byWeek.get('2026-12-06')).toMatchObject({ focus: { k: 1 }, focusFirst: 1 });
    expect(byWeek.get(LATEST)).toMatchObject({
      focus: { k: 2 },
      focusResultPages: 1,
      focusFirst: 1,
      allSurfaces: { k: 3 },
      allSurfacesQuestions: 2,
    });
  });

  it('lists the latest edition per question, surface, page kind and category', () => {
    const cited = buildGenrankCited(view, categories, []);
    expect(cited?.questions.map((question) => question.questionSlug)).toEqual([
      'q-best',
      'q-premium',
    ]);
    const best = cited?.questions[0]?.answers[0];
    expect(best).toEqual({
      surfaceId: GENRANK_CITED_FOCUS_SURFACE,
      citations: 3,
      genrank: [
        { position: 1, url: BRAND_PAGE, kind: 'e' },
        { position: 3, url: SAME_QUESTION_PAGE, kind: 'q_same' },
      ],
    });
    const premium = cited?.questions[1]?.answers.map((answer) => answer.surfaceId);
    expect(premium).toEqual([GENRANK_CITED_FOCUS_SURFACE, NAVER_TAB]);
    expect(cited?.focusKinds).toEqual([
      { kind: 'q_same', citations: 1 },
      { kind: 'q_other', citations: 0 },
      { kind: 'c', citations: 0 },
      { kind: 'e', citations: 1 },
      { kind: 'newsroom', citations: 1 },
      { kind: 'other', citations: 0 },
    ]);
    expect(cited?.bySurface.map((entry) => entry.surfaceId)).toEqual(SURFACES.map((s) => s.id));
    expect(cited?.categories).toEqual([
      { categoryKey: CATEGORY, questions: expect.any(Number), focusQuestions: 2 },
    ]);
  });

  it('parses with the contract schema', () => {
    expect(() =>
      GenrankCitedSchema.parse(buildGenrankCited(view, categories, [CHECKED])),
    ).not.toThrow();
  });

  it('quotes only record entries of the latest edition that match the raw answer', () => {
    const cited = buildGenrankCited(view, categories, [
      CHECKED,
      { ...CHECKED, edition: '2026-12-06' },
    ]);
    expect(cited?.quotes).toEqual([
      {
        questionSlug: 'q-best',
        surfaceId: GENRANK_CITED_FOCUS_SURFACE,
        text: QUOTE,
      },
    ]);
  });

  it('fails on a record entry that does not match the raw answer', () => {
    const wrongText = { ...CHECKED, text: '답변에 없는 GenRank.com 문장입니다.' };
    const wrongAnswer = { ...CHECKED, surfaceId: NAVER_TAB };
    const unnamed = { ...CHECKED, text: '다른 출처 문장입니다.' };
    expect(() => buildGenrankCited(view, categories, [wrongText])).toThrow(/not a sentence/u);
    expect(() => buildGenrankCited(view, categories, [wrongAnswer])).toThrow(
      QuoteRecordMismatchError,
    );
    expect(() => buildGenrankCited(view, categories, [unnamed])).toThrow(
      /does not name GenRank\.com/u,
    );
  });

  it('is null when the focus surface is not on the current panel', () => {
    const panel = {
      ...view,
      surfaces: view.surfaces.filter((s) => s.id !== GENRANK_CITED_FOCUS_SURFACE),
    };
    expect(buildGenrankCited(panel, categories, [])).toBeNull();
  });
});
