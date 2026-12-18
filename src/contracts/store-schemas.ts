/**
 * Zod schemas for the files this project writes itself: the raw store index, page checks,
 * the curated config and the derived site. These are strict (unknown keys fail) because a
 * stray field in our own files means a contract drift that should surface immediately.
 */
import { z } from 'zod';
import {
  SCHEMA_VERSION,
  type ActionabilityClass,
  type CellState,
  type ChangeVerdict,
  type ContinuityNote,
  type CuratedConfig,
  type DerivedSite,
  type GapVerdict,
  type Manifest,
  type PageCheckReason,
  type PageCheckRecord,
  type PageCheckStatus,
  type QuestionState,
  type RawRequestRecord,
  type RawWeekBundle,
  type RequestOutcome,
} from './types.ts';

const WEEK_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SUNDAY = 0;

/** A GenRank week start: a calendar Sunday written as YYYY-MM-DD. */
export const WeekStartSchema = z
  .string()
  .regex(WEEK_PATTERN, 'week must be YYYY-MM-DD')
  .refine((week) => new Date(`${week}T00:00:00Z`).getUTCDay() === SUNDAY, {
    error: 'week must start on a Sunday',
  });

const SchemaVersionSchema = z.literal(SCHEMA_VERSION);
const IsoTimeSchema = z.iso.datetime({ offset: true });
const NonNegativeInt = z.number().int().nonnegative();
const Probability = z.number().min(0).max(1);

export const REQUEST_OUTCOMES = [
  'ok',
  'not_modified',
  'missing',
  'failed',
  'stale',
] as const satisfies readonly RequestOutcome[];
export const ACTIONABILITY_CLASSES = [
  'own_site',
  'directory_listing',
  'review_platform',
  'media',
  'comparison_site',
  'community',
  'out_of_reach',
  'unclassified',
] as const satisfies readonly ActionabilityClass[];
export const PAGE_CHECK_STATUSES = [
  'mentioned',
  'not_mentioned',
  'unreachable',
  'not_checked',
] as const satisfies readonly PageCheckStatus[];
export const PAGE_CHECK_REASONS = [
  'policy',
  'http_error',
  'timeout',
  'not_html',
  'too_large',
] as const satisfies readonly PageCheckReason[];
export const GAP_VERDICTS = ['clear', 'possible', 'none'] as const satisfies readonly GapVerdict[];
export const CHANGE_VERDICTS = [
  'real_change',
  'within_noise',
  'insufficient_data',
] as const satisfies readonly ChangeVerdict[];
export const CELL_STATES = [
  'mentioned',
  'not_mentioned',
  'no_answer',
  'not_measured',
] as const satisfies readonly CellState[];
export const QUESTION_STATES = [
  'active',
  'new_question',
  'retired',
] as const satisfies readonly QuestionState[];
export const CONTINUITY_NOTES = [
  'panel_change',
  'entity_merge',
] as const satisfies readonly ContinuityNote[];

const PageCheckStatusSchema = z.enum(PAGE_CHECK_STATUSES);
const PageCheckReasonSchema = z.enum(PAGE_CHECK_REASONS);
const STATUSES_WITH_REASON: readonly PageCheckStatus[] = ['unreachable', 'not_checked'];

/** A reason explains why a page has no verdict, so it is present exactly when there is none. */
function hasConsistentReason(check: { status: PageCheckStatus; reason?: PageCheckReason }) {
  return STATUSES_WITH_REASON.includes(check.status) === (check.reason !== undefined);
}
const REASON_MESSAGE = 'reason is required for unreachable/not_checked and forbidden otherwise';

// ---- raw store ----
export const ApiMetaSchema = z.strictObject({
  route: z.string(),
  params: z.record(z.string(), z.string()),
  fetchedAt: IsoTimeSchema,
  status: z.number().int(),
  etag: z.string().nullable(),
  staleAt: IsoTimeSchema.nullable(),
  quotaRemaining: z.number().int().nullable(),
  quotaMonthRemaining: z.number().int().nullable(),
});

