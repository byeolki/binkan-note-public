import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { DerivedSite } from '../../src/contracts/types.ts';

const SITE_JSON = 'fixtures/snapshot/site.json';
const STALE_SITE_JSON = 'fixtures/snapshot/site-stale.json';
const ATTRIBUTION = '출처: GenRank.com';
const DERIVED_TAG = '자체 계산 (GenRank.com 집계 기반, GenRank 점수 아님)';
const STALE_TEXT = '빌드 시점에 더 새로운 에디션이 있었지만 아직 반영하지 않았습니다.';
const SAMPLE_BANNER = '샘플 데이터 (실제 GenRank.com 최신 데이터 아님)';
const SCREENS_DIR = 'test-results/screens';

const site = JSON.parse(readFileSync(SITE_JSON, 'utf8')) as DerivedSite;
const { manifest } = site;

const auditRoutes = site.worklists.map((w) => `/b/${w.brand.id}/${w.category.key}/`);
const questionRoutes = site.worklists.flatMap((w) =>
  w.grid.map((row) => `/b/${w.brand.id}/${w.category.key}/q/${row.questionSlug}/`),
);
const ALL_ROUTES = ['/', ...auditRoutes, ...questionRoutes, '/no-such-page/'];

const featured = site.worklists.find(
  (w) => w.brand.id === site.featured.entityId && w.category.key === site.featured.categoryKey,
);
if (featured === undefined) throw new Error('fixture has no featured worklist');
const featuredAudit = `/b/${featured.brand.id}/${featured.category.key}/`;
const firstGap = featured.gaps[0];
if (firstGap === undefined) throw new Error('featured case has no gap');

async function screenshot(page: Page, projectName: string, name: string): Promise<void> {
  await page.screenshot({ path: `${SCREENS_DIR}/${projectName}-${name}.png`, fullPage: true });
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
  const sourceLines = await page.locator('[data-source-line]').allInnerTexts();
  for (const line of sourceLines) {
    expect(line).toContain(ATTRIBUTION);
    expect(line).toMatch(/\d{4}년 \d{1,2}월 \d{1,2}일 에디션/);
  }
}

test.describe('first visit flow', () => {
  test('landing, chip, audit grid, question detail, source panel', async ({ page }, info) => {
    await page.goto('/');
    await expect(page.locator('h1')).toContainText('AI 답변 근거 감사');
    // Edition and attribution sit in the first viewport.
    await expect(page.getByTestId('hero-edition')).toBeInViewport();
    await expect(page.getByTestId('hero-edition')).toContainText(manifest.editionLabel);
    await expect(page.getByTestId('hero-edition')).toContainText(ATTRIBUTION);
    await expect(page.locator('[data-block="grid"]').first()).toBeVisible();
    await expect(page.locator('[data-block="gaps"] [data-gap]')).toHaveCount(
      Math.min(3, featured.gaps.length),
    );
    await expect(page.locator('[data-block="quote"] blockquote')).toHaveCount(1);
    await expect(page.locator('[data-block="pages"] [data-cited-page]').first()).toBeVisible();
    await expect(page.locator('[data-block="actions"] [data-action]')).toHaveCount(
      Math.min(2, featured.actions.length),
    );
    await expectNoHorizontalOverflow(page);
    await screenshot(page, info.project.name, 'landing');

    await page.locator(`[data-chip="${featured.brand.id}"]`).click();
    await expect(page).toHaveURL(featuredAudit);
    await expect(page.locator('h1')).toHaveText(featured.brand.name);
    await expect(page.locator('table.mention-grid tbody tr')).toHaveCount(featured.grid.length);
    await expect(page.locator('[data-block="gaps"] [data-gap]')).toHaveCount(featured.gaps.length);
    await expect(page.getByTestId('out-of-scope')).toContainText(
      `범위 밖 질문 ${String(featured.outOfScopeQuestions)}개`,
    );
    await expect(page.getByTestId('no-gap-count')).toContainText('격차 없음');
    await expectNoHorizontalOverflow(page);
    await screenshot(page, info.project.name, 'audit');

    await page
      .locator(`[data-gap="${firstGap.question.slug}"]`)
      .getByRole('link', { name: firstGap.question.text })
      .click();
    await expect(page).toHaveURL(`${featuredAudit}q/${firstGap.question.slug}/`);
    await expect(page.locator('h1')).toHaveText(firstGap.question.text);
    await expect(page.locator('table.strip tbody tr')).toHaveCount(site.surfaces.length);
    const sources = page.locator('#sources');
    await expect(sources).toBeVisible();
    await expect(page.getByTestId('coverage-line')).toContainText(
      `확인 ${String(firstGap.sources.coverage.checked)}개 중`,
    );
    const shownPages = firstGap.sources.groups.reduce((sum, g) => sum + g.pages.length, 0);
    await expect(sources.locator('[data-cited-page]')).toHaveCount(shownPages);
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
  });

  test('audit without gaps shows the no-gap line', async ({ page }) => {
    const empty = site.worklists.find((w) => w.gaps.length === 0);
    test.skip(empty === undefined, 'fixture has no worklist without gaps');
    if (empty === undefined) return;
    await page.goto(`/b/${empty.brand.id}/${empty.category.key}/`);
    await expect(page.getByTestId('no-gap')).toHaveText(
      '이번 4주 표본에서는 격차로 볼 질문이 없습니다.',
    );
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

        // Each derived number carries the short tag, and its block carries the full one.
        const untagged = await page
          .locator('[data-derived]')
          .evaluateAll(
            (nodes) =>
              nodes.filter(
                (n) =>
                  n.nextElementSibling?.classList.contains('derived-tag') !== true ||
                  !(n.nextElementSibling.textContent ?? '').includes('자체 계산'),
              ).length,
          );
        expect(untagged).toBe(0);
        const blocksMissingNote = await page
          .locator('[data-block]')
          .evaluateAll(
            (blocks) =>
              blocks.filter(
                (b) =>
                  b.querySelector('[data-derived]') !== null &&
                  b.querySelector('[data-derived-note]') === null,
              ).length,
          );
        expect(blocksMissingNote).toBe(0);
        if ((await page.locator('[data-derived]').count()) > 0) {
          await expect(page.locator('[data-derived-note]').first()).toHaveText(DERIVED_TAG);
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
