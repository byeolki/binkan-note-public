/**
 * Zod schemas for the files this project writes itself: the raw store index, page checks,
 * the curated config and the derived site. These are strict (unknown keys fail) because a
 * stray field in our own files means a contract drift that should surface immediately.
 */
import { z } from 'zod';
import {
  ANSWER_CARD_MAX_LISTED,
  SCHEMA_VERSION,
  TERMINAL_ERROR_CODES,
  type ActionabilityClass,
  type BrandHostMap,
  type CellState,
  type ChangeVerdict,
  type ContinuityNote,
  type CuratedConfig,
  type DerivedSite,
  type GapVerdict,
  type Manifest,
  type PageCheck,
  type PageCheckReason,
  type PageCheckRecord,
  type PageCheckMode,
  type PageCheckStatus,
  type SourcePanel,
  type TerminalErrorCode,
  type PageFetchReason,
  type PageFetchStatus,
  type QuestionState,
  type RawRequestRecord,
  type RawWeekBundle,
  type RequestOutcome,
  type Worklist,
} from './types.ts';

const WEEK_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SUNDAY = 0;

/** A GenRank week start: a real calendar Sunday written as YYYY-MM-DD. */
export const WeekStartSchema = z
  .string()
  .regex(WEEK_PATTERN, 'week must be YYYY-MM-DD')
  .refine(
    (week) => {
      const date = new Date(`${week}T00:00:00Z`);
      // Date rolls impossible days over (2026-02-29 -> 2026-03-01), so compare the round trip.
      return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === week;
    },
    { error: 'week must be a real calendar date' },
  )
  .refine((week) => new Date(`${week}T00:00:00Z`).getUTCDay() === SUNDAY, {
    error: 'week must start on a Sunday',
  });

const SchemaVersionSchema = z.literal(SCHEMA_VERSION);
const IsoTimeSchema = z.iso.datetime({ offset: true });
const NonNegativeInt = z.number().int().nonnegative();
/** Cited URLs are kept as GenRank returned them; a scheme-less URL must not fail a whole file. */
const CitedUrlSchema = z.string().min(1);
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
export const PAGE_FETCH_REASONS = [
  'policy',
  'http_error',
  'timeout',
  'not_html',
  'too_large',
] as const satisfies readonly PageFetchReason[];
export const PAGE_CHECK_REASONS = [
  ...PAGE_FETCH_REASONS,
  'not_run',
] as const satisfies readonly PageCheckReason[];
export const PAGE_FETCH_STATUSES = [
  'fetched',
  'unreachable',
  'not_checked',
] as const satisfies readonly PageFetchStatus[];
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
  'surface_model_change',
] as const satisfies readonly ContinuityNote[];
export const PAGE_CHECK_MODES = [
  'headline',
  'secondary',
  'off',
] as const satisfies readonly PageCheckMode[];

const UNREACHABLE_REASONS: readonly string[] = ['http_error', 'timeout', 'not_html', 'too_large'];
const RECORD_NOT_CHECKED_REASONS: readonly string[] = ['policy'];
const DERIVED_NOT_CHECKED_REASONS: readonly string[] = ['policy', 'not_run'];

/**
 * A reason explains why a page has no verdict, so it is present exactly when there is none, and
 * each no-verdict status has its own reasons: a policy skip or a missing record is never
 * "unreachable", and a failed fetch is never "not checked".
 */
function reasonPairing(notCheckedReasons: readonly string[]) {
  return (check: { status: string; reason?: string | undefined }) => {
    if (check.status === 'unreachable') return UNREACHABLE_REASONS.includes(check.reason ?? '');
    if (check.status === 'not_checked') return notCheckedReasons.includes(check.reason ?? '');
    return check.reason === undefined;
  };
}
const RECORD_REASON_MESSAGE =
  'reason pairs: not_checked + policy; unreachable + http_error/timeout/not_html/too_large; fetched has none';
const DERIVED_REASON_MESSAGE =
  'reason pairs: not_checked + policy/not_run; unreachable + http_error/timeout/not_html/too_large; verdicts have none';

// ---- raw store ----
export const ApiMetaSchema = z.strictObject({
  route: z.string(),
  params: z.record(z.string(), z.string()),
  fetchedAt: IsoTimeSchema,
  status: z.number().int(),
  errorCode: z.string().min(1).nullable(),
  etag: z.string().nullable(),
  staleAt: IsoTimeSchema.nullable(),
  quotaRemaining: z.number().int().nullable(),
  quotaMonthRemaining: z.number().int().nullable(),
});