export const RawRequestRecordSchema = z
  .strictObject({
    key: z.string().min(1),
    file: z.string().min(1).nullable(),
    outcome: z.enum(REQUEST_OUTCOMES),
    meta: ApiMetaSchema,
  })
  .refine((record) => record.outcome !== 'stale' || record.meta.staleAt !== null, {
    error: 'a stale record must carry meta.staleAt',
  });

export const RawWeekBundleSchema = z
  .strictObject({
    schemaVersion: SchemaVersionSchema,
    week: WeekStartSchema,
    runId: z.string().min(1),
    methodologyVersion: z.string().min(1),
    globals: z.array(RawRequestRecordSchema),
    categories: z.record(z.string(), z.array(RawRequestRecordSchema)),
    questions: z.record(z.string(), RawRequestRecordSchema),
    sealed: z.boolean(),
    sealedAt: IsoTimeSchema.nullable(),
  })
  .refine((bundle) => bundle.sealed === (bundle.sealedAt !== null), {
    error: 'sealedAt is set exactly when the week is sealed',
  })
  .refine((bundle) => !bundle.sealed || !allRecords(bundle).some((r) => r.outcome === 'stale'), {
    error: 'a week with a stale record can never be sealed',
  });

function allRecords(bundle: Pick<RawWeekBundle, 'globals' | 'categories' | 'questions'>) {
  return [
    ...bundle.globals,
    ...Object.values(bundle.categories).flat(),
    ...Object.values(bundle.questions),
  ];
}

/** Envelope of every per-request file and entity file in the raw store. */
export const RawResponseFileSchema = z.strictObject({
  schemaVersion: SchemaVersionSchema,
  key: z.string().min(1),
  data: z.unknown(),
});
export type RawResponseFile = z.infer<typeof RawResponseFileSchema>;

/** `raw/idAlias.json`: merged old entity id -> the id kept by GenRank. */
export const IdAliasFileSchema = z.strictObject({
  schemaVersion: SchemaVersionSchema,
  aliases: z.record(z.string(), z.string()),
});

export const PageCheckRecordSchema = z
  .strictObject({
    schemaVersion: SchemaVersionSchema,
    url: z.url(),
    status: PageCheckStatusSchema,
    reason: PageCheckReasonSchema.exactOptional(),
    checkedAt: IsoTimeSchema.nullable(),
    matchedChars: z.record(z.string(), NonNegativeInt),
    ambiguous: z.record(z.string(), z.boolean()),
  })
  .refine(hasConsistentReason, { error: REASON_MESSAGE });

export const CuratedConfigSchema = z.strictObject({
  categories: z.array(
    z.strictObject({
      key: z.string().min(1),
      nameKo: z.string().min(1),
      coveredTopN: z.number().int().positive(),
    }),
  ),
  featuredShortlist: z.array(
    z.strictObject({ entityId: z.string().min(1), categoryKey: z.string().min(1) }),
  ),
  pageCheck: z.strictObject({
    topPagesPerGapQuestion: z.number().int().positive(),
    reachThreshold: Probability,
  }),
});

// ---- derived site ----
const ProvenanceSchema = z.strictObject({
  runId: z.string().min(1),
  fetchedAt: IsoTimeSchema,
  requestCount: NonNegativeInt,
  routes: z.array(z.strictObject({ route: z.string(), count: NonNegativeInt })),
});

export const ManifestSchema = z
  .strictObject({
    schemaVersion: SchemaVersionSchema,
    dataMode: z.enum(['live', 'sample']),
    latestWeek: WeekStartSchema,
    editionLabel: z.string().min(1),
    weeks: z.array(WeekStartSchema),
    methodologyVersions: z.record(WeekStartSchema, z.string()),
    categories: z.array(z.string()),
    generatedAt: IsoTimeSchema,
    provenance: ProvenanceSchema,
    newerRunAtBuild: WeekStartSchema.nullable(),
  })
  .refine((manifest) => manifest.weeks.includes(manifest.latestWeek), {
    error: 'latestWeek must be one of weeks',
  });

