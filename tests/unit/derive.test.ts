import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DerivedSiteSchema,
  loadPageChecks,
  loadRaw,
  type DeriveInputs,
  type GapItem,
  type PageCheckRecord,
  type PageCheckStore,
  type Worklist,
} from '@contracts/index';
import { UnknownMethodologyError } from '../../src/analysis/continuity.ts';
import { assembleSite, deriveSite, editionLabel } from '../../src/analysis/derive.ts';
import { FeaturedGateError } from '../../src/analysis/featured.ts';
import { MissingRawDataError } from '../../src/analysis/raw-view.ts';
import {
  BRAND,
  CATEGORY,
  LEAD,
  OTHER,
  RIVAL,
  SAMPLE_BRAND_HOSTS,
  SURFACES,
  UNCOVERED,
  URLS,
  WEEKS,
  checkRecord,
  sampleCurated,
  sampleSpec,
  writeStore,
  type StoreSpec,
} from './derive-store.ts';

const NOW = '2026-12-18T06:00:00Z';
const dirs: string[] = [];

function storeDir(spec: StoreSpec = sampleSpec()): string {
  const dir = mkdtempSync(join(tmpdir(), 'bn-derive-'));
  dirs.push(dir);
  writeStore(dir, spec);
  return dir;
}

function memoryChecks(records: readonly PageCheckRecord[]): PageCheckStore {
  const byUrl = new Map(records.map((record) => [record.url, record]));
  return { get: (url) => byUrl.get(url) ?? null, all: () => [...byUrl.values()] };
}

function inputsFor(dir: string, overrides: Partial<DeriveInputs> = {}): DeriveInputs {
  return {
    raw: loadRaw(dir),
    pageChecks: loadPageChecks(join(dir, 'pagecheck')),
    curated: sampleCurated(),
    brandHosts: SAMPLE_BRAND_HOSTS,
    ...overrides,
  };
}

function worklistOf(worklists: readonly Worklist[], id: string): Worklist {
  const worklist = worklists.find((w) => w.brand.id === id && w.category.key === CATEGORY);
  if (worklist === undefined) throw new Error(`no worklist for ${id}`);
  return worklist;
}

function gapOf(worklist: Worklist, slug: string): GapItem {
  const gap = worklist.gaps.find((g) => g.question.slug === slug);
  if (gap === undefined) throw new Error(`no gap for ${slug}`);
  return gap;
}

function shownUrls(gap: GapItem): string[] {
  return gap.sources.groups.flatMap((group) => group.pages.map((page) => page.url));
}

let sampleDir: string;

beforeAll(() => {
  sampleDir = storeDir();
});

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('deriveSite on the sample store', () => {
  it('produces a site that passes the DerivedSite schema', () => {
    const site = deriveSite(inputsFor(sampleDir), { generatedAt: NOW });
    expect(DerivedSiteSchema.safeParse(site).success).toBe(true);
    expect(site.featured).toEqual({ entityId: BRAND.id, categoryKey: CATEGORY, gate: 'clear' });
  });

  it('is deterministic: the same inputs give byte-identical JSON', () => {
    const first = JSON.stringify(deriveSite(inputsFor(sampleDir), { generatedAt: NOW }));
    const second = JSON.stringify(deriveSite(inputsFor(storeDir()), { generatedAt: NOW }));
    expect(second).toBe(first);
  });

  it('copies the raw manifest, replacing generatedAt and the edition label', () => {
    const site = deriveSite(inputsFor(sampleDir), { generatedAt: NOW });
    expect(site.manifest.generatedAt).toBe(NOW);
    expect(site.manifest.editionLabel).toBe('2026년 12월 13일 에디션');
    expect(site.manifest.weeks).toEqual(WEEKS.map((w) => w.week));
    expect(editionLabel('2027-01-03')).toBe('2027년 1월 3일 에디션');
  });

  it('keeps the raw generatedAt when no clock value is passed', () => {
    expect(deriveSite(inputsFor(sampleDir)).manifest.generatedAt).toBe('2026-12-14T00:00:00Z');
  });

  it('lists the six current surfaces with fractional weights', () => {
    const { surfaces } = deriveSite(inputsFor(sampleDir));
    expect(surfaces).toEqual(SURFACES);
  });

  it('indexes covered brands with aliases and own-site hosts', () => {
    const { brands, worklists } = deriveSite(inputsFor(sampleDir));
    expect(brands.map((brand) => brand.id)).toEqual([LEAD.id, RIVAL.id, BRAND.id, OTHER.id]);
    const brand = brands.find((entry) => entry.id === BRAND.id);
    expect(brand?.aliases).toEqual(['구름다방', 'Gureum Dabang', '구름다방(주)']);
    expect(brand?.websiteHosts).toEqual(['gureum.example']);
    expect(brand?.categories).toEqual([{ key: CATEGORY, nameKo: '테스트 카페', rank: 9 }]);
    expect(brand?.genrankUrl).toBe('https://www.genrank.com/ko-kr/e/gureum');
    expect(brands.find((entry) => entry.id === RIVAL.id)?.websiteHosts).toEqual([]);
    expect(worklists).toHaveLength(4);
  });

  it('limits covered brands to coveredTopN by rank', () => {
    const curated = sampleCurated({
      categories: [{ key: CATEGORY, nameKo: '테스트 카페', coveredTopN: 2 }],
      featuredShortlist: [],
    });
    const site = assembleSite(inputsFor(sampleDir, { curated }));
    expect(site.brands.map((brand) => brand.id)).toEqual([LEAD.id, RIVAL.id]);
  });
});

