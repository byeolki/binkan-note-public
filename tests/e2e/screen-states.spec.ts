import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { STALE_AFTER_DAYS } from '../../src/components/edition-age.ts';

/*
 * Result states that depend on the data rather than on the network: a landing result whose
 * answers hold no sentence close to a page with a visible disclosure, the pages a question's
 * label could not read, and a weekly GenRank collection that failed, which leaves the last good
 * edition on screen. Routes come from dist/, so the checks run on the fixture and real builds.
 */
const DAY_MS = 86_400_000;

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

  test('a failed GenRank collection keeps the last good edition and says so in the band', async ({
    page,
  }) => {
    const band = page.locator('[data-edition-age]');
    await page.goto('/');
    const week = String(await band.getAttribute('data-week'));
    const editionDay = new Date(`${week}T12:00:00+09:00`);
    const [year, month, day] = week.split('-').map(Number);
    await page.clock.setFixedTime(new Date(editionDay.getTime() + (STALE_AFTER_DAYS + 1) * DAY_MS));
    await page.reload();
    await expect(band).toBeVisible();
    await expect(band).toContainText('새 에디션 수집이 늦어지거나 실패했어요');
    await expect(band).toContainText(
      `마지막으로 성공한 ${String(month)}월 ${String(day)}일 에디션`,
    );
    await expect(page.locator('[data-source-line]:visible [data-edition]').first()).toHaveText(
      `${String(year)}년 ${String(month)}월 ${String(day)}일 에디션`,
    );
  });

  test('/status prints the same day count the band waits for', async ({ page }) => {
    await page.goto('/status/');
    await expect(page.getByTestId('status-stale-days')).toHaveText(`${String(STALE_AFTER_DAYS)}일`);
  });
});
