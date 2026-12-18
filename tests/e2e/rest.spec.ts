import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  RANK_BAND_UNAVAILABLE,
  changeCountsLine,
  rankMoveLine,
  rankMoveWithinBand,
  uncoveredLead,
} from '../../src/components/copy.ts';
import { normalizedEditDistance, normalizeQuery } from '../../src/components/search.ts';
import type { BrandIndexEntry, DerivedSite, Worklist } from '../../src/contracts/types.ts';

const SITE_JSON = 'fixtures/snapshot/site.json';
const SCREENS_DIR = 'test-results/screens';
const DESKTOP_FOLD = 800;
const MAX_ACTIONS = 5;
const ABOUT_HEADINGS = [
  '브랜드 언급 비율',
  '비교 브랜드 중앙값',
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
    await expect(box).toContainText(uncoveredLead(coveredCategories.length));
    await expect(box.locator('[data-covered-category]')).toHaveCount(coveredCategories.length);
    for (const key of coveredCategories) {
      await expect(box.locator(`[data-covered-category="${key}"]`)).toHaveAttribute(
        'href',
        `/brands/#cat-${key}`,
      );
    }
    await expect(box.getByRole('link', { name: 'GenRank.com에서 찾아보기' })).toHaveAttribute(
      'href',
      /^https:\/\/www\.genrank\.com\//,
    );
    await page.screenshot({ path: `${SCREENS_DIR}/${info.project.name}-search-uncovered.png` });
  });

  test('a near miss suggests the closest covered brand', async ({ page }) => {
    const near = `${singleBrand.name.slice(0, -1)}빵`;
    await page.goto('/');
    await search(page, near);
    await expect(page.getByTestId('nearest')).toContainText(singleBrand.name);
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
    await page.screenshot({
      path: `${SCREENS_DIR}/${info.project.name}-brands.png`,
      fullPage: true,
    });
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
      if (worklist.actions.length === 0) {
        await expect(page.getByTestId('no-actions')).toBeVisible();
        return;
      }
      await expect(page.getByTestId('checklist-link')).toHaveCount(0);
      for (const action of worklist.actions) {
        const item = page.locator(`[data-action="${action.id}"]`);
        await expect(item.locator('details.evidence')).toHaveAttribute('open', '');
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

  test('the audit page links to its checklist', async ({ page }) => {
    await page.goto(auditPath(featured));
    await expect(page.getByTestId('checklist-link')).toHaveAttribute(
      'href',
      `${auditPath(featured)}actions/`,
    );
  });

  test('print hides navigation, turns text black and prints link addresses', async ({
    page,
  }, info) => {
    await page.goto(`${auditPath(featured)}actions/`);
    await page.screenshot({
      path: `${SCREENS_DIR}/${info.project.name}-checklist.png`,
      fullPage: true,
    });
    await page.emulateMedia({ media: 'print' });
    for (const nav of await page.locator('nav').all()) await expect(nav).toBeHidden();
    await expect(page.locator('[data-search-root]')).toHaveCount(0);
    const evidenceLink = page.locator('[data-evidence-question] a').first();
    const after = await evidenceLink.evaluate((a) => getComputedStyle(a, '::after').content);
    expect(after).toContain('#sources');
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
    await expect(page.getByTestId('tools-used')).toContainText('작성 예정');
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

test.describe('audit page header', () => {
  for (const worklist of site.worklists) {
    test(`rank history and change counts on ${auditPath(worklist)}`, async ({ page }) => {
      await page.goto(auditPath(worklist));
      const history = page.getByTestId('rank-history');
      await expect(history).toBeVisible();
      const ranked = worklist.rankSeries.filter((p) => p.rank !== null).length;
      await expect(history.locator('circle.rank-point')).toHaveCount(ranked);
      await expect(history.locator('.rank-table td')).toHaveCount(worklist.rankSeries.length);
      const move = rankMoveWithinBand(worklist.rankSeries, worklist.rankNoiseBand);
      await expect(page.getByTestId('rank-move')).toHaveText(
        move === null || worklist.rankNoiseBand === null
          ? RANK_BAND_UNAVAILABLE
          : rankMoveLine(move, worklist.rankNoiseBand),
      );
      await expect(history.locator('[data-rank-band]')).toHaveCount(move === null ? 0 : 1);
      await expect(page.getByTestId('change-counts')).toHaveText(changeCountsLine(worklist.change));
    });
  }

  test('the featured rank move reads as inside the band', async ({ page }) => {
    await page.goto(auditPath(featured));
    await expect(page.getByTestId('rank-move')).toContainText('이번 주 순위 변화는 흔들림 범위 안');
  });
});

test.describe('landing first screen and 404', () => {
  test('the first grid row is visible at 1280x800', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'desktop fold only');
    await page.goto('/');
    const bottom = await page
      .locator('[data-block="grid"] tbody tr')
      .first()
      .evaluate((row) => row.getBoundingClientRect().bottom + window.scrollY);
    expect(bottom).toBeLessThanOrEqual(DESKTOP_FOLD);
  });

  test('404 offers search and the covered-brand list', async ({ page }) => {
    await page.goto('/no-such-page/');
    await expect(page.locator('[data-search-input]')).toBeVisible();
    await expect(page.getByTestId('not-found-brands')).toHaveAttribute('href', '/brands/');
  });
});
