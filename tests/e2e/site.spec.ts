import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  HEADLINE,
  NEXT_STEP_LABEL,
  NO_CITED_PAGES,
  OUT_OF_SCOPE_REASON,
  PAGE_CHECK_SECONDARY_NOTE,
  auditVerdict,
  checklistFindingLine,
  editionLabelFor,
  cappedQuestion,
  findingSentence,
  graphFallbackTitle,
  listsOutOfScope,
  moreQuotesLine,
  nextStepFor,
  noGapLine,
  outOfScopeTag,
  rateBaseLine,
  statLineParts,
} from '../../src/components/copy.ts';
import { outOfScopeId } from '../../src/components/site-data.ts';
import type { DerivedSite, Worklist } from '../../src/contracts/types.ts';

const SITE_JSON = 'fixtures/snapshot/site-derived.json';
const STALE_SITE_JSON = 'fixtures/snapshot/site-stale.json';
const ATTRIBUTION = '출처: GenRank.com';
const DERIVED_TAG = '자체 계산 (GenRank.com 집계 기반, GenRank 점수 아님)';
const STALE_TEXT = '빌드 시점에 더 새로운 에디션이 있었지만 아직 반영하지 않았습니다.';
const SAMPLE_BANNER = '샘플 데이터 (실제 GenRank.com 최신 데이터 아님)';
const SCREENS_DIR = 'test-results/screens';
const DESKTOP_FOLD = 800;
// --color-gap; reserved for verdict badges.
const GAP_RGB = 'rgb(217, 45, 32)';

const site = JSON.parse(readFileSync(SITE_JSON, 'utf8')) as DerivedSite;
const { manifest } = site;

const auditRoutes = site.worklists.map((w) => `/b/${w.brand.id}/${w.category.key}/`);
const questionRoutes = site.worklists.flatMap((w) =>
  w.grid.map((row) => `/b/${w.brand.id}/${w.category.key}/q/${row.questionSlug}/`),
);
const actionRoutes = auditRoutes.map((route) => `${route}actions/`);
const ALL_ROUTES = [
  '/',
  ...auditRoutes,
  ...actionRoutes,
  ...questionRoutes,
  '/brands/',
  '/about/',
  '/no-such-page/',
];

const featured = site.worklists.find(
  (w) => w.brand.id === site.featured.entityId && w.category.key === site.featured.categoryKey,
);
if (featured === undefined) throw new Error('fixture has no featured worklist');
const featuredAudit = `/b/${featured.brand.id}/${featured.category.key}/`;
const firstGap = featured.gaps[0];
if (firstGap === undefined) throw new Error('featured case has no gap');

function worklistAt(entityId: string, categoryKey: string): Worklist {
  const worklist = site.worklists.find(
    (w) => w.brand.id === entityId && w.category.key === categoryKey,
  );
  if (worklist === undefined) throw new Error(`no worklist ${entityId}/${categoryKey}`);
  return worklist;
}

/** Landing count per cited page: citations merged across gaps by (question, surface, week). */
function mergedEvidence(worklist: Worklist): Map<string, number> {
  const keys = new Map<string, Set<string>>();
  for (const gap of worklist.gaps) {
    for (const page of gap.sources.groups.flatMap((g) => g.pages)) {
      const set = keys.get(page.url) ?? new Set<string>();
      for (const c of page.citedBy) set.add(`${gap.question.slug}|${c.surfaceId}|${c.week}`);
      keys.set(page.url, set);
    }
  }
  return new Map([...keys].map(([url, set]) => [url, set.size]));
}

/**
 * The fixture with the featured worklist's first action stripped of `whyKo` and `howKo`, as older
 * site.json files carry it.
 */
function withoutActionTexts(): { site: DerivedSite; action: Worklist['actions'][number] } {
  const copy = structuredClone(site);
  const worklist = copy.worklists.find(
    (w) => w.brand.id === copy.featured.entityId && w.category.key === copy.featured.categoryKey,
  );
  const first = worklist?.actions[0];
  if (worklist === undefined || first === undefined) throw new Error('featured has no action');
  const bare = { ...first };
  delete bare.whyKo;
  delete bare.howKo;
  worklist.actions = [bare, ...worklist.actions.slice(1)];
  return { site: copy, action: bare };
}

const SCRIPT_URL = 'JavaScript:alert(1)';

/**
 * The fixture with the featured worklist's first action address, and every cited page with the same
 * address, replaced by a script URL, as a third-party answer could cite one.
 */
function withScriptUrl(): { site: DerivedSite; action: Worklist['actions'][number]; slug: string } {
  const worklist = worklistAt(site.featured.entityId, site.featured.categoryKey);
  const action = worklist.actions[0];
  if (action === undefined) throw new Error('featured has no action');
  const gap = worklist.gaps.find((g) =>
    g.sources.groups.some((group) => group.pages.some((page) => page.url === action.pageUrl)),
  );
  if (gap === undefined) throw new Error('featured action page is not cited by any gap');
  const replaced = JSON.parse(JSON.stringify(site), (_key, value: unknown) =>
    value === action.pageUrl ? SCRIPT_URL : value,
  ) as DerivedSite;
  return { site: replaced, action, slug: gap.question.slug };
}

