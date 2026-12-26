/**
 * The analysis entry point: turns the raw store, page checks and curated config into the one
 * JSON file the site reads (`DerivedSite`). Pure apart from reading through the injected stores.
 */
import type { QuestionResult } from '@contracts/api-schemas.ts';
import type {
  BrandHostMap,
  BrandIndexEntry,
  BrandRef,
  Count,
  CuratedConfig,
  DeriveInputs,
  DerivedSite,
  EntityId,
  GapItem,
  Manifest,
  MentionGridCell,
  MentionGridRow,
  PageAuditStore,
  QuoteSpan,
  RawStore,
  Surface,
  SurfaceId,
  WeekStart,
  Worklist,
} from '@contracts/types.ts';
import { buildActions } from './actions.ts';
import { buildGenrankCited } from './genrank-cited-series.ts';
import { pickAnswerCard } from './answer-card.ts';
import { jwtLikePaths } from './cited-url.ts';
import { WINDOW_WEEKS } from './constants.ts';
import { continuityNotes } from './continuity.ts';
import { pickFeatured, type FeaturedSkipLog } from './featured.ts';
import { genrankUrl } from './genrank-url.ts';
import {
  assessGap,
  rivalNamed,
  rivalSurfaceCount,
  type GapAnswer,
  type GapAssessment,
} from './gap.ts';
import { aliasTerms, brandTerms, type BrandTerms } from './mention.ts';
import {
  cellState,
  pooledCount,
  questionState,
  resolveEntity,
  surfaceCount,
  type QuestionWeeks,
} from './missing.ts';
import { sitePageCheck } from './page-checks.ts';
import { attributeTags, findQuote } from './quotes.ts';
import { readRawView, type CategoryView, type RawView } from './raw-view.ts';
import { partitionScope } from './scope.ts';
import { buildSiteAudit } from './site-audit.ts';
import { buildSourcePanel, resolvePageMeta, type PageMetaMap } from './source-panel.ts';
import { changeTest, rankNoiseBand, wilson } from './stats.ts';
import { textMentionsNotCounted, textNamesBrand } from './text-mentions.ts';

type QuestionResponse = QuestionResult['responses'][number];

export interface DeriveOptions {
  /** ISO time written to `manifest.generatedAt`; defaults to the raw manifest's value. */
  generatedAt?: string;
  /** Called for each featured shortlist entry the gate passes over, with the reason. */
  onFeaturedSkip?: FeaturedSkipLog;
  /** Called once per cited URL `new URL` cannot parse, with JWT-like strings masked. */
  onUnparsableUrl?: (maskedUrl: string) => void;
  /**
   * Page audits of the latest edition and the one before it. The site gets its source audit only
   * when the latest edition has at least one audit record.
   */
  pageAudits?: { current: PageAuditStore; previous: PageAuditStore | null };
  /** Called for a stored copied pair that matches no sentence of its answer. */
  onUnplacedPair?: (message: string) => void;
}

/** Thrown when the derived site holds a JWT-like string; the message names paths, never values. */
export class TokenInSiteError extends Error {
  constructor(readonly paths: readonly string[]) {
    super(`derived site holds a JWT-like string at ${paths.join(', ')}`);
    this.name = 'TokenInSiteError';
  }
}

/** "2026년 12월 13일 에디션" from a YYYY-MM-DD week start. */
export function editionLabel(week: WeekStart): string {
  const [year, month, day] = week.split('-').map(Number);
  return `${String(year)}년 ${String(month)}월 ${String(day)}일 에디션`;
}

interface CoveredBrand {
  ref: BrandRef;
  rank: number;
  terms: BrandTerms;
  aliases: string[];
}

interface CategoryContext {
  config: CuratedConfig['categories'][number];
  view: CategoryView;
  covered: CoveredBrand[];
  /** Terms of every brand any answer in the category names, keyed by keeper id. */
  termsById: Map<EntityId, BrandTerms>;
  ranks: Map<EntityId, number>;
}

interface SiteContext {
  view: RawView;
  inputs: DeriveInputs;
  windowWeeks: WeekStart[];
  surfaceIds: SurfaceId[];
  surfaceNames: Map<SurfaceId, string>;
  brandRef: (id: EntityId) => BrandRef;
  keeperOf: (id: EntityId) => EntityId;
  pageMeta: PageMetaMap;
}

