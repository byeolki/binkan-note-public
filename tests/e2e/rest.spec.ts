import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { ACTIONABLE_SHARE_DESCRIPTION_KO, MAX_ACTIONS } from '../../src/analysis/actions.ts';
import { pageCheckFetchLine } from '../../src/components/about-copy.ts';
import {
  GAP_MARK_LABEL,
  RANK_BAND_UNAVAILABLE,
  RANK_LEGEND,
  SEARCH_TOO_SHORT,
  changeCountsLine,
  gridMarkLabel,
  rankMove,
  rankMoveLine,
  SEARCH_EMPTY,
  actionTextBody,
  categoryMatchLead,
  textMentionsLine,
  uncoveredLead,
  uncoveredOutLink,
} from '../../src/components/copy.ts';
import {
  normalizedEditDistance,
  normalizeQuery,
  partialSearchKeys,
  searchKeys,
  type SearchIndex,
} from '../../src/components/search.ts';
import { gapVerdictFor, isGapMark } from '../../src/components/site-data.ts';
import type { BrandIndexEntry, DerivedSite, Worklist } from '../../src/contracts/types.ts';

const SITE_JSON = 'fixtures/snapshot/site-derived.json';
const SCREENS_DIR = 'test-results/screens';
const DESKTOP_FOLD = 800;
const PHONE = { width: 390, height: 844 };
const ABOUT_HEADINGS = [
  '화면의 숫자 읽는 법',
  '브랜드 언급 비율',
  '비교 브랜드 가운데 값',
  '격차 판정',
  '참고 구간',
  '4주 변화 판정',
  '순위 흔들림 범위',
  '인용 페이지 분류',
  '페이지 확인',
  '인용문과 키워드 태그',
  '방법론 연속성 표',
  '데이터 출처와 수집 기록',
  '데이터 이용 범위',
  '이 사이트를 만드는 데 쓴 도구',
];

const site = JSON.parse(readFileSync(SITE_JSON, 'utf8')) as DerivedSite;
const auditPath = (w: Pick<Worklist, 'brand' | 'category'>): string =>
  `/b/${w.brand.id}/${w.category.key}/`;
const coveredCategories = [...new Set(site.worklists.map((w) => w.category.key))];

function brandWhere(predicate: (brand: BrandIndexEntry) => boolean): BrandIndexEntry {
  const brand = site.brands.find(predicate);
  if (brand === undefined) throw new Error('fixture lacks a brand for this search case');
  return brand;
}

const singleBrand = brandWhere((b) => b.categories.length === 1);
const aliasBrand = brandWhere((b) => b.categories.length === 1 && b.aliases.length > 1);
const hostBrand = site.brands.find((b) => b.categories.length === 1 && b.websiteHosts.length > 0);
const multiBrand = brandWhere((b) => b.categories.length > 1);
const featured = site.worklists.find(
  (w) => w.brand.id === site.featured.entityId && w.category.key === site.featured.categoryKey,
);
if (featured === undefined || hostBrand === undefined) throw new Error('fixture incomplete');

function onlyAudit(brandId: string): string {
  const worklist = site.worklists.find((w) => w.brand.id === brandId);
  if (worklist === undefined) throw new Error(`no worklist for ${brandId}`);
  return auditPath(worklist);
}

/**
 * An action item reads title, 왜, 방법 in that order. Without `whyKo` the detail paragraph stands in;
 * without `howKo` the checklist keeps its "할 일" line.
 */
async function expectActionText(item: Locator, action: Worklist['actions'][number]): Promise<void> {
  await expect(item.locator('.action-head strong')).toHaveText(action.titleKo);
  if (action.whyKo === undefined) {
    await expect(item.locator('[data-action-detail]')).toHaveText(action.detailKo);
  } else {
    await expect(item.locator('[data-action-why]')).toHaveText(
      `왜: ${actionTextBody(action.whyKo, '왜')}`,
    );
    await expect(item.locator('[data-action-detail]')).toHaveCount(0);
  }
  if (action.howKo === undefined) {
    await expect(item.locator('[data-action-how]')).toHaveCount(0);
    return;
  }
  await expect(item.locator('[data-action-how]')).toHaveText(
    `방법: ${actionTextBody(action.howKo, '방법')}`,
  );
  await expect(item.locator('[data-next-step]')).toHaveCount(0);
  const order = await item.evaluate((node) =>
    [...node.querySelectorAll('.action-head strong, [data-action-why], [data-action-how]')].map(
      (el) => (el.matches('strong') ? 'title' : el.matches('[data-action-why]') ? 'why' : 'how'),
    ),
  );
  expect(order).toEqual(['title', 'why', 'how']);
}

