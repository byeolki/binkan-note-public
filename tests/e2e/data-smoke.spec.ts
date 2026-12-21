import { expect, test, type Page } from '@playwright/test';

/*
 * Data-agnostic smoke checks: they run against any build, fixture or real store, so they read
 * routes and labels from the served pages instead of from a site.json or hard-coded slugs. The
 * refresh workflow selects them with `--grep @data-smoke` before each deploy.
 */

const ATTRIBUTION = '출처: GenRank.com';
const EDITION_PATTERN = /\d{4}년 \d{1,2}월 \d{1,2}일 에디션/;
const MISSING_PATH = '/no-such-page-for-smoke/';

/** Records every request the page makes that leaves the preview server's origin. */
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

async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `${page.url()} scrolls sideways`).toBeLessThanOrEqual(0);
}

async function expectAttributedEdition(page: Page): Promise<void> {
  const header = page.getByTestId('header-edition');
  await expect(header).toContainText(ATTRIBUTION);
  await expect(header).toContainText(EDITION_PATTERN);
}

async function featuredAuditPath(page: Page): Promise<string> {
  await page.goto('/');
  const href = await page.getByTestId('featured-audit-link').getAttribute('href');
  if (href === null) throw new Error('landing page has no featured audit link');
  return href;
}

test.describe('real-data smoke', () => {
  let foreign: string[] = [];

  test.beforeEach(({ page, baseURL }) => {
    foreign = trackForeignRequests(page, baseURL);
  });

  test.afterEach(() => {
    expect(foreign, 'requests that left the site origin').toEqual([]);
  });

  test('landing shows the edition and source @data-smoke', async ({ page }) => {
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    await expectAttributedEdition(page);
    await expect(page.locator('[data-source-line]').first()).toContainText(ATTRIBUTION);
    await expect(page.getByTestId('featured-audit-link')).toBeVisible();
    await expectNoSidewaysScroll(page);
  });

  test('featured audit page shows a grid and a gap @data-smoke', async ({ page }) => {
    const path = await featuredAuditPath(page);
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expectAttributedEdition(page);
    await expect(page.locator('[data-block="grid"] [data-grid-row]').first()).toBeVisible();
    expect(await page.locator('[data-block="gaps"] [data-gap]').count()).toBeGreaterThan(0);
    await expectNoSidewaysScroll(page);
  });

  test('featured checklist loads from the audit page @data-smoke', async ({ page }) => {
    await page.goto(await featuredAuditPath(page));
    const href = await page.getByTestId('checklist-link').getAttribute('href');
    if (href === null) throw new Error('featured audit page has no checklist link');
    const response = await page.goto(href);
    expect(response?.status()).toBe(200);
    await expectAttributedEdition(page);
    expect(await page.locator('[data-action]').count()).toBeGreaterThan(0);
    await expectNoSidewaysScroll(page);
  });

  test('brand list groups brands by category @data-smoke', async ({ page }) => {
    const response = await page.goto('/brands/');
    expect(response?.status()).toBe(200);
    await expectAttributedEdition(page);
    expect(await page.locator('[data-category]').count()).toBeGreaterThan(0);
    expect(await page.locator('[data-category] [data-covered-brand]').count()).toBeGreaterThan(0);
    await expectNoSidewaysScroll(page);
  });

  test('about page shows provenance @data-smoke', async ({ page }) => {
    const response = await page.goto('/about/');
    expect(response?.status()).toBe(200);
    await expectAttributedEdition(page);
    const provenance = page.locator('[data-block="provenance"]');
    await expect(provenance).toContainText(EDITION_PATTERN);
    await expect(provenance.locator('code').first()).toBeVisible();
    await expect(page.getByTestId('run-id')).not.toBeEmpty();
    await expectNoSidewaysScroll(page);
  });

  test('unknown address shows the not-found page @data-smoke', async ({ page }) => {
    const response = await page.goto(MISSING_PATH);
    expect(response?.status()).toBe(404);
    await expect(page.getByTestId('not-found-brands')).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
});