describe('worklist', () => {
  const worklist = () => worklistOf(deriveSite(inputsFor(sampleDir)).worklists, BRAND.id);

  it('scopes questions on current surfaces over all kept weeks', () => {
    const w = worklist();
    // q-out is named for the brand only by the retired surface.
    expect(w.grid.map((row) => row.questionSlug)).toEqual([
      'q-best',
      'q-premium',
      'q-dessert',
      'q-study',
    ]);
    expect(w.outOfScopeQuestions).toBe(1);
  });

  it('fills the grid for six surfaces over the four-week window', () => {
    const w = worklist();
    expect(w.window).toEqual({ fromWeek: '2026-11-22', toWeek: '2026-12-13' });
    const study = w.grid.find((row) => row.questionSlug === 'q-study');
    expect(study?.bySurface.map((cell) => cell.surfaceId)).toEqual(SURFACES.map((s) => s.id));
    expect(study?.bySurface[0]?.count).toEqual({ k: 4, n: 4 });
    expect(study?.bySurface[1]?.weeks.map((cell) => cell.state)).toEqual([
      'not_mentioned',
      'not_mentioned',
      'not_mentioned',
      'not_mentioned',
    ]);
    expect(study?.questionState).toBe('active');
    expect(w.categoryRate).toMatchObject({ k: 8, n: 96 });
  });

  it('lists clear then possible gaps, by GenRank score within a verdict', () => {
    const w = worklist();
    expect(w.gaps.map((gap) => [gap.question.slug, gap.verdict])).toEqual([
      ['q-best', 'clear'],
      ['q-premium', 'clear'],
      ['q-dessert', 'clear'],
      ['q-study', 'possible'],
    ]);
    expect(w.questionsWithoutGap).toBe(0);
    const best = gapOf(w, 'q-best');
    expect(best.benchmark.brands.map((brand) => brand.id)).toEqual([LEAD.id, RIVAL.id]);
    expect(best.question.genrankQuestionScore).toBe(100);
    expect(best.question.genrankUrl).toBe('https://www.genrank.com/ko-kr/q/q-best');
    expect(gapOf(w, 'q-dessert').benchmark.brands.map((b) => b.id)).toContain(UNCOVERED.id);
  });

  it('adds continuity notes for the window and for the change test weeks', () => {
    const w = worklist();
    expect(w.notes).toEqual(['panel_change', 'entity_merge']);
    expect(w.change.notes).toEqual(['panel_change', 'entity_merge', 'surface_model_change']);
    expect(w.change.previous).toHaveLength(4);
    expect(w.change.current).toHaveLength(4);
    expect(w.change.verdict).toBe('within_noise');
  });

  it('gives insufficient_data when fewer than eight weeks are kept', () => {
    const spec = { ...sampleSpec(), weeks: WEEKS.slice(-4) };
    const w = worklistOf(assembleSite(inputsFor(storeDir(spec))).worklists, LEAD.id);
    expect(w.grid.length).toBeGreaterThan(0);
    expect(w.change.verdict).toBe('insufficient_data');
    expect(w.change.pValue).toBeNull();
  });

  it('takes the rank series and noise band from history', () => {
    const w = worklist();
    expect(w.rankSeries.map((point) => point.rank)).toEqual([11, 10, 12, 10, 9, 11, 10, 9]);
    expect(w.rankNoiseBand).toBe(1);
    expect(w.category).toMatchObject({ rank: 9, totalRanked: 4 });
  });

  it('quotes rival spans verbatim with keyword tags', () => {
    const best = gapOf(worklist(), 'q-best');
    expect(best.quotes.length).toBeGreaterThan(0);
    for (const quote of best.quotes) {
      expect(quote.text).toContain(quote.rival.name);
      expect(quote.end - quote.start).toBe(quote.text.length);
    }
    expect(best.quotes[0]?.rival.id).toBe(LEAD.id);
    expect(best.quotes[0]?.attributeTags).toContain('가격');
  });
});