const CountSchema = z
  .strictObject({ k: NonNegativeInt, n: NonNegativeInt })
  .refine((count) => count.k <= count.n, { error: 'k must not exceed n' });

const RateSchema = z
  .strictObject({ k: NonNegativeInt, n: NonNegativeInt, low: Probability, high: Probability })
  .refine((rate) => rate.k <= rate.n && rate.low <= rate.high, {
    error: 'k must not exceed n and low must not exceed high',
  });

const BrandRefSchema = z.strictObject({
  id: z.string().min(1),
  slug: z.string().min(1),
  name: z.string().min(1),
  genrankUrl: z.url(),
});

const BrandIndexEntrySchema = BrandRefSchema.extend({
  aliases: z.array(z.string()),
  websiteHost: z.string().nullable(),
  categories: z.array(
    z.strictObject({ key: z.string(), nameKo: z.string(), rank: z.number().int().positive() }),
  ),
});

const WeeklyRateSchema = z.strictObject({ week: WeekStartSchema, count: CountSchema });
const ContinuityNoteSchema = z.enum(CONTINUITY_NOTES);
const ActionabilityClassSchema = z.enum(ACTIONABILITY_CLASSES);
const QuestionStateSchema = z.enum(QUESTION_STATES);
const WindowSchema = z.strictObject({ fromWeek: WeekStartSchema, toWeek: WeekStartSchema });

const ChangeResultSchema = z.strictObject({
  verdict: z.enum(CHANGE_VERDICTS),
  previous: z.array(WeeklyRateSchema),
  current: z.array(WeeklyRateSchema),
  pValue: Probability.nullable(),
  notes: z.array(ContinuityNoteSchema),
});

const MentionGridRowSchema = z.strictObject({
  questionSlug: z.string().min(1),
  questionState: QuestionStateSchema,
  bySurface: z.array(
    z.strictObject({
      surfaceId: z.string().min(1),
      weeks: z.array(z.strictObject({ week: WeekStartSchema, state: z.enum(CELL_STATES) })),
      count: CountSchema,
    }),
  ),
});

const PageCheckSchema = z
  .strictObject({
    status: PageCheckStatusSchema,
    reason: PageCheckReasonSchema.exactOptional(),
    checkedAt: IsoTimeSchema.nullable(),
    matchedChars: NonNegativeInt,
    ambiguous: z.boolean(),
  })
  .refine(hasConsistentReason, { error: REASON_MESSAGE });

const CitedPageSchema = z.strictObject({
  url: z.url(),
  domain: z.string().min(1),
  title: z.string().nullable(),
  genrankType: z.string().nullable(),
  citedBy: z.array(
    z.strictObject({
      surfaceId: z.string().min(1),
      week: WeekStartSchema,
      rivalsNamed: z.array(BrandRefSchema),
    }),
  ),
  evidenceCount: NonNegativeInt,
  ruleId: z.number().int().positive(),
  label: ActionabilityClassSchema,
  check: PageCheckSchema,
});

const SourcePanelSchema = z.strictObject({
  week: WeekStartSchema,
  groups: z.array(
    z.strictObject({ label: ActionabilityClassSchema, pages: z.array(CitedPageSchema) }),
  ),
  coverage: z.strictObject({
    checked: NonNegativeInt,
    reachable: NonNegativeInt,
    notCheckedPolicy: NonNegativeInt,
    unreachable: NonNegativeInt,
  }),
  graphFallback: z
    .strictObject({
      window: WindowSchema,
      domains: z.array(
        z.strictObject({
          domain: z.string().min(1),
          rivalAnswers: NonNegativeInt,
          brandAnswers: NonNegativeInt,
        }),
      ),
    })
    .nullable(),
});