function entityAliases(raw: RawStore, id: EntityId): readonly string[] {
  const stored = raw.entity(id);
  return stored?.kind === 'detail' ? (stored.data.entity.aliases ?? []) : [];
}

function entityWebsite(raw: RawStore, id: EntityId): string | null {
  const stored = raw.entity(id);
  return stored?.kind === 'detail' ? (stored.data.entity.website ?? null) : null;
}

function isGone(raw: RawStore, id: EntityId): boolean {
  return raw.entity(id)?.kind === 'gone';
}

function makeBrandRef(view: RawView) {
  return (id: EntityId): BrandRef => {
    const known = view.entityNames.get(id);
    const slug = known?.slug ?? id;
    return { id, slug, name: known?.name ?? id, genrankUrl: genrankUrl('e', slug) };
  };
}

function coveredBrands(
  site: SiteContext,
  config: CuratedConfig['categories'][number],
  view: CategoryView,
): CoveredBrand[] {
  const { raw } = site.inputs;
  const covered: CoveredBrand[] = [];
  const rows = [...view.rankings.rankings].sort((a, b) => a.rank - b.rank);
  for (const row of rows) {
    if (covered.length >= config.coveredTopN) break;
    const id = site.keeperOf(row.id);
    if (covered.some((brand) => brand.ref.id === id) || isGone(raw, id)) continue;
    const ref = { id, slug: row.slug, name: row.name, genrankUrl: genrankUrl('e', row.slug) };
    const apiAliases = entityAliases(raw, id);
    covered.push({
      ref,
      rank: row.rank,
      terms: brandTerms({ id, name: row.name, aliases: apiAliases }),
      aliases: aliasTerms({ name: row.name, aliases: apiAliases }),
    });
  }
  return covered;
}

function answerEntityIds(view: CategoryView): Set<EntityId> {
  const ids = new Set<EntityId>();
  for (const question of view.answers) {
    for (const week of question.weeks.values()) {
      for (const answer of week?.values() ?? []) {
        if (answer.state === 'answered') for (const id of answer.entityIds) ids.add(id);
      }
    }
  }
  return ids;
}

function categoryContext(site: SiteContext, config: CuratedConfig['categories'][number]) {
  const view = site.view.categories.get(config.key);
  if (view === undefined) throw new Error(`category ${config.key} was not read`);
  const covered = coveredBrands(site, config, view);
  const termsById = new Map(covered.map((brand) => [brand.ref.id, brand.terms]));
  for (const id of [...answerEntityIds(view)].sort()) {
    if (termsById.has(id)) continue;
    const ref = site.brandRef(id);
    termsById.set(
      id,
      brandTerms({ id, name: ref.name, aliases: entityAliases(site.inputs.raw, id) }),
    );
  }
  const ranks = new Map<EntityId, number>();
  for (const row of view.rankings.rankings) {
    const id = site.keeperOf(row.id);
    if (!ranks.has(id)) ranks.set(id, row.rank);
  }
  return { config, view, covered, termsById, ranks } satisfies CategoryContext;
}

function questionMeta(category: CategoryContext, slug: string) {
  const listed = category.view.questions.find((question) => question.slug === slug);
  const text = listed?.text ?? category.view.resultTexts.get(slug) ?? slug;
  return { listed, text };
}

function gridCell(
  question: QuestionWeeks,
  week: WeekStart,
  surfaceId: SurfaceId,
  ids: { brandId: EntityId; benchmark: readonly EntityId[] },
): MentionGridCell {
  const answers = question.weeks.get(week);
  const state = cellState(answers, surfaceId, ids.brandId);
  const named = ids.benchmark.length > 0 ? rivalNamed(answers, surfaceId, ids.benchmark) : null;
  return named === null ? { week, state } : { week, state, rivalNamed: named };
}

