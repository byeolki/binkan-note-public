import { describe, expect, it } from 'vitest';
import type { QuestionResult } from '@contracts/index';
import type { SurfaceAliasMap } from '../../src/analysis/continuity.ts';
import { weekAnswersFrom, type QuestionWeeks } from '../../src/analysis/missing.ts';
import {
  citedRowsOf,
  pickSteady,
  steadyAnswerOf,
  steadyTotals,
  type SteadyCase,
  type SteadyInputs,
} from '../../src/analysis/steady-answer.ts';

const PANEL = ['s1', 's2', 's3'];
const OLD_S3 = 's3-old';
const SURFACE_MAP: SurfaceAliasMap = {
  current: PANEL,
  aliases: { [OLD_S3]: 's3' },
  modelChangeWeeks: ['2026-11-15'],
};
const WEEKS = [
  '2026-11-01',
  '2026-11-08',
  '2026-11-15',
  '2026-11-22',
  '2026-11-29',
  '2026-12-06',
  '2026-12-13',
  '2026-12-20',
];
const BRAND = 'e-brand';
const OLD_BRAND = 'e-brand-old';
const RIVAL = 'e-rival';
const PAGE_A = 'https://blog.example/a';
const PAGE_A_TWIN = 'https://blog.example/a?viewType=pc';
const PAGE_B = 'https://news.example/b';
const PAGE_C = 'https://shop.example/c';
const PAGE_D = 'https://shop.example/d';

interface Spec {
  model: string;
  /** Brand ids with role `answer`, in list order; a number sets the per-answer rank. */
  brands?: (string | [string, number])[];
  /** Brand ids listed before them with role `mention`. */
  mentions?: string[];
  urls?: string[];
  status?: string;
}

function weekResult(week: string, specs: readonly Spec[]): QuestionResult {
  return {
    question: { id: 'id-q', slug: 'q' },
    week_start: week,
    methodology_version: '4.3',
    responses: specs.map((spec) => ({
      model_id: spec.model,
      status: spec.status ?? 'ok',
      response_text: '',
      entities: [
        ...(spec.mentions ?? []).map((id) => ({ id, slug: id, name: id, role: 'mention' })),
        ...(spec.brands ?? [BRAND]).map((brand) => {
          const [id, rank] = typeof brand === 'string' ? [brand, null] : brand;
          return { id, slug: id, name: id, role: 'answer', rank };
        }),
      ],
      citations: (spec.urls ?? []).map((url) => ({ url, title: `title of ${url}` })),
    })),
  };
}

/** Answers per week index; a week whose specs are null was not stored. */
function questionOf(byWeek: (week: number) => readonly Spec[] | null): QuestionWeeks {
  return {
    slug: 'q',
    weeks: new Map(
      WEEKS.map((week, index) => {
        const specs = byWeek(index);
        return [
          week,
          specs === null ? null : weekAnswersFrom(weekResult(week, specs), SURFACE_MAP, {}),
        ];
      }),
    ),
  };
}

const KEEPERS: Readonly<Record<string, string>> = { [OLD_BRAND]: BRAND };
const INPUTS: SteadyInputs = {
  weeks: WEEKS,
  keyOf: (url) => (url === PAGE_A_TWIN ? PAGE_A : url),
  keeperOf: (id) => KEEPERS[id] ?? id,
};

/** s1 names the brand first every week and cites page A in weeks 0-4, B in 5-6, C in 7. */
function steadySpecs(week: number): Spec[] {
  const url = week <= 4 ? PAGE_A : week <= 6 ? PAGE_B : PAGE_C;
  return [{ model: 's1', urls: [url] }];
}

function expectCase(question: QuestionWeeks, surfaceId = 's1'): SteadyCase {
  const steady = steadyAnswerOf(question, surfaceId, INPUTS);
  if (steady === null) throw new Error('expected a steady case');
  return steady;
}

