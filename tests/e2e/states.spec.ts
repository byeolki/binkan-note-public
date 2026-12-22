import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { buildSite } from './astro-build.ts';
import {
  SEARCH_FAILED,
  SEARCH_LOADING,
  STATUS_TITLE,
  overdueBanner,
  runRequestsLine,
} from '../../src/components/copy.ts';
import { EDITION_OVERDUE_DAYS } from '../../src/components/data-status.ts';
import type { DerivedSite } from '../../src/contracts/types.ts';

/*
 * The empty, slow and failed states a visitor can meet: each one is in the built HTML, and the
 * fixture is bent to force the data states the real store does not have this week.
 */

const SITE_JSON = 'fixtures/snapshot/site-derived.json';
const MAX_STATUS_INTRO_GAP_PX = 40;
const DAY_MS = 86_400_000;
const site = JSON.parse(readFileSync(SITE_JSON, 'utf8')) as DerivedSite;

/** Builds a variant of the fixture into a temp dir and returns the HTML of the given pages. */
function buildVariant(variant: DerivedSite, files: readonly string[]): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'bn-states-'));
  try {
    const siteJson = join(dir, 'site.json');
    writeFileSync(siteJson, JSON.stringify(variant));
    const outDir = join(dir, 'dist');
    buildSite(siteJson, outDir);
    return files.map((file) => readFileSync(join(outDir, file), 'utf8'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function typeIntoSearch(page: Page, text: string): Promise<void> {
  await page.locator('[data-search-input]').first().fill(text);
}

test.describe('search states', () => {
  test('the loading, failure and no-result states are in the built HTML, hidden', () => {
    const html = readFileSync('dist/index.html', 'utf8');
    expect(html).toMatch(
      /<p[^>]*data-search-loading[^>]*hidden[^>]*>\s*브랜드 목록을 불러오는 중이에요/,
    );
    expect(html).toMatch(/<div[^>]*data-search-failed[^>]*hidden/);
    expect(html).toMatch(/<div[^>]*data-search-none[^>]*hidden/);
    expect(html).toContain('<noscript>');
  });

  test('a slow index shows the loading line until it arrives', async ({ page }) => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/search-index.json', async (route) => {
      await held;
      await route.continue();
    });
    await page.goto('/');
    await typeIntoSearch(page, site.brands[0]?.name ?? '');
    const loading = page.locator('[data-search-loading]').first();
    await expect(loading).toBeVisible();
    await expect(loading).toHaveText(SEARCH_LOADING);
    release();
    await expect(loading).toBeHidden();
    await expect(page.locator('[data-search-matches]').first()).toBeVisible();
  });

  test('a failed index shows the failure and the /brands link, then recovers', async ({ page }) => {
    let fail = true;
    await page.route('**/search-index.json', async (route) => {
      if (fail) await route.fulfill({ status: 503, body: 'unavailable' });
      else await route.continue();
    });
    await page.goto('/');
    await typeIntoSearch(page, site.brands[0]?.name ?? '');
    const failed = page.locator('[data-search-failed]').first();
    await expect(failed).toBeVisible();
    await expect(failed).toContainText(SEARCH_FAILED);
    await expect(failed.getByRole('link')).toHaveAttribute('href', '/brands/');
    fail = false;
    await typeIntoSearch(page, site.brands[1]?.name ?? site.brands[0]?.name ?? '');
    await expect(failed).toBeHidden();
  });
});