function gridRow(
  site: SiteContext,
  category: CategoryContext,
  question: QuestionWeeks,
  brandId: EntityId,
  benchmark: readonly EntityId[],
): MentionGridRow {
  const { listed, text } = questionMeta(category, question.slug);
  const firstMeasuredWeek =
    listed?.first_measured_week ?? category.view.firstStoredWeeks.get(question.slug) ?? null;
  return {
    questionSlug: question.slug,
    questionText: text,
    genrankUrl: genrankUrl('q', question.slug),
    questionState: questionState(
      { status: listed?.status, firstMeasuredWeek },
      site.windowWeeks[0] ?? site.view.latestWeek,
    ),
    bySurface: site.surfaceIds.map((surfaceId) => ({
      surfaceId,
      weeks: site.windowWeeks.map((week) =>
        gridCell(question, week, surfaceId, { brandId, benchmark }),
      ),
      count: surfaceCount(question, surfaceId, brandId, site.windowWeeks),
      ...(benchmark.length > 0 && {
        rivalCount: rivalSurfaceCount(question, surfaceId, benchmark, site.windowWeeks),
      }),
    })),
  };
}

function quotesFor(
  gapAnswers: readonly GapAnswer[],
  category: CategoryContext,
  slug: string,
  site: SiteContext,
): QuoteSpan[] {
  const brands = [...category.termsById.values()];
  const quotes: QuoteSpan[] = [];
  for (const answer of gapAnswers) {
    const source = answer.response.response_text ?? '';
    for (const rivalId of answer.rivalIds) {
      const span = findQuote(source, rivalId, brands);
      if (span === null) continue;
      quotes.push({
        surfaceId: answer.surfaceId,
        week: answer.week,
        rival: site.brandRef(rivalId),
        text: span.text,
        start: span.start,
        end: span.end,
        attributeTags: attributeTags(span.text, brands),
        genrankUrl: genrankUrl('q', slug),
      });
      break;
    }
  }
  return quotes;
}

function gapItem(
  site: SiteContext,
  category: CategoryContext,
  question: QuestionWeeks,
  brand: CoveredBrand,
  state: GapItem['question']['state'],
  assessment: GapAssessment,
): GapItem {
  const { listed, text } = questionMeta(category, question.slug);
  const brands = [...category.termsById.values()];
  // GenRank counts stay as measured; only the evidence shown is limited to answers that do not
  // name the brand in their text.
  const evidenceAnswers = assessment.gapAnswers.filter(
    (answer) => !textNamesBrand(answer.response.response_text ?? '', brand.ref.id, brands),
  );
  const { panel, actionableShare } = buildSourcePanel(evidenceAnswers, {
    pageMeta: site.pageMeta,
    classify: {
      brandId: brand.ref.id,
      categoryBrandIds: category.covered.map((covered) => covered.ref.id),
      brandHosts: site.inputs.brandHosts,
    },
    pageChecks: site.inputs.pageChecks,
    surfaceIds: site.surfaceIds,
    topPages: site.inputs.curated.pageCheck.topPagesPerGapQuestion,
    week: site.view.latestWeek,
    window: windowOf(site),
    graph: category.view.graph,
    benchmarkIds: assessment.benchmark.brandIds,
    keeperOf: site.keeperOf,
    brandRef: site.brandRef,
  });
  return {
    question: {
      slug: question.slug,
      text,
      state,
      genrankQuestionScore: listed?.rank?.score ?? null,
      genrankUrl: genrankUrl('q', question.slug),
    },
    brandRate: assessment.brandRate,
    benchmark: {
      brands: assessment.benchmark.brandIds.map(site.brandRef),
      rate: assessment.benchmark.rate,
    },
    rivalSurfaces: assessment.rivalSurfaces,
    brandSurfaces: assessment.brandSurfaces,
    verdict: assessment.verdict,
    quotes: quotesFor(evidenceAnswers, category, question.slug, site),
    sources: panel,
    actionableShare,
    textMentionsNotCounted: textMentionsNotCounted(question, {
      brandId: brand.ref.id,
      surfaceIds: site.surfaceIds,
      windowWeeks: site.windowWeeks,
      brands,
    }),
  };
}

function shareOf(count: Count): number {
  return count.n === 0 ? -1 : count.k / count.n;
}

