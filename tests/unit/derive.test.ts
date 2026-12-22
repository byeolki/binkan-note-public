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
  type RawStore,
  type Worklist,
} from '@contracts/index';
import { UnknownMethodologyError } from '../../src/analysis/continuity.ts';
import {
  TokenInSiteError,
  assembleSite,
  deriveSite,
  editionLabel,
} from '../../src/analysis/derive.ts';
import { FeaturedGateError } from '../../src/analysis/featured.ts';
import { MissingRawDataError, readRawView } from '../../src/analysis/raw-view.ts';
import {
  BRAND,
  CATEGORY,
  LEAD,
  OTHER,
  RIVAL,
  SAMPLE_BRAND_HOSTS,
  SAMPLE_RANKINGS_TOTAL,
  SURFACES,
  UNCOVERED,
  URLS,
  WEEKS,
  checkRecord,
  rankingsTotal,
  sampleCurated,
  sampleSpec,
  writeStore,
  type AnswerSpec,
  type CitationSpec,
  type StoreSpec,
} from './derive-store.ts';

const NOW = '2026-12-18T06:00:00Z';
const KO_NAMES = ['ChatGPT', '네이버 AI 브리핑', 'Claude', 'Gemini', '구글 AI 개요', '네이버 AI탭'];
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

  it('lists the six current surfaces with fractional weights and Korean names', () => {
    const { surfaces } = deriveSite(inputsFor(sampleDir));
    expect(surfaces).toEqual(
      SURFACES.map((surface, index) => ({ ...surface, name: KO_NAMES[index] })),
    );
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
    expect(w.outOfScope).toEqual([
      { slug: 'q-out', text: '빵집 추천해줘', genrankUrl: 'https://www.genrank.com/ko-kr/q/q-out' },
    ]);
  });

  it('lists out-of-scope questions in GenRank question order', () => {
    // OTHER is named only in q-out, so the other four questions are out of scope, in list order.
    const other = worklistOf(deriveSite(inputsFor(sampleDir)).worklists, OTHER.id);
    expect(other.outOfScope?.map((question) => question.slug)).toEqual([
      'q-best',
      'q-premium',
      'q-dessert',
      'q-study',
    ]);
    expect(other.outOfScope).toHaveLength(other.outOfScopeQuestions);
  });

  it('takes the ranking total from GenRank, never below the larger of total and rows', () => {
    const [cafes] = sampleSpec().categories;
    if (cafes === undefined) throw new Error('no sample category');
    expect(rankingsTotal({ key: cafes.key, questions: cafes.questions, rankings: [LEAD] })).toBe(1);
    expect(() => rankingsTotal({ ...cafes, total: 4 })).toThrow(/exceeds the rankings total/u);
    const spec = {
      ...sampleSpec(),
      categories: [
        {
          key: cafes.key,
          questions: cafes.questions,
          total: 1,
          rankings: [
            { ...LEAD, rank: 1 },
            { ...RIVAL, rank: 1 },
            { ...BRAND, rank: 1 },
            { ...OTHER, rank: 1 },
          ],
        },
      ],
    };
    // A GenRank total below its own row count still counts every row.
    const w = worklistOf(deriveSite(inputsFor(storeDir(spec))).worklists, BRAND.id);
    expect(w.category.totalRanked).toBe(4);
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

  it('carries the rival side on every in-scope row, consistent with the brand counts', () => {
    const w = worklist();
    expect(w.grid.length).toBeGreaterThan(0);
    for (const row of w.grid) {
      for (const surface of row.bySurface) {
        const answered = surface.weeks.filter(
          (cell) => cell.state === 'mentioned' || cell.state === 'not_mentioned',
        );
        for (const cell of surface.weeks) {
          expect(cell.rivalNamed !== undefined).toBe(answered.includes(cell));
        }
        expect(surface.rivalCount?.n).toBe(surface.count.n);
        expect(surface.rivalCount?.k).toBe(answered.filter((cell) => cell.rivalNamed).length);
      }
    }
  });

  it('marks the gap answers of a gap row as not_mentioned with a rival named', () => {
    const w = worklist();
    const row = w.grid.find((r) => r.questionSlug === w.gaps[0]?.question.slug);
    const gapCells = row?.bySurface.flatMap((surface) =>
      surface.weeks.filter((cell) => cell.state === 'not_mentioned' && cell.rivalNamed === true),
    );
    expect(gapCells?.length).toBeGreaterThan(0);
  });

  it("opens with an answer card from the latest week's gap answers, listing GenRank's brands", () => {
    const w = worklist();
    // q-best comes first in the order but lists two brands; q-dessert lists three.
    expect(w.answerCard).toEqual({
      questionSlug: 'q-dessert',
      surfaceId: 'openai/gpt',
      week: WEEKS.at(-1)?.week,
      listed: [
        { name: LEAD.name, rank: 1 },
        { name: RIVAL.name, rank: 2 },
        { name: UNCOVERED.name, rank: 3 },
      ],
      listedMore: 0,
    });
  });

  it('leaves the answer card out of a worklist without gaps', () => {
    const site = deriveSite(inputsFor(sampleDir));
    const withoutGaps = site.worklists.filter((w) => w.gaps.length === 0);
    expect(withoutGaps.length).toBeGreaterThan(0);
    for (const w of withoutGaps) expect(w.answerCard).toBeUndefined();
  });

  it('leaves the rival side out of a row whose question has no benchmark brand', () => {
    const base = sampleSpec();
    const [category] = base.categories;
    if (category === undefined) throw new Error('sample has a category');
    const spec: StoreSpec = {
      ...base,
      categories: [
        {
          ...category,
          questions: [
            ...category.questions,
            { slug: 'q-lonely', text: '혼자 가기 좋은 카페', score: 10 },
          ],
        },
      ],
      answers: (week, slug) =>
        slug === 'q-lonely'
          ? SURFACES.map((surface) => ({ model: surface.id, entities: [BRAND.id] }))
          : base.answers(week, slug),
    };
    const w = worklistOf(deriveSite(inputsFor(storeDir(spec))).worklists, BRAND.id);
    const row = w.grid.find((r) => r.questionSlug === 'q-lonely');
    expect(row).toBeDefined();
    for (const surface of row?.bySurface ?? []) {
      expect(surface).not.toHaveProperty('rivalCount');
      for (const cell of surface.weeks) expect(cell).not.toHaveProperty('rivalNamed');
    }
  });

  it('orders grid gap rows exactly as the gap list, then rows without a gap in question order', () => {
    const base = sampleSpec();
    const [category] = base.categories;
    if (category === undefined) throw new Error('sample has a category');
    const bySlug = (slug: string) => {
      const found = category.questions.find((q) => q.slug === slug);
      if (found === undefined) throw new Error(`no question ${slug}`);
      return found;
    };
    const spec: StoreSpec = {
      ...base,
      categories: [
        {
          ...category,
          questions: [
            { slug: 'q-lonely', text: '혼자 가기 좋은 카페', score: 10 },
            ...['q-study', 'q-dessert', 'q-premium', 'q-best', 'q-out'].map(bySlug),
          ],
        },
      ],
      answers: (week, slug) =>
        slug === 'q-lonely'
          ? SURFACES.map((surface) => ({ model: surface.id, entities: [BRAND.id] }))
          : base.answers(week, slug),
    };
    const w = worklistOf(deriveSite(inputsFor(storeDir(spec))).worklists, BRAND.id);
    const gapOrder = w.gaps.map((gap) => gap.question.slug);
    expect(gapOrder).toEqual(['q-best', 'q-premium', 'q-dessert', 'q-study']);
    expect(w.grid.map((row) => row.questionSlug).slice(0, gapOrder.length)).toEqual(gapOrder);
    expect(w.grid.map((row) => row.questionSlug)).toEqual([...gapOrder, 'q-lonely']);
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
    // GenRank's total, not the four covered brands, and never below the brand's rank.
    expect(w.category).toMatchObject({ rank: 9, totalRanked: SAMPLE_RANKINGS_TOTAL });
    expect(w.category.rank).toBeLessThanOrEqual(w.category.totalRanked);
  });

  it('quotes rival spans with raw offsets and keyword tags', () => {
    const best = gapOf(worklist(), 'q-best');
    expect(best.quotes.length).toBeGreaterThan(0);
    for (const quote of best.quotes) {
      expect(quote.text).toContain(quote.rival.name);
      expect(quote.end - quote.start).toBeGreaterThanOrEqual(quote.text.length);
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

  it('adds the graph fallback: the largest single rival count per domain, not a sum', () => {
    // blog.naver.com has 30 links for 리드커피 and 20 for 라이벌커피; answers naming both would be
    // counted twice by a sum.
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

describe('third-party tokens in cited URLs', () => {
  // Built from parts so the test source holds no contiguous JWT-like literal.
  const jwt = ['eyJ', 'hbGciOiJIUzI1NiJ9.', 'eyJ', 'zdWIiOiIxMjM0NTY3ODkwIn0'].join('');

  function withCitations(
    rewrite: (answer: AnswerSpec) => AnswerSpec,
    base: StoreSpec = sampleSpec(),
  ): StoreSpec {
    return {
      ...base,
      answers: (week, slug) => base.answers(week, slug)?.map(rewrite) ?? null,
    };
  }

  function mapCitations(
    answer: AnswerSpec,
    rewrite: (citation: CitationSpec) => CitationSpec,
  ): AnswerSpec {
    return answer.citations ? { ...answer, citations: answer.citations.map(rewrite) } : answer;
  }

  function tokenized(answer: AnswerSpec): AnswerSpec {
    const suffix =
      answer.model === 'openai/gpt' ? '?utm_source=openai' : `?art=${jwt}&utm_medium=chat`;
    return mapCitations(answer, (citation) => ({ ...citation, url: `${citation.url}${suffix}` }));
  }

  it('collapses token and tracking forms of a URL into the page record of the plain URL', () => {
    const plain = deriveSite(inputsFor(sampleDir), { generatedAt: NOW });
    const site = deriveSite(inputsFor(storeDir(withCitations(tokenized))), { generatedAt: NOW });
    expect(JSON.stringify(site)).toBe(JSON.stringify(plain));
    const text = JSON.stringify(site);
    expect(text).not.toContain('utm_');
    expect(text).not.toContain('art=');
  });

  it('reports an unparsable cited URL, masked, and keeps it', () => {
    const malformed = `http://[bad?ref=${jwt}`;
    const spec = withCitations((answer) =>
      answer.model === 'anthropic/claude' && answer.citations
        ? { ...answer, citations: [...answer.citations, { url: malformed, type: null }] }
        : answer,
    );
    const reported: string[] = [];
    const site = deriveSite(inputsFor(storeDir(spec)), {
      generatedAt: NOW,
      onUnparsableUrl: (url) => reported.push(url),
    });
    expect(reported).toEqual(['http://[bad']);
    expect(JSON.stringify(site)).not.toContain(jwt);
  });

  it('fails with the JSON path, never the token, when the site would hold one', () => {
    const spec = withCitations((answer) =>
      mapCitations(answer, (citation) => ({ ...citation, title: `글 ${jwt}` })),
    );
    const inputs = inputsFor(storeDir(spec));
    let thrown: unknown = null;
    try {
      deriveSite(inputs, { generatedAt: NOW });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(TokenInSiteError);
    const message = thrown instanceof Error ? thrown.message : '';
    expect(message).toMatch(/\$\.worklists\[\d+\]\.gaps\[\d+\]\.sources\.groups/u);
    expect(message).not.toContain(jwt.slice(0, 12));
  });

  it("fails when a brand listed on the answer card holds one in GenRank's name", () => {
    const base = sampleSpec();
    const spec: StoreSpec = {
      ...base,
      entities: base.entities.map((entity) =>
        entity.id === UNCOVERED.id ? { ...entity, name: `${UNCOVERED.name} ${jwt}` } : entity,
      ),
    };
    let thrown: unknown = null;
    try {
      deriveSite(inputsFor(storeDir(spec)), { generatedAt: NOW });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(TokenInSiteError);
    const paths = thrown instanceof TokenInSiteError ? thrown.paths : [];
    expect(paths.some((path) => /\.answerCard\.listed\[\d+\]\.name$/u.test(path))).toBe(true);
    expect(String(thrown)).not.toContain(jwt.slice(0, 12));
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
    // The window is the four Sundays ending 12-13; the fixture stores only 12-13 of them.
    expect(sungsimdang?.window).toEqual({ fromWeek: '2026-11-22', toWeek: '2026-12-13' });
    const gpt = sungsimdang?.grid[0]?.bySurface.find(
      (cell) => cell.surfaceId === 'openai/gpt-6-luna',
    );
    expect(gpt?.weeks).toEqual([
      { week: '2026-11-22', state: 'not_measured' },
      { week: '2026-11-29', state: 'not_measured' },
      { week: '2026-12-06', state: 'not_measured' },
      { week: '2026-12-13', state: 'mentioned', rivalNamed: true },
    ]);
    expect(sungsimdang?.change.verdict).toBe('insufficient_data');
  });

  it('fails the featured gate: the trimmed fixture has no brand with three gaps', () => {
    expect(() => deriveSite(fixtureInputs())).toThrow(FeaturedGateError);
  });
});

describe('calendar weeks', () => {
  it('keeps the four Sundays ending at the latest week when one is not in the manifest', () => {
    const weeks = WEEKS.filter((w) => w.week !== '2026-11-29');
    const site = assembleSite(inputsFor(storeDir({ ...sampleSpec(), weeks })));
    const w = worklistOf(site.worklists, BRAND.id);
    expect(w.window).toEqual({ fromWeek: '2026-11-22', toWeek: '2026-12-13' });
    const cells = w.grid[0]?.bySurface[0]?.weeks;
    expect(cells?.map((cell) => cell.week)).toEqual([
      '2026-11-22',
      '2026-11-29',
      '2026-12-06',
      '2026-12-13',
    ]);
    expect(cells?.[1]?.state).toBe('not_measured');
    expect(w.change.verdict).toBe('insufficient_data');
    expect(w.change.pValue).toBeNull();
    expect([...w.change.previous, ...w.change.current].map((rate) => rate.week)).toEqual(
      ['2026-10-25', '2026-11-01', '2026-11-08', '2026-11-15'].concat(
        cells?.map((cell) => cell.week) ?? [],
      ),
    );
  });

  it('does not stretch the window over older sealed weeks when recent ones are missing', () => {
    const weeks = WEEKS.filter((w) => !['2026-11-22', '2026-12-06'].includes(w.week));
    const w = worklistOf(
      assembleSite(inputsFor(storeDir({ ...sampleSpec(), weeks }))).worklists,
      BRAND.id,
    );
    expect(w.window.fromWeek).toBe('2026-11-22');
    expect(w.grid[0]?.bySurface[0]?.weeks.map((cell) => cell.state)).toEqual([
      'not_measured',
      'not_mentioned',
      'not_measured',
      'not_mentioned',
    ]);
  });
});

describe('surface alias with empty weeks', () => {
  it('still maps the old Gemini id when the weeks between have no stored responses', () => {
    const spec = sampleSpec();
    const empty = new Set(['2026-11-01', '2026-11-08']);
    const dir = storeDir({
      ...spec,
      answers: (week, slug) => (empty.has(week) ? null : spec.answers(week, slug)),
    });
    const view = readRawView(loadRaw(dir), [CATEGORY]);
    expect(view.surfaceMap.aliases).toEqual({ 'google/gemini-old': 'google/gemini-new' });
    const best = view.categories.get(CATEGORY)?.answers.find((q) => q.slug === 'q-best');
    expect(best?.weeks.get('2026-10-25')?.get('google/gemini-new')?.state).toBe('answered');
    const w = worklistOf(assembleSite(inputsFor(dir)).worklists, BRAND.id);
    expect(w.change.notes).toContain('surface_model_change');
  });
});

describe('entity ids', () => {
  it('resolves an unresolved alias chain in rankings the same way as in answers', () => {
    // The loader refuses unresolved chains, so the chain is injected behind it: rankings and
    // answers must still meet on the final keeper.
    const spec = sampleSpec();
    const [category] = spec.categories;
    if (category === undefined) throw new Error('sample has a category');
    const rankings = category.rankings.map((row) =>
      row.id === BRAND.id ? { ...row, id: 'ent-old' } : row,
    );
    const loaded = loadRaw(storeDir({ ...spec, categories: [{ ...category, rankings }] }));
    const chain = { 'ent-old': 'ent-mid', 'ent-mid': BRAND.id };
    const raw: RawStore = {
      manifest: () => loaded.manifest(),
      week: (week) => loaded.week(week),
      read: (record, schema) => loaded.read(record, schema),
      entity: (id) => loaded.entity(id),
      idAlias: () => chain,
    };
    const w = worklistOf(assembleSite(inputsFor(sampleDir, { raw })).worklists, BRAND.id);
    expect(w.grid).toHaveLength(4);
    expect(w.category.rank).toBe(9);
  });
});

describe('answers whose text names the brand', () => {
  const GPT = 'openai/gpt';
  const LATEST = '2026-12-13';

  function specNamingBrand(): StoreSpec {
    const spec = sampleSpec();
    return {
      ...spec,
      answers: (week, slug) =>
        spec
          .answers(week, slug)
          ?.map((answer) =>
            week === LATEST && slug === 'q-best' && answer.model === GPT
              ? { ...answer, text: `리드커피와 라이벌커피, 그리고 구름다방도 많이 찾습니다.` }
              : answer,
          ) ?? null,
    };
  }

  it('keeps GenRank counts but drops the answer from quotes, panels and evidence', () => {
    const plain = gapOf(
      worklistOf(assembleSite(inputsFor(sampleDir)).worklists, BRAND.id),
      'q-best',
    );
    const w = worklistOf(assembleSite(inputsFor(storeDir(specNamingBrand()))).worklists, BRAND.id);
    const gap = gapOf(w, 'q-best');
    expect(gap.textMentionsNotCounted).toBe(1);
    expect(plain.textMentionsNotCounted).toBe(0);
    expect(gap.brandRate).toEqual(plain.brandRate);
    expect(gap.verdict).toBe(plain.verdict);
    expect(gap.quotes.some((q) => q.surfaceId === GPT && q.week === LATEST)).toBe(false);
    expect(gap.quotes).toHaveLength(plain.quotes.length - 1);
    const cites = gap.sources.groups
      .flatMap((group) => group.pages)
      .flatMap((page) => page.citedBy);
    expect(cites.some((cite) => cite.surfaceId === GPT && cite.week === LATEST)).toBe(false);
    const evidence = w.actions.flatMap((action) => action.evidence);
    expect(
      evidence.some(
        (ref) => ref.questionSlug === 'q-best' && ref.surfaceId === GPT && ref.week === LATEST,
      ),
    ).toBe(false);
    expect(
      DerivedSiteSchema.safeParse({
        ...assembleSite(inputsFor(storeDir(specNamingBrand()))),
        featured: { entityId: BRAND.id, categoryKey: CATEGORY, gate: 'clear' },
      }).success,
    ).toBe(true);
  });
});

describe('one page record per URL', () => {
  const RANKING_TITLE = '카페 BEST 5';

  /** q-premium cites the unknown page with a ranking title; q-best cites it bare. */
  function specWithTitledCitation(): StoreSpec {
    const base = sampleSpec();
    return {
      ...base,
      answers: (week, slug) =>
        base.answers(week, slug)?.map((answer) =>
          slug === 'q-premium'
            ? {
                ...answer,
                citations: (answer.citations ?? []).map((citation) =>
                  citation.url === URLS.unknown
                    ? { ...citation, title: RANKING_TITLE, type: 'other' }
                    : citation,
                ),
              }
            : answer,
        ) ?? null,
    };
  }

  it('labels a URL the same in every panel when questions cite it with different titles', () => {
    // Every cited page is shown, so the unknown page reaches the panels and the actions.
    const curated = sampleCurated({
      pageCheck: { topPagesPerGapQuestion: 10, reachThreshold: 0.4 },
    });
    const site = deriveSite(inputsFor(storeDir(specWithTitledCitation()), { curated }));
    expect(DerivedSiteSchema.safeParse(site).success).toBe(true);
    const w = worklistOf(site.worklists, BRAND.id);
    for (const slug of ['q-best', 'q-premium']) {
      expect(gapOf(w, slug).sources.unclassifiedPages).toBe(0);
    }
    const unknownPages = site.worklists
      .flatMap((worklist) => worklist.gaps)
      .flatMap((gap) => gap.sources.groups.flatMap((group) => group.pages))
      .filter((page) => page.url === URLS.unknown);
    expect(unknownPages.length).toBeGreaterThan(0);
    for (const page of unknownPages) {
      expect(page).toMatchObject({ title: RANKING_TITLE, label: 'comparison_site' });
    }
  });
});