describe('source panel', () => {
  const best = () =>
    gapOf(worklistOf(deriveSite(inputsFor(sampleDir)).worklists, BRAND.id), 'q-best');

  it('shows the top pages by evidence count, ties in URL order, grouped by label', () => {
    const gap = best();
    expect(gap.sources.groups.map((group) => group.label)).toEqual([
      'own_site',
      'comparison_site',
      'community',
      'out_of_reach',
    ]);
    expect(shownUrls(gap).sort()).toEqual(
      [URLS.ranking, URLS.blog, URLS.cafe, URLS.own, URLS.rivalSite].sort(),
    );
    const ranking = gap.sources.groups.flatMap((g) => g.pages).find((p) => p.url === URLS.ranking);
    expect(ranking?.evidenceCount).toBe(12);
    expect(ranking?.citedBy[0]?.rivalsNamed.map((r) => r.id)).toEqual([LEAD.id, RIVAL.id]);
  });

  it('counts every cited page, unclassified ones and the actionable share', () => {
    const gap = best();
    expect(gap.sources.citedPages).toBe(10);
    expect(gap.sources.unclassifiedPages).toBe(1);
    expect(gap.actionableShare).toEqual({ k: 6, n: 9 });
    expect(gap.sources.uncitedSurfaces).toEqual(['serpapi/naver-ai-mode']);
    expect(gap.sources.week).toBe('2026-12-13');
  });

  it("reports this brand's page checks and the panel coverage", () => {
    const pages = best().sources.groups.flatMap((g) => g.pages);
    const statusOf = (url: string) => pages.find((p) => p.url === url)?.check;
    expect(statusOf(URLS.ranking)).toMatchObject({ status: 'not_mentioned' });
    expect(statusOf(URLS.blog)).toMatchObject({ status: 'mentioned', matchedChars: 4 });
    expect(statusOf(URLS.cafe)).toMatchObject({ status: 'not_checked', reason: 'policy' });
    expect(statusOf(URLS.own)).toEqual({
      status: 'not_checked',
      reason: 'not_run',
      checkedAt: null,
      matchedChars: 0,
      ambiguous: false,
    });
    expect(best().sources.coverage).toEqual({
      checked: 3,
      reachable: 2,
      notCheckedPolicy: 1,
      unreachable: 0,
    });
  });

  it('adds the graph fallback: rival versus brand domains', () => {
    expect(best().sources.graphFallback).toEqual({
      window: { fromWeek: '2026-11-22', toWeek: '2026-12-13' },
      domains: [
        { domain: 'blog.naver.com', rivalAnswers: 30, brandAnswers: 4 },
        { domain: 'ranking.example', rivalAnswers: 12, brandAnswers: 0 },
        { domain: 'gureum.example', rivalAnswers: 0, brandAnswers: 2 },
      ],
    });
  });

  it('has no graph fallback when the graph record is missing', () => {
    const spec = sampleSpec();
    const [category] = spec.categories;
    if (category === undefined) throw new Error('sample has a category');
    const withoutGraph = { ...category, graphLinks: undefined };
    const site = deriveSite(inputsFor(storeDir({ ...spec, categories: [withoutGraph] })));
    expect(gapOf(worklistOf(site.worklists, BRAND.id), 'q-best').sources.graphFallback).toBeNull();
  });
});

describe('checklist in the worklist', () => {
  it('turns actionable, checkable panel pages into ranked items', () => {
    const w = worklistOf(deriveSite(inputsFor(sampleDir)).worklists, BRAND.id);
    expect(w.actions.map((action) => [action.pageUrl, action.templateId])).toEqual([
      [URLS.ranking, 'comparison_site.not_mentioned'],
      [URLS.blog, 'community.mentioned'],
      [URLS.own, 'own_site.unconfirmed'],
    ]);
    expect(w.actions[0]?.evidenceCount).toBe(40);
    // q-dessert's answers also name an uncovered brand, which joins the rivals.
    expect(w.actions[0]?.rivals.map((rival) => rival.id)).toEqual([
      LEAD.id,
      RIVAL.id,
      UNCOVERED.id,
    ]);
  });
});

