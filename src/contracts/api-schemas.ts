/**
 * Lenient Zod schemas for the GenRank API v2 responses the pipeline stores.
 *
 * Unknown fields pass through (looseObject) so an additive API change never breaks a stored
 * week. Fields that are not needed to identify a row accept null or absence. Identifiers
 * (ids, slugs, keys, model ids) stay required because every join depends on them. Fields no
 * part of the project reads are not declared at all, so a change in their shape cannot make a
 * whole file unreadable.
 *
 * Shapes follow the saved probe responses where they differ from the API reference.
 */
import { z } from 'zod';
import type { EntityRedirect } from './types.ts';

const str = z.string().nullish();
const num = z.number().nullish();
const int = z.number().int().nullish();
const bool = z.boolean().nullish();
const strList = z.array(z.string()).nullish();

/** `meta` block present on most responses; its contents are informational only. */
export const ApiResponseMetaSchema = z
  .looseObject({
    generated_at: str,
    methodology_version: str,
    week_start: str,
  })
  .nullish();

/** Every error body: `{ error, code }`. The pipeline copies `code` into `ApiMeta.errorCode`. */
export const ApiErrorBodySchema = z.looseObject({
  error: str,
  code: z.string(),
});
export type ApiErrorBody = z.infer<typeof ApiErrorBodySchema>;

export const CategoryRefSchema = z.looseObject({
  key: z.string(),
  name_ko: str,
  name_en: str,
  level: int,
});
export type CategoryRef = z.infer<typeof CategoryRefSchema>;

const EntityRefSchema = z.looseObject({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
});

const WindowSchema = z.looseObject({
  from_week: str,
  to_week: str,
  weeks: int,
});

// ---- /runs ----
export const RunSchema = z.looseObject({
  id: z.string(),
  week_start: z.string(),
  scope: str,
  language: str,
  status: z.string(),
  questions_total: int,
  questions_completed: int,
  completed_at: str,
});
/**
 * `/runs`. One week can list several completed runs (week 2026-10-18 has four), so a run id is
 * not unique per week; the pipeline takes the completed run with the most questions.
 */
export const RunsResponseSchema = z.looseObject({
  meta: ApiResponseMetaSchema,
  runs: z.array(RunSchema),
});
export type RunsResponse = z.infer<typeof RunsResponseSchema>;

// ---- /models ----
export const ModelSchema = z.looseObject({
  model_id: z.string(),
  name: str,
  provider: str,
  /** A fraction (0.25). */
  weight: num,
  effective_from: str,
  web_search: bool,
  collection: str,
});
export const ModelsResponseSchema = z.looseObject({
  meta: ApiResponseMetaSchema,
  models: z.array(ModelSchema),
  retired: z
    .array(
      z.looseObject({
        model_id: z.string(),
        name: str,
        provider: str,
        retired_at: str,
      }),
    )
    .nullish(),
});
export type ModelsResponse = z.infer<typeof ModelsResponseSchema>;

// ---- /categories ----
export const CategoryListItemSchema = CategoryRefSchema.extend({
  parent_key: str,
  questions: int,
  regional_questions: int,
  brands: int,
});
export const CategoriesResponseSchema = z.looseObject({
  meta: ApiResponseMetaSchema,
  total: int,
  categories: z.array(CategoryListItemSchema),
});
export type CategoriesResponse = z.infer<typeof CategoriesResponseSchema>;

// ---- /categories/{key}/questions ----
export const CategoryQuestionSchema = z.looseObject({
  id: z.string(),
  slug: z.string(),
  text: str,
  intent: str,
  topic: str,
  region_id: str,
  status: str,
  retired_at: str,
  replaced_by: str,
  rank: z
    .looseObject({
      score: num,
      search_component: num,
      estimate_component: num,
      basis: str,
    })
    .nullish(),
  first_measured_week: str,
  weeks_measured: int,
});
export const CategoryQuestionsResponseSchema = z.looseObject({
  meta: ApiResponseMetaSchema,
  category: CategoryRefSchema,
  questions: z.array(CategoryQuestionSchema),
  total: int,
});
export type CategoryQuestionsResponse = z.infer<typeof CategoryQuestionsResponseSchema>;