const OUTCOMES_WITH_FILE: readonly RequestOutcome[] = ['ok', 'not_modified', 'stale'];

export const RawRequestRecordSchema = z
  .strictObject({
    key: z.string().min(1),
    file: z.string().min(1).nullable(),
    outcome: z.enum(REQUEST_OUTCOMES),
    meta: ApiMetaSchema,
  })
  .refine((record) => record.outcome !== 'stale' || record.meta.staleAt !== null, {
    error: 'a stale record must carry meta.staleAt',
  })
  .refine((record) => OUTCOMES_WITH_FILE.includes(record.outcome) === (record.file !== null), {
    error: 'ok/not_modified/stale records need a file; missing/failed records have file: null',
  });

const TERMINAL_CODES: readonly (string | null)[] = TERMINAL_ERROR_CODES;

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
  })
  .refine(
    (bundle) =>
      !bundle.sealed ||
      allRecords(bundle).every(
        (r) => r.outcome !== 'failed' || TERMINAL_CODES.includes(r.meta.errorCode),
      ),
    { error: 'a sealed week may hold failed records only with a terminal errorCode' },
  );

function allRecords(bundle: Pick<RawWeekBundle, 'globals' | 'categories' | 'questions'>) {
  return [
    ...bundle.globals,
    ...Object.values(bundle.categories).flat(),
    ...Object.values(bundle.questions),
  ];
}

/**
 * Envelope of every per-request file in the raw store. `meta` is optional here; entity files
 * require it (EntityFileSchema) because their fetch time and ETag drive the 28-day refresh.
 */
export const RawResponseFileSchema = z.strictObject({
  schemaVersion: SchemaVersionSchema,
  key: z.string().min(1),
  meta: ApiMetaSchema.exactOptional(),
  data: z.unknown(),
});
export type RawResponseFile = z.infer<typeof RawResponseFileSchema>;

const ENTITY_FILE_STATUSES: readonly number[] = [200, 301, 410];
const HTTP_GONE = 410;
const GONE_ERROR_CODE: TerminalErrorCode = 'GONE';

/**
 * Envelope of `raw/entities/{id}.json`, written only for a 200, a 301 or a 410. A 410 carries
 * errorCode `GONE` and stores `data: null`; every other entity file has a body.
 */
export const EntityFileSchema = RawResponseFileSchema.extend({ meta: ApiMetaSchema })
  .refine((file) => ENTITY_FILE_STATUSES.includes(file.meta.status), {
    error: 'entity files are written only for 200, 301 and 410',
  })
  .refine((file) => (file.data === null) === (file.meta.status === HTTP_GONE), {
    error: 'an entity file has data: null exactly when meta.status is 410',
  })
  .refine((file) => file.meta.status !== HTTP_GONE || file.meta.errorCode === GONE_ERROR_CODE, {
    error: 'a 410 entity file must carry errorCode GONE',
  });

/**
 * `raw/idAlias.json`: merged old entity id -> the id kept by GenRank. Stored resolved, so no
 * keeper is itself an old id.
 */
export const IdAliasFileSchema = z
  .strictObject({
    schemaVersion: SchemaVersionSchema,
    aliases: z.record(z.string().min(1), z.string().min(1)),
  })
  .refine(
    (file) => Object.values(file.aliases).every((keeper) => !Object.hasOwn(file.aliases, keeper)),
    { error: 'alias chains must be stored resolved (old id -> final keeper)' },
  );

function hasConsistentMatches(record: {
  status: PageFetchStatus;
  matchedChars: Record<string, number>;
  ambiguous: Record<string, boolean>;
}) {
  if (record.status !== 'fetched') {
    return (
      Object.keys(record.matchedChars).length === 0 && Object.keys(record.ambiguous).length === 0
    );
  }
  return Object.entries(record.ambiguous).every(
    ([id, isAmbiguous]) =>
      Object.hasOwn(record.matchedChars, id) &&
      (!isAmbiguous || (record.matchedChars[id] ?? 0) > 0),
  );
}

