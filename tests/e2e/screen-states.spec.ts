import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import {
  COLLECTION_LATE,
  STALE_AFTER_DAYS,
  collectionEndedLine,
} from '../../src/components/edition-age.ts';
import { FINAL_EDITION_WEEK } from '../../src/config/collection.ts';
import {
  BUILD_BANNER_IDS,
  buildEditionBanner,
  buildPrintsEditionBanner,
  serveWithFinalWeek,
} from './edition-notice.ts';

/*
 * Result states that depend on the data rather than on the network: a landing result whose
 * answers hold no sentence close to a page with a visible disclosure, the pages a question's
 * label could not read, and an edition that is late because a weekly GenRank collection was late
 * or failed, which leaves the last good edition on screen under one notice. Routes come from
 * dist/, so the checks run on the fixture and real builds.
 */
const DAY_MS = 86_400_000;
const EDITION_NOTICES = [
  ...BUILD_BANNER_IDS.map((id) => `[data-testid="${id}"]`),
  '[data-edition-age]:visible',
].join(', ');

const PROJECT = 'mobile-390';
const DIST = 'dist';
const ATTRIBUTION = '출처: GenRank.com';

function firstQuestionRoute(): string | null {
  const dir = join(DIST, 'q');
  if (!existsSync(dir)) return null;
  const name = readdirSync(dir)
    .filter((entry) => existsSync(join(dir, entry, 'index.html')))
    .sort()[0];
  return name === undefined ? null : `/q/${name}/`;
}