test.describe('data states', () => {
  test('/status shows the edition, run, fetch record state and the page-check mode', async ({
    page,
  }) => {
    await page.goto('/');
    await page
      .getByRole('navigation', { name: '바닥글 메뉴' })
      .getByRole('link', { name: STATUS_TITLE })
      .click();
    await expect(page).toHaveURL('/status/');
    await expect(page.locator('h1')).toHaveText(STATUS_TITLE);
    await expect(page.getByTestId('status-run-id')).toHaveText(site.manifest.provenance.runId);
    await expect(page.getByTestId('status-edition-state')).not.toContainText('에디션가');
    await expect(page.getByTestId('status-run-requests')).toContainText(
      runRequestsLine(site.manifest.provenance.requestCount),
    );
    await expect(page.getByTestId('status-edition')).toHaveAttribute(
      'data-edition-state',
      site.manifest.dataMode === 'sample' ? 'sample' : 'current',
    );
    // The fixture build has no store, so no ledger.
    await expect(page.getByTestId('status-no-ledger')).toBeVisible();
    await expect(page.getByTestId('status-page-check')).toHaveAttribute(
      'data-page-check-mode',
      site.pageCheck.mode,
    );
    await page.goto('/about/');
    await expect(
      page.locator('#provenance').getByRole('link', { name: STATUS_TITLE }),
    ).toHaveAttribute('href', '/status/');
  });

  test('/status reads compactly on a 390px phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/status/');
    const header = await page.locator('.page-header').boundingBox();
    const edition = await page.getByTestId('status-edition').boundingBox();
    if (header === null || edition === null) throw new Error('status header or edition missing');
    // No empty band between the intro and the first section.
    expect(edition.y - (header.y + header.height)).toBeLessThan(MAX_STATUS_INTRO_GAP_PX);
    const runLabel = page.getByTestId('status-edition').locator('dt', { hasText: '실행 ID' });
    const box = await runLabel.boundingBox();
    const lineHeight = await runLabel.evaluate((node) =>
      Number.parseFloat(getComputedStyle(node).lineHeight),
    );
    if (box === null) throw new Error('run id label missing');
    expect(box.height).toBeLessThan(lineHeight * 1.5);
  });

  test('an edition already overdue at build shows the overdue banner on every page', ({
    browserName,
  }, info) => {
    test.skip(
      info.project.name !== 'desktop-1280' || browserName !== 'chromium',
      'one build is enough',
    );
    test.setTimeout(180_000);
    const ageDays = EDITION_OVERDUE_DAYS + 9;
    const generatedAt = new Date(
      Date.parse(`${site.manifest.latestWeek}T00:00:00Z`) + ageDays * DAY_MS,
    ).toISOString();
    const variant: DerivedSite = {
      ...site,
      manifest: { ...site.manifest, dataMode: 'live', generatedAt, newerRunAtBuild: null },
    };
    const [landing, status] = buildVariant(variant, ['index.html', 'status/index.html']);
    const text = overdueBanner(site.manifest.editionLabel, ageDays);
    expect(landing).toContain('data-testid="overdue-banner"');
    expect(landing).toContain(text);
    expect(status).toContain('data-edition-state="overdue"');
    expect(readFileSync('dist/index.html', 'utf8')).not.toContain('data-testid="overdue-banner"');
  });

  test('a question no AI answered this week reads "이번 주 답변 없음"', ({ browserName }, info) => {
    test.skip(
      info.project.name !== 'desktop-1280' || browserName !== 'chromium',
      'one build is enough',
    );
    test.setTimeout(180_000);
    const worklist = site.worklists[0];
    const row = worklist?.grid[0];
    if (worklist === undefined || row === undefined) throw new Error('fixture has no grid row');
    const latest = worklist.window.toWeek;
    // Counts are recomputed so the variant still passes the derived-site schema.
    const silent = {
      ...row,
      bySurface: row.bySurface.map((surface) => {
        const weeks = surface.weeks.map((cell) =>
          cell.week === latest ? { week: cell.week, state: 'no_answer' as const } : cell,
        );
        const answered = weeks.filter(
          (cell) => cell.state === 'mentioned' || cell.state === 'not_mentioned',
        );
        const named = answered.filter((cell) => cell.state === 'mentioned').length;
        const rivals = answered.filter((cell) => cell.rivalNamed === true).length;
        return {
          ...surface,
          weeks,
          count: { k: named, n: answered.length },
          ...(surface.rivalCount === undefined
            ? {}
            : { rivalCount: { k: rivals, n: answered.length } }),
        };
      }),
    };
    const variant: DerivedSite = {
      ...site,
      worklists: site.worklists.map((item) =>
        item === worklist ? { ...item, grid: [silent, ...item.grid.slice(1)] } : item,
      ),
    };
    const audit = `b/${worklist.brand.id}/${worklist.category.key}/index.html`;
    const [html] = buildVariant(variant, [audit]);
    expect(html).toContain('이번 주 답변 없음');
  });
});