/** Waits for the webfont, so a measurement does not depend on whether a subset had loaded. */
async function fontsLoaded(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

async function search(page: Page, query: string): Promise<void> {
  const input = page.locator('[data-search-input]').first();
  await input.fill(query);
  await input.press('Enter');
}

test.describe('search on /', () => {
  test('a brand name goes straight to its audit page', async ({ page }) => {
    await page.goto('/');
    await search(page, singleBrand.name);
    await expect(page).toHaveURL(onlyAudit(singleBrand.id));
  });

  test('an alias with other spacing goes to the audit page', async ({ page }) => {
    const alias = aliasBrand.aliases.find((a) => a !== aliasBrand.aliases[0]) ?? '';
    await page.goto('/');
    await search(page, alias);
    await expect(page).toHaveURL(onlyAudit(aliasBrand.id));
  });

  test('a website address finds the brand by host', async ({ page }) => {
    await page.goto('/');
    await search(page, `https://www.${hostBrand.websiteHosts[0] ?? ''}/menu`);
    await expect(page).toHaveURL(onlyAudit(hostBrand.id));
  });

  test('a brand in several categories asks which one', async ({ page }, info) => {
    await page.goto('/');
    await search(page, multiBrand.name);
    const item = page.locator(`[data-search-brand="${multiBrand.id}"]`);
    await expect(item).toBeVisible();
    await expect(page).toHaveURL('/');
    for (const category of multiBrand.categories) {
      await expect(item.locator(`[data-search-category="${category.key}"]`)).toHaveAttribute(
        'href',
        `/b/${multiBrand.id}/${category.key}/`,
      );
    }
    await page.screenshot({ path: `${SCREENS_DIR}/${info.project.name}-search-pick.png` });
  });

  test('typing shows matches before submitting', async ({ page }) => {
    await page.goto('/');
    await page.locator('[data-search-input]').first().fill(singleBrand.name.slice(0, 2));
    await expect(page.locator(`[data-search-brand="${singleBrand.id}"]`)).toBeVisible();
  });

  test('no match shows the uncovered state with category chips', async ({ page }, info) => {
    await page.goto('/');
    await search(page, 'qqzz없는브랜드');
    const box = page.getByTestId('uncovered');
    await expect(box).toContainText(uncoveredLead('qqzz없는브랜드', coveredCategories.length, 30));
    await expect(box.locator('[data-covered-category]')).toHaveCount(coveredCategories.length);
    for (const key of coveredCategories) {
      await expect(box.locator(`[data-covered-category="${key}"]`)).toHaveAttribute(
        'href',
        `/brands/#cat-${key}`,
      );
    }
    const out = box.getByRole('link', { name: uncoveredOutLink('qqzz없는브랜드') });
    await expect(out).toHaveAttribute('href', /^https:\/\/www\.genrank\.com\//);
    await expect(out).toHaveAttribute('target', '_blank');
    await page.screenshot({ path: `${SCREENS_DIR}/${info.project.name}-search-uncovered.png` });
  });

  test('a partly typed host matches live through its labels', async ({ page }) => {
    const host = hostBrand.websiteHosts[0] ?? '';
    const label = host.slice(0, host.indexOf('.'));
    await page.goto('/');
    // A different suffix than the stored host: only the labels before it can match.
    await page.locator('[data-search-input]').first().fill(`${label}.co`);
    await expect(page.locator(`[data-search-brand="${hostBrand.id}"]`)).toBeVisible();
  });

  test('a near miss asks about the closest covered brand first', async ({ page }) => {
    const near = `${singleBrand.name.slice(0, -1)}빵`;
    await page.goto('/');
    await search(page, near);
    const nearest = page.getByTestId('nearest');
    await expect(nearest).toContainText(`혹시 ${singleBrand.name}`);
    await expect(nearest).toContainText('찾으셨나요?');
    const order = await page
      .getByTestId('uncovered')
      .evaluate((box) => [...box.children].map((child) => child.className));
    expect(order.indexOf('uncovered-nearest')).toBeLessThan(order.indexOf('uncovered-lead'));
  });

  test('one character asks for two', async ({ page }) => {
    await page.goto('/');
    await search(page, singleBrand.name.slice(0, 1));
    await expect(page.getByTestId('too-short')).toHaveText(SEARCH_TOO_SHORT);
    await expect(page.getByTestId('uncovered')).toHaveCount(0);
  });

  test("a category name leads to that category's brands", async ({ page }) => {
    const group = site.worklists[0];
    if (group === undefined) throw new Error('fixture has no worklist');
    const word = group.category.nameKo.split(' ').at(-1) ?? '';
    await page.goto('/');
    await search(page, word);
    const box = page.getByTestId('category-match');
    await expect(box).toContainText(categoryMatchLead(word));
    await expect(box.locator(`[data-matched-category="${group.category.key}"]`)).toHaveAttribute(
      'href',
      `/brands/#cat-${group.category.key}`,
    );
    await expect(page.getByTestId('uncovered')).toHaveCount(0);
  });

  test('a brand match on a category word also shows the category link', async ({ page }) => {
    const group = site.worklists[0];
    if (group === undefined) throw new Error('fixture has no worklist');
    const word = group.category.nameKo.split(' ').at(-1) ?? '';
    const name = `${word}온`;
    // No fixture brand has a category word in its name, so one is added to the served index.
    await page.route('**/search-index.json', async (route) => {
      const response = await route.fetch();
      const index = (await response.json()) as SearchIndex;
      const base = index.entries[0];
      if (base === undefined) throw new Error('search index has no entry');
      const input = { name, aliases: [name], hosts: [] };
      const added = {
        ...base,
        id: 'ent-category-word',
        name,
        keys: searchKeys(input),
        partialKeys: partialSearchKeys(input),
        hosts: [],
      };
      await route.fulfill({ response, json: { ...index, entries: [...index.entries, added] } });
    });
    await page.goto('/');
    await search(page, word);
    await expect(page.locator('[data-search-brand="ent-category-word"]')).toBeVisible();
    const box = page.getByTestId('category-match');
    await expect(box).toContainText(categoryMatchLead(word));
    await expect(box.locator(`[data-matched-category="${group.category.key}"]`)).toHaveCount(1);
    await expect(page).toHaveURL('/');
  });

  test('an empty submit asks for a name or address', async ({ page }) => {
    await page.goto('/');
    await page.locator('[data-search-input]').first().press('Enter');
    await expect(page.getByTestId('search-empty')).toHaveText(SEARCH_EMPTY);
    await expect(page).toHaveURL('/');
  });

  test('/brands?q= runs the search with JavaScript on', async ({ page }) => {
    await page.goto(`/brands/?q=${encodeURIComponent(multiBrand.name)}`);
    await expect(page.locator(`[data-search-brand="${multiBrand.id}"]`)).toBeVisible();
  });

  test('search helpers: normalization and edit distance', () => {
    expect(normalizeQuery('https://www.Example-Shop.co.kr/menu?x=1')).toBe('exampleshopcokr');
    expect(normalizeQuery(' 구름 다방 ')).toBe('구름다방');
    expect(normalizedEditDistance('달빛제과', '달빛제과')).toBe(0);
    expect(normalizedEditDistance('달빛제빵', '달빛제과')).toBe(0.25);
    expect(normalizedEditDistance('', '')).toBe(0);
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('/brands lists every covered brand by category', async ({ page }, info) => {
    await page.goto('/brands/');
    for (const key of coveredCategories) {
      const group = page.locator(`#cat-${key}`);
      const worklists = site.worklists.filter((w) => w.category.key === key);
      await expect(group.locator('[data-covered-brand]')).toHaveCount(worklists.length);
      for (const worklist of worklists) {
        await expect(
          group.locator(`[data-covered-brand="${worklist.brand.id}"] a`),
        ).toHaveAttribute('href', auditPath(worklist));
      }
    }
    const chips = page.getByTestId('category-chips');
    for (const key of coveredCategories) {
      await expect(chips.locator(`[data-category-chip="${key}"]`)).toHaveAttribute(
        'href',
        `#cat-${key}`,
      );
    }
    await page.screenshot({
      path: `${SCREENS_DIR}/${info.project.name}-brands.png`,
      fullPage: true,
    });
  });

  test('the checklist print button needs JavaScript and stays hidden without it', async ({
    page,
  }) => {
    await page.goto(`${auditPath(featured)}actions/`);
    await expect(page.locator('[data-print-button]')).toBeHidden();
  });

  test('the landing search form submits to /brands', async ({ page }) => {
    await page.goto('/');
    await search(page, singleBrand.name);
    await expect(page).toHaveURL(/\/brands\/\?q=/);
    await expect(page.locator(`[data-covered-brand="${singleBrand.id}"]`).first()).toBeVisible();
  });
});

test.describe('checklist page', () => {
  for (const worklist of site.worklists) {
    test(`${auditPath(worklist)}actions/`, async ({ page, request }) => {
      await page.goto(`${auditPath(worklist)}actions/`);
      const items = page.locator('[data-action]');
      await expect(items).toHaveCount(Math.min(worklist.actions.length, MAX_ACTIONS));
      await expect(page.getByText('권하지 않는 방법')).toBeVisible();
      const levels = await page
        .locator('main :is(h1, h2, h3, h4, h5, h6)')
        .evaluateAll((nodes) => nodes.map((node) => Number(node.tagName.slice(1))));
      for (const [index, level] of levels.entries()) {
        if (index > 0)
          expect(level, `heading ${String(index)}`).toBeLessThanOrEqual(
            (levels[index - 1] ?? 0) + 1,
          );
      }
      if (worklist.actions.length === 0) {
        await expect(page.getByTestId('no-actions')).toBeVisible();
        return;
      }
      await expect(page.getByTestId('checklist-link')).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 2, name: '할 수 있는 일' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: '인쇄하기' })).toBeVisible();
      for (const action of worklist.actions) {
        const item = page.locator(`[data-action="${action.id}"]`);
        await expectActionText(item, action);
        await expect(item.locator('details.evidence')).toHaveAttribute('open', '');
        await expect(item.locator('details.evidence summary')).toHaveText(
          `근거 ${String(action.evidenceCount)}건 보기`,
        );
        const itemText = (await item.textContent()) ?? '';
        expect(itemText.split('그 답변에 나온 경쟁').length - 1).toBe(
          action.rivals.length > 0 ? 1 : 0,
        );
        const slugs = [...new Set(action.evidence.map((ref) => ref.questionSlug))];
        await expect(item.locator('[data-evidence-question]')).toHaveCount(slugs.length);
        for (const href of await item
          .locator('[data-evidence-question] a')
          .evaluateAll((links) => links.map((a) => a.getAttribute('href') ?? ''))) {
          expect(href).toMatch(/#sources$/);
          const response = await request.get(href.replace(/#.*$/, ''));
          expect(response.status(), href).toBe(200);
          expect(await response.text()).toContain('id="sources"');
        }
      }
    });
  }

  test('the audit "할 수 있는 일" block reads title, 왜, 방법 like the checklist', async ({
    page,
  }) => {
    await page.goto(auditPath(featured));
    for (const action of featured.actions) {
      await expectActionText(page.locator(`[data-action="${action.id}"]`), action);
    }
  });

  test('the checklist finding block keeps a gap above the next paragraph', async ({ page }) => {
    await page.goto(`${auditPath(featured)}actions/`);
    const gap = await page.locator('.checklist-finding').evaluate((block) => {
      const next = block.nextElementSibling;
      if (next === null) return 0;
      return next.getBoundingClientRect().top - block.getBoundingClientRect().bottom;
    });
    expect(gap).toBeGreaterThanOrEqual(12);
  });

  test('each checkbox sits in the gutter beside its item and draws a tick when checked', async ({
    page,
  }) => {
    await page.goto(`${auditPath(featured)}actions/`);
    const item = page.locator('[data-action]').first();
    const box = item.locator('.tick-box');
    const title = item.locator('.action-head strong');
    const boxRect = await box.boundingBox();
    const titleRect = await title.boundingBox();
    expect(boxRect).not.toBeNull();
    expect(titleRect).not.toBeNull();
    if (boxRect === null || titleRect === null) return;
    expect(boxRect.x + boxRect.width).toBeLessThan(titleRect.x);
    expect(await box.evaluate((el) => getComputedStyle(el).backgroundImage)).toBe('none');
    await box.check();
    expect(await box.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain('svg');
    expect(await box.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
      'rgb(20, 24, 26)',
    );
  });

  test('the audit page links to its checklist', async ({ page }) => {
    await page.goto(auditPath(featured));
    await expect(page.getByTestId('checklist-link')).toHaveAttribute(
      'href',
      `${auditPath(featured)}actions/`,
    );
  });

  test('print hides navigation, turns text black and leaves fields to fill in', async ({
    page,
  }, info) => {
    await page.goto(`${auditPath(featured)}actions/`);
    await page.screenshot({
      path: `${SCREENS_DIR}/${info.project.name}-checklist.png`,
      fullPage: true,
    });
    await page.emulateMedia({ media: 'print' });
    for (const nav of await page.locator('nav').all()) await expect(nav).toBeHidden();
    await expect(page.locator('[data-print-button]')).toBeHidden();
    await expect(page.locator('.provenance-routes')).toBeHidden();
    await expect(page.getByTestId('provenance')).toContainText('출처: GenRank.com');
    await expect(page.getByTestId('provenance')).toContainText(site.manifest.editionLabel);
    const items = page.locator('[data-action]');
    const count = await items.count();
    await expect(page.locator('[data-action] .tick-box')).toHaveCount(count);
    for (const box of await page.locator('[data-action] .tick-box').all()) {
      await expect(box).toBeVisible();
    }
    for (const fields of await page.locator('[data-action] .print-fields').all()) {
      await expect(fields).toBeVisible();
      await expect(fields).toContainText('담당');
      await expect(fields).toContainText('기한');
    }
    for (const action of featured.actions) {
      await expectActionText(page.locator(`[data-action="${action.id}"]`), action);
    }
    const summary = page.locator('[data-action] details.evidence summary').first();
    expect((await summary.innerText()).trim()).toMatch(/^근거 \d+건$/);
    // Built without SITE_URL, so a site-relative link prints no address rather than a bare path.
    const evidenceLink = page.locator('[data-evidence-question] a').first();
    await expect(evidenceLink).not.toHaveAttribute('data-print-href', /./);
    await expect(evidenceLink).toBeHidden();
    const shown = page.locator('[data-url-shown]').first();
    expect(await shown.evaluate((a) => getComputedStyle(a, '::after').content)).toBe('none');
    const colors = await page
      .locator('main *')
      .evaluateAll((nodes) => [...new Set(nodes.map((n) => getComputedStyle(n).color))]);
    expect(colors).toEqual(['rgb(0, 0, 0)']);
    await page.screenshot({
      path: `${SCREENS_DIR}/${info.project.name}-checklist-print.png`,
      fullPage: true,
    });
  });

  test('print hides the search on the landing page', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.search').first()).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    for (const box of await page.locator('.search').all()) await expect(box).toBeHidden();
  });
});

test.describe('/about', () => {
  test('defines every formula and shows the continuity table', async ({ page }, info) => {
    await page.goto('/about/');
    for (const heading of ABOUT_HEADINGS) {
      await expect(page.getByRole('heading', { level: 2, name: heading, exact: true })).toHaveCount(
        1,
      );
    }
    const continuity = page.getByTestId('continuity-table');
    await expect(continuity.locator('tbody tr')).toHaveCount(5);
    for (const version of ['4.x', '7.0', '7.1', '7.2']) {
      await expect(continuity).toContainText(version);
    }
    await expect(page.getByTestId('actionability-table').locator('tbody tr')).toHaveCount(11);
    await expect(page.locator('#change')).toContainText('완전히 갈릴 때만');
    await expect(page.locator('#change')).toContainText('8주 모두 답이 있는 질문만');
    // The change section names the audit page's rate label as it is shown there.
    await expect(page.locator('#change')).toContainText('위 "언급 비율"의 답변 수');
    await expect(page.locator('main')).not.toContainText('질문 전체에서 언급');
    await expect(page.locator('main')).not.toContainText('중앙값');
    await expect(page.getByTestId('page-check-limits')).toContainText(pageCheckFetchLine());
    await expect(page.getByTestId('actionable-share-description')).toHaveText(
      ACTIONABLE_SHARE_DESCRIPTION_KO,
    );
    const guide = page.getByTestId('reading-guide');
    for (const href of await guide
      .locator('a')
      .evaluateAll((links) => links.map((a) => a.getAttribute('href') ?? ''))) {
      await expect(page.locator(href)).toHaveCount(1);
    }
    await expect(page.getByTestId('benchmark-grid-marker')).toContainText(
      '윗줄은 비고 아랫줄은 찬 주가 격차 답변',
    );
    await expect(page.getByTestId('tools-used')).toContainText('Claude Code');
    await expect(page.getByTestId('tools-used')).not.toContainText('작성 예정');
    await expect(page.locator('#provenance')).toContainText(site.manifest.provenance.runId);
    for (const route of site.manifest.provenance.routes) {
      await expect(page.locator('#provenance')).toContainText(route.route);
    }
    await page.screenshot({
      path: `${SCREENS_DIR}/${info.project.name}-about.png`,
      fullPage: true,
    });
  });
});

/**
 * Labels that overlap the line segment next to their point or any point marker. Runs in the page;
 * the segment is sampled because the line is straight between neighbouring points.
 */
function labelCrossings(svg: SVGSVGElement): string[] {
  const SAMPLES = 40;
  const centres = [...svg.querySelectorAll('circle.rank-point')].map((node) => {
    const circle = node as SVGCircleElement;
    return { x: circle.cx.baseVal.value, y: circle.cy.baseVal.value, r: circle.r.baseVal.value };
  });
  const labels = [...svg.querySelectorAll<SVGTextElement>('[data-rank-label]')];
  const problems: string[] = [];
  for (const [index, label] of labels.entries()) {
    const box = label.getBBox();
    const inside = (px: number, py: number): boolean =>
      px >= box.x && px <= box.x + box.width && py >= box.y && py <= box.y + box.height;
    const isFirst = index === 0 && labels.length > 1;
    const [from, to] = isFirst ? [centres[0], centres[1]] : [centres.at(-1), centres.at(-2)];
    if (from !== undefined && to !== undefined) {
      for (let step = 0; step <= SAMPLES; step += 1) {
        const t = step / SAMPLES;
        if (inside(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t)) {
          problems.push(`${label.textContent ?? ''} crosses the line`);
          break;
        }
      }
    }
    for (const c of centres) {
      const nearestX = Math.max(box.x, Math.min(c.x, box.x + box.width));
      const nearestY = Math.max(box.y, Math.min(c.y, box.y + box.height));
      if (Math.hypot(c.x - nearestX, c.y - nearestY) < c.r) {
        problems.push(`${label.textContent ?? ''} touches a point`);
      }
    }
  }
  return problems;
}

test.describe('audit page header', () => {
  for (const worklist of site.worklists) {
    test(`rank history and change counts on ${auditPath(worklist)}`, async ({ page }) => {
      await page.goto(auditPath(worklist));
      const history = page.getByTestId('rank-history');
      await expect(history).toBeVisible();
      const ranked = worklist.rankSeries.filter((p) => p.rank !== null).length;
      await expect(history.locator('circle.rank-point')).toHaveCount(ranked);
      await expect(history.locator('.rank-table td')).toHaveCount(worklist.rankSeries.length);
      const move = rankMove(worklist.rankSeries, worklist.rankNoiseBand);
      await expect(page.getByTestId('rank-move')).toHaveText(
        move === null || worklist.rankNoiseBand === null
          ? RANK_BAND_UNAVAILABLE
          : rankMoveLine(move, worklist.rankNoiseBand),
      );
      // The component draws the band whenever last week's rank and the band are known.
      const previousRank = worklist.rankSeries.at(-2)?.rank ?? null;
      const hasBand = worklist.rankNoiseBand !== null && previousRank !== null;
      await expect(history.locator('[data-rank-band]')).toHaveCount(hasBand ? 1 : 0);
      if (hasBand) await expect(history.locator('.rank-legend')).toContainText(RANK_LEGEND);
      if (ranked > 0) {
        const labels = history.locator('[data-rank-label]');
        await expect(labels).toHaveCount(ranked > 1 ? 2 : 1);
        const boxes = await labels.evaluateAll((nodes) =>
          nodes.map((node) => {
            const box = (node as SVGGraphicsElement).getBBox();
            const svg = (node as SVGGraphicsElement).ownerSVGElement?.viewBox.baseVal;
            return { top: box.y, bottom: box.y + box.height, height: svg?.height ?? 0 };
          }),
        );
        for (const box of boxes) {
          expect(box.top).toBeGreaterThanOrEqual(0);
          expect(box.bottom).toBeLessThanOrEqual(box.height);
        }
        const crossings = await history.locator('svg.rank-chart').evaluate(labelCrossings);
        expect(crossings).toEqual([]);
      }
      if (worklist.notes.length + worklist.change.notes.length > 0) {
        await expect(
          page
            .locator('.facts [data-testid="change-notes"]')
            .getByText('최근 4주와 그 전 4주를 비교할 때 참고'),
        ).toBeVisible();
      }
      await expect(page.getByTestId('change-counts')).toHaveText(changeCountsLine(worklist.change));
    });
  }

  test('the featured rank move reads as inside the band', async ({ page }) => {
    await page.goto(auditPath(featured));
    await expect(page.getByTestId('rank-move')).toContainText('이번 주 순위 변화는 흔들림 범위 안');
  });

  test('the audit header leads with the gaps button and sets the chart beside the facts', async ({
    page,
  }, info) => {
    await page.goto(auditPath(featured));
    const fills = await page
      .locator('.jump-link')
      .evaluateAll((links) => links.map((link) => getComputedStyle(link).backgroundColor));
    expect(fills).toEqual(['rgb(20, 24, 26)', 'rgb(255, 255, 255)']);
    test.skip(info.project.name !== 'desktop-1280', 'two columns from 64rem only');
    const boxes = await page.locator('.brand-header').evaluate((header) => {
      const box = (selector: string): DOMRect | undefined =>
        header.querySelector(selector)?.getBoundingClientRect();
      const facts = box('.facts');
      const chart = box('.rank-history');
      if (facts === undefined || chart === undefined) return undefined;
      return {
        factsRight: facts.right,
        factsTop: facts.top,
        chartLeft: chart.left,
        chartTop: chart.top,
      };
    });
    expect(boxes).toBeDefined();
    if (boxes === undefined) return;
    expect(boxes.chartLeft).toBeGreaterThan(boxes.factsRight);
    expect(Math.abs(boxes.chartTop - boxes.factsTop)).toBeLessThan(2);
  });
});

test.describe('grid rival side', () => {
  const gapRow = featured.grid.find((row) =>
    featured.gaps.some((gap) => gap.question.slug === row.questionSlug),
  );
  if (gapRow === undefined) throw new Error('featured case has no gap row');
  const gapSurface = gapRow.bySurface.find((s) =>
    s.weeks.some((w) => w.state === 'not_mentioned' && w.rivalNamed === true),
  );
  if (gapSurface?.rivalCount === undefined) throw new Error('gap row has no gap-answer cell');
  const gapWeek = gapSurface.weeks.find((w) => w.state === 'not_mentioned' && w.rivalNamed);
  const surfaceLabel = site.surfaces.find((s) => s.id === gapSurface.surfaceId)?.name ?? '';
  if (gapWeek === undefined) throw new Error('unreachable');

  test('a gap row shows the comparison side as a second row of marks', async ({ page }, info) => {
    await page.goto(auditPath(featured));
    const legend = page.getByTestId('grid-legend-rival');
    await expect(legend).toBeVisible();
    await expect(legend).toContainText(`윗줄 ${featured.brand.name}:`);
    await expect(legend.getByRole('link', { name: '비교 브랜드' })).toHaveAttribute(
      'href',
      '/about/#benchmark',
    );
    if (info.project.name === 'desktop-1280') {
      await fontsLoaded(page);
      const lines = await legend.evaluate((el) => {
        const lineHeight = Number.parseFloat(getComputedStyle(el).lineHeight);
        return Math.round(el.getBoundingClientRect().height / lineHeight);
      });
      expect(lines, 'legend fits one line at 1280px').toBe(1);
    }
    const row = page.locator(`[data-grid-row="${gapRow.questionSlug}"]`);
    const label = gridMarkLabel(surfaceLabel, gapWeek);
    expect(label).toContain('이 브랜드 없음, 비교 브랜드 나옴');
    const mark = row.getByRole('img', { name: label, exact: true });
    await expect(mark).toBeVisible();
    await expect(mark).toHaveClass(/mark-not_mentioned/u);
    await expect(mark).toHaveClass(/mark-gap/u);
    // Red only where the brand was missing, a comparison brand was named and the question has a
    // gap verdict; every other week keeps a plain mark.
    const gapMarks = featured.grid.reduce((total, gridRow) => {
      const verdict = gapVerdictFor(featured, gridRow.questionSlug);
      return (
        total +
        gridRow.bySurface.flatMap((s) => s.weeks).filter((w) => isGapMark(verdict, w)).length
      );
    }, 0);
    expect(gapMarks).toBeGreaterThan(0);
    await expect(page.locator('[data-block="grid"] tbody .mark-gap')).toHaveCount(gapMarks);
    await expect(page.locator('[data-block="grid"] .marks-rival .mark-gap')).toHaveCount(0);
    await expect(legend.getByTestId('grid-legend-gap')).toHaveText(GAP_MARK_LABEL);
    const cell = mark.locator('xpath=ancestor::td');
    const weekIndex = gapSurface.weeks.indexOf(gapWeek);
    // The same week in the comparison row is filled, drawn and not announced twice.
    const rivalMark = cell.locator('.marks-rival .mark').nth(weekIndex);
    await expect(rivalMark).toHaveClass(/mark-mentioned/u);
    await expect(cell.locator('.marks-rival')).toHaveAttribute('aria-hidden', 'true');
    await expect(cell.locator('.marks-rival .mark-mentioned')).toHaveCount(
      gapSurface.rivalCount?.k ?? -1,
    );
    await expect(cell.locator(`[data-brand-count="${String(gapSurface.count.k)}"]`)).toHaveText(
      `4주 중 ${String(gapSurface.count.k)}회`,
    );
    await expect(
      cell.locator(`[data-rival-count="${String(gapSurface.rivalCount?.k)}"]`),
    ).toHaveText(`비교 브랜드 ${String(gapSurface.rivalCount?.k)}회`);
    await expect(page.getByTestId('grid-lead')).toBeVisible();
    await expect(page.getByTestId('grid-lead')).toContainText('4주 중');
    await expect(page.getByTestId('grid-lead')).toHaveAttribute('aria-hidden', 'true');
    if (info.project.name === 'mobile-390') {
      // The card layout names the surface above its marks, so the same mark reads in place.
      await expect(cell.locator('.cell-surface')).toHaveText(surfaceLabel);
      // Legend swatches sit level with the first line of their text.
      const offsets = await legend.locator('.legend-group').evaluateAll((groups) =>
        groups.map((group) => {
          const text = group.firstElementChild?.getBoundingClientRect();
          const swatch = group.querySelector('.mark')?.getBoundingClientRect();
          if (text === undefined || swatch === undefined) return Number.POSITIVE_INFINITY;
          return Math.abs(swatch.top + swatch.height / 2 - (text.top + text.height / 2));
        }),
      );
      for (const offset of offsets) expect(offset).toBeLessThanOrEqual(2);
    }
  });

  test('the question strip shows both sides per week', async ({ page }) => {
    await page.goto(`${auditPath(featured)}q/${gapRow.questionSlug}/`);
    await expect(page.getByTestId('strip-rival-explainer')).toBeVisible();
    await expect(page.getByTestId('strip-rival-explainer')).toContainText(
      `윗칸은 ${featured.brand.name}, 아랫칸은 비교 브랜드입니다.`,
    );
    await expect(
      page.getByTestId('strip-rival-explainer').getByRole('link', { name: '비교 브랜드' }),
    ).toHaveAttribute('href', '/about/#benchmark');
    const total = page.locator(
      `.strip-total[data-rival-count="${String(gapSurface.rivalCount?.k)}"]`,
    );
    await expect(total.first()).toBeVisible();
    const stripRow = page.locator('table.strip tbody tr', {
      has: page.locator('th', { hasText: surfaceLabel }),
    });
    await expect(stripRow.locator('.strip-total')).toHaveText(
      `4주 중 ${String(gapSurface.count.k)}회 · 비교 브랜드 ${String(gapSurface.rivalCount?.k)}회`,
    );
    const weekIndex = gapSurface.weeks.indexOf(gapWeek);
    const weekCell = stripRow.locator('.strip-cell').nth(weekIndex);
    await expect(weekCell.locator('.strip-state')).toHaveText('비교 브랜드만 나옴');
    await expect(weekCell.locator('.marks-rival .mark')).toHaveClass(/mark-mentioned/u);
    await expect(weekCell.locator('.strip-marks > .mark')).toHaveClass(/mark-gap/u);
    const verdict = gapVerdictFor(featured, gapRow.questionSlug);
    const stripGaps = gapRow.bySurface
      .flatMap((s) => s.weeks)
      .filter((w) => isGapMark(verdict, w)).length;
    await expect(page.locator('table.strip .mark-gap')).toHaveCount(stripGaps);
  });
});

test.describe('question page layout', () => {
  const gap = featured.gaps.find((g) => g.quotes.length > 0 && g.sources.graphFallback !== null);
  if (gap === undefined) throw new Error('featured case has no gap with quotes and a domain table');
  const path = `${auditPath(featured)}q/${gap.question.slug}/`;

  test('quotes sit in a wash well and the domain table right-aligns its counts', async ({
    page,
  }) => {
    await page.goto(path);
    const well = page.locator('[data-block="quotes"] .quote-list .quote-wrap').first();
    expect(await well.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
      'rgb(244, 246, 246)',
    );
    const quote = well.locator('blockquote');
    expect(await quote.evaluate((el) => getComputedStyle(el).borderInlineStartWidth)).toBe('0px');
    const aligns = await page
      .locator('[data-testid="graph-fallback"] tbody td')
      .evaluateAll((cells) => [...new Set(cells.map((cell) => getComputedStyle(cell).textAlign))]);
    expect(aligns).toEqual(['right']);
  });

  test('the strip shows state words only where four weeks of them fit', async ({ page }, info) => {
    await page.goto(path);
    const width = await page
      .locator('table.strip .strip-state')
      .first()
      .evaluate((el) => el.getBoundingClientRect().width);
    if (info.project.name === 'desktop-1280') expect(width).toBeGreaterThan(1);
    else expect(width).toBeLessThanOrEqual(1);
  });
});

// Stands in for the wider Hangul fallback fonts on Linux, Windows and many Android phones, which
// pushed the question page's week strip 61px past a 390px screen and the landing's first grid row
// 27px further down in CI.
const WIDER_TEXT =
  "* { font-family: AppleMyungjo, 'Noto Serif CJK KR', serif !important; letter-spacing: 0.04em !important; }";

test.describe('wider fallback fonts', () => {
  const firstGap = featured.gaps[0];
  if (firstGap === undefined) throw new Error('featured case has no gap');

  test('the week strip and the grid still fit without sideways scroll', async ({ page }) => {
    for (const [path, selector] of [
      [`${auditPath(featured)}q/${firstGap.question.slug}/`, '.strip-scroll'],
      [auditPath(featured), '.grid-scroll'],
    ] as const) {
      await page.goto(path);
      await page.addStyleTag({ content: WIDER_TEXT });
      const overflow = await page
        .locator(selector)
        .evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(overflow, `${selector} scrolls sideways on ${path}`).toBeLessThanOrEqual(0);
    }
  });

  // The 1024 case is where the wider font ran the top-right link into the badge before the
  // breakpoint moved to 66rem; 1056 is the first width that places the link there.
  test('the GenRank link never covers the verdict badge or the question', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'one run sets its own widths');
    for (const width of [640, 768, 928, 1024, 1056]) {
      await page.setViewportSize({ width, height: 900 });
      for (const path of ['/', auditPath(featured)]) {
        for (const font of ['default', 'wider'] as const) {
          await page.goto(path);
          if (font === 'wider') await page.addStyleTag({ content: WIDER_TEXT });
          await fontsLoaded(page);
          const rows = await page
            .locator('[data-block="grid"] tbody .grid-question')
            .evaluateAll((cells) => {
              const meets = (a: DOMRect, b: DOMRect): boolean =>
                a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
              return cells.map((cell) => {
                const link = cell.querySelector('.genrank-out')?.getBoundingClientRect();
                const badge = cell.querySelector('.verdict')?.getBoundingClientRect();
                const lines = [...(cell.querySelector('.question-link')?.getClientRects() ?? [])];
                if (link === undefined) return 'no link';
                if (badge !== undefined && meets(link, badge)) return 'covers the badge';
                if (lines.some((line) => meets(link, line))) return 'covers the question';
                return 'clear';
              });
            });
          expect(rows.length, `grid rows on ${path}`).toBeGreaterThan(0);
          expect(
            rows.filter((row) => row !== 'clear'),
            `${path} at ${String(width)}px, ${font} font`,
          ).toEqual([]);
        }
      }
    }
  });

  test('a card puts the GenRank link on its badge line, not on a line of its own', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'one run sets its own width');
    await page.setViewportSize({ width: 768, height: 900 });
    await page.goto('/');
    await page.addStyleTag({ content: WIDER_TEXT });
    await fontsLoaded(page);
    const cell = page.locator('[data-block="grid"] tbody .grid-question:has(> .verdict)').first();
    const badge = await cell.locator('.verdict').boundingBox();
    const link = await cell.locator('.genrank-out').boundingBox();
    expect(badge).not.toBeNull();
    expect(link).not.toBeNull();
    if (badge === null || link === null) return;
    expect(link.y).toBeLessThan(badge.y + badge.height);
  });
});