test.describe('result states', () => {
  // eslint-disable-next-line no-empty-pattern -- Playwright reads fixtures from a destructured first argument; this hook needs none
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJECT, 'phone only');
  });

  test('a landing result without a pair on a disclosed page says so and lists its pages', async ({
    page,
  }) => {
    const html = readFileSync(join(DIST, 'index.html'), 'utf8');
    test.skip(!html.includes('exhibit--none'), 'every result in this build has such a pair');
    await page.goto('/');
    const result = page.locator('article.result').filter({ has: page.locator('.exhibit--none') });
    const key = await result.first().getAttribute('data-result');
    expect(key).not.toBeNull();
    await page.locator(`[data-chip="${String(key)}"]`).click();
    const state = page.locator(`article.result[data-result="${String(key)}"] .exhibit--none`);
    await expect(state).toBeVisible();
    await expect(state.locator('h3')).toContainText('거의 같은 문장이 없어요');
    expect(await state.locator('.pages li').count()).toBeGreaterThan(0);
    await expect(state).toContainText(ATTRIBUTION);
  });

  test('a question label counts the pages it could not read on their own rows', async ({
    page,
  }) => {
    const route = firstQuestionRoute();
    test.skip(route === null, 'no question page in this build');
    await page.goto(String(route));
    const label = page.locator('.q-label');
    await expect(label).toContainText('열리지 않음');
    await expect(label).toContainText('확인하지 않음');
    await expect(label).toContainText('읽지 못한 페이지도 세지 않아서');
    for (const line of await page.locator('.brand__unread').allTextContents()) {
      expect(line).toMatch(/읽지 못해 세지 못한 페이지 \d+곳/);
    }
  });

  test('an edition past the stale threshold shows the band with the last good edition', async ({
    page,
  }) => {
    test.skip(buildPrintsEditionBanner(DIST), 'this build prints a build-time banner instead');
    await serveWithFinalWeek(page, null);
    const band = page.locator('[data-edition-age]');
    await page.goto('/');
    await expect(band).toHaveCount(1);
    const week = String(await band.getAttribute('data-week'));
    const editionDay = new Date(`${week}T12:00:00+09:00`);
    const [year, month, day] = week.split('-').map(Number);
    await page.clock.setFixedTime(new Date(editionDay.getTime() + (STALE_AFTER_DAYS + 1) * DAY_MS));
    await page.reload();
    await expect(band).toBeVisible();
    await expect(band).toContainText(COLLECTION_LATE);
    await expect(band).toContainText(
      `마지막으로 성공한 ${String(month)}월 ${String(day)}일 에디션`,
    );
    await expect(page.locator('[data-source-line]:visible [data-edition]').first()).toHaveText(
      `${String(year)}년 ${String(month)}월 ${String(day)}일 에디션`,
    );
  });

  test('the final edition past the stale threshold says collection ended, not late', async ({
    page,
  }) => {
    test.skip(buildPrintsEditionBanner(DIST), 'this build prints a build-time banner instead');
    const band = page.locator('[data-edition-age]');
    await page.goto('/');
    await expect(band).toHaveCount(1);
    // The unrouted page shows that the build passes the shipped setting to the band.
    if (FINAL_EDITION_WEEK === null) await expect(band).not.toHaveAttribute('data-final-week');
    else await expect(band).toHaveAttribute('data-final-week', FINAL_EDITION_WEEK);
    const week = String(await band.getAttribute('data-week'));
    const [year, month, day] = week.split('-').map(Number);
    await serveWithFinalWeek(page, week);
    const editionDay = new Date(`${week}T12:00:00+09:00`);
    for (const days of [STALE_AFTER_DAYS + 1, STALE_AFTER_DAYS + 21]) {
      await page.clock.setFixedTime(new Date(editionDay.getTime() + days * DAY_MS));
      await page.reload();
      await expect(band).toHaveAttribute('data-final-week', week);
      await expect(band).toBeVisible();
      await expect(band).toHaveText(collectionEndedLine(week));
      await expect(band).not.toContainText(COLLECTION_LATE);
    }
    await expect(page.locator('[data-source-line]:visible [data-edition]').first()).toHaveText(
      `${String(year)}년 ${String(month)}월 ${String(day)}일 에디션`,
    );
    await expect(page.getByTestId('footer-source')).toContainText(ATTRIBUTION);
  });

  /** Opens each route with and without scripts, the visitor's clock well past the threshold. */
  async function expectOneNotice(
    browser: Browser,
    page: Page,
    check: (notices: Locator, view: Page, route: string) => Promise<void>,
  ): Promise<void> {
    const noScript = await browser.newContext({ javaScriptEnabled: false });
    try {
      const noScriptPage = await noScript.newPage();
      // Past the threshold on the visitor's clock as well, where the band would otherwise show.
      const late = new Date(Date.now() + (STALE_AFTER_DAYS + 30) * DAY_MS);
      await page.clock.setFixedTime(late);
      for (const view of [page, noScriptPage]) {
        for (const route of ['/', '/about/', '/status/']) {
          await view.goto(route);
          const notices = view.locator(EDITION_NOTICES);
          await expect(notices, route).toHaveCount(1);
          await expect(notices, route).toBeVisible();
          await check(notices, view, route);
        }
      }
    } finally {
      await noScript.close();
    }
  }

  test('a build that knew its edition was behind shows one notice, with or without scripts', async ({
    browser,
    page,
  }) => {
    const banner = buildEditionBanner(DIST);
    test.skip(
      banner === null || banner === 'ended-banner',
      'this build was made from an edition that was current or final',
    );
    await expectOneNotice(browser, page, async (notices, view, route) => {
      await expect(notices, route).toContainText(COLLECTION_LATE);
      const edition = await view
        .getByTestId('footer-source')
        .locator('.nowrap')
        .nth(1)
        .textContent();
      await expect(notices, route).toContainText(`마지막으로 성공한 ${String(edition)}`);
    });
  });

  test('a build that knew its final edition was behind says collection ended, with or without scripts', async ({
    browser,
    page,
  }) => {
    test.skip(buildEditionBanner(DIST) !== 'ended-banner', 'this build printed no ended banner');
    const week = String(FINAL_EDITION_WEEK);
    await expectOneNotice(browser, page, async (notices, _view, route) => {
      await expect(notices, route).toContainText(collectionEndedLine(week));
      await expect(notices, route).not.toContainText(COLLECTION_LATE);
    });
  });

  test('/status prints the same day count the band waits for', async ({ page }) => {
    await page.goto('/status/');
    await expect(page.getByTestId('status-stale-days')).toHaveText(`${String(STALE_AFTER_DAYS)}일`);
  });
});