describe('page-check mode', () => {
  it('is headline when reach meets the threshold', () => {
    const { pageCheck } = deriveSite(inputsFor(sampleDir));
    expect(pageCheck).toEqual({
      mode: 'headline',
      coverage: { checked: 3, reachable: 2, notCheckedPolicy: 1, unreachable: 0, notRun: 3 },
    });
  });

  it('is secondary when reach is below the threshold', () => {
    const pageChecks = memoryChecks([
      checkRecord(URLS.ranking, 'unreachable'),
      checkRecord(URLS.blog, 'fetched', { [BRAND.id]: 4 }),
      checkRecord(URLS.own, 'unreachable'),
    ]);
    const { pageCheck } = deriveSite(inputsFor(sampleDir, { pageChecks }));
    expect(pageCheck.mode).toBe('secondary');
    expect(pageCheck.coverage).toMatchObject({ reachable: 1, unreachable: 2 });
  });

  it('is secondary when only policy skips were checked', () => {
    const pageChecks = memoryChecks([checkRecord(URLS.cafe, 'not_checked')]);
    expect(deriveSite(inputsFor(sampleDir, { pageChecks })).pageCheck.mode).toBe('secondary');
  });

  it('is off with an empty store, and every page is not_run', () => {
    const site = deriveSite(inputsFor(sampleDir, { pageChecks: memoryChecks([]) }));
    expect(site.pageCheck.mode).toBe('off');
    expect(site.pageCheck.coverage).toEqual({
      checked: 0,
      reachable: 0,
      notCheckedPolicy: 0,
      unreachable: 0,
      notRun: 6,
    });
    const pages = site.worklists.flatMap((w) =>
      w.gaps.flatMap((g) => g.sources.groups.flatMap((group) => group.pages)),
    );
    expect(pages.every((page) => page.check.reason === 'not_run')).toBe(true);
    expect(DerivedSiteSchema.safeParse(site).success).toBe(true);
  });

  it('counts a URL once even when another brand was not evaluated on it', () => {
    const pageChecks = memoryChecks([checkRecord(URLS.ranking, 'fetched', { [LEAD.id]: 3 })]);
    const site = deriveSite(inputsFor(sampleDir, { pageChecks }));
    expect(site.pageCheck.coverage.checked).toBe(0);
    expect(site.pageCheck.mode).toBe('off');
  });
});

describe('failures', () => {
  it('fails the gate when no shortlist entry has three gaps', () => {
    const curated = sampleCurated({
      featuredShortlist: [
        { entityId: LEAD.id, categoryKey: CATEGORY },
        { entityId: 'ent-not-covered', categoryKey: CATEGORY },
      ],
    });
    expect(() => deriveSite(inputsFor(sampleDir, { curated }))).toThrow(FeaturedGateError);
  });

  it('fails on a methodology version the continuity table does not list', () => {
    const weeks = WEEKS.map((w, index) => (index === 3 ? { ...w, version: '9.9' } : w));
    expect(() => deriveSite(inputsFor(storeDir({ ...sampleSpec(), weeks })))).toThrow(
      UnknownMethodologyError,
    );
  });

  it('fails when a curated category is not in the store', () => {
    const curated = sampleCurated({
      categories: [
        { key: CATEGORY, nameKo: '테스트 카페', coveredTopN: 4 },
        { key: 'not-stored', nameKo: '없음', coveredTopN: 4 },
      ],
    });
    expect(() => deriveSite(inputsFor(sampleDir, { curated }))).toThrow(MissingRawDataError);
  });
});

describe('fixtures/raw', () => {
  const curated = sampleCurated({
    categories: [{ key: 'places-cafes', nameKo: '카페 및 베이커리', coveredTopN: 30 }],
    featuredShortlist: [
      { entityId: 'a07d6819-1ceb-4a02-ac8f-af1dd20cb9bf', categoryKey: 'places-cafes' },
    ],
  });
  const fixtureInputs = (): DeriveInputs => ({
    raw: loadRaw('fixtures/raw'),
    pageChecks: loadPageChecks('fixtures/raw/pagecheck'),
    curated,
    brandHosts: { schemaVersion: 2, brands: {} },
  });

  it('assembles worklists that fit the schema, with merged ids folded into the keeper', () => {
    const site = assembleSite(fixtureInputs());
    const first = site.worklists[0];
    if (first === undefined) throw new Error('fixture has covered brands');
    const featured = {
      entityId: first.brand.id,
      categoryKey: first.category.key,
      gate: 'clear' as const,
    };
    expect(DerivedSiteSchema.safeParse({ ...site, featured }).success).toBe(true);
    const sungsimdang = site.worklists.find((w) => w.brand.name === '성심당');
    expect(sungsimdang?.grid.map((row) => row.questionSlug)).toEqual(['cafes-best-general-6']);
    // In 11-15 every answer named the merged old id 00000000-...-104, never the keeper id.
    const gpt = sungsimdang?.grid[0]?.bySurface.find(
      (cell) => cell.surfaceId === 'openai/gpt-6-luna',
    );
    expect(gpt?.weeks).toEqual([
      { week: '2026-11-15', state: 'mentioned' },
      { week: '2026-12-13', state: 'mentioned' },
    ]);
  });

  it('fails the featured gate: the trimmed fixture has no brand with three gaps', () => {
    expect(() => deriveSite(fixtureInputs())).toThrow(FeaturedGateError);
  });
});
