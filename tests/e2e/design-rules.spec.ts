import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

/*
 * The built pages paint no shadow, gradient or backdrop blur: the source checks in
 * tests/unit/design-rules.test.ts read the files, and this reads the computed style of every
 * visible element and its ::before and ::after on the landing and one question page at a phone
 * width. Routes come from dist/, so it runs on the fixture build and on a real-data build alike.
 */

const MATRIX_PROJECT = 'desktop-1280';
const DIST = 'dist';
const WIDTH = 390;

function firstQuestionRoute(): string | null {
  const root = join(DIST, 'q');
  if (!existsSync(root)) return null;
  const name = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, 'index.html')))
    .map((entry) => entry.name)
    .sort()[0];
  return name === undefined ? null : `/q/${name}/`;
}

/** Runs in the page: each visible box or pseudo-element with a shadow, gradient or backdrop blur. */
function paintedDecoration(): string[] {
  const describe = (el: Element, pseudo: string): string =>
    `${el.tagName.toLowerCase()}${[...el.classList].map((name) => `.${name}`).join('')}${pseudo}`;
  const found: string[] = [];
  for (const el of document.querySelectorAll('body *')) {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    if (getComputedStyle(el).visibility === 'hidden') continue;
    for (const pseudo of ['', '::before', '::after']) {
      const style = getComputedStyle(el, pseudo === '' ? null : pseudo);
      if (pseudo !== '' && style.content === 'none') continue;
      if (style.boxShadow !== 'none') found.push(`${describe(el, pseudo)} box-shadow`);
      if (style.backgroundImage.includes('gradient'))
        found.push(`${describe(el, pseudo)} gradient`);
      if (style.backdropFilter !== 'none' && style.backdropFilter !== '')
        found.push(`${describe(el, pseudo)} backdrop-filter`);
    }
  }
  return found;
}

test('the landing and a question page paint no shadow, gradient or backdrop blur at 390', async ({
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== MATRIX_PROJECT, 'sets its own viewport');
  const question = firstQuestionRoute();
  const routes = ['/', ...(question === null ? [] : [question])];
  const context = await browser.newContext({ viewport: { width: WIDTH, height: 844 } });
  const page = await context.newPage();
  const found: string[] = [];
  for (const route of routes) {
    await page.goto(route);
    await page.evaluate(() => {
      for (const fold of document.querySelectorAll('details')) fold.open = true;
    });
    for (const hit of await page.evaluate(paintedDecoration)) found.push(`${route} ${hit}`);
  }
  await context.close();
  expect(question).not.toBeNull();
  expect(found).toEqual([]);
});