describe('steadyAnswerOf', () => {
  it('gives a record when the surface answered, named the brand first and cited a page every week', () => {
    const steady = expectCase(questionOf(steadySpecs));
    expect(steady).toEqual({
      surfaceId: 's1',
      brandId: BRAND,
      weeks: WEEKS,
      citations: 8,
      addresses: 3,
      inTwoWeeks: 2,
      inFourWeeks: 1,
      longestPage: {
        key: PAGE_A,
        citedUrl: PAGE_A,
        citationTitle: `title of ${PAGE_A}`,
        weeks: WEEKS.slice(0, 5),
      },
      modelChangeWeek: null,
    });
  });

  it.each([
    [
      'another first brand in one week',
      (week: number) =>
        week === 3 ? [{ model: 's1', brands: [RIVAL, BRAND], urls: [PAGE_A] }] : steadySpecs(week),
    ],
    [
      'an unanswered week',
      (week: number) => (week === 2 ? [{ model: 's1', status: 'failed' }] : steadySpecs(week)),
    ],
    [
      'a week with no citation',
      (week: number) => (week === 6 ? [{ model: 's1', urls: [] }] : steadySpecs(week)),
    ],
    ['an unstored week', (week: number) => (week === 0 ? null : steadySpecs(week))],
    [
      'a week without the surface',
      (week: number) => (week === 5 ? [{ model: 's2', urls: [PAGE_A] }] : steadySpecs(week)),
    ],
    [
      'a week with no brand',
      (week: number) =>
        week === 1 ? [{ model: 's1', brands: [], urls: [PAGE_A] }] : steadySpecs(week),
    ],
  ])('gives null for %s', (_name, byWeek) => {
    expect(steadyAnswerOf(questionOf(byWeek), 's1', INPUTS)).toBeNull();
  });

  it('needs all eight kept weeks', () => {
    const question = questionOf(steadySpecs);
    expect(steadyAnswerOf(question, 's1', { ...INPUTS, weeks: WEEKS.slice(1) })).toBeNull();
  });

  it('counts a merged brand id as the same brand', () => {
    const question = questionOf((week) =>
      week < 4 ? [{ model: 's1', brands: [OLD_BRAND], urls: [PAGE_A] }] : steadySpecs(week),
    );
    expect(expectCase(question).brandId).toBe(BRAND);
  });

  it('takes the first brand by per-answer rank, then list order, role answer only', () => {
    const ranked = questionOf(() => [
      {
        model: 's1',
        brands: [
          [RIVAL, 2],
          [BRAND, 1],
        ],
        urls: [PAGE_A],
      },
    ]);
    expect(expectCase(ranked).brandId).toBe(BRAND);
    const mentioned = questionOf(() => [{ model: 's1', mentions: [RIVAL], urls: [PAGE_A] }]);
    expect(expectCase(mentioned).brandId).toBe(BRAND);
  });

  it('counts weeks under an old model id for the current surface and sets the change week', () => {
    const question = questionOf((week) => [{ model: week < 2 ? OLD_S3 : 's3', urls: [PAGE_A] }]);
    const steady = expectCase(question, 's3');
    expect(steady.weeks).toEqual(WEEKS);
    expect(steady.modelChangeWeek).toBe(WEEKS[2]);
  });

  it('sets the change week after the last old-id week, even when an old id answers late', () => {
    const late = questionOf((week) => [
      { model: week < 2 || week === 3 ? OLD_S3 : 's3', urls: [PAGE_A] },
    ]);
    expect(expectCase(late, 's3').modelChangeWeek).toBe(WEEKS[4]);
    const allOld = questionOf(() => [{ model: OLD_S3, urls: [PAGE_A] }]);
    expect(expectCase(allOld, 's3').modelChangeWeek).toBeNull();
  });

  it('counts twin URLs of one document once and shows the last URL cited for it', () => {
    const question = questionOf((week) => [
      {
        model: 's1',
        urls: week === 7 ? [PAGE_A_TWIN] : week === 3 ? [PAGE_A, PAGE_A_TWIN] : [PAGE_A],
      },
    ]);
    const steady = expectCase(question);
    expect(steady.addresses).toBe(1);
    expect(steady.citations).toBe(8);
    expect(steady.longestPage).toMatchObject({ key: PAGE_A, citedUrl: PAGE_A_TWIN, weeks: WEEKS });
  });

  it('sums citations as pages per week and nests the two-week and four-week counts', () => {
    const question = questionOf((week) => [
      {
        model: 's1',
        urls: [
          ...(week < 5 ? [PAGE_A] : []),
          ...(week === 1 || week === 6 ? [PAGE_B] : []),
          ...(week === 7 ? [PAGE_C] : []),
          ...(week === 5 ? [`https://one.example/${String(week)}`] : []),
        ],
      },
    ]);
    const steady = expectCase(question);
    expect(steady).toMatchObject({ citations: 9, addresses: 4, inTwoWeeks: 2, inFourWeeks: 1 });
  });

  it('breaks longest-page ties by the latest last week, then by key', () => {
    const later = questionOf((week) => [
      { model: 's1', urls: week < 3 ? [PAGE_B] : week < 6 ? [PAGE_A] : [PAGE_C] },
    ]);
    expect(expectCase(later).longestPage.key).toBe(PAGE_A);
    const sameEnd = questionOf((week) => [
      { model: 's1', urls: week < 4 ? [PAGE_B, PAGE_A] : week % 2 === 0 ? [PAGE_C] : [PAGE_D] },
    ]);
    expect(expectCase(sameEnd).longestPage.key).toBe(PAGE_A);
  });
});

describe('pickSteady', () => {
  function caseOf(surfaceId: string, citations: number): SteadyCase {
    return {
      surfaceId,
      brandId: BRAND,
      weeks: WEEKS,
      citations,
      addresses: 1,
      inTwoWeeks: 1,
      inFourWeeks: 1,
      longestPage: { key: PAGE_A, citedUrl: PAGE_A, citationTitle: null, weeks: WEEKS },
      modelChangeWeek: null,
    };
  }

  it('shows the most citations, then the first surface in panel order', () => {
    expect(pickSteady([caseOf('s1', 8), caseOf('s3', 12)], PANEL)?.surfaceId).toBe('s3');
    expect(pickSteady([caseOf('s3', 9), caseOf('s2', 9)], PANEL)?.surfaceId).toBe('s2');
    expect(pickSteady([], PANEL)).toBeNull();
  });
});

describe('citedRowsOf and steadyTotals', () => {
  it('counts distinct pages per surface over the weeks, steady or not', () => {
    const question = questionOf((week) => [
      ...steadySpecs(week),
      { model: 's2', brands: week % 2 === 0 ? [BRAND] : [RIVAL], urls: [PAGE_A, PAGE_A_TWIN] },
    ]);
    expect(citedRowsOf(question, PANEL, INPUTS)).toEqual({ rows: 4, rowsInFourWeeks: 2 });
  });

  it('sums the cases of every question and counts the questions with one', () => {
    const steady = expectCase(questionOf(steadySpecs));
    const totals = steadyTotals([
      { cases: [steady, { ...steady, surfaceId: 's2' }], rows: { rows: 10, rowsInFourWeeks: 3 } },
      { cases: [], rows: { rows: 5, rowsInFourWeeks: 0 } },
    ]);
    expect(totals).toEqual({
      pairs: 2,
      questions: 1,
      addresses: 6,
      inFourWeeks: 2,
      rows: 15,
      rowsInFourWeeks: 3,
    });
  });
});