test.describe('landing first screen and 404', () => {
  const firstGapSlug = featured.gaps[0]?.question.slug ?? '';

  for (const font of ['default', 'wider'] as const) {
    test(`the first grid row is visible at 1280x800 with the ${font} font`, async ({
      page,
    }, info) => {
      test.skip(info.project.name !== 'desktop-1280', 'desktop fold only');
      await page.goto('/');
      if (font === 'wider') await page.addStyleTag({ content: WIDER_TEXT });
      await fontsLoaded(page);
      const firstRow = page.locator('[data-block="grid"] tbody tr').first();
      const top = await firstRow.evaluate(
        (row) => row.getBoundingClientRect().top + window.scrollY,
      );
      expect(top).toBeLessThan(DESKTOP_FOLD);
      // Every count line of every cell in the row, not just the row's top. Grids without a
      // comparison side render `.cell-text` only, so both are measured.
      const { measured, countsBottom } = await firstRow.evaluate((row) => {
        const bottoms = [...row.querySelectorAll('.cell-count, .cell-text')].map(
          (count) => count.getBoundingClientRect().bottom + window.scrollY,
        );
        return { measured: bottoms.length, countsBottom: Math.max(...bottoms) };
      });
      expect(measured).toBeGreaterThan(0);
      info.annotations.push({
        type: 'counts-bottom',
        description: `${font}: ${String(countsBottom)}`,
      });
      expect(countsBottom).toBeLessThan(DESKTOP_FOLD);
    });
  }

  // Below 40rem the case head carries a copy of the first grid card, the one place its marks can
  // reach a phone's first screen without reordering the page. Touch screens get 44px brand links.
  test('at 390x844 the first grid row marks are in the first screen', async ({
    browser,
    baseURL,
  }, info) => {
    test.skip(info.project.name !== 'mobile-390', 'phone first screen only');
    for (const hasTouch of [false, true]) {
      for (const font of ['default', 'wider'] as const) {
        const context = await browser.newContext({
          ...(baseURL === undefined ? {} : { baseURL }),
          viewport: PHONE,
          hasTouch,
          isMobile: hasTouch,
        });
        const page = await context.newPage();
        await page.goto('/');
        if (font === 'wider') await page.addStyleTag({ content: WIDER_TEXT });
        await fontsLoaded(page);
        const label = `${font} font${hasTouch ? ', touch' : ''}`;
        const firstRow = page.locator('[data-block="grid"] tbody tr').first();
        const preview = page.getByTestId('row-preview');
        await expect(preview).toBeVisible();
        await expect(preview).toHaveAttribute(
          'data-preview-row',
          (await firstRow.getAttribute('data-grid-row')) ?? '',
        );
        const markClasses = (row: Locator): Promise<string[]> =>
          row
            .locator('.marks:not(.marks-rival) .mark')
            .evaluateAll((marks) => marks.map((mark) => mark.className));
        expect(await markClasses(preview), label).toEqual(await markClasses(firstRow));
        const markBottom = await preview
          .locator('.mark')
          .first()
          .evaluate((mark) => mark.getBoundingClientRect().bottom + window.scrollY);
        info.annotations.push({
          type: 'preview-mark-bottom',
          description: `${label}: ${String(markBottom)}`,
        });
        expect(markBottom, label).toBeLessThanOrEqual(PHONE.height);
        await context.close();
      }
    }
  });

  test('the first-row preview stays out of the desktop page and the accessibility tree', async ({
    page,
  }, info) => {
    await page.goto('/');
    const preview = page.getByTestId('row-preview');
    await expect(preview).toHaveAttribute('aria-hidden', 'true');
    await expect(preview.locator('a, button, [tabindex]')).toHaveCount(0);
    if (info.project.name === 'desktop-1280') await expect(preview).toBeHidden();
  });

  test('the sample banner stands out from the page by weight and an ink rule', async ({ page }) => {
    await page.goto('/');
    const banner = page.getByTestId('sample-banner');
    await expect(banner).toBeVisible();
    const style = await banner.evaluate((el) => {
      const computed = getComputedStyle(el);
      return {
        weight: computed.fontWeight,
        borderWidth: computed.borderBottomWidth,
        borderColor: computed.borderBottomColor,
      };
    });
    expect(style).toEqual({ weight: '600', borderWidth: '1px', borderColor: 'rgb(20, 24, 26)' });
  });

  test('no page scrolls sideways at 320px', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'one run sets its own width');
    await page.setViewportSize({ width: 320, height: 640 });
    const measure = (): Promise<number> =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
    for (const path of [
      '/',
      auditPath(featured),
      `${auditPath(featured)}q/${firstGapSlug}/`,
      `${auditPath(featured)}actions/`,
    ]) {
      await page.goto(path);
      expect(await measure(), `sideways scroll on ${path} at 320px`).toBeLessThanOrEqual(0);
    }
    // The wider font's letter spacing once pushed the landing search row 3px past the edge.
    await page.goto('/');
    await page.addStyleTag({ content: WIDER_TEXT });
    await fontsLoaded(page);
    expect(await measure(), 'sideways scroll on / at 320px, wider font').toBeLessThanOrEqual(0);
  });

  test('404 offers search and the covered-brand list', async ({ page }) => {
    await page.goto('/no-such-page/');
    await expect(page.locator('[data-search-input]')).toBeVisible();
    await expect(page.getByTestId('not-found-brands')).toHaveAttribute('href', '/brands/');
  });
});

