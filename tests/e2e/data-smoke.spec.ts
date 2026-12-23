import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

/*
 * Data-agnostic smoke checks: they run against any build, fixture or real store, so they read
 * routes and labels from the served pages (or the built dist/ they are served from) instead of
 * from a site.json or hard-coded slugs. The refresh workflow selects them with
 * `--grep @data-smoke` before each deploy.
 */

const ATTRIBUTION = '출처: GenRank.com';
const EDITION_PATTERN = /\d{4}년 \d{1,2}월 \d{1,2}일 에디션/;
const DERIVED_SOURCE = '자체 계산';
const MISSING_PATH = '/no-such-page-for-smoke/';
const PHONE = { width: 390, height: 844 };
const NARROW = { width: 320, height: 720 };
const DIST = 'dist';
const SWEEP_TIMEOUT_MS = 600_000;

/** Directories under `dist/<root>` that hold an index.html, as routes, `depth` levels down. */
function builtRoutes(root: string, depth: number): string[] {
  const walk = (dir: string, level: number): string[] => {
    if (level === 0) return existsSync(join(DIST, dir, 'index.html')) ? [`/${dir}/`] : [];
    const full = join(DIST, dir);
    if (!existsSync(full)) return [];
    return readdirSync(full, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap((entry) => walk(`${dir}/${entry.name}`, level - 1));
  };
  return walk(root, depth);
}

function trackForeignRequests(page: Page, baseURL: string | undefined): string[] {
  const origin = new URL(baseURL ?? 'http://127.0.0.1').origin;
  const foreign: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (url.startsWith('data:') || url.startsWith('blob:')) return;
    if (new URL(url).origin !== origin) foreign.push(url);
  });
  return foreign;
}

async function expectSourcedPage(page: Page, path: string): Promise<void> {
  const response = await page.goto(path);
  expect(response?.status(), path).toBe(200);
  await expect(page.locator('.site-header')).not.toContainText(ATTRIBUTION);
  await expect(page.getByTestId('footer-source')).toContainText(ATTRIBUTION);
  await expect(page.getByTestId('footer-source')).toContainText(EDITION_PATTERN);
  for (const line of await page.locator('[data-source-line]').allTextContents()) {
    expect(line, path).toContain(ATTRIBUTION);
    expect(line, path).toMatch(EDITION_PATTERN);
  }
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(0);
}

test.describe('real-data smoke', () => {
  test('landing leads with a finished result and the headline fact @data-smoke', async ({
    page,
    baseURL,
  }) => {
    const foreign = trackForeignRequests(page, baseURL);
    await expectSourcedPage(page, '/');
    await expect(page.getByTestId('headline-fact')).toContainText('최소');
    await expect(page.locator('[data-result]:visible .result__q a').first()).toHaveAttribute(
      'href',
      /^\/q\//,
    );
    await expect(page.locator('[data-source-line]').first()).toContainText(DERIVED_SOURCE);
    expect(foreign).toEqual([]);
  });

  test('a phone first screen holds the result question and its button row @data-smoke', async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/');
    // Seen on the edition's own day, so the edition age line does not take part of the screen.
    const week = await page.locator('[data-edition-age]').getAttribute('data-week');
    await page.clock.setFixedTime(new Date(`${week ?? ''}T12:00:00+09:00`));
    await page.reload();
    const actions = await page
      .locator('[data-result]:visible [data-block="actions"]')
      .boundingBox();
    expect((actions?.y ?? Number.POSITIVE_INFINITY) + 44).toBeLessThan(PHONE.height);
  });

  test('every landing result and question row has its GenRank question link @data-smoke', async ({
    page,
  }) => {
    await page.goto('/');
    for (const block of await page.locator('[data-result] .result__q, [data-question-row]').all()) {
      await expect(block.locator('a.gr')).toHaveAttribute(
        'href',
        /^https:\/\/www\.genrank\.com\/ko-kr\/q\//,
      );
    }
  });

  test('the first question row opens a label page with answers and sources @data-smoke', async ({
    page,
  }) => {
    await page.goto('/');
    const href = await page.locator('[data-question-row] a').first().getAttribute('href');
    expect(href).toMatch(/^\/q\//);
    await expectSourcedPage(page, href ?? '/');
    await expect(page.locator('[data-label] table')).toBeVisible();
    expect(await page.locator('[data-answer]').count()).toBeGreaterThan(0);
    await expect(page.locator('[data-block="sources"]')).toBeVisible();
  });

  test('a category page lists its questions @data-smoke', async ({ page }) => {
    await page.goto('/');
    const href = await page.locator('[data-category] h3 a').first().getAttribute('href');
    expect(href).toMatch(/^\/c\//);
    await expectSourcedPage(page, href ?? '/');
    expect(await page.locator('[data-question-row]').count()).toBeGreaterThan(0);
  });

  test('about page explains the method and shows provenance @data-smoke', async ({ page }) => {
    await expectSourcedPage(page, '/about/');
    await expect(page.locator('#rules')).toBeVisible();
    await expect(page.locator('#provenance')).toContainText('API 요청 수');
  });

  // Titles, hosts and brand names come from third-party data, so every built question and brand
  // page is swept, not a sample: one long word is enough to push a phone page sideways.
  test('no question or brand page scrolls sideways at 320 @data-smoke', async ({ browser }) => {
    test.setTimeout(SWEEP_TIMEOUT_MS);
    const routes = [...builtRoutes('q', 1), ...builtRoutes('b', 2)];
    expect(routes.length).toBeGreaterThan(0);
    const context = await browser.newContext({ viewport: NARROW });
    const page = await context.newPage();
    const overflowing: string[] = [];
    for (const route of routes) {
      await page.goto(route, { waitUntil: 'load' });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      if (overflow > 0) overflowing.push(`${route} +${String(overflow)}px`);
    }
    await context.close();
    expect(overflowing).toEqual([]);
  });

  test('unknown address shows the not-found page @data-smoke', async ({ page }) => {
    const response = await page.goto(MISSING_PATH);
    expect(response?.status()).toBe(404);
    await expect(page.getByTestId('not-found-index')).toBeVisible();
  });
});