/**
 * The fixture with another site-wide page-check mode. `off` means no page was checked, so every
 * panel page becomes not_run, as the loader requires.
 */
function withPageCheckMode(mode: 'secondary' | 'off'): DerivedSite {
  const copy = structuredClone(site);
  if (mode === 'secondary') return { ...copy, pageCheck: { ...copy.pageCheck, mode } };
  const urls = new Set<string>();
  for (const panel of copy.worklists.flatMap((w) => w.gaps.map((g) => g.sources))) {
    panel.coverage = { checked: 0, reachable: 0, notCheckedPolicy: 0, unreachable: 0 };
    for (const page of panel.groups.flatMap((g) => g.pages)) {
      urls.add(page.url);
      page.check = {
        status: 'not_checked',
        reason: 'not_run',
        checkedAt: null,
        matchedChars: 0,
        ambiguous: false,
      };
    }
  }
  const coverage = { checked: 0, reachable: 0, notCheckedPolicy: 0, unreachable: 0 };
  return { ...copy, pageCheck: { mode, coverage: { ...coverage, notRun: urls.size } } };
}

/**
 * The weeks each data block's source lines must show, in DOM order, taken from site.json. Blocks
 * not listed for a route make the test fail.
 */
function expectedBlockWeeks(route: string): Record<string, string[]> {
  if (route === '/') {
    const landing = worklistAt(site.featured.entityId, site.featured.categoryKey);
    const week = landing.window.toWeek;
    return {
      brand: [week],
      grid: [week],
      gaps: [week],
      pages: [landing.gaps[0]?.sources.week ?? week],
      actions: [week],
    };
  }
  if (route === '/brands/') return { brands: [manifest.latestWeek] };
  if (route === '/about/') return { provenance: [manifest.latestWeek] };
  const match = /^\/b\/([^/]+)\/([^/]+)\/(?:q\/([^/]+)\/|(actions)\/)?$/.exec(route);
  if (match === null) return {};
  const [, entityId = '', categoryKey = '', slug, actions] = match;
  const worklist = worklistAt(entityId, categoryKey);
  const week = worklist.window.toWeek;
  if (actions !== undefined) return { finding: [week], actions: [week] };
  if (slug === undefined) return { brand: [week], grid: [week], gaps: [week], actions: [week] };
  const gap = worklist.gaps.find((g) => g.question.slug === slug);
  const weeks: Record<string, string[]> = { question: [week], strip: [week], quotes: [week] };
  if (gap !== undefined) {
    const fallback = gap.sources.graphFallback;
    const fallbackWeeks = fallback === null ? [] : [fallback.window.toWeek];
    // With page checks secondary or off, the domain flow leads the panel.
    weeks['sources'] =
      site.pageCheck.mode === 'headline'
        ? [gap.sources.week, ...fallbackWeeks]
        : [...fallbackWeeks, gap.sources.week];
  }
  return weeks;
}

