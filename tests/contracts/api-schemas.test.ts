import { describe, expect, it } from 'vitest';
import type { core } from 'zod';
import {
  ApiErrorBodySchema,
  BulkResultsResponseSchema,
  CategoriesResponseSchema,
  CategoryCitationsResponseSchema,
  CategoryGraphResponseSchema,
  CategoryHistoryResponseSchema,
  CategoryMatrixResponseSchema,
  CategoryQuestionsResponseSchema,
  CategoryRankingsResponseSchema,
  EntityDetailResponseSchema,
  EntityRedirectSchema,
  EntitySearchResponseSchema,
  ModelsResponseSchema,
  QuestionResultsResponseSchema,
  RunsResponseSchema,
} from '@contracts/index';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/**
 * Returns a copy of `value` where every key the schema declares but `value` leaves out is set
 * to null, recursing into objects and arrays that are present.
 */
function fillNulls(schema: core.$ZodType, value: Json): Json {
  const def = (schema as core.$ZodTypes)._zod.def;
  if (def.type === 'optional' || def.type === 'nullable') {
    return value === null ? null : fillNulls(def.innerType, value);
  }
  if (def.type === 'array' && Array.isArray(value)) {
    return value.map((item) => fillNulls(def.element, item));
  }
  if (
    def.type === 'object' &&
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value)
  ) {
    const filled: Record<string, Json> = {};
    for (const [key, field] of Object.entries(def.shape)) {
      const present = value[key];
      filled[key] = present === undefined ? null : fillNulls(field, present);
    }
    return { ...value, ...filled };
  }
  return value;
}

function countNulls(value: Json): number {
  if (value === null) return 1;
  if (Array.isArray(value)) return value.reduce<number>((sum, item) => sum + countNulls(item), 0);
  if (typeof value === 'object') {
    return Object.values(value).reduce<number>((sum, item) => sum + countNulls(item), 0);
  }
  return 0;
}

const category = { key: 'places-cafes' };
const entity = { id: 'e1', slug: 'brand-one', name: '브랜드 하나' };
const result = {
  question: { id: 'q1', slug: 'cafes-best-general' },
  week_start: '2026-12-13',
  responses: [{ model_id: 'openai/gpt-6-luna', status: 'ok' }],
};

/** Identifier-only bodies: everything the schema does not need to join rows is left out. */
const MINIMAL_BODIES: [string, core.$ZodType & { parse(x: unknown): unknown }, Json][] = [
  [
    '/runs',
    RunsResponseSchema,
    { runs: [{ id: 'r1', week_start: '2026-12-13', status: 'completed' }] },
  ],
  ['/models', ModelsResponseSchema, { models: [{ model_id: 'openai/gpt-6-luna' }] }],
  ['/categories', CategoriesResponseSchema, { categories: [category] }],
  [
    '/categories/{key}/questions',
    CategoryQuestionsResponseSchema,
    { category, questions: [{ id: 'q1', slug: 'cafes-best-general' }] },
  ],
  [
    '/categories/{key}/rankings',
    CategoryRankingsResponseSchema,
    { category, rankings: [{ ...entity, rank: 1 }] },
  ],
  [
    '/categories/{key}/matrix',
    CategoryMatrixResponseSchema,
    {
      category,
      surfaces: [{ model_id: 'openai/gpt-6-luna' }],
      rows: [{ ...entity, cells: [{ model_id: 'openai/gpt-6-luna' }] }],
    },
  ],
  [
    '/categories/{key}/citations',
    CategoryCitationsResponseSchema,
    { category, domains: [{ domain: 'blog.naver.com' }] },
  ],
  [
    '/categories/{key}/history',
    CategoryHistoryResponseSchema,
    {
      category,
      weeks: [{ week_start: '2026-12-13' }],
      entities: [entity],
      points: [{ week_start: '2026-12-13', entity_id: 'e1' }],
    },
  ],
  ['/categories/{key}/graph', CategoryGraphResponseSchema, { category, nodes: [entity] }],
  ['/questions/{slug}/results', QuestionResultsResponseSchema, result],
  ['/questions/results', BulkResultsResponseSchema, { results: [result] }],
  ['/entities/{id}', EntityDetailResponseSchema, { entity }],
  ['/entities/{id} 301', EntityRedirectSchema, { redirected_to: { id: 'e2', slug: 'brand-two' } }],
  ['/entities/search', EntitySearchResponseSchema, { entities: [entity] }],
  ['error body', ApiErrorBodySchema, { code: 'WEEK_NOT_MEASURED' }],
];

describe('API schemas accept minimal bodies', () => {
  it.each(MINIMAL_BODIES)('%s: identifiers only, the rest absent', (_route, schema, body) => {
    expect(() => schema.parse(body)).not.toThrow();
  });

  it.each(MINIMAL_BODIES)('%s: identifiers only, the rest null', (_route, schema, body) => {
    const nulled = fillNulls(schema, body);
    expect(() => schema.parse(nulled)).not.toThrow();
  });

  it('fills a null for every optional field it finds', () => {
    const nulled = fillNulls(QuestionResultsResponseSchema, result);
    expect(countNulls(nulled)).toBeGreaterThan(10);
    expect(nulled).toMatchObject({ cells_4w: null, methodology_version: null });
  });
});

describe('API schemas stay lenient where real data varies', () => {
  it('accepts a response without search_location and a citation without url', () => {
    const body = {
      ...result,
      responses: [
        {
          model_id: 'openai/gpt-6-luna',
          status: 'ok',
          citations: [{ url: null, domain: 'example.com' }],
        },
      ],
    };
    const parsed = QuestionResultsResponseSchema.parse(body);
    expect(parsed.responses[0]).not.toHaveProperty('search_location');
    expect(parsed.responses[0]?.citations?.[0]?.url).toBeNull();
  });

  it('passes undeclared fields through whatever their shape', () => {
    const parsed = CategoryQuestionsResponseSchema.parse({
      category,
      questions: [
        {
          id: 'q1',
          slug: 'cafes-best-general',
          signals: { naver_pc: '1.5k' },
          gate: 'unexpected',
          estimates: 3,
        },
      ],
    });
    expect(parsed.questions[0]).toHaveProperty('signals', { naver_pc: '1.5k' });
  });

  it('still requires identifiers', () => {
    expect(() => RunsResponseSchema.parse({ runs: [{ week_start: '2026-12-13' }] })).toThrow();
    expect(() =>
      BulkResultsResponseSchema.parse({ results: [{ ...result, week_start: undefined }] }),
    ).toThrow();
    expect(() =>
      CategoryHistoryResponseSchema.parse({ category, weeks: [], entities: [] }),
    ).toThrow();
  });

  it('tells an entity detail from a merge redirect', () => {
    const redirect = { redirected_to: { id: 'e2', slug: 'brand-two' } };
    expect(() => EntityRedirectSchema.parse(redirect)).not.toThrow();
    expect(() => EntityDetailResponseSchema.parse(redirect)).toThrow();
    expect(() => EntityDetailResponseSchema.parse({ entity })).not.toThrow();
    expect(() => EntityRedirectSchema.parse({ entity })).toThrow();
  });
});
