import { describe, expect, it } from 'vitest';
import type { QuestionResult } from '@contracts/index';
import {
  answersOver,
  citationIndex,
  citedWeeksOf,
  compareFootprints,
  pageFootprint,
  type PageFootprint,
} from '../../src/analysis/cited-weeks.ts';
import type { SurfaceAliasMap } from '../../src/analysis/continuity.ts';
import { weekAnswersFrom, type QuestionWeeks } from '../../src/analysis/missing.ts';

const PANEL = ['s1', 's2', 's3'];
const OLD_S3 = 's3-old';
const RETIRED = 'retired-copilot';
const SURFACE_MAP: SurfaceAliasMap = {
  current: PANEL,
  aliases: { [OLD_S3]: 's3' },
  modelChangeWeeks: ['2026-11-15'],
};
const W1 = '2026-11-01';
const W2 = '2026-11-08';
const W3 = '2026-11-15';
const KEPT = [W1, W2, W3];
const PAGE = 'https://blog.example/post/1';
const OTHER = 'https://news.example/a';

interface Spec {
  model: string;
  urls?: (string | null)[];
  status?: string;
}

function weekResult(week: string, specs: Spec[]): QuestionResult {
  return {
    question: { id: 'id-q', slug: 'q' },
    week_start: week,
    methodology_version: '4.3',
    responses: specs.map((spec) => ({
      model_id: spec.model,
      status: spec.status ?? 'ok',
      response_text: '',
      entities: [],
      citations: (spec.urls ?? []).map((url) => ({ url })),
    })),
  };
}

function questionOf(slug: string, byWeek: Record<string, Spec[] | null>): QuestionWeeks {
  return {
    slug,
    weeks: new Map(
      Object.entries(byWeek).map(([week, specs]) => [
        week,
        specs === null ? null : weekAnswersFrom(weekResult(week, specs), SURFACE_MAP, {}),
      ]),
    ),
  };
}

describe('citationIndex', () => {
  it('lists the weeks a URL was cited, oldest first, with answers and surfaces in panel order', () => {
    const question = questionOf('q', {
      [W3]: [
        { model: 's2', urls: [PAGE] },
        { model: 's1', urls: [PAGE, OTHER] },
      ],
      [W1]: [{ model: 's3', urls: [PAGE] }],
    });
    const index = citationIndex(question, KEPT, PANEL);
    expect(citedWeeksOf(index, PAGE)).toEqual([
      { week: W1, answers: 1, surfaces: ['s3'] },
      { week: W3, answers: 2, surfaces: ['s1', 's2'] },
    ]);
    expect(citedWeeksOf(index, OTHER)).toEqual([{ week: W3, answers: 1, surfaces: ['s1'] }]);
  });

  it('counts an answer citing the same URL twice once', () => {
    const question = questionOf('q', { [W1]: [{ model: 's1', urls: [PAGE, PAGE, null] }] });
    expect(citedWeeksOf(citationIndex(question, KEPT, PANEL), PAGE)).toEqual([
      { week: W1, answers: 1, surfaces: ['s1'] },
    ]);
  });

  it('leaves out retired surfaces and keeps an old model id under its current surface', () => {
    const question = questionOf('q', {
      [W1]: [
        { model: RETIRED, urls: [PAGE] },
        { model: OLD_S3, urls: [PAGE] },
      ],
      [W2]: [{ model: RETIRED, urls: [PAGE] }],
    });
    expect(citedWeeksOf(citationIndex(question, KEPT, PANEL), PAGE)).toEqual([
      { week: W1, answers: 1, surfaces: ['s3'] },
    ]);
  });

  it('skips empty answers, unmeasured weeks and weeks outside the given list', () => {
    const question = questionOf('q', {
      [W1]: [{ model: 's1', urls: [PAGE], status: 'empty' }],
      [W2]: null,
      '2026-11-22': [{ model: 's1', urls: [PAGE] }],
    });
    expect(citedWeeksOf(citationIndex(question, KEPT, PANEL), PAGE)).toEqual([]);
  });

  it('returns copies, so changing a result leaves the index as it was', () => {
    const index = citationIndex(
      questionOf('q', { [W1]: [{ model: 's1', urls: [PAGE] }] }),
      KEPT,
      PANEL,
    );
    const first = citedWeeksOf(index, PAGE);
    first[0]?.surfaces.push('s9');
    expect(citedWeeksOf(index, PAGE)).toEqual([{ week: W1, answers: 1, surfaces: ['s1'] }]);
  });
});

describe('pageFootprint', () => {
  it('sums a page over questions: week union, citing questions, answers and surfaces', () => {
    const a = citationIndex(
      questionOf('a', {
        [W1]: [{ model: 's2', urls: [PAGE] }],
        [W3]: [
          { model: 's2', urls: [PAGE] },
          { model: 's1', urls: [PAGE] },
        ],
      }),
      KEPT,
      PANEL,
    );
    const b = citationIndex(
      questionOf('b', { [W3]: [{ model: 's3', urls: [PAGE] }] }),
      KEPT,
      PANEL,
    );
    const none = citationIndex(
      questionOf('c', { [W2]: [{ model: 's1', urls: [OTHER] }] }),
      KEPT,
      PANEL,
    );
    expect(pageFootprint([a, b, none], PAGE, PANEL)).toEqual({
      url: PAGE,
      weeks: [W1, W3],
      questions: 2,
      answers: 4,
      surfaces: ['s1', 's2', 's3'],
    });
    expect(answersOver(citedWeeksOf(a, PAGE))).toBe(3);
  });

  it('is empty for a page no question cited', () => {
    expect(pageFootprint([], PAGE, PANEL)).toEqual({
      url: PAGE,
      weeks: [],
      questions: 0,
      answers: 0,
      surfaces: [],
    });
  });
});

describe('compareFootprints', () => {
  const footprint = (url: string, weeks: number, answers: number, questions: number) =>
    ({
      url,
      weeks: KEPT.slice(0, weeks),
      questions,
      answers,
      surfaces: ['s1'],
    }) satisfies PageFootprint;

  it('orders by weeks, then answers, then questions, then URL', () => {
    const sorted = [
      footprint('d', 2, 9, 9),
      footprint('c', 3, 4, 1),
      footprint('b', 3, 4, 2),
      footprint('a', 3, 5, 1),
      footprint('e', 3, 4, 2),
    ].sort(compareFootprints);
    expect(sorted.map((entry) => entry.url)).toEqual(['a', 'b', 'e', 'c', 'd']);
  });
});