test.describe('remaining screens', () => {
  test('the 404 stacks its search under the sentence instead of a hero column', async ({
    page,
  }) => {
    await page.goto('/no-such-page/');
    const sentence = await page.locator('.not-found .sub-headline').boundingBox();
    const search = await page.locator('.not-found .search').boundingBox();
    expect(sentence).not.toBeNull();
    expect(search).not.toBeNull();
    if (sentence === null || search === null) return;
    expect(search.y).toBeGreaterThan(sentence.y + sentence.height - 1);
  });

  test('/brands shows each name first and its rank at the row end', async ({ page }) => {
    await page.goto('/brands/');
    const row = page.locator('[data-covered-brand]').first();
    const name = await row.locator('a').boundingBox();
    const rank = await row.locator('.brand-rank').boundingBox();
    expect(name).not.toBeNull();
    expect(rank).not.toBeNull();
    if (name === null || rank === null) return;
    expect(rank.x).toBeGreaterThan(name.x + name.width);
  });

  test('the limits box sets its title beside the list from 64rem', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'two columns from 64rem only');
    await page.goto('/about/');
    const limits = page.getByTestId('limits');
    const title = await limits.locator('h2').boundingBox();
    const list = await limits.locator('ul').boundingBox();
    expect(title).not.toBeNull();
    expect(list).not.toBeNull();
    if (title === null || list === null) return;
    expect(list.x).toBeGreaterThan(title.x + title.width);
    expect(Math.abs(list.y - title.y)).toBeLessThan(8);
  });
});

