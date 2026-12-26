import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { buildSite } from './astro-build.ts';
import { withoutCopiedPairs } from './copied-variant.ts';
import { serveFrom } from './serve-dir.ts';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import type { DerivedSite, SiteAudit } from '../../src/contracts/types.ts';
import {
  COPIED_ANSWER_LABEL,
  COPIED_CRUMB,
  COPIED_FLOOR_NOTE,
  COPIED_PATH,
  COPIED_SERVICE_NOTE,
  COPIED_STRIKE_KEY,
  COPIED_TITLE,
  copiedLandingLink,
  disclosedPairEntries,
} from '../../src/components/copied-view.ts';
import { surfaceLabel } from '../../src/components/audit-data.ts';
import { editionLabelFor } from '../../src/components/copy.ts';
import { SITE_NAME } from '../../src/components/label-copy.ts';
import { copiedMeta } from '../../src/og/page-meta.ts';

/*
 * The /copied/ page on the fixture build: its title, description and share card, the source and
 * edition line, the head order (cautions before the list, method after it), the pairs on
 * disclosed pages in order, the links to it from the landing (below the first phone screen),
 * /about and the question pages with such a pair, and the empty state on a variant build
 * without pairs.
 */

const SITE_JSON = 'fixtures/snapshot/site-derived.json';
const site = JSON.parse(readFileSync(SITE_JSON, 'utf8')) as DerivedSite;
const audit: SiteAudit = site.audit ?? SITE_AUDIT_FIXTURE;
const entries = disclosedPairEntries(audit);
const ATTRIBUTION = '출처: GenRank.com';
const PHONE = { width: 390, height: 844 };
const MATRIX_PROJECT = 'desktop-1280';

test.describe('/copied/', () => {
  test('carries its own title, description, share card, source line and edition', async ({
    page,
  }) => {
    const meta = copiedMeta(site, audit);
    await page.goto(COPIED_PATH);
    await expect(page).toHaveTitle(`${COPIED_TITLE} | ${SITE_NAME}`);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      meta.description,
    );
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      /\/og\/copied\.png$/u,
    );
    await expect(page.locator('h1')).toHaveText(COPIED_TITLE);
    const sources = page.locator('[data-source-line]');
    expect(await sources.count()).toBeGreaterThan(0);
    await expect(sources.first()).toContainText(ATTRIBUTION);
    await expect(sources.first()).toContainText(editionLabelFor(audit.week));
    await expect(sources.first()).toContainText('자체');
    await expect(page.locator('.crumbs')).toContainText(COPIED_CRUMB);
  });

  test('puts the cautions before the list and the method after it', async ({ page }) => {
    await page.goto(COPIED_PATH);
    const cautions = page.locator('[data-copied-cautions] li');
    await expect(cautions.first()).toHaveText(COPIED_STRIKE_KEY);
    await expect(cautions.last()).toHaveText(COPIED_SERVICE_NOTE);
    await expect(page.locator('[data-copied-lede]')).toContainText('유사도가 높은 순이에요.');
    const order = await page.evaluate(() => {
      const top = (selector: string): number =>
        document.querySelector(selector)?.getBoundingClientRect().top ?? -1;
      const lines = [...document.querySelectorAll('[data-source-line]')].map(
        (line) => line.getBoundingClientRect().top,
      );
      return {
        lede: top('[data-copied-lede]'),
        cautions: top('[data-copied-cautions]'),
        firstSource: lines[0] ?? -1,
        list: top('.cp'),
        method: top('[data-copied-method]'),
        lastSource: lines.at(-1) ?? -1,
        sources: lines.length,
      };
    });
    expect(order.lede).toBeLessThan(order.cautions);
    expect(order.cautions).toBeLessThan(order.firstSource);
    expect(order.firstSource).toBeLessThan(order.list);
    expect(order.list).toBeLessThan(order.method);
    expect(order.method).toBeLessThan(order.lastSource);
    expect(order.sources).toBe(2);
    await expect(page.locator('[data-copied-method]')).toContainText(COPIED_FLOOR_NOTE);
  });

  test('lists every pair on a disclosed page, most similar first', async ({ page }) => {
    expect(entries.length).toBeGreaterThan(0);
    await page.goto(COPIED_PATH);
    await expect(page.locator('[data-copied-lede]')).toContainText(
      `최소 ${String(audit.headline.pairsOnDisclosedPages.k)}쌍`,
    );
    const rows = page.locator('[data-copied-pair]');
    await expect(rows).toHaveCount(entries.length);
    for (const [index, entry] of entries.entries()) {
      const row = rows.nth(index);
      await expect(row).toHaveAttribute('data-question', entry.questionSlug);
      await expect(row.locator('h3 a')).toHaveAttribute('href', entry.questionPath);
      await expect(row.locator('[data-genrank-link]')).toHaveAttribute('href', entry.genrankUrl);
      await expect(row.locator('.cp__who').first()).toHaveText(COPIED_ANSWER_LABEL);
      await expect(
        row.locator(entry.isStruck ? 's [data-copied-answer]' : '[data-copied-answer]'),
      ).toHaveText(entry.pair.answerSentence);
      await expect(row.locator('[data-copied-service]')).toHaveText(
        surfaceLabel(site.surfaces, entry.pair.surfaceId),
      );
      await expect(row.locator('[data-copied-page]')).toHaveText(entry.pair.pageSentence);
      await expect(row.locator('[data-similarity-text]')).toHaveText(
        `유사도 ${entry.pair.jaccard.toFixed(2)}`,
      );
      if (entry.disclosure?.isQuote === true) {
        await expect(row.locator('[data-copied-disclosure] q')).toHaveText(entry.disclosure.text);
      }
      if (entry.disclosure?.isQuote === false) {
        await expect(row.locator('[data-copied-disclosure]')).toHaveText(
          `이 페이지의 표시 ${entry.disclosure.text}`,
        );
        await expect(row.locator('[data-copied-disclosure] q')).toHaveCount(0);
      }
    }
  });

  test('is linked from the landing below the first phone screen, /about and the pair questions', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: PHONE });
    const page = await context.newPage();
    await page.goto('/');
    const landingLink = page.locator('[data-copied-link] a');
    await expect(landingLink).toHaveAttribute('href', COPIED_PATH);
    await expect(landingLink).toHaveText(copiedLandingLink(audit.headline.pairsOnDisclosedPages.k));
    const box = await landingLink.boundingBox();
    expect(box?.y ?? 0).toBeGreaterThanOrEqual(PHONE.height);
    await page.goto('/about/');
    await expect(page.locator('#pairs [data-copied-link] a')).toHaveAttribute('href', COPIED_PATH);
    for (const label of audit.questions) {
      await page.goto(`/q/${label.questionSlug}/`);
      const hasDisclosedPair = label.pairs.some((pair) => pair.pageDisclosed);
      await expect(page.locator('#pairs [data-copied-link]')).toHaveCount(hasDisclosedPair ? 1 : 0);
    }
    await context.close();
  });
});

