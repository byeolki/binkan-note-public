import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

/*
 * The page of answers citing GenRank.com: source line and edition, our-calculation labels on every
 * count, no horizontal overflow on phones, and the landing left without a link to it. Reads the
 * built dist/, so it runs on the fixture build and on a real-data build alike.
 */

const DIST = 'dist';
const ROUTE = '/genrank-cited/';
const PHONE_WIDTHS = [320, 360, 390] as const;
const HEIGHT = 844;
const DERIVED = '자체 계산';

function firstQuestionRoute(): string | null {
  const dir = join(DIST, 'q');
  if (!existsSync(dir)) return null;
  const name = readdirSync(dir, { withFileTypes: true }).find((entry) => entry.isDirectory())?.name;
  return name === undefined ? null : `/q/${name}/`;
}

test.describe('answers citing GenRank.com', () => {
  test('the page shows the source, the edition and our-calculation labels', async ({ page }) => {
    await page.goto(ROUTE);
    await expect(page.locator('h1')).toHaveText('GenRank.com 페이지를 인용한 답변');
    const sourceLines = page.locator('[data-source-line]');
    if ((await page.locator('[data-genrank-cited-lead]').count()) === 0) return;
    await expect(sourceLines.first()).toContainText('출처: GenRank.com');
    await expect(sourceLines.first().locator('[data-edition]')).toContainText('에디션');
    for (const block of await page.locator('[data-derived]').all()) {
      const text = (await block.textContent()) ?? '';
      const sectionText =
        (await block.evaluate((node) => node.closest('section')?.textContent ?? '')) || text;
      expect(text.includes(DERIVED) || sectionText.includes(DERIVED)).toBe(true);
    }
  });

  test('the page names no cause and never says copied', async ({ page }) => {
    await page.goto(ROUTE);
    const text = (await page.locator('main').textContent()) ?? '';
    expect(text).not.toMatch(/AI들|베꼈|따라\s?했|오염|순환/u);
  });

  for (const width of PHONE_WIDTHS) {
    test(`no horizontal overflow at ${String(width)} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: HEIGHT });
      const routes = [ROUTE, firstQuestionRoute()].filter((route) => route !== null);
      for (const route of routes) {
        await page.goto(route);
        await page.evaluate(() => {
          for (const fold of document.querySelectorAll('details')) fold.open = true;
        });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, route).toBeLessThanOrEqual(0);
      }
    });
  }

  test('the question list links are at least 24 px tall and clear of the question link', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: HEIGHT });
    await page.goto(ROUTE);
    for (const row of await page.locator('[data-genrank-cited-question]').all()) {
      const questionLink = row.locator(':scope > a');
      const question = (await questionLink.count()) > 0 ? await questionLink.boundingBox() : null;
      for (const link of await row.locator('.genrank-cited-question__meta a').all()) {
        const box = await link.boundingBox();
        if (box === null) continue;
        expect(box.height).toBeGreaterThanOrEqual(24);
        if (question !== null) expect(box.y).toBeGreaterThanOrEqual(question.y + question.height);
      }
    }
  });

  test('a quote keeps its question link on a line with its source, at any question length @data-smoke', async ({
    page,
  }) => {
    await page.goto(ROUTE);
    const note = page.locator('[data-genrank-cited-quote] .genrank-cited-note:has(> a)').first();
    test.skip((await note.count()) === 0, 'no quote with a question page in this build');
    for (const width of PHONE_WIDTHS) {
      await page.setViewportSize({ width, height: HEIGHT });
      // Every length of a spaced question, so some length ends the link exactly at the line end.
      const alone = await note.evaluate((element) => {
        const link = element.querySelector(':scope > a');
        const source = link?.nextElementSibling?.firstChild;
        if (!(link instanceof HTMLElement) || !(source instanceof Text))
          return ['no link or source'];
        const words = '비상주 사무실 서비스 괜찮은 공유오피스 추천해 줘 '.repeat(3);
        const lengths: number[] = [];
        for (let length = 4; length <= words.length; length += 1) {
          link.textContent = words.slice(0, length).trim();
          const last = [...link.getClientRects()].at(-1);
          const range = document.createRange();
          range.setStart(source, 0);
          range.setEnd(source, 1);
          const separator = range.getClientRects()[0];
          if (last === undefined || separator === undefined) continue;
          if (Math.abs(last.top - separator.top) > 1) lengths.push(length);
        }
        return lengths.map((length) => `length ${String(length)}`);
      });
      expect(alone, String(width)).toEqual([]);
    }
  });

  test('an edition without a citing question says so instead of listing none', async ({ page }) => {
    await page.goto(ROUTE);
    const questions = page.locator('[data-block="genrank-cited-questions"]');
    if ((await questions.count()) === 0) return;
    if ((await page.locator('[data-genrank-cited-question]').count()) > 0) {
      await expect(page.locator('[data-genrank-cited-none]')).toHaveCount(0);
      return;
    }
    await expect(questions).toContainText(
      '이번 에디션에는 GenRank.com 페이지를 인용한 질문이 없어요',
    );
    await expect(questions).not.toContainText('질문 0개');
    await expect(questions.locator('[data-source-line]')).toContainText('출처: GenRank.com');
  });

  test('the landing does not link to the page', () => {
    const landing = readFileSync(join(DIST, 'index.html'), 'utf8');
    expect(landing).not.toContain(`href="${ROUTE}"`);
  });

  test('the about page links to it', () => {
    const about = readFileSync(join(DIST, 'about', 'index.html'), 'utf8');
    expect(about).toContain(`href="${ROUTE}"`);
  });
});