/** Gap order: verdict, then GenRank question score, then actionable share. */
function compareGaps(a: GapItem, b: GapItem): number {
  const verdictRank = (gap: GapItem) => (gap.verdict === 'clear' ? 0 : 1);
  const score = (gap: GapItem) => gap.question.genrankQuestionScore ?? Number.NEGATIVE_INFINITY;
  return (
    verdictRank(a) - verdictRank(b) ||
    score(b) - score(a) ||
    shareOf(b.actionableShare) - shareOf(a.actionableShare) ||
    (a.question.slug < b.question.slug ? -1 : a.question.slug > b.question.slug ? 1 : 0)
  );
}

/**
 * Grid rows in reading order: rows with a gap in exactly the gap list's order, so the grid and the
 * gap list read alike, then rows without a gap in GenRank's question order.
 */
function orderGrid(rows: readonly MentionGridRow[], gaps: readonly GapItem[]): MentionGridRow[] {
  const gapPosition = new Map(gaps.map((gap, index) => [gap.question.slug, index]));
  const position = (row: MentionGridRow, index: number) =>
    gapPosition.get(row.questionSlug) ?? gaps.length + index;
  return rows
    .map((row, index) => ({ row, rank: position(row, index) }))
    .sort((a, b) => a.rank - b.rank)
    .map((entry) => entry.row);
}

function windowOf(site: SiteContext) {
  return {
    fromWeek: site.windowWeeks[0] ?? site.view.latestWeek,
    toWeek: site.windowWeeks.at(-1) ?? site.view.latestWeek,
  };
}

function rankSeries(site: SiteContext, category: CategoryContext, brandId: EntityId) {
  const history = category.view.history;
  if (history === null) return [];
  const weeks = history.weeks
    .map((week) => week.week_start)
    .filter((week) => week <= site.view.latestWeek)
    .sort();
  return [...new Set(weeks)].map((week) => {
    const ranks = history.points
      .filter(
        (point) =>
          point.week_start === week &&
          site.keeperOf(point.entity_id) === brandId &&
          typeof point.rank === 'number',
      )
      .map((point) => point.rank ?? 0);
    return { week, rank: ranks.length === 0 ? null : Math.min(...ranks) };
  });
}

/**
 * Continuity notes over the weeks the store holds; a week the manifest does not list has no
 * methodology version and no data, so it cannot cross a boundary.
 */
function notesFor(site: SiteContext, weeks: readonly WeekStart[]) {
  const { methodologyVersions, surfaceMap } = site.view;
  const stored = weeks.filter((week) => methodologyVersions[week] !== undefined);
  return continuityNotes(stored, methodologyVersions, surfaceMap);
}

/**
 * The change test over the eight consecutive kept weeks. A week the manifest does not list leaves
 * no question answered in all eight, so the verdict is `insufficient_data`.
 */
function changeResult(site: SiteContext, inScope: readonly QuestionWeeks[], brandId: EntityId) {
  const { keptWeeks } = site.view;
  const result = changeTest(
    keptWeeks,
    inScope.map((question) => ({
      slug: question.slug,
      counts: new Map(
        keptWeeks.map((week) => [week, pooledCount(question, site.surfaceIds, brandId, [week])]),
      ),
    })),
  );
  const testWeeks = [...result.previous, ...result.current].map((rate) => rate.week);
  return {
    verdict: result.verdict,
    previous: result.previous,
    current: result.current,
    pValue: result.pValue,
    notes: notesFor(site, testWeeks),
  };
}