/** Waits for the webfont, so a measurement does not depend on whether a subset had loaded. */
async function fontsLoaded(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

async function screenshot(page: Page, projectName: string, name: string): Promise<void> {
  await page.screenshot({ path: `${SCREENS_DIR}/${projectName}-${name}.png`, fullPage: true });
}

async function expectNoSidewaysScroll(page: Page, selector: string): Promise<void> {
  const overflow = await page
    .locator(selector)
    .first()
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow, `${selector} scrolls sideways`).toBeLessThanOrEqual(0);
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

async function expectHonestyLayer(page: Page): Promise<void> {
  await expect(page.getByTestId('header-edition')).toContainText(manifest.editionLabel);
  await expect(page.getByTestId('header-edition')).toContainText(ATTRIBUTION);
  await expect(page.getByTestId('provenance')).toContainText(ATTRIBUTION);
  await expect(page.getByTestId('provenance')).toContainText(manifest.editionLabel);
  await expect(page.getByTestId('run-id')).toHaveText(manifest.provenance.runId);
  await expect(page.getByTestId('request-count')).toContainText(
    String(manifest.provenance.requestCount),
  );
  await expect(page.getByTestId('fetched-at')).toContainText('한국 시간');
  await expect(page.getByTestId('limits')).toBeVisible();

  // Every data block names its source and the edition it comes from.
  const blocksWithoutSource = await page
    .locator('[data-block]')
    .evaluateAll(
      (blocks) => blocks.filter((b) => b.querySelector('[data-source-line]') === null).length,
    );
  expect(blocksWithoutSource).toBe(0);
  // Each source line shows the edition of its own data-week, and only header and footer link out.
  const lines = await page.locator('[data-source-line]').evaluateAll((nodes) =>
    nodes.map((n) => ({
      text: n.textContent,
      week: n.getAttribute('data-week') ?? '',
      links: n.querySelectorAll('a').length,
    })),
  );
  for (const line of lines) {
    expect(line.text).toContain(ATTRIBUTION);
    expect(line.text).toContain(editionLabelFor(line.week));
    expect(line.links).toBe(0);
  }
}

async function expectBlockWeeks(page: Page, route: string): Promise<void> {
  const blocks = await page.locator('[data-block]').evaluateAll((nodes) =>
    nodes.map((n) => ({
      kind: n.getAttribute('data-block') ?? '',
      weeks: [...n.querySelectorAll('[data-source-line]')].map(
        (line) => line.getAttribute('data-week') ?? '',
      ),
    })),
  );
  const expected = expectedBlockWeeks(route);
  for (const block of blocks) {
    expect(expected[block.kind], `unexpected block ${block.kind}`).toBeDefined();
    expect(block.weeks, `weeks of block ${block.kind}`).toEqual(expected[block.kind]);
  }
}

test.describe('first visit flow', () => {
  test('landing, chip, audit grid, question detail, source panel', async ({ page }, info) => {
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText(HEADLINE);
    await expect(page.getByTestId('sub-headline')).toContainText(
      `AI ${String(site.surfaces.length)}곳에 같은 질문을`,
    );
    await expect(page.getByTestId('sub-headline')).toContainText('순위 상승을 약속하지 않습니다.');
    await expect(page.getByTestId('blank-note')).toBeVisible();
    await expect(page.getByTestId('featured-stat')).toHaveText(
      statLineParts({
        questions: featured.grid.length,
        clearGaps: featured.gaps.filter((g) => g.verdict === 'clear').length,
        possibleGaps: featured.gaps.filter((g) => g.verdict === 'possible').length,
      }).join(' · '),
    );
    // Edition and attribution sit in the first viewport, once, in the site header.
    await expect(page.getByTestId('header-edition')).toBeInViewport();
    await expect(page.getByTestId('finding')).toHaveText(
      findingSentence({
        brand: featured.brand.name,
        questions: featured.grid.length,
        clearGaps: featured.gaps.filter((g) => g.verdict === 'clear').length,
        possibleGaps: featured.gaps.filter((g) => g.verdict === 'possible').length,
        topGap: {
          verdict: firstGap.verdict,
          questionText: firstGap.question.text,
          brandRate: firstGap.brandRate,
          benchmarkRate: firstGap.benchmark.rate,
        },
      }),
    );
    await expect(
      page.locator('[data-block="brand"] [data-testid="featured-audit-link"]'),
    ).toHaveAttribute('href', featuredAudit);
    await expect(page.locator('[data-block="brand"] .notes')).toHaveCount(0);
    const grid = page.locator('[data-block="grid"]').first();
    await expect(grid).toBeVisible();
    // The question the finding names is the top row of the grid right below it.
    await expect(grid.locator('[data-grid-row]').first()).toHaveAttribute(
      'data-grid-row',
      firstGap.question.slug,
    );
    await expect(
      grid.locator(`[data-grid-row="${firstGap.question.slug}"] .question-link`),
    ).toHaveText(firstGap.question.text);
    await expect(page.getByTestId('finding')).toContainText(
      `「${cappedQuestion(firstGap.question.text)}」`,
    );
    if (info.project.name === 'desktop-1280') {
      await fontsLoaded(page);
      const headline = await page.locator('h1').evaluate((h) => ({
        height: h.getBoundingClientRect().height,
        lineHeight: Number.parseFloat(getComputedStyle(h).lineHeight),
      }));
      expect(headline.height).toBeLessThanOrEqual(headline.lineHeight * 2 + 1);
      const gridTop = await grid.evaluate((g) => g.getBoundingClientRect().top + window.scrollY);
      expect(gridTop).toBeLessThan(DESKTOP_FOLD);
    }
    await expect(page.locator('[data-block="gaps"] [data-gap]')).toHaveCount(
      Math.min(3, featured.gaps.length),
    );
    // The quote sits under the first listed gap that has one, as its evidence.
    const quoteGap = featured.gaps.slice(0, 3).find((g) => g.quotes.length > 0);
    await expect(page.locator('[data-testid="gap-quote"] blockquote')).toHaveCount(
      quoteGap === undefined ? 0 : 1,
    );
    if (quoteGap !== undefined) {
      await expect(
        page.locator(`[data-gap="${quoteGap.question.slug}"] [data-testid="gap-quote"]`),
      ).toHaveCount(1);
    }
    // Landing page rows keep title, label, check and count; counts merge across gaps and match
    // the checklist's evidence count for the same page.
    const merged = mergedEvidence(featured);
    const pageRows = page.locator('[data-block="pages"] [data-cited-page]');
    await expect(pageRows.first()).toBeVisible();
    await expect(page.locator('[data-block="pages"] .page-detail')).toHaveCount(0);
    const rows = await pageRows.evaluateAll((nodes) =>
      nodes.map((n) => ({
        url: n.getAttribute('data-cited-page') ?? '',
        count: Number(
          n.querySelector('[data-evidence-count]')?.getAttribute('data-evidence-count'),
        ),
      })),
    );
    for (const row of rows) expect(row.count).toBe(merged.get(row.url));
    for (const action of featured.actions) {
      const row = rows.find((r) => r.url === action.pageUrl);
      if (row !== undefined) expect(row.count).toBe(action.evidenceCount);
    }
    expect(rows.map((r) => r.count)).toEqual([...rows.map((r) => r.count)].sort((a, b) => b - a));
    await expect(page.locator('[data-block="actions"] [data-action]')).toHaveCount(
      Math.min(2, featured.actions.length),
    );
    await expectNoHorizontalOverflow(page);
    await screenshot(page, info.project.name, 'landing');

    await page.locator(`[data-chip="${featured.brand.id}"]`).click();
    await expect(page).toHaveURL(featuredAudit);
    await expect(page.locator('h1')).toHaveText(featured.brand.name);
    // The verdict and the two ways down sit right under the name.
    await expect(page.getByTestId('audit-verdict')).toHaveText(auditVerdict(featured));
    await expect(page.locator('[data-block="grid"] [data-grid-row]').first()).toHaveAttribute(
      'data-grid-row',
      firstGap.question.slug,
    );
    await expect(page.getByTestId('jump-gaps')).toHaveText(
      `격차 질문 ${String(featured.gaps.length)}개 보기`,
    );
    await expect(page.getByTestId('jump-actions')).toHaveText(
      `할 일 ${String(featured.actions.length)}개 보기`,
    );
    for (const testId of ['jump-gaps', 'jump-actions']) {
      const target = ((await page.getByTestId(testId).getAttribute('href')) ?? '').slice(1);
      await expect(page.locator(`[id="${target}"]`)).toHaveCount(1);
    }
    await expect(page.getByTestId('rate-base')).toHaveText(
      rateBaseLine(
        featured.brand.name,
        featured.grid.length,
        featured.grid.length + featured.outOfScopeQuestions,
      ),
    );
    // The rate's label sits right above its value, not stretched to the neighbouring column.
    const factGap = await page
      .locator('.facts > div')
      .first()
      .evaluate((group) => {
        const dt = group.querySelector('dt')?.getBoundingClientRect();
        const dd = group.querySelector('dd')?.getBoundingClientRect();
        return dt === undefined || dd === undefined ? Infinity : dd.top - dt.bottom;
      });
    expect(factGap).toBeLessThan(8);
    await expect(page.locator('table.mention-grid tbody tr')).toHaveCount(featured.grid.length);
    await expect(page.locator('[data-block="gaps"] [data-gap]')).toHaveCount(featured.gaps.length);
    // Zero-count scope lines are hidden.
    await expect(page.getByTestId('out-of-scope')).toHaveCount(
      featured.outOfScopeQuestions > 0 ? 1 : 0,
    );
    await expect(page.getByTestId('no-gap-count')).toHaveCount(
      featured.questionsWithoutGap > 0 ? 1 : 0,
    );
    // Every grid row and gap row links to its question on GenRank.com.
    for (const row of featured.grid) {
      await expect(
        page.locator(`[data-grid-row="${row.questionSlug}"] [data-genrank-link]`),
      ).toHaveAttribute('href', row.genrankUrl);
    }
    for (const gap of featured.gaps) {
      await expect(
        page.locator(`[data-gap="${gap.question.slug}"] [data-genrank-link]`),
      ).toHaveAttribute('href', gap.question.genrankUrl);
    }
    // Checklist evidence is grouped by question, each group linking to its own source panel.
    for (const action of featured.actions) {
      const slugs = [...new Set(action.evidence.map((ref) => ref.questionSlug))];
      const item = page.locator(`[data-action="${action.id}"]`);
      await expect(item.locator('[data-evidence-question]')).toHaveCount(slugs.length);
      for (const slug of slugs) {
        await expect(
          item.locator(`[data-evidence-question="${slug}"] a[href$="q/${slug}/#sources"]`),
        ).toHaveCount(1);
      }
    }
    await expectNoHorizontalOverflow(page);
    await expectNoSidewaysScroll(page, '.grid-scroll');
    await screenshot(page, info.project.name, 'audit');

    await page
      .locator(`[data-gap="${firstGap.question.slug}"]`)
      .getByRole('link', { name: firstGap.question.text, exact: true })
      .click();
    await expect(page).toHaveURL(`${featuredAudit}q/${firstGap.question.slug}/`);
    await expect(page.locator('h1')).toContainText(firstGap.question.text);
    await expect(page.locator('h1')).toContainText(featured.brand.name);
    await expect(page.locator('table.strip tbody tr')).toHaveCount(site.surfaces.length);
    await expectNoSidewaysScroll(page, '.strip-scroll');
    const sources = page.locator('#sources');
    await expect(sources).toBeVisible();
    await expect(page.getByTestId('coverage-line')).toContainText(
      `확인 ${String(firstGap.sources.coverage.checked)}개 중`,
    );
    // One flat list by evidence count, label inline on every row.
    const panelPages = firstGap.sources.groups
      .flatMap((g) => g.pages)
      .sort((a, b) => b.evidenceCount - a.evidenceCount || a.url.localeCompare(b.url));
    await expect(sources.locator('[data-cited-page]')).toHaveCount(panelPages.length);
    expect(
      await sources
        .locator('[data-cited-page]')
        .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-cited-page'))),
    ).toEqual(panelPages.map((p) => p.url));
    await expect(sources.locator('[data-cited-page] .label')).toHaveCount(panelPages.length);
    expect(await sources.locator('.block-sub').first().textContent()).not.toMatch(/\s,/);
    // Cited pages come before the quotes; three quotes show and the rest fold away.
    const order = await page
      .locator('[data-block]')
      .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-block')));
    expect(order.indexOf('sources')).toBeLessThan(order.indexOf('quotes'));
    const quotes = page.locator('[data-block="quotes"]');
    const rest = firstGap.quotes.length - 3;
    await expect(quotes.locator(':scope > .quote-list > li')).toHaveCount(
      Math.min(3, firstGap.quotes.length),
    );
    if (rest > 0) {
      await expect(quotes.getByTestId('more-quotes').locator('summary')).toHaveText(
        moreQuotesLine(rest),
      );
      await expect(quotes.locator('details:not([open]) .quote-list > li')).toHaveCount(rest);
    }
    // The page ends with the way on: the to-do list this question supports and the next gap.
    const nextGapItem = featured.gaps[1];
    if (nextGapItem !== undefined) {
      await expect(page.getByTestId('next-gap-link')).toHaveText(
        `다음 격차 질문: ${nextGapItem.question.text}`,
      );
    }
    const supporting = featured.actions.find((a) =>
      a.evidence.some((ref) => ref.questionSlug === firstGap.question.slug),
    );
    if (supporting !== undefined) {
      await expect(page.getByTestId('question-actions-link')).toHaveAttribute(
        'href',
        `${featuredAudit}actions/#todo-${supporting.id}`,
      );
    }
    await expectNoHorizontalOverflow(page);
    await screenshot(page, info.project.name, 'question');
  });

  test('question with a surface that cited nothing shows "출처 미표시"', async ({ page }) => {
    const gap = featured.gaps.find((g) => g.sources.uncitedSurfaces.length > 0);
    test.skip(gap === undefined, 'fixture has no uncited surface');
    if (gap === undefined) return;
    await page.goto(`${featuredAudit}q/${gap.question.slug}/`);
    await expect(page.getByTestId('uncited')).toContainText('출처 미표시');
  });

  test('graph fallback block renders when the panel has one', async ({ page }) => {
    const gap = featured.gaps.find((g) => g.sources.graphFallback !== null);
    test.skip(gap === undefined, 'fixture has no graph fallback');
    if (gap === undefined) return;
    await page.goto(`${featuredAudit}q/${gap.question.slug}/`);
    await expect(page.getByTestId('graph-fallback')).toContainText('4주 도메인 흐름');
    await expect(page.getByTestId('graph-fallback-title')).toHaveText(
      graphFallbackTitle(featured.category.nameKo, featured.brand.name),
    );
  });

  test('domain table counts stay on one line at 360px with a long domain name', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'one run sets its own width');
    const gap = featured.gaps.find((g) => g.sources.graphFallback !== null);
    test.skip(gap === undefined, 'fixture has no graph fallback');
    if (gap === undefined) return;
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(`${featuredAudit}q/${gap.question.slug}/`);
    await fontsLoaded(page);
    // Real editions carry long bold domain names, which squeezed the count columns until a two-digit
    // count broke between its digits.
    await page
      .locator('.fallback tbody th')
      .first()
      .evaluate((th) => {
        th.textContent = 'magazine.long-subdomain-example.co.kr';
      });
    const wrapped = await page.locator('.fallback tbody td').evaluateAll((cells) =>
      cells
        .filter((cell) => {
          const range = document.createRange();
          range.selectNodeContents(cell);
          const tops = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
          return tops.size > 1;
        })
        .map((cell) => cell.textContent),
    );
    expect(wrapped).toEqual([]);
  });

  test('excluded questions are counted with the reason they are left out', async ({ page }) => {
    const scoped = site.worklists.find((w) => w.outOfScopeQuestions > 0);
    test.skip(scoped === undefined, 'fixture has no out-of-scope question');
    if (scoped === undefined) return;
    await page.goto(`/b/${scoped.brand.id}/${scoped.category.key}/`);
    const scopeLine = page.getByTestId('out-of-scope');
    if (listsOutOfScope(scoped)) {
      // The grid already gives the count and the reason; the gap list links back to it.
      await expect(scopeLine).toHaveText(
        `범위 밖 질문 ${String(scoped.outOfScopeQuestions)}개는 질문 표 아래에 따로 적었습니다.`,
      );
      await expect(scopeLine).not.toContainText(OUT_OF_SCOPE_REASON);
      const href = await scopeLine.locator('a').getAttribute('href');
      expect(href).toBe(`#${outOfScopeId(scoped)}`);
      await expect(page.locator(href ?? '')).toHaveText(
        `범위 밖 질문 ${String(scoped.outOfScopeQuestions)}개`,
      );
    } else {
      await expect(scopeLine).toContainText(OUT_OF_SCOPE_REASON);
    }
    await expect(page.getByTestId('rate-base')).toHaveText(
      rateBaseLine(
        scoped.brand.name,
        scoped.grid.length,
        scoped.grid.length + scoped.outOfScopeQuestions,
      ),
    );
  });

  test('out-of-scope questions are listed greyed under the grid at every width', async ({
    page,
  }) => {
    const scoped = site.worklists.find((w) => (w.outOfScope?.length ?? 0) > 0);
    test.skip(scoped === undefined, 'fixture names no out-of-scope question');
    if (scoped?.outOfScope === undefined) return;
    await page.goto(`/b/${scoped.brand.id}/${scoped.category.key}/`);
    const rows = page.locator('[data-block="grid"] [data-out-of-scope]');
    await expect(rows).toHaveCount(scoped.outOfScope.length);
    await expect(page.getByTestId('out-of-scope-rows')).toContainText(
      `범위 밖 질문 ${String(scoped.outOfScope.length)}개`,
    );
    await expect(page.getByTestId('out-of-scope-rows')).toContainText(OUT_OF_SCOPE_REASON);
    for (const question of scoped.outOfScope) {
      const row = page.locator(`[data-out-of-scope="${question.slug}"]`);
      await expect(row).toBeVisible();
      await expect(row).toContainText(question.text);
      await expect(row.locator('.tag')).toHaveText(outOfScopeTag(manifest.weeks.length));
      await expect(row.locator('a[data-genrank-link]')).toHaveAttribute(
        'href',
        question.genrankUrl,
      );
      // Greyed: --color-muted, not the ink of the grid's question links.
      expect(await row.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(91, 100, 104)');
    }
    // The rows come after the grid, not inside its table.
    await expect(page.locator('table.mention-grid [data-out-of-scope]')).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    // The landing's condensed case keeps the grid above the fold and leaves the list to the audit.
    await page.goto('/');
    await expect(page.locator('[data-out-of-scope]')).toHaveCount(0);
  });

  test('the no-gap line points below the grid only when the rows are there', async ({ page }) => {
    const listed = site.worklists.find(
      (w) => w.gaps.length === 0 && (w.outOfScope?.length ?? 0) > 0,
    );
    test.skip(listed === undefined, 'fixture has no listed no-gap case');
    if (listed === undefined) return;
    await page.goto(`/b/${listed.brand.id}/${listed.category.key}/`);
    await expect(page.getByTestId('no-gap')).toContainText('표 아래에 따로 적었습니다.');
    await expect(page.locator('[data-out-of-scope]')).toHaveCount(listed.outOfScopeQuestions);
  });

  test('the interval label and its range are separated by a space', async ({ page }) => {
    await page.goto(featuredAudit);
    const lines = await page
      .getByTestId('gap-compare')
      .locator('.compare-detail > span:has(a)')
      .allTextContents();
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line).toMatch(/^참고 구간 \d/);
  });

  test('question links lead; GenRank links are small and open a new tab', async ({
    page,
  }, info) => {
    await page.goto(featuredAudit);
    const ink = 'rgb(20, 24, 26)';
    for (const link of await page
      .locator('[data-block="grid"] .question-link, [data-block="gaps"] .question-link')
      .all()) {
      expect(await link.evaluate((a) => getComputedStyle(a).color)).toBe(ink);
    }
    for (const out of await page
      .locator('[data-block="grid"] [data-genrank-link], [data-block="gaps"] [data-genrank-link]')
      .all()) {
      await expect(out).toHaveAttribute('target', '_blank');
      expect(await out.evaluate((a) => getComputedStyle(a).color)).not.toBe(ink);
    }
    if (info.project.name === 'mobile-390') {
      const heights = await page
        .locator('[data-block="grid"] .question-link, [data-block="gaps"] .gap-title')
        .evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().height));
      for (const height of heights) expect(height).toBeGreaterThanOrEqual(44);
    }
    // Card labels that need a definition link to it on /about.
    const gap = page.locator('[data-gap]').first();
    await expect(gap.getByTestId('benchmark-label').locator('a')).toHaveAttribute(
      'href',
      '/about/#benchmark',
    );
    await expect(gap.locator('a[href="/about/#interval"]').first()).toBeVisible();
    await expect(
      page.locator('[data-block="grid"] [data-testid="grid-legend-rival"]'),
    ).toContainText('비교 브랜드 (하나라도 나옴)');
  });

  test('the checklist opens with the finding and shows its checkboxes on screen', async ({
    page,
  }) => {
    await page.goto(`${featuredAudit}actions/`);
    await expect(page.getByTestId('checklist-finding')).toHaveText(checklistFindingLine(featured));
    const boxes = page.locator('[data-action] input.tick-box[type="checkbox"]');
    await expect(boxes).toHaveCount(Math.min(featured.actions.length, 5));
    for (const box of await boxes.all()) await expect(box).toBeVisible();
    const first = featured.actions[0];
    if (first !== undefined) {
      await expect(page.getByRole('checkbox', { name: first.titleKo })).toHaveCount(1);
    }
  });

  test('source panel without cited pages shows one empty-state line', async ({ page }) => {
    const owner = site.worklists.find((w) => w.gaps.some((g) => g.sources.citedPages === 0));
    const gap = owner?.gaps.find((g) => g.sources.citedPages === 0);
    test.skip(owner === undefined || gap === undefined, 'fixture has no empty panel');
    if (owner === undefined || gap === undefined) return;
    await page.goto(`/b/${owner.brand.id}/${owner.category.key}/q/${gap.question.slug}/`);
    await expect(page.getByTestId('no-cited-pages')).toHaveText(NO_CITED_PAGES);
    await expect(page.getByTestId('coverage-line')).toHaveCount(0);
    await expect(page.locator('#sources')).not.toContainText('0개 중 0개');
  });

  test('red marks verdict badges only', async ({ page }) => {
    for (const route of ['/', featuredAudit, `${featuredAudit}q/${firstGap.question.slug}/`]) {
      await page.goto(route);
      const offenders = await page.locator('body *').evaluateAll(
        (nodes, gap) =>
          nodes
            .filter((n) => n.closest('.verdict') === null && n.childElementCount === 0)
            .filter((n) => (n.textContent ?? '').trim() !== '')
            .filter((n) => getComputedStyle(n).color === gap)
            .map((n) => n.textContent),
        GAP_RGB,
      );
      expect(offenders, route).toEqual([]);
    }
  });

  test('audit without gaps shows the no-gap line', async ({ page }) => {
    const empty = site.worklists.find((w) => w.gaps.length === 0);
    test.skip(empty === undefined, 'fixture has no worklist without gaps');
    if (empty === undefined) return;
    await page.goto(`/b/${empty.brand.id}/${empty.category.key}/`);
    await expect(page.getByTestId('no-gap')).toHaveText(noGapLine(empty));
    await expect(page.getByTestId('audit-verdict')).toHaveText(auditVerdict(empty));
    await expect(page.getByTestId('jump-gaps')).toHaveCount(0);
  });

  test('keyboard: skip link comes first and focus is visible', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: '본문으로 건너뛰기' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press('Tab');
    const outline = await page.evaluate(() => {
      const active = document.activeElement;
      return active === null ? 'none' : getComputedStyle(active).outlineStyle;
    });
    expect(outline).toBe('solid');
  });

  test('unknown route serves the 404 page', async ({ page }) => {
    const response = await page.goto('/no-such-page/');
    expect(response?.status()).toBe(404);
    await expect(page.locator('h1')).toHaveText('페이지를 찾을 수 없습니다');
  });
});