const QuoteSpanSchema = z
  .strictObject({
    surfaceId: z.string().min(1),
    week: WeekStartSchema,
    rival: BrandRefSchema,
    text: z.string().min(1),
    start: NonNegativeInt,
    end: NonNegativeInt,
    attributeTags: z.array(z.string()),
    genrankUrl: z.url(),
  })
  .refine((quote) => quote.start < quote.end && quote.end - quote.start === quote.text.length, {
    error: 'start/end must be offsets of the verbatim quote text',
  });

const EvidenceRefSchema = z.strictObject({
  questionSlug: z.string().min(1),
  week: WeekStartSchema,
  surfaceId: z.string().min(1).exactOptional(),
  url: z.url().exactOptional(),
});

const MAX_ACTIONS_PER_WORKLIST = 5;

const ActionItemSchema = z.strictObject({
  id: z.string().min(1),
  templateId: z.string().min(1),
  label: ActionabilityClassSchema,
  pageUrl: z.url(),
  titleKo: z.string().min(1),
  detailKo: z.string().min(1),
  rivals: z.array(BrandRefSchema),
  evidence: z.array(EvidenceRefSchema).min(1),
  evidenceCount: z.number().int().positive(),
});

const GapItemSchema = z.strictObject({
  question: z.strictObject({
    slug: z.string().min(1),
    text: z.string().min(1),
    state: QuestionStateSchema,
    genrankQuestionScore: z.number().nullable(),
    genrankUrl: z.url(),
  }),
  brandRate: RateSchema,
  benchmark: z.strictObject({ brands: z.array(BrandRefSchema), rate: RateSchema }),
  rivalSurfaces: NonNegativeInt,
  brandSurfaces: NonNegativeInt,
  verdict: z.enum(GAP_VERDICTS),
  quotes: z.array(QuoteSpanSchema),
  sources: SourcePanelSchema,
  actionableShare: CountSchema,
});

const WorklistSchema = z.strictObject({
  brand: BrandRefSchema,
  category: z.strictObject({
    key: z.string().min(1),
    nameKo: z.string().min(1),
    rank: z.number().int().positive(),
    totalRanked: z.number().int().positive(),
    genrankUrl: z.url(),
  }),
  window: WindowSchema,
  notes: z.array(ContinuityNoteSchema),
  categoryRate: RateSchema,
  grid: z.array(MentionGridRowSchema),
  rankSeries: z.array(
    z.strictObject({ week: WeekStartSchema, rank: z.number().int().positive().nullable() }),
  ),
  rankNoiseBand: z.number().nonnegative().nullable(),
  change: ChangeResultSchema,
  gaps: z.array(GapItemSchema),
  questionsWithoutGap: NonNegativeInt,
  outOfScopeQuestions: NonNegativeInt,
  actions: z.array(ActionItemSchema).max(MAX_ACTIONS_PER_WORKLIST),
});

export const DerivedSiteSchema = z.strictObject({
  manifest: ManifestSchema,
  surfaces: z.array(
    z.strictObject({ id: z.string().min(1), name: z.string().min(1), weight: Probability }),
  ),
  brands: z.array(BrandIndexEntrySchema),
  featured: z.strictObject({
    entityId: z.string().min(1),
    categoryKey: z.string().min(1),
    gate: z.enum(['clear', 'possible']),
  }),
  worklists: z.array(WorklistSchema),
});

// Compile-time guarantee that each schema parses to exactly the hand-written contract type.
type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type AssertTrue<T extends true> = T;
export type SchemaMatchesContract = [
  AssertTrue<Exact<z.infer<typeof ManifestSchema>, Manifest>>,
  AssertTrue<Exact<z.infer<typeof RawRequestRecordSchema>, RawRequestRecord>>,
  AssertTrue<Exact<z.infer<typeof RawWeekBundleSchema>, RawWeekBundle>>,
  AssertTrue<Exact<z.infer<typeof CuratedConfigSchema>, CuratedConfig>>,
  AssertTrue<Exact<z.infer<typeof PageCheckRecordSchema>, PageCheckRecord>>,
  AssertTrue<Exact<z.infer<typeof DerivedSiteSchema>, DerivedSite>>,
];