test.describe('B derive fields', () => {
  const mentionGaps = site.worklists.flatMap((worklist) =>
    worklist.gaps
      .filter((gap) => (gap.textMentionsNotCounted ?? 0) > 0)
      .map((gap) => ({ worklist, gap })),
  );

  test('the snapshot has a gap with text mentions GenRank did not count', () => {
    expect(mentionGaps.length).toBeGreaterThan(0);
  });

  for (const { worklist, gap } of mentionGaps) {
    test(`text mentions on ${auditPath(worklist)}q/${gap.question.slug}/`, async ({ page }) => {
      const line = textMentionsLine(gap.textMentionsNotCounted ?? 0);
      await page.goto(`${auditPath(worklist)}q/${gap.question.slug}/`);
      await expect(page.getByTestId('text-mentions')).toHaveText(line);
      await page.goto(auditPath(worklist));
      await expect(
        page.locator(`[data-gap="${gap.question.slug}"] [data-testid="text-mentions"]`),
      ).toHaveText(line);
    });
  }

  test('gaps without such answers show no text-mention line', async ({ page }) => {
    const quiet = featured.gaps.find((gap) => (gap.textMentionsNotCounted ?? 0) === 0);
    test.skip(quiet === undefined, 'every featured gap has text mentions');
    await page.goto(`${auditPath(featured)}q/${quiet?.question.slug ?? ''}/`);
    await expect(page.getByTestId('text-mentions')).toHaveCount(0);
  });
});