for (const javaScriptEnabled of [true, false]) {
  test.describe(`honesty layer, JavaScript ${javaScriptEnabled ? 'on' : 'off'}`, () => {
    test.use({ javaScriptEnabled });

    for (const route of ALL_ROUTES) {
      test(`${route}`, async ({ page }) => {
        const external: string[] = [];
        page.on('request', (request) => {
          const url = new URL(request.url());
          if (url.hostname !== '127.0.0.1') external.push(request.url());
        });
        await page.goto(route);
        await expectHonestyLayer(page);
        await expect(page.getByTestId('sample-banner')).toHaveText(SAMPLE_BANNER);
        await expect(page.getByTestId('stale-banner')).toHaveCount(0);

        await expectBlockWeeks(page, route);

        // Every derived number sits inside a block whose head carries the full derived note.
        const unnoted = await page.locator('[data-derived]').evaluateAll(
          (nodes) =>
            nodes.filter((n) => {
              const block = n.closest('[data-block]');
              return block === null || block.querySelector('[data-derived-note]') === null;
            }).length,
        );
        expect(unnoted).toBe(0);
        for (const note of await page.locator('[data-derived-note]').allInnerTexts()) {
          expect(note).toBe(DERIVED_TAG);
        }

        const text = await page.locator('body').innerText();
        expect(text).not.toMatch(/p\s*[=<>≤]\s*0|p-value|p값|유의확률/i);

        expect(external).toEqual([]);
      });
    }
  });
}

