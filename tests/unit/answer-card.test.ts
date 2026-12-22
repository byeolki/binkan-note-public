import { describe, expect, it } from 'vitest';
import type { CellState, MentionGridRow, Surface } from '@contracts/index';
import {
  ANSWER_CARD_MIN_LISTED,
  pickAnswerCard,
  type AnswerCardGap,
  type AnswerCardInputs,
} from '../../src/analysis/answer-card.ts';
import { brandTerms } from '../../src/analysis/mention.ts';
import type { QuestionWeeks, SurfaceAnswer } from '../../src/analysis/missing.ts';

const WEEK = '2026-12-13';
const OLDER = '2026-12-06';
const BRAND = { id: 'ent-brand', name: '구름다방', aliases: ['Cloud Cafe'] };
const RIVALS = Array.from({ length: 10 }, (_, index) => ({
  id: `ent-r${String(index)}`,
  name: `라이벌${String(index)}`,
}));
/** Listed entities that carry the brand: a product line by name, a parent by an API alias. */
const PRODUCT_LINE = { id: 'ent-line', name: '구름다방 라떼 세트' };
const PARENT = { id: 'ent-parent', name: 'Sky Holdings', aliases: ['구름다방컴퍼니'] };
const NAMES = new Map(
  [BRAND, ...RIVALS, PRODUCT_LINE, PARENT].map((entity) => [entity.id, entity.name]),
);
const ALIASES = new Map([BRAND, PARENT].map((entity) => [entity.id, entity.aliases]));
const SURFACES: Surface[] = [
  { id: 's-low', name: 'Low', weight: 0.1 },
  { id: 's-high', name: 'High', weight: 0.4 },
  { id: 's-tie-b', name: 'Tie B', weight: 0.25 },
  { id: 's-tie-a', name: 'Tie A', weight: 0.25 },
];

interface AnswerSpec {
  /** Entity ids with GenRank rank; null rank for an unranked entry. */
  entities: [string, number | null][];
  text?: string;
}

interface QuestionSpec {
  slug: string;
  verdict?: AnswerCardGap['verdict'];
  brand: [number, number];
  benchmark: [number, number];
  /** Latest-week answers per surface; a surface left out has no answer. */
  answers: Record<string, AnswerSpec>;
  /** Overrides of the derived latest-week cell per surface. */
  cells?: Record<string, { state: CellState; rivalNamed?: boolean }>;
}

const RIVAL_IDS = new Set(RIVALS.map((rival) => rival.id));

function answered(spec: AnswerSpec): SurfaceAnswer {
  return {
    state: 'answered',
    entityIds: new Set(spec.entities.map(([id]) => id)),
    response: {
      model_id: 'unused',
      status: 'ok',
      response_text: spec.text ?? '',
      entities: spec.entities.map(([id, rank]) => ({ id, slug: id, name: id, rank })),
      citations: [],
    },
  };
}

function cellOf(spec: AnswerSpec | undefined) {
  if (spec === undefined) return { state: 'no_answer' as const };
  const ids = spec.entities.map(([id]) => id);
  return {
    state: ids.includes(BRAND.id) ? ('mentioned' as const) : ('not_mentioned' as const),
    rivalNamed: ids.some((id) => RIVAL_IDS.has(id)),
  };
}

function inputsFor(specs: QuestionSpec[]): AnswerCardInputs {
  const gaps: AnswerCardGap[] = specs.map((spec) => ({
    question: { slug: spec.slug },
    verdict: spec.verdict ?? 'clear',
    brandRate: { k: spec.brand[0], n: spec.brand[1], low: 0, high: 1 },
    benchmark: { rate: { k: spec.benchmark[0], n: spec.benchmark[1] } },
  }));
  const grid: Pick<MentionGridRow, 'questionSlug' | 'bySurface'>[] = specs.map((spec) => ({
    questionSlug: spec.slug,
    bySurface: SURFACES.map((surface) => ({
      surfaceId: surface.id,
      weeks: [
        { week: OLDER, state: 'mentioned' as const, rivalNamed: true },
        { week: WEEK, ...(spec.cells?.[surface.id] ?? cellOf(spec.answers[surface.id])) },
      ],
      count: { k: 0, n: 0 },
    })),
  }));
  const questions = new Map<string, QuestionWeeks>(
    specs.map((spec) => [
      spec.slug,
      {
        slug: spec.slug,
        weeks: new Map([
          [
            WEEK,
            new Map(
              Object.entries(spec.answers).map(([surfaceId, answer]) => [
                surfaceId,
                answered(answer),
              ]),
            ),
          ],
        ]),
      },
    ]),
  );
  return {
    brandId: BRAND.id,
    week: WEEK,
    gaps,
    grid,
    surfaces: SURFACES,
    questions,
    brandTerms: brandTerms(BRAND),
    keeperOf: (id) => (id === 'ent-r0-old' ? 'ent-r0' : id),
    brandName: (id) => NAMES.get(id) ?? id,
    brandAliases: (id) => ALIASES.get(id) ?? [],
  };
}