function buildWorklist(
  site: SiteContext,
  category: CategoryContext,
  brand: CoveredBrand,
): Worklist {
  const brandId = brand.ref.id;
  const { inScope, outOfScope } = partitionScope(
    category.view.answers,
    brandId,
    site.view.keptWeeks,
  );
  // One assessment per question feeds both the grid's rival side and the gap item, so the grid
  // and the gap list always agree on the benchmark.
  const assessments = inScope.map((question) =>
    assessGap(question, {
      brandId,
      surfaceIds: site.surfaceIds,
      windowWeeks: site.windowWeeks,
      ranks: category.ranks,
    }),
  );
  const grid = inScope.map((question, index) =>
    gridRow(site, category, question, brandId, assessments[index]?.benchmark.brandIds ?? []),
  );
  const gaps = inScope
    .map((question, index) => {
      const assessment = assessments[index];
      if (assessment === undefined) throw new Error(`no assessment for ${question.slug}`);
      return gapItem(
        site,
        category,
        question,
        brand,
        grid[index]?.questionState ?? 'active',
        assessment,
      );
    })
    .filter((gap) => gap.verdict !== 'none')
    .sort(compareGaps);
  const categoryCount = inScope.reduce<Count>(
    (total, question) => {
      const count = pooledCount(question, site.surfaceIds, brandId, site.windowWeeks);
      return { k: total.k + count.k, n: total.n + count.n };
    },
    { k: 0, n: 0 },
  );
  const series = rankSeries(site, category, brandId);
  const { rankings } = category.view;
  const answerCard = pickAnswerCard({
    brandId,
    week: site.view.latestWeek,
    gaps,
    grid,
    surfaces: site.view.surfaces,
    questions: new Map(inScope.map((question) => [question.slug, question])),
    brandTerms: brand.terms,
    keeperOf: site.keeperOf,
    brandName: (id) => site.brandRef(id).name,
    brandAliases: (id) => entityAliases(site.inputs.raw, id),
  });
  return {
    brand: brand.ref,
    category: {
      key: category.config.key,
      nameKo: category.config.nameKo,
      rank: brand.rank,
      totalRanked: Math.max(rankings.total ?? 0, rankings.rankings.length),
      genrankUrl: genrankUrl('c', category.config.key),
    },
    window: windowOf(site),
    notes: notesFor(site, site.windowWeeks),
    categoryRate: wilson(categoryCount),
    grid: orderGrid(grid, gaps),
    rankSeries: series,
    rankNoiseBand: rankNoiseBand(series.map((point) => point.rank)),
    change: changeResult(site, inScope, brandId),
    gaps,
    questionsWithoutGap: grid.length - gaps.length,
    outOfScopeQuestions: outOfScope.length,
    outOfScope: outOfScope.map((question) => ({
      slug: question.slug,
      text: questionMeta(category, question.slug).text,
      genrankUrl: genrankUrl('q', question.slug),
    })),
    actions: buildActions(gaps, {
      brandName: brand.ref.name,
      surfaceIds: site.surfaceIds,
      surfaceName: (id) => site.surfaceNames.get(id) ?? id,
    }),
    ...(answerCard !== undefined && { answerCard }),
  };
}

function brandIndex(
  categories: readonly CategoryContext[],
  brandHosts: BrandHostMap,
): BrandIndexEntry[] {
  const entries = new Map<EntityId, BrandIndexEntry>();
  for (const category of categories) {
    for (const brand of category.covered) {
      const entry = entries.get(brand.ref.id) ?? {
        ...brand.ref,
        aliases: brand.aliases,
        websiteHosts: [...(brandHosts.brands[brand.ref.id]?.hosts ?? [])],
        categories: [],
      };
      entry.categories.push({
        key: category.config.key,
        nameKo: category.config.nameKo,
        rank: brand.rank,
      });
      entries.set(brand.ref.id, entry);
    }
  }
  return [...entries.values()];
}

function siteManifest(raw: RawStore, options: DeriveOptions): Manifest {
  const manifest = raw.manifest();
  return {
    ...manifest,
    weeks: [...manifest.weeks],
    methodologyVersions: { ...manifest.methodologyVersions },
    categories: [...manifest.categories],
    provenance: {
      ...manifest.provenance,
      routes: manifest.provenance.routes.map((route) => ({ ...route })),
    },
    editionLabel: editionLabel(manifest.latestWeek),
    generatedAt: options.generatedAt ?? manifest.generatedAt,
  };
}

/** Every answered response of the curated categories, in a stable order: category, question, week, surface. */
function* curatedResponses(
  view: RawView,
  categoryKeys: readonly string[],
  surfaceIds: readonly SurfaceId[],
): Generator<QuestionResponse> {
  for (const key of categoryKeys) {
    for (const question of view.categories.get(key)?.answers ?? []) {
      for (const week of [...question.weeks.keys()].sort()) {
        const answers = question.weeks.get(week);
        for (const surfaceId of surfaceIds) {
          const answer = answers?.get(surfaceId);
          if (answer?.state === 'answered') yield answer.response;
        }
      }
    }
  }
}