test.describe('built files', () => {
  test('no GenRank key pattern or API call in any served file', () => {
    const offenders: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
          walk(path);
          continue;
        }
        const body = readFileSync(path, 'utf8');
        if (body.includes('grk_') || body.includes('genrank.com/api')) offenders.push(path);
      }
    };
    walk('dist');
    expect(offenders).toEqual([]);
  });

  // eslint-disable-next-line no-empty-pattern -- Playwright reads fixtures from an object pattern
  test('page-check modes: secondary shrinks the badges, off hides them', ({}, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'one build per mode is enough');
    test.setTimeout(180_000);
    const questionHtml = `b/${featured.brand.id}/${featured.category.key}/q/${firstGap.question.slug}/index.html`;
    for (const mode of ['secondary', 'off'] as const) {
      const dir = mkdtempSync(join(tmpdir(), `bn-${mode}-`));
      try {
        const siteJson = join(dir, 'site.json');
        writeFileSync(siteJson, JSON.stringify(withPageCheckMode(mode)));
        const outDir = join(dir, 'dist');
        execFileSync('npx', ['astro', 'build', '--outDir', outDir], {
          env: { ...process.env, SITE_JSON: siteJson },
          stdio: 'pipe',
        });
        for (const file of ['index.html', questionHtml]) {
          const html = readFileSync(join(outDir, file), 'utf8');
          if (file === questionHtml && firstGap.sources.graphFallback !== null) {
            const fallbackAt = html.indexOf('data-testid="graph-fallback"');
            expect(fallbackAt).toBeGreaterThan(-1);
            expect(fallbackAt).toBeLessThan(html.indexOf('class="page-list"'));
          }
          if (mode === 'secondary') {
            expect(html).toContain(PAGE_CHECK_SECONDARY_NOTE);
            expect(html).toContain('check-mode-secondary');
          } else {
            expect(html).not.toContain('data-page-check');
            expect(html).not.toContain('data-testid="coverage-line"');
          }
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  test('actions without why and how texts fall back to the detail and the next step', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'one build is enough');
    test.setTimeout(180_000);
    const { site: bare, action } = withoutActionTexts();
    const nextStep = nextStepFor(action.label);
    if (nextStep === null) throw new Error('fixture action has no next step');
    const base = `b/${featured.brand.id}/${featured.category.key}/`;
    const dir = mkdtempSync(join(tmpdir(), 'bn-bare-actions-'));
    try {
      const siteJson = join(dir, 'site.json');
      writeFileSync(siteJson, JSON.stringify(bare));
      const outDir = join(dir, 'dist');
      execFileSync('npx', ['astro', 'build', '--outDir', outDir], {
        env: { ...process.env, SITE_JSON: siteJson },
        stdio: 'pipe',
      });
      for (const file of [`${base}index.html`, `${base}actions/index.html`]) {
        await page.setContent(readFileSync(join(outDir, file), 'utf8'));
        const item = page.locator(`[data-action="${action.id}"]`);
        await expect(item.locator('[data-action-detail]')).toHaveText(action.detailKo);
        await expect(item.locator('[data-action-why]')).toHaveCount(0);
        await expect(item.locator('[data-action-how]')).toHaveCount(0);
        const step = item.locator('[data-next-step]');
        if (file.endsWith('actions/index.html')) {
          await expect(step).toHaveText(`${NEXT_STEP_LABEL}: ${nextStep}`);
        } else {
          await expect(step).toHaveCount(0);
        }
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a script URL in a cited address is shown as text and never linked', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'one build is enough');
    test.setTimeout(180_000);
    const { site: scripted, action, slug } = withScriptUrl();
    const base = `b/${featured.brand.id}/${featured.category.key}/`;
    const dir = mkdtempSync(join(tmpdir(), 'bn-script-url-'));
    try {
      const siteJson = join(dir, 'site.json');
      writeFileSync(siteJson, JSON.stringify(scripted));
      const outDir = join(dir, 'dist');
      execFileSync('npx', ['astro', 'build', '--outDir', outDir], {
        env: { ...process.env, SITE_JSON: siteJson },
        stdio: 'pipe',
      });
      for (const file of [`${base}index.html`, `${base}actions/index.html`]) {
        await page.setContent(readFileSync(join(outDir, file), 'utf8'));
        await expect(page.locator('a[href^="javascript:" i]')).toHaveCount(0);
        await expect(page.locator(`[data-action="${action.id}"] span[data-url-shown]`)).toHaveText(
          SCRIPT_URL,
        );
      }
      await page.setContent(readFileSync(join(outDir, `${base}q/${slug}/index.html`), 'utf8'));
      await expect(page.locator('a[href^="javascript:" i]')).toHaveCount(0);
      const row = page.locator(`[data-cited-page="${SCRIPT_URL}"]`);
      await expect(row).not.toHaveCount(0);
      await expect(row.locator('.page-title a')).toHaveCount(0);
      await expect(row.locator('.page-title span').first()).toBeVisible();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // eslint-disable-next-line no-empty-pattern -- Playwright reads fixtures from an object pattern
  test('stale banner appears only when newerRunAtBuild is set', ({}, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'one build is enough');
    test.setTimeout(180_000);
    const outDir = mkdtempSync(join(tmpdir(), 'bn-stale-'));
    try {
      execFileSync('npx', ['astro', 'build', '--outDir', outDir], {
        env: { ...process.env, SITE_JSON: STALE_SITE_JSON },
        stdio: 'pipe',
      });
      const html = readFileSync(join(outDir, 'index.html'), 'utf8');
      expect(html).toContain(STALE_TEXT);
      expect(html).toContain('data-testid="stale-banner"');
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
    const current = readFileSync('dist/index.html', 'utf8');
    expect(current).not.toContain(STALE_TEXT);
  });
});