export const PageCheckRecordSchema = z
  .strictObject({
    schemaVersion: SchemaVersionSchema,
    url: CitedUrlSchema,
    status: z.enum(PAGE_FETCH_STATUSES),
    reason: z.enum(PAGE_FETCH_REASONS).exactOptional(),
    checkedAt: IsoTimeSchema,
    matchedChars: z.record(z.string(), NonNegativeInt),
    ambiguous: z.record(z.string(), z.boolean()),
  })
  .refine(reasonPairing(RECORD_NOT_CHECKED_REASONS), { error: RECORD_REASON_MESSAGE })
  .refine(hasConsistentMatches, {
    error:
      'only a fetched page has matches; ambiguous ids must be evaluated and ambiguous implies matchedChars > 0',
  });

const HOST_PATTERN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const HostSchema = z
  .string()
  .regex(HOST_PATTERN, 'host must be a lowercase hostname without scheme');

/** `config/brand-hosts.json`: hand-curated brand-owned hosts for actionability rule 1. */
export const BrandHostMapSchema = z.strictObject({
  schemaVersion: SchemaVersionSchema,
  brands: z.record(
    z.string().min(1),
    z.strictObject({
      hosts: z.array(HostSchema),
      pathPrefixes: z.array(
        z.strictObject({
          host: HostSchema,
          prefix: z.string().regex(/^\/./, 'prefix starts with /'),
        }),
      ),
    }),
  ),
});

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
  })
  .refine(
    (manifest) => manifest.weeks.every((week) => Object.hasOwn(manifest.methodologyVersions, week)),
    {
      error: 'every week in weeks needs a methodologyVersions entry',
    },
  );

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
  aliases: z.array(z.string().min(1)),
  websiteHosts: z.array(HostSchema),
  categories: z.array(
    z.strictObject({ key: z.string(), nameKo: z.string(), rank: z.number().int().positive() }),
  ),
}).refine((brand) => brand.aliases.includes(brand.name), {
  error: 'aliases are the unfiltered term list and must include the brand name',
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

function isAnsweredCell(state: CellState): boolean {
  return state === 'mentioned' || state === 'not_mentioned';
}

interface RivalSideInput {
  weeks: { state: CellState; rivalNamed?: boolean }[];
  count: { k: number; n: number };
  rivalCount?: { k: number; n: number };
}

/** The rival side is all or nothing per surface, and its count agrees with its cells. */
function hasConsistentRivalSide(surface: RivalSideInput): boolean {
  const answered = surface.weeks.filter((cell) => isAnsweredCell(cell.state));
  if (surface.rivalCount === undefined) {
    return surface.weeks.every((cell) => cell.rivalNamed === undefined);
  }
  return (
    surface.rivalCount.n === surface.count.n &&
    answered.every((cell) => cell.rivalNamed !== undefined) &&
    surface.rivalCount.k === answered.filter((cell) => cell.rivalNamed === true).length
  );
}

const MentionGridRowSchema = z.strictObject({
  questionSlug: z.string().min(1),
  questionText: z.string().min(1),
  genrankUrl: z.url(),
  questionState: QuestionStateSchema,
  bySurface: z.array(
    z
      .strictObject({
        surfaceId: z.string().min(1),
        weeks: z.array(
          z
            .strictObject({
              week: WeekStartSchema,
              state: z.enum(CELL_STATES),
              rivalNamed: z.boolean().exactOptional(),
            })
            .refine((cell) => cell.rivalNamed === undefined || isAnsweredCell(cell.state), {
              error: 'rivalNamed is only set on answered cells (mentioned or not_mentioned)',
            }),
        ),
        count: CountSchema,
        rivalCount: CountSchema.exactOptional(),
      })
      .refine(hasConsistentRivalSide, {
        error:
          'rivalCount and rivalNamed go together: rivalCount.n equals count.n, every answered cell ' +
          'carries rivalNamed and rivalCount.k counts the true ones',
      }),
  ),
});

/** Only `mentioned` carries matches; `ambiguous` marks "언급 추정" and implies matches. */
function hasConsistentVerdict(check: PageCheck) {
  if (check.status === 'mentioned') return check.matchedChars > 0;
  return check.matchedChars === 0 && !check.ambiguous;
}

const PageCheckSchema = z
  .strictObject({
    status: z.enum(PAGE_CHECK_STATUSES),
    reason: z.enum(PAGE_CHECK_REASONS).exactOptional(),
    checkedAt: IsoTimeSchema.nullable(),
    matchedChars: NonNegativeInt,
    ambiguous: z.boolean(),
  })
  .refine(reasonPairing(DERIVED_NOT_CHECKED_REASONS), { error: DERIVED_REASON_MESSAGE })
  .refine(hasConsistentVerdict, {
    error: 'mentioned needs matchedChars > 0; other statuses have no matches and are not ambiguous',
  })
  .refine((check) => (check.reason === 'not_run') === (check.checkedAt === null), {
    error: 'checkedAt is null exactly when the page was never checked (not_run)',
  });

const CitedPageSchema = z
  .strictObject({
    url: CitedUrlSchema,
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
  })
  .refine((page) => page.evidenceCount === page.citedBy.length, {
    error: 'evidenceCount must equal citedBy.length (one citation per surface and week)',
  });

type CoverageClass = 'reachable' | 'notCheckedPolicy' | 'unreachable' | 'notRun';

function coverageClassOf(check: Pick<PageCheck, 'status' | 'reason'>): CoverageClass {
  if (check.status === 'unreachable') return 'unreachable';
  if (check.status === 'not_checked')
    return check.reason === 'policy' ? 'notCheckedPolicy' : 'notRun';
  return 'reachable';
}

function tallyCoverage(classes: readonly CoverageClass[]) {
  const count = (wanted: CoverageClass) => classes.filter((c) => c === wanted).length;
  const reachable = count('reachable');
  const notCheckedPolicy = count('notCheckedPolicy');
  const unreachable = count('unreachable');
  return {
    checked: reachable + notCheckedPolicy + unreachable,
    reachable,
    notCheckedPolicy,
    unreachable,
    notRun: count('notRun'),
  };
}

const coverageShape = {
  checked: NonNegativeInt,
  reachable: NonNegativeInt,
  notCheckedPolicy: NonNegativeInt,
  unreachable: NonNegativeInt,
};
const COVERAGE_SUM_MESSAGE =
  'coverage.checked must equal reachable + notCheckedPolicy + unreachable';
const hasCoverageSum = (c: {
  checked: number;
  reachable: number;
  notCheckedPolicy: number;
  unreachable: number;
}) => c.checked === c.reachable + c.notCheckedPolicy + c.unreachable;

const SourcePanelSchema = z
  .strictObject({
    week: WeekStartSchema,
    groups: z.array(
      z.strictObject({ label: ActionabilityClassSchema, pages: z.array(CitedPageSchema) }),
    ),
    citedPages: NonNegativeInt,
    unclassifiedPages: NonNegativeInt,
    uncitedSurfaces: z.array(z.string().min(1)),
    coverage: z.strictObject(coverageShape).refine(hasCoverageSum, { error: COVERAGE_SUM_MESSAGE }),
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
  })
  .refine(
    (panel) => {
      const pages = panel.groups.flatMap((group) => group.pages);
      return (
        panel.groups.every((group) => group.pages.every((page) => page.label === group.label)) &&
        new Set(pages.map((page) => page.url)).size === pages.length
      );
    },
    { error: 'each page sits once, in the group of its own label' },
  )
  .refine(
    (panel) => {
      const tally = tallyCoverage(
        panel.groups.flatMap((group) => group.pages.map((page) => coverageClassOf(page.check))),
      );
      const { coverage } = panel;
      return (
        coverage.checked === tally.checked &&
        coverage.reachable === tally.reachable &&
        coverage.notCheckedPolicy === tally.notCheckedPolicy &&
        coverage.unreachable === tally.unreachable
      );
    },
    { error: "coverage must count this panel's pages (not_run pages excluded)" },
  );

/** Exported for its contract test; `DerivedSiteSchema` is the entry point. */
export const QuoteSpanSchema = z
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
  // The text is the raw span with Markdown markup removed, so it may be shorter, never longer.
  .refine(
    (quote) =>
      quote.start < quote.end &&
      quote.text.length > 0 &&
      quote.text.length <= quote.end - quote.start,
    {
      error: 'start/end must cover the raw span the quote text was cleaned from',
    },
  );

const EvidenceRefSchema = z.strictObject({
  questionSlug: z.string().min(1),
  week: WeekStartSchema,
  surfaceId: z.string().min(1),
});

const MAX_ACTIONS_PER_WORKLIST = 5;

const ActionItemSchema = z
  .strictObject({
    id: z.string().min(1),
    templateId: z.string().min(1),
    label: ActionabilityClassSchema,
    pageUrl: CitedUrlSchema,
    titleKo: z.string().min(1),
    detailKo: z.string().min(1),
    whyKo: z.string().min(1).exactOptional(),
    howKo: z.string().min(1).exactOptional(),
    rivals: z.array(BrandRefSchema),
    evidence: z.array(EvidenceRefSchema).min(1),
    evidenceCount: z.number().int().positive(),
  })
  .refine((action) => action.evidenceCount === action.evidence.length, {
    error: 'evidenceCount must equal evidence.length (one ref per citation)',
  });

const NOT_ACTIONABLE: readonly ActionabilityClass[] = ['out_of_reach', 'unclassified'];

/**
 * The shown pages are a cut of all cited pages, so their counts bound the panel totals, and the
 * actionable share is computed over all cited pages minus the unclassified ones.
 */
function shareMatchesPanel(gap: {
  sources: SourcePanel;
  actionableShare: { k: number; n: number };
}) {
  const pages = gap.sources.groups.flatMap((group) => group.pages);
  const shownUnclassified = pages.filter((page) => page.label === 'unclassified').length;
  const shownOutOfReach = pages.filter((page) => page.label === 'out_of_reach').length;
  const shownActionable = pages.filter((page) => !NOT_ACTIONABLE.includes(page.label)).length;
  const { citedPages, unclassifiedPages } = gap.sources;
  const { k, n } = gap.actionableShare;
  return (
    pages.length <= citedPages &&
    shownUnclassified <= unclassifiedPages &&
    n === citedPages - unclassifiedPages &&
    k >= shownActionable &&
    n - k >= shownOutOfReach
  );
}

const GapItemSchema = z
  .strictObject({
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
    textMentionsNotCounted: NonNegativeInt.exactOptional(),
  })
  .refine(shareMatchesPanel, {
    error:
      'actionableShare.n must equal citedPages - unclassifiedPages, and the shown pages must fit within the panel counts',
  });

const GAP_VERDICTS_LISTED: readonly GapVerdict[] = ['clear', 'possible'];

/** An action's label is its page's label in every panel that shows the page, and is actionable. */
function actionLabelMatchesPage(worklist: Pick<Worklist, 'gaps' | 'actions'>) {
  const pages = worklist.gaps.flatMap((gap) => gap.sources.groups.flatMap((group) => group.pages));
  return worklist.actions.every(
    (action) =>
      !NOT_ACTIONABLE.includes(action.label) &&
      pages.every((page) => page.url !== action.pageUrl || page.label === action.label),
  );
}

/** Every action evidence ref must be a citation of that page in the named question's gap. */
function actionEvidenceIsCited(worklist: Pick<Worklist, 'gaps' | 'actions'>) {
  const citations = new Set<string>();
  for (const gap of worklist.gaps) {
    for (const page of gap.sources.groups.flatMap((group) => group.pages)) {
      for (const cite of page.citedBy) {
        citations.add(JSON.stringify([gap.question.slug, page.url, cite.week, cite.surfaceId]));
      }
    }
  }
  return worklist.actions.every((action) =>
    action.evidence.every((ref) =>
      citations.has(JSON.stringify([ref.questionSlug, action.pageUrl, ref.week, ref.surfaceId])),
    ),
  );
}

const AnswerCardSchema = z.strictObject({
  questionSlug: z.string().min(1),
  surfaceId: z.string().min(1),
  week: WeekStartSchema,
  listed: z
    .array(z.strictObject({ name: z.string().min(1), rank: z.number().int().nullable() }))
    .min(1)
    .max(ANSWER_CARD_MAX_LISTED),
  listedMore: NonNegativeInt,
});

/** The card's answer is a gap answer of the latest week: `not_mentioned` with a rival named. */
function answerCardIsGapCell(worklist: Pick<Worklist, 'answerCard' | 'grid' | 'window'>) {
  const card = worklist.answerCard;
  if (card === undefined) return true;
  const cell = worklist.grid
    .find((row) => row.questionSlug === card.questionSlug)
    ?.bySurface.find((surface) => surface.surfaceId === card.surfaceId)
    ?.weeks.find((week) => week.week === card.week);
  return (
    card.week === worklist.window.toWeek &&
    cell?.state === 'not_mentioned' &&
    cell.rivalNamed === true
  );
}

const WorklistSchema = z
  .strictObject({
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
    outOfScope: z
      .array(
        z.strictObject({ slug: z.string().min(1), text: z.string().min(1), genrankUrl: z.url() }),
      )
      .exactOptional(),
    actions: z.array(ActionItemSchema).max(MAX_ACTIONS_PER_WORKLIST),
    answerCard: AnswerCardSchema.exactOptional(),
  })
  .refine((w) => w.gaps.every((gap) => GAP_VERDICTS_LISTED.includes(gap.verdict)), {
    error: 'gaps holds only clear and possible items',
  })
  .refine((w) => w.outOfScope === undefined || w.outOfScope.length === w.outOfScopeQuestions, {
    error: 'outOfScope.length must equal outOfScopeQuestions',
  })
  .refine((w) => w.questionsWithoutGap === w.grid.length - w.gaps.length, {
    error: 'questionsWithoutGap must equal grid rows minus gaps',
  })
  .refine(
    (w) => {
      const slugs = new Set(w.grid.map((row) => row.questionSlug));
      return w.gaps.every((gap) => slugs.has(gap.question.slug));
    },
    { error: 'every gap question must have a grid row' },
  )
  .refine(actionEvidenceIsCited, {
    error: "every action evidence ref must appear in its page's citedBy for that question",
  })
  .refine(actionLabelMatchesPage, {
    error: "an action's label must be its page's label and actionable",
  })
  .refine(answerCardIsGapCell, {
    error: "answerCard must point at the latest week's grid cell, not_mentioned with a rival named",
  });

function worklistKey(entityId: string, categoryKey: string) {
  return JSON.stringify([entityId, categoryKey]);
}

/** The coverage class of each distinct URL in the panels; a URL counts as not run only if no panel has it checked. */
function siteCoverageClasses(
  site: Pick<DerivedSite, 'worklists'>,
): { checked: CoverageClass[]; resolved: CoverageClass }[] {
  const byUrl = new Map<string, Set<CoverageClass>>();
  for (const worklist of site.worklists) {
    for (const gap of worklist.gaps) {
      for (const page of gap.sources.groups.flatMap((group) => group.pages)) {
        const classes = byUrl.get(page.url) ?? new Set<CoverageClass>();
        classes.add(coverageClassOf(page.check));
        byUrl.set(page.url, classes);
      }
    }
  }
  return [...byUrl.values()].map((classes) => {
    const checked = [...classes].filter((c) => c !== 'notRun');
    return { checked, resolved: checked[0] ?? 'notRun' };
  });
}

function siteCoverageMatches(site: Pick<DerivedSite, 'worklists' | 'pageCheck'>) {
  const classes = siteCoverageClasses(site);
  if (classes.some((url) => url.checked.length > 1)) return false;
  const tally = tallyCoverage(classes.map((url) => url.resolved));
  const { coverage } = site.pageCheck;
  return (Object.keys(tally) as (keyof typeof tally)[]).every(
    (key) => coverage[key] === tally[key],
  );
}

const SitePageCheckSchema = z
  .strictObject({
    mode: z.enum(PAGE_CHECK_MODES),
    coverage: z
      .strictObject({ ...coverageShape, notRun: NonNegativeInt })
      .refine(hasCoverageSum, { error: COVERAGE_SUM_MESSAGE }),
  })
  .refine((pageCheck) => (pageCheck.mode === 'off') === (pageCheck.coverage.checked === 0), {
    error: 'mode off exactly when coverage.checked is 0',
  })
  .refine((pageCheck) => pageCheck.mode !== 'headline' || pageCheck.coverage.reachable > 0, {
    error: 'mode headline needs reachable pages',
  });

export const DerivedSiteSchema = z
  .strictObject({
    manifest: ManifestSchema,
    pageCheck: SitePageCheckSchema,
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
  })
  .refine(
    (site) => {
      const routable = new Set(site.worklists.map((w) => worklistKey(w.brand.id, w.category.key)));
      return site.brands.every((brand) =>
        brand.categories.every((category) => routable.has(worklistKey(brand.id, category.key))),
      );
    },
    { error: 'every (brand, listed category) pair needs a worklist' },
  )
  .refine(
    (site) =>
      site.worklists.some(
        (w) =>
          w.brand.id === site.featured.entityId && w.category.key === site.featured.categoryKey,
      ),
    { error: 'the featured case must have a worklist' },
  )
  .refine(siteCoverageMatches, {
    error:
      'pageCheck.coverage must count each distinct panel URL once, and a URL must have one fetch outcome across panels',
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
  AssertTrue<Exact<z.infer<typeof BrandHostMapSchema>, BrandHostMap>>,
];