const TWO_RIVALS: AnswerSpec = {
  entities: [
    ['ent-r1', 1],
    ['ent-r2', 2],
  ],
};

const THREE_RIVALS: AnswerSpec = {
  entities: [
    ['ent-r1', 1],
    ['ent-r2', 2],
    ['ent-r3', 3],
  ],
};

describe('pickAnswerCard', () => {
  it('takes the highest-weight qualifying surface of the first candidate question', () => {
    const card = pickAnswerCard(
      inputsFor([
        {
          slug: 'q1',
          brand: [0, 24],
          benchmark: [20, 24],
          answers: { 's-low': TWO_RIVALS, 's-high': TWO_RIVALS },
        },
      ]),
    );
    expect(card).toEqual({
      questionSlug: 'q1',
      surfaceId: 's-high',
      week: WEEK,
      listed: [
        { name: '라이벌1', rank: 1 },
        { name: '라이벌2', rank: 2 },
      ],
      listedMore: 0,
    });
  });

  it('breaks a surface weight tie by surface id', () => {
    const card = pickAnswerCard(
      inputsFor([
        {
          slug: 'q1',
          brand: [0, 24],
          benchmark: [20, 24],
          answers: { 's-tie-b': TWO_RIVALS, 's-tie-a': TWO_RIVALS },
        },
      ]),
    );
    expect(card?.surfaceId).toBe('s-tie-a');
  });

  it('puts questions with no surface naming the brand in the latest week first', () => {
    const named: AnswerSpec = {
      entities: [
        [BRAND.id, 1],
        ['ent-r1', 2],
      ],
    };
    const card = pickAnswerCard(
      inputsFor([
        {
          slug: 'q-named',
          brand: [0, 24],
          benchmark: [24, 24],
          answers: { 's-high': named, 's-low': TWO_RIVALS },
        },
        { slug: 'q-clean', brand: [5, 24], benchmark: [10, 24], answers: { 's-low': TWO_RIVALS } },
      ]),
    );
    expect(card?.questionSlug).toBe('q-clean');
  });

  it('then orders by lowest brand share, highest benchmark share, then display order', () => {
    const answers = { 's-high': TWO_RIVALS };
    const pick = (specs: QuestionSpec[]) => pickAnswerCard(inputsFor(specs))?.questionSlug;
    expect(
      pick([
        { slug: 'q-more', brand: [3, 24], benchmark: [24, 24], answers },
        { slug: 'q-less', brand: [1, 24], benchmark: [10, 24], answers },
      ]),
    ).toBe('q-less');
    expect(
      pick([
        { slug: 'q-weak', brand: [0, 24], benchmark: [10, 24], answers },
        { slug: 'q-strong', brand: [0, 12], benchmark: [12, 12], answers },
      ]),
    ).toBe('q-strong');
    expect(
      pick([
        { slug: 'q-first', brand: [0, 24], benchmark: [20, 24], answers },
        { slug: 'q-second', brand: [0, 12], benchmark: [10, 12], answers },
      ]),
    ).toBe('q-first');
  });

  it('tries clear gaps in order, then possible gaps in order', () => {
    const answers = { 's-high': TWO_RIVALS };
    const possible: QuestionSpec = {
      slug: 'q-possible',
      verdict: 'possible',
      brand: [0, 24],
      benchmark: [24, 24],
      answers,
    };
    const clear: QuestionSpec = { slug: 'q-clear', brand: [4, 24], benchmark: [12, 24], answers };
    expect(pickAnswerCard(inputsFor([possible, clear]))?.questionSlug).toBe('q-clear');
    expect(pickAnswerCard(inputsFor([possible]))?.questionSlug).toBe('q-possible');
    const clearWithoutAnswer: QuestionSpec = { ...clear, answers: {} };
    expect(pickAnswerCard(inputsFor([possible, clearWithoutAnswer]))?.questionSlug).toBe(
      'q-possible',
    );
    const possibleLater: QuestionSpec = { ...possible, slug: 'q-possible-later', brand: [2, 24] };
    expect(
      pickAnswerCard(inputsFor([possibleLater, clearWithoutAnswer, possible]))?.questionSlug,
    ).toBe('q-possible');
  });

  it(`prefers any answer listing ${String(ANSWER_CARD_MIN_LISTED)} brands over a shorter list`, () => {
    const oneRival: AnswerSpec = { entities: [['ent-r1', 1]] };
    const card = pickAnswerCard(
      inputsFor([
        {
          slug: 'q-first',
          brand: [0, 24],
          benchmark: [24, 24],
          answers: { 's-high': oneRival, 's-low': TWO_RIVALS },
        },
        {
          slug: 'q-possible',
          verdict: 'possible',
          brand: [0, 24],
          benchmark: [10, 24],
          answers: { 's-low': THREE_RIVALS },
        },
      ]),
    );
    expect(card).toMatchObject({ questionSlug: 'q-possible', surfaceId: 's-low' });
    expect(card?.listed).toHaveLength(3);
  });

  it('falls back to a shorter list, first candidate first, when no answer lists enough', () => {
    const oneRival: AnswerSpec = { entities: [['ent-r1', 1]] };
    const card = pickAnswerCard(
      inputsFor([
        { slug: 'q-first', brand: [0, 24], benchmark: [24, 24], answers: { 's-low': oneRival } },
        {
          slug: 'q-second',
          brand: [0, 24],
          benchmark: [20, 24],
          answers: { 's-high': TWO_RIVALS },
        },
      ]),
    );
    expect(card).toMatchObject({ questionSlug: 'q-first', surfaceId: 's-low' });
    expect(card?.listed).toEqual([{ name: '라이벌1', rank: 1 }]);
  });

  it('skips an answer whose text names the brand and moves on', () => {
    const naming: AnswerSpec = {
      ...TWO_RIVALS,
      text: '구름다방도 괜찮지만 라이벌1이 더 유명합니다.',
    };
    const card = pickAnswerCard(
      inputsFor([
        {
          slug: 'q1',
          brand: [0, 24],
          benchmark: [20, 24],
          answers: { 's-high': naming, 's-low': TWO_RIVALS },
        },
      ]),
    );
    expect(card?.surfaceId).toBe('s-low');
  });

  it('skips an answer whose text names the brand by a separate Latin alias', () => {
    const naming: AnswerSpec = { ...THREE_RIVALS, text: 'Cloud Cafe is fine, 라이벌1 is better.' };
    const card = pickAnswerCard(
      inputsFor([
        {
          slug: 'q1',
          brand: [0, 24],
          benchmark: [20, 24],
          answers: { 's-high': naming, 's-low': THREE_RIVALS },
        },
      ]),
    );
    expect(card?.surfaceId).toBe('s-low');
  });

  it("skips an answer naming the brand inside another entity's longer name", () => {
    // The count's text check drops 구름다방 here when "하늘구름다방" is another entity's name.
    const naming: AnswerSpec = {
      ...THREE_RIVALS,
      text: '하늘·구름다방 상품을 자주 사면 좋습니다.',
    };
    const card = pickAnswerCard(
      inputsFor([
        {
          slug: 'q1',
          brand: [0, 24],
          benchmark: [20, 24],
          answers: { 's-high': naming, 's-low': THREE_RIVALS },
        },
      ]),
    );
    expect(card?.surfaceId).toBe('s-low');
  });

  it('skips an answer whose listed names or their aliases carry the brand', () => {
    const withLine: AnswerSpec = { entities: [...THREE_RIVALS.entities, [PRODUCT_LINE.id, 4]] };
    const withParent: AnswerSpec = { entities: [[PARENT.id, 1], ...THREE_RIVALS.entities] };
    const card = pickAnswerCard(
      inputsFor([
        {
          slug: 'q1',
          brand: [0, 24],
          benchmark: [20, 24],
          answers: { 's-high': withLine, 's-tie-a': withParent, 's-low': THREE_RIVALS },
        },
      ]),
    );
    expect(card?.surfaceId).toBe('s-low');
  });

  it('skips an answer naming the brand only by a stoplisted term', () => {
    const inputs = inputsFor([
      {
        slug: 'q1',
        brand: [0, 24],
        benchmark: [20, 24],
        answers: {
          's-high': { ...THREE_RIVALS, text: '달콤 매장도 가까워요.' },
          's-low': THREE_RIVALS,
        },
      },
    ]);
    const card = pickAnswerCard({
      ...inputs,
      brandTerms: brandTerms({ id: BRAND.id, name: '달콤', aliases: [] }),
    });
    expect(card?.surfaceId).toBe('s-low');
  });

  it('sorts a candidate with no answers last on the brand share and on the benchmark share', () => {
    const byBrand = pickAnswerCard(
      inputsFor([
        {
          slug: 'q-empty',
          brand: [0, 0],
          benchmark: [20, 24],
          answers: { 's-high': THREE_RIVALS },
        },
        { slug: 'q2', brand: [12, 24], benchmark: [20, 24], answers: { 's-low': THREE_RIVALS } },
      ]),
    );
    expect(byBrand?.questionSlug).toBe('q2');
    const byBenchmark = pickAnswerCard(
      inputsFor([
        { slug: 'q-empty', brand: [0, 24], benchmark: [0, 0], answers: { 's-high': THREE_RIVALS } },
        { slug: 'q2', brand: [0, 24], benchmark: [1, 24], answers: { 's-low': THREE_RIVALS } },
      ]),
    );
    expect(byBenchmark?.questionSlug).toBe('q2');
  });

  it('moves to the next question when no surface of the first qualifies', () => {
    const naming: AnswerSpec = { ...TWO_RIVALS, text: '구름다방 추천' };
    const card = pickAnswerCard(
      inputsFor([
        { slug: 'q1', brand: [0, 24], benchmark: [24, 24], answers: { 's-high': naming } },
        { slug: 'q2', brand: [0, 24], benchmark: [20, 24], answers: { 's-low': TWO_RIVALS } },
      ]),
    );
    expect(card).toMatchObject({ questionSlug: 'q2', surfaceId: 's-low' });
  });

  it('needs the cell to be not_mentioned with a rival named and the list to be non-empty', () => {
    const card = pickAnswerCard(
      inputsFor([
        {
          slug: 'q1',
          brand: [0, 24],
          benchmark: [20, 24],
          answers: { 's-high': TWO_RIVALS, 's-tie-a': { entities: [] }, 's-low': TWO_RIVALS },
          cells: {
            's-high': { state: 'not_mentioned', rivalNamed: false },
            's-tie-a': { state: 'not_mentioned', rivalNamed: true },
          },
        },
      ]),
    );
    expect(card?.surfaceId).toBe('s-low');
  });

  it("orders by GenRank's rank with unranked last, folds merged ids and drops the brand", () => {
    const card = pickAnswerCard(
      inputsFor([
        {
          slug: 'q1',
          brand: [0, 24],
          benchmark: [20, 24],
          answers: {
            's-high': {
              entities: [
                ['ent-r3', null],
                ['ent-r2', 4],
                ['ent-r0-old', 1],
                ['ent-r0', 2],
              ],
            },
          },
        },
      ]),
    );
    expect(card?.listed).toEqual([
      { name: '라이벌0', rank: 1 },
      { name: '라이벌2', rank: 4 },
      { name: '라이벌3', rank: null },
    ]);
  });

  it('caps the list at eight and counts the rest in listedMore', () => {
    const entities = RIVALS.map((rival, index): [string, number] => [rival.id, index + 1]);
    const card = pickAnswerCard(
      inputsFor([
        { slug: 'q1', brand: [0, 24], benchmark: [20, 24], answers: { 's-high': { entities } } },
      ]),
    );
    expect(card?.listed.map((entry) => entry.name)).toEqual(RIVALS.slice(0, 8).map((r) => r.name));
    expect(card?.listedMore).toBe(2);
  });

  it('is undefined without a candidate, and the same for the same inputs', () => {
    expect(pickAnswerCard(inputsFor([]))).toBeUndefined();
    const specs: QuestionSpec[] = [
      {
        slug: 'q1',
        brand: [0, 24],
        benchmark: [20, 24],
        answers: { 's-tie-a': TWO_RIVALS, 's-tie-b': TWO_RIVALS },
      },
    ];
    expect(pickAnswerCard(inputsFor(specs))).toEqual(pickAnswerCard(inputsFor(specs)));
  });
});
