import { expect, test, type Page } from '@playwright/test';

/*
 * Data-agnostic smoke checks: they run against any build, fixture or real store, so they read
 * routes and labels from the served pages instead of from a site.json or hard-coded slugs. The
 * refresh workflow selects them with `--grep @data-smoke` before each deploy.
 */

const ATTRIBUTION = '출처: GenRank.com';
const EDITION_PATTERN = /\d{4}년 \d{1,2}월 \d{1,2}일 에디션/;
const MISSING_PATH = '/no-such-page-for-smoke/';
const ELLIPSIS = '…';
const PHONE = { width: 390, height: 844 };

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

/** Records uncaught script errors so a broken client script fails the smoke. */
function trackPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`${page.url()}: ${error.message}`));
  return errors;
}

async function expectAuditPage(page: Page, path: string): Promise<void> {
  const response = await page.goto(path);
  expect(response?.status(), path).toBe(200);
  await expectAttributedEdition(page);
  await expect(page.locator('[data-block="grid"] [data-grid-row]').first()).toBeVisible();
  await expectNoSidewaysScroll(page);
}

async function featuredAuditPath(page: Page): Promise<string> {
  await page.goto('/');
  const href = await page.getByTestId('featured-audit-link').getAttribute('href');
  if (href === null) throw new Error('landing page has no featured audit link');
  return href;
}

test.describe('real-data smoke', () => {
  let foreign: string[] = [];
  let pageErrors: string[] = [];

  test.beforeEach(({ page, baseURL }) => {
    foreign = trackForeignRequests(page, baseURL);
    pageErrors = trackPageErrors(page);
  });

  test.afterEach(() => {
    expect(foreign, 'requests that left the site origin').toEqual([]);
    expect(pageErrors, 'uncaught script errors').toEqual([]);
  });

  test('landing shows the edition and source @data-smoke', async ({ page }) => {
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    await expectAttributedEdition(page);
    await expect(page.locator('[data-source-line]').first()).toContainText(ATTRIBUTION);
    await expect(page.getByTestId('featured-audit-link')).toBeVisible();
    await expectNoSidewaysScroll(page);
  });

  test('landing finding names the top grid row question @data-smoke', async ({ page }) => {
    await page.goto('/');
    const finding = (await page.getByTestId('finding').textContent()) ?? '';
    const named = /「(.+?)」/.exec(finding)?.[1];
    if (named === undefined) throw new Error(`finding names no question: ${finding}`);
    const topQuestion =
      (await page
        .locator('[data-block="grid"] [data-grid-row]')
        .first()
        .locator('.question-link')
        .textContent()) ?? '';
    // A long question is cut with "…" in the finding, so compare the visible prefix.
    if (named.endsWith(ELLIPSIS)) expect(topQuestion.trim()).toContain(named.slice(0, -1));
    else expect(topQuestion.trim()).toBe(named);
  });

  test('a phone first screen reaches the first grid row marks @data-smoke', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/');
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    const firstRow = page.locator('[data-block="grid"] tbody tr').first();
    const preview = page.getByTestId('row-preview');
    await expect(preview).toHaveAttribute(
      'data-preview-row',
      (await firstRow.getAttribute('data-grid-row')) ?? '',
    );
    const markBottom = await preview
      .locator('.mark')
      .first()
      .evaluate((mark) => mark.getBoundingClientRect().bottom + window.scrollY);
    expect(markBottom).toBeLessThanOrEqual(PHONE.height);
  });

  test('featured audit page shows a grid and a gap @data-smoke', async ({ page }) => {
    await expectAuditPage(page, await featuredAuditPath(page));
    expect(await page.locator('[data-block="gaps"] [data-gap]').count()).toBeGreaterThan(0);
  });

  test('example chip opens a second audit page with a grid @data-smoke', async ({ page }) => {
    const featured = await featuredAuditPath(page);
    const chipHrefs = await page
      .locator('a.chip[data-chip]')
      .evaluateAll((chips) => chips.map((chip) => chip.getAttribute('href') ?? ''));
    // Any brand with a worklist yields a chip, so none on real data means the landing broke.
    expect(chipHrefs.length).toBeGreaterThan(0);
    // Prefer a chip other than the featured audit so a second page gets checked.
    const path = chipHrefs.find((href) => href !== featured) ?? chipHrefs[0];
    if (path === undefined || path === '') throw new Error('example chip has no address');
    await expectAuditPage(page, path);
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
    await expectAttributedEdition(page);
    await expect(page.getByTestId('not-found-brands')).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
});