// ---- /categories/{key}/rankings ----
export const CategoryRankingsResponseSchema = z.looseObject({
  meta: ApiResponseMetaSchema,
  category: CategoryRefSchema,
  week_start: str,
  previous_week: str,
  methodology_version: str,
  total: int,
  offset: int,
  rankings: z.array(
    EntityRefSchema.extend({
      rank: z.number().int(),
      score: num,
      previous_rank: int,
    }),
  ),
});
export type CategoryRankingsResponse = z.infer<typeof CategoryRankingsResponseSchema>;

// ---- /categories/{key}/matrix ----
export const CategoryMatrixResponseSchema = z.looseObject({
  meta: ApiResponseMetaSchema,
  category: CategoryRefSchema,
  window: WindowSchema.nullish(),
  surfaces: z.array(
    z.looseObject({
      model_id: z.string(),
      name: str,
      role: str,
      /** An integer percent (25), unlike the fraction on `/models`. */
      weight: int,
    }),
  ),
  rows: z.array(
    EntityRefSchema.extend({
      rank: int,
      pinned: bool,
      cells: z.array(z.looseObject({ model_id: z.string(), trials: int, mentions: int })),
      total: z.looseObject({ trials: int, mentions: int }).nullish(),
    }),
  ),
});
export type CategoryMatrixResponse = z.infer<typeof CategoryMatrixResponseSchema>;

// ---- /categories/{key}/citations ----
export const CategoryCitationsResponseSchema = z.looseObject({
  meta: ApiResponseMetaSchema,
  category: CategoryRefSchema,
  week_start: str,
  weeks: strList,
  answers: z
    .array(
      z.looseObject({
        model_id: z.string(),
        asked: int,
        answers: int,
        cited_answers: int,
      }),
    )
    .nullish(),
  domains: z.array(
    z.looseObject({
      domain: z.string(),
      type: str,
      responses: int,
      questions: int,
      models: int,
      urls: z
        .array(z.looseObject({ url: z.string().min(1), title: str, responses: int }))
        .nullish(),
    }),
  ),
});
export type CategoryCitationsResponse = z.infer<typeof CategoryCitationsResponseSchema>;

// ---- /categories/{key}/history ----
/** `points` is one flat list keyed by `entity_id`, not nested under each entity. */
export const CategoryHistoryResponseSchema = z.looseObject({
  meta: ApiResponseMetaSchema,
  category: CategoryRefSchema,
  weeks: z.array(z.looseObject({ week_start: z.string(), methodology_version: str })),
  entities: z.array(EntityRefSchema.extend({ current_rank: int })),
  points: z.array(
    z.looseObject({ week_start: z.string(), entity_id: z.string(), rank: int, score: num }),
  ),
});
export type CategoryHistoryResponse = z.infer<typeof CategoryHistoryResponseSchema>;

// ---- /categories/{key}/graph ----
export const CategoryGraphResponseSchema = z.looseObject({
  meta: ApiResponseMetaSchema,
  category: CategoryRefSchema,
  window: WindowSchema.nullish(),
  nodes: z.array(EntityRefSchema.extend({ rank: int, answers: int })),
  sources: z
    .looseObject({
      domains: z.array(z.looseObject({ domain: z.string(), type: str, answers: int })).nullish(),
      entities: z.array(EntityRefSchema.extend({ rank: int })).nullish(),
      links: z
        .array(z.looseObject({ domain: z.string(), entity_id: z.string(), answers: int }))
        .nullish(),
    })
    .nullish(),
});
export type CategoryGraphResponse = z.infer<typeof CategoryGraphResponseSchema>;