function currentSurfaces(view: RawView): Surface[] {
  return view.surfaces.map((surface) => ({ ...surface }));
}

/** Everything of the derived site except the featured case, which needs the gate. */
export type UngatedSite = Omit<DerivedSite, 'featured'>;

/**
 * Builds the derived site without running the featured-case gate.
 *
 * @throws UnknownMethodologyError for a kept week whose methodology_version is not in the
 *   continuity table.
 * @throws MissingRawDataError when a curated category or a required record is not in the store.
 */
export function assembleSite(inputs: DeriveInputs, options: DeriveOptions = {}): UngatedSite {
  const categoryKeys = inputs.curated.categories.map((category) => category.key);
  const view = readRawView(inputs.raw, categoryKeys);
  const surfaceIds = view.surfaces.map((surface) => surface.id);
  const site: SiteContext = {
    view,
    inputs,
    windowWeeks: view.keptWeeks.slice(-WINDOW_WEEKS),
    surfaceIds,
    surfaceNames: new Map(view.surfaces.map((surface) => [surface.id, surface.name])),
    brandRef: makeBrandRef(view),
    keeperOf: (id) => resolveEntity(view.idAlias, id),
    pageMeta: resolvePageMeta(curatedResponses(view, categoryKeys, surfaceIds)),
  };
  for (const url of view.unparsableUrls) options.onUnparsableUrl?.(url);
  const categories = inputs.curated.categories.map((config) => categoryContext(site, config));
  const worklists = categories.flatMap((category) =>
    category.covered.map((brand) => buildWorklist(site, category, brand)),
  );
  const panelPages = worklists.flatMap((worklist) =>
    worklist.gaps.flatMap((gap) => gap.sources.groups.flatMap((group) => group.pages)),
  );
  const genrankCited = buildGenrankCited(view, inputs.curated.categories);
  const assembled: UngatedSite = {
    manifest: siteManifest(inputs.raw, options),
    pageCheck: sitePageCheck(panelPages, inputs.curated.pageCheck.reachThreshold),
    surfaces: currentSurfaces(view),
    brands: brandIndex(categories, inputs.brandHosts),
    worklists,
    ...(genrankCited === null ? {} : { genrankCited }),
  };
  const audits = options.pageAudits;
  if (audits === undefined || audits.current.all().length === 0) return assembled;
  const audit = buildSiteAudit(
    {
      view,
      categories: inputs.curated.categories,
      current: audits.current,
      previous: audits.previous,
      keeperOf: site.keeperOf,
      aliasesOf: (id) => entityAliases(inputs.raw, id),
      websiteOf: (id) => entityWebsite(inputs.raw, id),
    },
    options.onUnplacedPair === undefined ? {} : { onUnplacedPair: options.onUnplacedPair },
  );
  return { ...assembled, audit };
}

/**
 * Builds the derived site (the `DeriveSite` contract), then runs the featured-case gate.
 *
 * @throws UnknownMethodologyError, MissingRawDataError as `assembleSite`.
 * @throws FeaturedGateError when no shortlist entry passes the featured-case gate.
 * @throws TokenInSiteError when any string of the result holds a JWT-like token.
 */
export function deriveSite(inputs: DeriveInputs, options: DeriveOptions = {}): DerivedSite {
  const site = assembleSite(inputs, options);
  const featured = pickFeatured(
    inputs.curated.featuredShortlist,
    site.worklists,
    options.onFeaturedSkip,
  );
  const derived: DerivedSite = {
    manifest: site.manifest,
    pageCheck: site.pageCheck,
    surfaces: site.surfaces,
    brands: site.brands,
    featured,
    worklists: site.worklists,
    ...(site.audit === undefined ? {} : { audit: site.audit }),
    ...(site.genrankCited === undefined ? {} : { genrankCited: site.genrankCited }),
  };
  const leaks = jwtLikePaths(derived);
  if (leaks.length > 0) throw new TokenInSiteError(leaks);
  return derived;
}
