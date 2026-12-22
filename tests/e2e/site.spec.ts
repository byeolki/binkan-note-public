import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  HEADLINE,
  NEXT_STEP_LABEL,
  NO_CITED_PAGES,
  OUT_OF_SCOPE_REASON,
  PAGE_CHECK_SECONDARY_NOTE,
  bigNumberLine,
  checklistFindingLine,
  editionLabelFor,
  graphFallbackTitle,
  listsOutOfScope,
  moreQuotesLine,
  nextStepFor,
  noGapLine,
  outOfScopeTag,
  GENRANK_LINK,
  LISTED_CAPTION,
  rateBaseLine,
  rowWeekBrief,
} from '../../src/components/copy.ts';
import { blankQuestions, chipKind, rowWeekTally } from '../../src/components/chips.ts';
import { outOfScopeId, surfaceName, topCitedPages } from '../../src/components/site-data.ts';
import type { DerivedSite, Worklist } from '../../src/contracts/types.ts';

const SITE_JSON = 'fixtures/snapshot/site-derived.json';
const STALE_SITE_JSON = 'fixtures/snapshot/site-stale.json';
const ATTRIBUTION = '출처: GenRank.com';
const GENRANK_PAGE = /^https:\/\/www\.genrank\.com\/ko-kr\/[ceq]\/[^/?#]+$/;
const DERIVED_TAG = '자체 계산 (GenRank.com 집계 기반, GenRank 점수 아님)';
const SOURCE_DERIVED = '수치는 자체 계산';
const STALE_TEXT = '빌드 시점에 더 새로운 에디션이 있었지만 아직 반영하지 않았습니다.';
const SAMPLE_BANNER = '샘플 데이터 (실제 GenRank.com 최신 데이터 아님)';
const SCREENS_DIR = 'test-results/screens';
const DESKTOP_FOLD = 800;
// The red of the previous design; the bright design has no red at all.
const OLD_RED = 'rgb(217, 45, 32)';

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
      case: [week],
      questions: [week],
      evidence: [landing.gaps[0]?.sources.week ?? week],
      coverage: [manifest.latestWeek],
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
  if (slug === undefined) {
    const pagesWeek = worklist.gaps[0]?.sources.week ?? week;
    return {
      summary: [week],
      questions: [week],
      ...(topCitedPages(worklist, 1).length > 0 ? { pages: [pagesWeek] } : {}),
      ...(worklist.actions.length > 0 ? { actions: [week] } : {}),
      trend: [week],
    };
  }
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

/** Each question card's chips carry the latest week's state, in surface order, with a label. */
async function expectChipsMatch(page: Page, worklist: Worklist, scope: string): Promise<void> {
  const week = worklist.window.toWeek;
  for (const row of worklist.grid.slice(0, 6)) {
    const chips = page.locator(`${scope} [data-question="${row.questionSlug}"] [data-chip-kind]`);
    const expected = site.surfaces.map((surface) => {
      const cell = row.bySurface
        .find((entry) => entry.surfaceId === surface.id)
        ?.weeks.find((w) => w.week === week);
      return cell === undefined ? 'not_measured' : chipKind(cell);
    });
    expect(
      await chips.evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-chip-kind'))),
    ).toEqual(expected);
    // State never by colour alone: every chip draws a glyph and names its state in text.
    await expect(chips.locator('svg.glyph')).toHaveCount(expected.length);
    await expect(chips.locator('.sr-only')).toHaveCount(expected.length);
  }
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
  // Each source line shows the edition of its own data-week, and links at most once: "GenRank.com"
  // to the question, brand or category page the block's data comes from, never the home page.
  const lines = await page.locator('[data-source-line]').evaluateAll((nodes) =>
    nodes.map((n) => ({
      text: n.textContent,
      week: n.getAttribute('data-week') ?? '',
      hrefs: [...n.querySelectorAll('a')].map((a) => a.getAttribute('href') ?? ''),
    })),
  );
  for (const line of lines) {
    expect(line.text).toContain(ATTRIBUTION);
    expect(line.text).toContain(editionLabelFor(line.week));
    expect(line.hrefs.length).toBeLessThanOrEqual(1);
    for (const href of line.hrefs) expect(href).toMatch(GENRANK_PAGE);
  }
}

/**
 * Text of each node as drawn, without the link arrow, the screen-reader-only hints and whitespace.
 */
async function namesShown(locator: Locator): Promise<string[]> {
  return locator.evaluateAll((nodes) =>
    nodes.map((node) => {
      const copy = node.cloneNode(true) as HTMLElement;
      for (const hidden of copy.querySelectorAll('.out-mark, .sr-only')) hidden.remove();
      return (copy.textContent ?? '').replace(/\s+/g, '');
    }),
  );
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
  test('landing, chip, audit questions, question detail, source panel', async ({ page }, info) => {
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText(HEADLINE);
    await expect(page.getByTestId('sub-headline')).toHaveText(
      `AI ${String(site.surfaces.length)}곳의 실제 답변에서 우리 브랜드만 빠진 질문을 찾아 드려요.`,
    );
    // Edition and attribution sit in the first viewport, once, in the site header.
    await expect(page.getByTestId('header-edition')).toBeInViewport();
    const tally = blankQuestions(featured, featured.window.toWeek);
    await expect(page.getByTestId('big-number-line')).toHaveText(
      bigNumberLine({ blank: tally.blank, total: tally.total, brand: featured.brand.name }),
    );
    await expect(page.getByTestId('big-number-line')).toContainText('이번 주');
    await expect(page.locator('[data-block="case"] .unit')).toHaveCount(tally.total);
    await expect(page.locator('[data-block="case"] .unit-blank')).toHaveCount(tally.blank);
    await expect(page.getByTestId('featured-audit-link')).toHaveAttribute('href', featuredAudit);
    // One card per question, in grid order, each with one chip per AI for the latest week.
    const cards = page.locator('[data-block="questions"] [data-question]');
    await expect(cards).toHaveCount(Math.min(6, featured.grid.length));
    await expect(cards.first()).toHaveAttribute('data-question', firstGap.question.slug);
    await expectChipsMatch(page, featured, '[data-block="questions"]');
    if (info.project.name === 'desktop-1280') {
      await fontsLoaded(page);
      const headline = await page.locator('h1').evaluate((h) => ({
        height: h.getBoundingClientRect().height,
        lineHeight: Number.parseFloat(getComputedStyle(h).lineHeight),
      }));
      expect(headline.height).toBeLessThanOrEqual(headline.lineHeight + 1);
      const numberTop = await page
        .getByTestId('big-number')
        .evaluate((g) => g.getBoundingClientRect().top + window.scrollY);
      expect(numberTop).toBeLessThan(DESKTOP_FOLD);
    }
    // The evidence row: one quote, the most cited pages, the first actions.
    const quoteGap = featured.gaps.find((g) => g.quotes.length > 0);
    await expect(page.locator('[data-testid="gap-quote"] blockquote')).toHaveCount(
      quoteGap === undefined ? 0 : 1,
    );
    // Counts merge across gaps and match the checklist's evidence count for the same page.
    const merged = mergedEvidence(featured);
    const pageRows = page.locator('[data-block="evidence"] [data-cited-page]');
    await expect(pageRows.first()).toBeVisible();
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
    await expect(page.locator('[data-block="evidence"] [data-action]')).toHaveCount(
      Math.min(2, featured.actions.length),
    );
    await expectNoHorizontalOverflow(page);
    await screenshot(page, info.project.name, 'landing');

    await page.locator(`[data-chip="${featured.brand.id}"]`).click();
    await expect(page).toHaveURL(featuredAudit);
    await expect(page.locator('h1')).toHaveText(featured.brand.name);
    await expect(page.getByTestId('jump-actions')).toHaveText(
      `할 수 있는 일 ${String(featured.actions.length)}개 보기`,
    );
    const target = ((await page.getByTestId('jump-actions').getAttribute('href')) ?? '').slice(1);
    await expect(page.locator(`[id="${target}"]`)).toHaveCount(1);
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
    const details = page.locator('[data-block="questions"] details[data-question]');
    await expect(details).toHaveCount(featured.grid.length);
    await expect(details.first()).toHaveAttribute('open', '');
    await expect(details.nth(1)).not.toHaveAttribute('open', '');
    await expectChipsMatch(page, featured, '[data-block="questions"]');
    // Every question links to its question on GenRank.com in a new tab.
    for (const row of featured.grid) {
      const link = page.locator(`details[data-question="${row.questionSlug}"] [data-genrank-link]`);
      await expect(link).toHaveAttribute('href', row.genrankUrl);
      await expect(link).toHaveAttribute('target', '_blank');
    }
    await expect(page.getByTestId('out-of-scope')).toHaveCount(
      featured.outOfScopeQuestions > 0 && !listsOutOfScope(featured) ? 1 : 0,
    );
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
    await screenshot(page, info.project.name, 'audit');

    await page
      .locator(`details[data-question="${firstGap.question.slug}"]`)
      .getByTestId('question-link')
      .click();
    await expect(page).toHaveURL(`${featuredAudit}q/${firstGap.question.slug}/#sources`);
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
    if (listsOutOfScope(scoped)) {
      // The list under the questions gives the count and the reason; no second line repeats it.
      await expect(page.getByTestId('out-of-scope')).toHaveCount(0);
      await expect(page.locator(`[id="${outOfScopeId(scoped)}"]`)).toHaveText(
        `범위 밖 질문 ${String(scoped.outOfScopeQuestions)}개`,
      );
      await expect(page.getByTestId('out-of-scope-rows')).toContainText(OUT_OF_SCOPE_REASON);
    } else {
      await expect(page.getByTestId('out-of-scope')).toContainText(OUT_OF_SCOPE_REASON);
    }
    await expect(page.getByTestId('rate-base')).toHaveText(
      rateBaseLine(
        scoped.brand.name,
        scoped.grid.length,
        scoped.grid.length + scoped.outOfScopeQuestions,
      ),
    );
  });

  test('out-of-scope questions are listed greyed under the questions at every width', async ({
    page,
  }) => {
    const scoped = site.worklists.find((w) => (w.outOfScope?.length ?? 0) > 0);
    test.skip(scoped === undefined, 'fixture names no out-of-scope question');
    if (scoped?.outOfScope === undefined) return;
    await page.goto(`/b/${scoped.brand.id}/${scoped.category.key}/`);
    const rows = page.locator('[data-block="questions"] [data-out-of-scope]');
    await expect(rows).toHaveCount(scoped.outOfScope.length);
    await expect(page.getByTestId('out-of-scope-rows')).toContainText(
      `범위 밖 질문 ${String(scoped.outOfScope.length)}개`,
    );
    await expect(page.getByTestId('out-of-scope-rows')).toContainText(OUT_OF_SCOPE_REASON);
    for (const question of scoped.outOfScope) {
      const row = page.locator(`[data-out-of-scope="${question.slug}"]`);
      await expect(row).toBeVisible();
      await expect(row).toContainText(question.text);
      await expect(row.locator('.pill')).toHaveText(outOfScopeTag(manifest.weeks.length));
      await expect(row.locator('a[data-genrank-link]')).toHaveAttribute(
        'href',
        question.genrankUrl,
      );
      // Greyed: --color-body, not the ink of the question titles.
      expect(await row.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(78, 89, 104)');
    }
    // The rows come after the question cards, not inside one.
    await expect(page.locator('details[data-question] [data-out-of-scope]')).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    // The landing's condensed case leaves the list to the audit page.
    await page.goto('/');
    await expect(page.locator('[data-out-of-scope]')).toHaveCount(0);
  });

  test('the no-gap line points below the questions only when the rows are there', async ({
    page,
  }) => {
    const listed = site.worklists.find(
      (w) => w.gaps.length === 0 && (w.outOfScope?.length ?? 0) > 0,
    );
    test.skip(listed === undefined, 'fixture has no listed no-gap case');
    if (listed === undefined) return;
    await page.goto(`/b/${listed.brand.id}/${listed.category.key}/`);
    await expect(page.getByTestId('no-gap')).toContainText('질문 목록 아래에 따로 적었습니다.');
    await expect(page.locator('[data-out-of-scope]')).toHaveCount(listed.outOfScopeQuestions);
  });

  test('the interval label and its range are separated by a space', async ({ page }) => {
    await page.goto(`${featuredAudit}q/${firstGap.question.slug}/`);
    const lines = await page
      .getByTestId('gap-compare')
      .locator('.compare-detail > span:has(a)')
      .allTextContents();
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line).toMatch(/^참고 구간 \d/);
  });

  test('question cards are the links; GenRank links open a new tab', async ({ page }, info) => {
    await page.goto('/');
    for (const card of await page.locator('[data-block="questions"] a[data-question]').all()) {
      const slug = (await card.getAttribute('data-question')) ?? '';
      await expect(card).toHaveAttribute('href', `${featuredAudit}q/${slug}/`);
    }
    await page.goto(featuredAudit);
    for (const out of await page.locator('[data-block="questions"] [data-genrank-link]').all()) {
      await expect(out).toHaveAttribute('target', '_blank');
    }
    // No underlined prose: links read as buttons, cards or bold quiet text.
    const underlined = await page
      .locator('main a')
      .evaluateAll(
        (links) =>
          links.filter((a) => getComputedStyle(a).textDecorationLine.includes('underline')).length,
      );
    expect(underlined).toBe(0);
    if (info.project.name === 'mobile-390') {
      const heights = await page
        .locator('[data-block="questions"] summary, [data-block="questions"] .btn')
        .evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().height));
      for (const height of heights) expect(height).toBeGreaterThanOrEqual(24);
    }
  });

  test('the answer card shows one answer with the brand as the empty slot', async ({
    page,
  }, info) => {
    const card = featured.answerCard;
    if (card === undefined) throw new Error('fixture featured worklist has no answer card');
    const question = featured.grid.find((row) => row.questionSlug === card.questionSlug);
    if (question === undefined) throw new Error('answer card question is not in the grid');
    for (const route of ['/', featuredAudit]) {
      await page.goto(route);
      const answer = page.getByTestId('answer-card');
      await expect(answer).toHaveCount(1);
      await expect(answer.locator('.ai-tag')).toHaveText(
        surfaceName(site.surfaces, card.surfaceId),
      );
      expect(await namesShown(answer.getByTestId('answer-question'))).toEqual([
        question.questionText.replace(/\s+/g, ''),
      ]);
      await expect(answer.locator('.answer-caption')).toHaveText(LISTED_CAPTION);
      const listed = answer.locator('[data-testid="answer-listed"] li:not(.listed-more)');
      expect(await namesShown(listed)).toEqual(
        card.listed.map((entry, index) => `${String(index + 1)}${entry.name}`.replace(/\s+/g, '')),
      );
      expect(await namesShown(answer.getByTestId('answer-slot'))).toEqual([
        `${featured.brand.name}빈칸`.replace(/\s+/g, ''),
      ]);
      // Each listed name that the site can place opens its GenRank.com brand page.
      for (const href of await listed
        .locator('a')
        .evaluateAll((links) => links.map((a) => a.getAttribute('href') ?? ''))) {
        expect(href).toMatch(/^https:\/\/www\.genrank\.com\/ko-kr\/e\//);
      }
      const block = answer.locator('xpath=ancestor::section[@data-block]');
      await expect(block.locator('[data-source-line]')).toContainText(manifest.editionLabel);
      await expect(block.locator('[data-source-line]')).toContainText(SOURCE_DERIVED);
    }
    if (info.project.name === 'mobile-390') {
      await page.goto('/');
      await fontsLoaded(page);
      const bottoms = await page
        .locator('[data-testid="answer-card"], [data-testid="big-number"]')
        .evaluateAll((nodes) =>
          nodes.map((node) => node.getBoundingClientRect().bottom + window.scrollY),
        );
      expect(bottoms).toHaveLength(2);
      for (const bottom of bottoms) expect(bottom).toBeLessThanOrEqual(844);
    }
  });

  test('a worklist without an answer card shows the big number alone', async ({ page }) => {
    const plain = site.worklists.find((w) => w.answerCard === undefined && w.grid.length > 0);
    if (plain === undefined) throw new Error('fixture has no worklist without an answer card');
    await page.goto(`/b/${plain.brand.id}/${plain.category.key}/`);
    await expect(page.getByTestId('answer-card')).toHaveCount(0);
    await expect(page.getByTestId('big-number')).toHaveCount(1);
  });

  test('question cards are named by question, verdict and a short chip summary', async ({
    page,
  }) => {
    const nameOf = (slug: string): { start: string; end: string } => {
      const row = featured.grid.find((r) => r.questionSlug === slug);
      if (row === undefined) throw new Error(`no row ${slug}`);
      const tally = rowWeekTally(row, featured.window.toWeek);
      return {
        start: row.questionText,
        end: rowWeekBrief({ ...tally, surfaceCount: site.surfaces.length }),
      };
    };
    const check = async (selector: string): Promise<void> => {
      const cards = await page.locator(selector).all();
      expect(cards.length).toBeGreaterThan(0);
      for (const card of cards) {
        const slug =
          (await card.getAttribute('data-question')) ??
          (await card.locator('xpath=..').getAttribute('data-question')) ??
          '';
        const { start, end } = nameOf(slug);
        await expect(card).toHaveAccessibleName(new RegExp(`^${RegExp.escape(start)}.*${end}$`));
        const name = await card.evaluate((node) => {
          const ids = (node.getAttribute('aria-labelledby') ?? '').split(' ');
          return ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
        });
        for (const surface of site.surfaces) expect(name).not.toContain(surface.name);
      }
    };
    await page.goto('/');
    await check('[data-block="questions"] a[data-question]');
    await page.goto(featuredAudit);
    await check('[data-block="questions"] details[data-question] > summary');
    // The chips keep their per-AI labels in the page text.
    await expect(
      page.locator('[data-block="questions"] details[data-question]').first().locator('.ai-chip'),
    ).toHaveCount(site.surfaces.length);
  });

  test('joined texts keep their spaces and the rank shows once', async ({ page }) => {
    await page.goto(featuredAudit);
    await expect(page.locator('[data-block="trend"] .facts dd').first()).toContainText(
      new RegExp(`\\S ${GENRANK_LINK}`),
    );
    const footerGap = await page
      .getByTestId('provenance')
      .locator('p')
      .first()
      .evaluate((line) => {
        const [, dot, edition] = Array.from(line.children);
        if (dot === undefined || edition === undefined) return 0;
        return edition.getBoundingClientRect().left - dot.getBoundingClientRect().right;
      });
    expect(footerGap).toBeGreaterThanOrEqual(3);
    await expect(page.getByTestId('genrank-rank')).toHaveCount(1);
    await expect(page.locator('[data-block="summary"] [data-genrank-number]')).toHaveCount(0);
  });

  test('the 4-week detail opens with the keyboard and holds a text table', async ({ page }) => {
    await page.goto(featuredAudit);
    const second = page.locator('details[data-question]').nth(1);
    const slug = (await second.getAttribute('data-question')) ?? '';
    const row = featured.grid.find((r) => r.questionSlug === slug);
    if (row === undefined) throw new Error('no second question');
    await expect(second).not.toHaveAttribute('open', '');
    await second.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(second).toHaveAttribute('open', '');
    const table = second.locator('table.weeks');
    await expect(table.locator('tbody tr')).toHaveCount(site.surfaces.length);
    const weeks = row.bySurface[0]?.weeks.length ?? 0;
    await expect(table.locator('thead th')).toHaveCount(weeks + 2);
    await expect(table.locator('tbody td[data-week-kind]')).toHaveCount(
      weeks * site.surfaces.length,
    );
    const first = row.bySurface[0];
    if (first !== undefined) {
      await expect(table.locator('tbody tr').first().locator('.weeks-sum')).toHaveText(
        `${String(first.count.k)}/${String(first.count.n)}`,
      );
    }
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

  test('no red anywhere on the redesigned pages', async ({ page }) => {
    for (const route of ['/', featuredAudit, `${featuredAudit}q/${firstGap.question.slug}/`]) {
      await page.goto(route);
      const offenders = await page.locator('body *').evaluateAll(
        (nodes, red) =>
          nodes
            .filter((n) => {
              const style = getComputedStyle(n);
              return [style.color, style.backgroundColor, style.borderTopColor].includes(red);
            })
            .map((n) => n.className),
        OLD_RED,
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
        // The note is either the source line's derived tail or, on pages not yet moved to the
        // single source line, the older full note.
        for (const note of await page.locator('[data-derived-note]').allInnerTexts()) {
          if (note !== DERIVED_TAG) expect(note).toContain(SOURCE_DERIVED);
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
    const auditHtml = `b/${featured.brand.id}/${featured.category.key}/index.html`;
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
        for (const file of [auditHtml, questionHtml]) {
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