// ---- /questions/{slug}/results and /questions/results ----
/** A citation; `url` may be null, and the analysis drops and counts such citations. */
export const CitationSchema = z.looseObject({
  url: z.string().min(1).nullish(),
  domain: str,
  title: str,
  type: str,
});
export const QuestionResponseSchema = z.looseObject({
  model_id: z.string(),
  measured_at: str,
  week_start: str,
  route: str,
  search_location: z.unknown().optional(),
  response_text: str,
  entities: z.array(EntityRefSchema.extend({ rank: int, role: str })).nullish(),
  citations: z.array(CitationSchema).nullish(),
  status: z.string(),
});
/**
 * Four-week counts per (entity, surface). Always the latest window, even on a `?week=` read.
 * Cells can include retired surfaces when the window straddles a panel change, and list every
 * entity named in the window on every surface (`mentions: 0` where not named).
 */
export const Cells4wSchema = z
  .looseObject({
    from_week: str,
    to_week: str,
    cells: z.array(
      z.looseObject({
        entity_id: z.string(),
        model_id: z.string(),
        trials: int,
        mentions: int,
        mean_rank: num,
        cited: int,
      }),
    ),
  })
  .nullish();
/** One question's results; `week_start` and `methodology_version` sit beside `question`. */
export const QuestionResultSchema = z.looseObject({
  question: z.looseObject({
    id: z.string(),
    slug: z.string(),
    text: str,
    status: str,
    replaced_by: str,
    region_id: str,
    intent: str,
    topic: str,
    categories: strList,
  }),
  week_start: z.string(),
  methodology_version: str,
  responses: z.array(QuestionResponseSchema),
  cells_4w: Cells4wSchema,
  entities: z.array(EntityRefSchema).nullish(),
});
export type QuestionResult = z.infer<typeof QuestionResultSchema>;
export const QuestionResultsResponseSchema = QuestionResultSchema.extend({
  meta: ApiResponseMetaSchema,
});
export type QuestionResultsResponse = z.infer<typeof QuestionResultsResponseSchema>;
export const BulkResultsResponseSchema = z.looseObject({
  meta: ApiResponseMetaSchema,
  results: z.array(QuestionResultSchema),
  missing: strList,
  unchanged: strList,
});
export type BulkResultsResponse = z.infer<typeof BulkResultsResponseSchema>;

// ---- /entities/{id} and /entities/search ----
const EntityCoreSchema = EntityRefSchema.extend({
  /** Free text (`coffee shop chain`, `organization`, `place`). */
  type: str,
  aliases: strList,
  website: str,
  region_id: str,
  parent_entity_id: str,
  categories: z.array(CategoryRefSchema).nullish(),
});
export const EntityDetailResponseSchema = z.looseObject({
  meta: ApiResponseMetaSchema,
  entity: EntityCoreSchema,
});
export type EntityDetailResponse = z.infer<typeof EntityDetailResponseSchema>;

export const EntityRedirectSchema = z.looseObject({
  redirected_to: z.looseObject({ id: z.string(), slug: z.string() }),
});

/** A stored entity body: either the detail or, after a 301, the merge redirect. */
export const EntityReadSchema = z.union([EntityRedirectSchema, EntityDetailResponseSchema]);

export const EntitySearchResponseSchema = z.looseObject({
  meta: ApiResponseMetaSchema,
  entities: z.array(EntityCoreSchema),
});
export type EntitySearchResponse = z.infer<typeof EntitySearchResponseSchema>;

type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type AssertTrue<T extends true> = T;
type WithoutIndex<T> = { [K in keyof T as string extends K ? never : K]: T[K] };
/** Fails `tsc` if the redirect schema drifts from the hand-written EntityRedirect contract. */
export type RedirectMatchesContract = AssertTrue<
  Exact<
    { redirected_to: WithoutIndex<z.infer<typeof EntityRedirectSchema>['redirected_to']> },
    EntityRedirect
  >
>;