// The one-list rows break after the page title; a /copied/ row keeps its similarity with the
// service on one line wherever the row has room for both.
test('a /copied/ row keeps its similarity and service on one line at 1280 @data-smoke', async ({
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== MATRIX_PROJECT, 'sets its own viewport');
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.goto(COPIED_PATH);
  const rows = await page.locator('p.cp__meta').evaluateAll((metas) =>
    metas.map((meta) => {
      const first = meta.querySelector('.cp__sim')?.getBoundingClientRect();
      const part = meta.querySelector('.cp__part')?.getBoundingClientRect();
      return first === undefined || part === undefined ? null : part.top - first.bottom;
    }),
  );
  test.skip(rows.length === 0, 'this build lists no pair on a disclosed page');
  for (const gap of rows) expect(gap ?? 0).toBeLessThan(0);
  await context.close();
});

test.describe('/copied/ on an edition without such a pair', () => {
  test('says so plainly with the method, and the landing still links to it', async ({
    browser,
    browserName,
  }, testInfo) => {
    test.skip(browserName !== 'chromium', 'one engine is enough');
    test.skip(testInfo.project.name !== MATRIX_PROJECT, 'one build is enough');
    test.setTimeout(180_000);
    const dir = mkdtempSync(join(tmpdir(), 'bn-copied-empty-'));
    try {
      const variant: DerivedSite = { ...site, audit: withoutCopiedPairs(audit) };
      const siteJson = join(dir, 'site.json');
      writeFileSync(siteJson, JSON.stringify(variant));
      const outDir = join(dir, 'dist');
      buildSite(siteJson, outDir);

      const context = await browser.newContext({ viewport: PHONE });
      const page = await context.newPage();
      await serveFrom(page, outDir);
      await page.goto(COPIED_PATH);
      await expect(page.locator('[data-copied-pair]')).toHaveCount(0);
      const lede = page.locator('[data-copied-lede]');
      await expect(lede).toHaveAttribute('data-copied-empty', '');
      await expect(lede).toContainText('찾지 못했어요');
      await expect(page.locator('[data-copied-method]')).toContainText('글자 3개 단위로 비교해');
      // No count is shown, so the lower-bound sentence has nothing to qualify.
      await expect(page.locator('main')).not.toContainText(COPIED_FLOOR_NOTE);
      const sources = page.locator('[data-source-line]');
      await expect(sources).toHaveCount(2);
      await expect(sources.first()).toContainText(ATTRIBUTION);
      await expect(sources.last()).toContainText(ATTRIBUTION);
      await expect(page.locator('meta[name="description"]')).toHaveAttribute(
        'content',
        /찾지 못했어요/u,
      );
      await page.goto('/');
      await expect(page.locator('[data-copied-link] a')).toHaveAttribute('href', COPIED_PATH);
      await expect(page.locator('[data-copied-link] a')).toHaveText(copiedLandingLink(0));
      await context.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
