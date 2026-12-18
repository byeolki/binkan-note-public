/**
 * Lenient Zod schemas for the GenRank API v2 responses the pipeline stores.
 *
 * Unknown fields pass through (looseObject) so an additive API change never breaks a stored
 * week, and fields that are not needed to identify a row accept null or absence. Identifiers
 * (ids, slugs, keys, model ids) stay required because every join depends on them.
 */
import { z } from 'zod';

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
  })
  .nullish();

export const CategoryRefSchema = z.looseObject({
  key: z.string(),
  name_ko: str,
  name_en: str,
  level: int,
  geo_mode: str,
});
export type CategoryRef = z.infer<typeof CategoryRefSchema>;

const EntityRefSchema = z.looseObject({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
});

const WindowSchema = z.looseObject({
  from_week: str,
  to_week: z.string(),
  weeks: int,
});

const ScoreSummarySchema = z
  .looseObject({
    inclusion_rate_4w: num,
    trials_4w: int,
    mentions_4w: int,
    questions: int,
  })
  .nullish();

// ---- /runs ----
export const RunSchema = z.looseObject({
  id: z.string(),
  week_start: z.string(),
  scope: str,
  language: str,
  trigger_type: str,
  status: z.string(),
  questions_total: int,
  questions_completed: int,
  started_at: str,
  completed_at: str,
  routes: z.looseObject({ batch: int, direct: int, openrouter: int }).nullish(),
});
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
  leaders: z.array(EntityRefSchema.extend({ score: num })).nullish(),
  match: z.looseObject({ kind: str, score: num }).nullish(),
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
  text: z.string(),
  intent: str,
  topic: str,
  region_id: str,
  status: z.string(),
  retired_at: str,
  replaced_by: str,
  rank: z
    .looseObject({
      score: num,
      search_component: num,
      estimate_component: num,
      basis: str,
      computed_at: str,
      signals: z
        .looseObject({ naver_pc: int, naver_mobile: int, google: int, fetched_at: str })
        .nullish(),
      estimates: z.array(z.looseObject({ model_id: z.string(), rank: int })).nullish(),
    })
    .nullish(),
  first_measured_week: str,
  weeks_measured: int,
  gate: z
    .looseObject({ published: bool, entities: int, models_agreeing: int, weeks: int })
    .nullish(),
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
  week_start: z.string(),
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
  window: WindowSchema,
  surfaces: z.array(z.looseObject({ model_id: z.string(), name: str, role: str, weight: num })),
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
const ByModelSchema = z.looseObject({
  model_id: z.string(),
  responses: int,
  questions: int,
  answers: int,
});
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
  types: z
    .array(z.looseObject({ type: z.string(), by_model: z.array(ByModelSchema).nullish() }))
    .nullish(),
  domains: z.array(
    z.looseObject({
      domain: z.string(),
      type: str,
      responses: int,
      questions: int,
      models: int,
      by_model: z.array(ByModelSchema).nullish(),
      urls: z.array(z.looseObject({ url: z.string(), title: str, responses: int })).nullish(),
    }),
  ),
});
export type CategoryCitationsResponse = z.infer<typeof CategoryCitationsResponseSchema>;

// ---- /categories/{key}/history ----
export const CategoryHistoryResponseSchema = z.looseObject({
  meta: ApiResponseMetaSchema,
  category: CategoryRefSchema,
  weeks: z.array(z.looseObject({ week_start: z.string(), methodology_version: str })),
  entities: z.array(
    EntityRefSchema.extend({
      current_rank: int,
      points: z.array(
        z.looseObject({ week_start: z.string(), entity_id: str, rank: int, score: num }),
      ),
    }),
  ),
});
export type CategoryHistoryResponse = z.infer<typeof CategoryHistoryResponseSchema>;

// ---- /categories/{key}/graph ----
export const CategoryGraphResponseSchema = z.looseObject({
  meta: ApiResponseMetaSchema,
  category: CategoryRefSchema,
  window: WindowSchema,
  nodes: z.array(EntityRefSchema.extend({ rank: int, answers: int })),
  edges: z
    .array(
      z.looseObject({
        a: z.string(),
        b: z.string(),
        answers: int,
        questions: int,
        surfaces: int,
      }),
    )
    .nullish(),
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
export const CitationSchema = z.looseObject({
  url: z.string(),
  domain: str,
  title: str,
  type: str,
});
export const QuestionResponseSchema = z.looseObject({
  model_id: z.string(),
  measured_at: str,
  week_start: str,
  route: str,
  search_location: z.unknown(),
  response_text: str,
  entities: z.array(EntityRefSchema.extend({ rank: int, role: str })).nullish(),
  citations: z.array(CitationSchema).nullish(),
  status: z.string(),
});
export const Cells4wSchema = z
  .looseObject({
    from_week: str,
    to_week: str,
    cells: z.array(
      z.looseObject({
        model_id: z.string(),
        trials: int,
        mentions: int,
        mean_rank: num,
        cited: int,
        entity_id: z.string(),
      }),
    ),
    entities: z.array(EntityRefSchema).nullish(),
  })
  .nullish();
export const QuestionResultSchema = z.looseObject({
  question: z.looseObject({
    id: z.string(),
    slug: z.string(),
    text: z.string(),
    status: z.string(),
    replaced_by: str,
    region_id: str,
    intent: str,
    topic: str,
    categories: strList,
    week_start: z.string(),
    methodology_version: str,
  }),
  models: z
    .array(
      z.looseObject({
        model_id: z.string(),
        name: str,
        provider: str,
        weight: num,
        web_search: bool,
        collection: str,
      }),
    )
    .nullish(),
  responses: z.array(QuestionResponseSchema),
  cells_4w: Cells4wSchema,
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
  type: str,
  aliases: strList,
  website: str,
  region_id: str,
  parent_entity_id: str,
  categories: z.array(CategoryRefSchema).nullish(),
  score_summary: ScoreSummarySchema,
});
export const EntityDetailResponseSchema = z.looseObject({
  meta: ApiResponseMetaSchema,
  entity: EntityCoreSchema.extend({
    description: str,
    region: z.looseObject({ id: z.string() }).nullish(),
    parent: EntityRefSchema.nullish(),
  }),
  questions: z
    .array(
      z.looseObject({
        slug: z.string(),
        text: str,
        status: str,
        from_week: str,
        to_week: str,
        inclusion_rate_4w: num,
        mean_rank: num,
        models: z
          .array(
            z.looseObject({
              model_id: z.string(),
              trials: int,
              mentions: int,
              mean_rank: num,
              cited: int,
            }),
          )
          .nullish(),
      }),
    )
    .nullish(),
  peers: z
    .array(EntityRefSchema.extend({ category_key: str, rank: int, inclusion_rate_4w: num }))
    .nullish(),
});
export type EntityDetailResponse = z.infer<typeof EntityDetailResponseSchema>;

/** Body of a 301 on an entity route: the entity was merged into `redirected_to`. */
export const EntityRedirectSchema = z.looseObject({
  redirected_to: z.looseObject({ id: z.string(), slug: z.string() }),
});
export type EntityRedirect = z.infer<typeof EntityRedirectSchema>;

export const EntitySearchResponseSchema = z.looseObject({
  meta: ApiResponseMetaSchema,
  entities: z.array(
    EntityCoreSchema.extend({
      match: z.looseObject({ kind: str, score: num }).nullish(),
    }),
  ),
});
export type EntitySearchResponse = z.infer<typeof EntitySearchResponseSchema>;
