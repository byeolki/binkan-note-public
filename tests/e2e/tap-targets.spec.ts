import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

/*
 * Every standalone link or control on a phone has a tap area at least 44px high. A link inside a
 * running sentence is exempt (WCAG 2.5.8 inline exception): one whose block has text of its own on
 * the same line. The height is measured by hit testing down the middle of the target, so a padded
 * row and a pseudo-element hit area both count, and a neighbour drawn over it does not. Routes come
 * from the built dist/, so the check runs on the fixture build and on a real-data build alike.
 */

const MATRIX_PROJECT = 'desktop-1280';
const DIST = 'dist';
const MIN_TARGET = 44;
// Hit testing runs in quarter pixels; a box edge on a fractional pixel may lose up to half a pixel.
const ROUNDING = 0.5;
const WIDTHS = [320, 390];
const SWEEP_TIMEOUT_MS = 300_000;

function questionPages(): { route: string; html: string }[] {
  const root = join(DIST, 'q');
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, 'index.html')))
    .map((entry) => ({
      route: `/q/${entry.name}/`,
      html: readFileSync(join(root, entry.name, 'index.html'), 'utf8'),
    }));
}

/** The landing, /about, /changes and question pages that between them show every step kind. */
function sweepRoutes(): string[] {
  const questions = questionPages();
  const firstWith = (marker: string): string[] => {
    const found = questions.find(({ html }) => html.includes(marker));
    return found === undefined ? [] : [found.route];
  };
  const picked = [
    ...questions.slice(0, 1).map(({ route }) => route),
    ...firstWith('data-rival-what'),
    ...firstWith('data-toggle-what'),
    ...firstWith('data-step="most_cited_pages"'),
  ];
  return ['/', '/about/', '/changes/', ...new Set(picked)];
}

/** Runs in the page: each visible standalone target under the minimum, with its hit height. */
function smallTargets(minTarget: number): string[] {
  const SELECTOR = 'a[href], button, summary, input, select, [role="button"]';
  const PROBE_RANGE = 40;
  const STEP = 0.25;
  const isVisible = (el: Element): boolean => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return (
      rect.width > 1 &&
      rect.height > 1 &&
      style.visibility !== 'hidden' &&
      el.closest('[hidden], [aria-hidden="true"], .sr') === null
    );
  };
  const blockOf = (el: Element): Element => {
    let node: Element | null = el.parentElement;
    while (node !== null) {
      const display = getComputedStyle(node).display;
      if (!display.startsWith('inline') && display !== 'contents') return node;
      node = node.parentElement;
    }
    return document.body;
  };
  /** A text node of the target's block, outside the target, drawn on the target's line. */
  const sharesLineWithText = (el: Element): boolean => {
    const rect = el.getBoundingClientRect();
    const walker = document.createTreeWalker(blockOf(el), NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (el.contains(node) || (node.textContent ?? '').trim() === '') continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const line of range.getClientRects()) {
        const overlap = Math.min(line.bottom, rect.bottom) - Math.max(line.top, rect.top);
        if (overlap > line.height / 2) return true;
      }
    }
    return false;
  };
  const hitHeight = (el: Element): number => {
    // The skip link is drawn off-screen until a keyboard focuses it, so it is measured focused.
    if (el instanceof HTMLElement && el.matches('.skip-link')) el.focus();
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    const rect = el.getBoundingClientRect();
    const x = Math.min(Math.max(rect.left + rect.width / 2, 0), window.innerWidth - 1);
    const middle = rect.top + rect.height / 2;
    const hits = (y: number): boolean => {
      const hit = document.elementFromPoint(x, y);
      return hit !== null && (hit === el || el.contains(hit));
    };
    let top = middle;
    while (top > middle - PROBE_RANGE && hits(top - STEP)) top -= STEP;
    let bottom = middle;
    while (bottom < middle + PROBE_RANGE && hits(bottom + STEP)) bottom += STEP;
    const height = hits(middle) ? bottom - top + STEP : 0;
    if (el instanceof HTMLElement) el.blur();
    return height;
  };
  const describe = (el: Element): string => {
    const label = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40);
    const marks = [...el.classList].map((name) => `.${name}`).join('');
    const parent = el.parentElement?.className ?? '';
    return `${el.tagName.toLowerCase()}${marks} in .${parent} "${label}"`;
  };
  // Folded rows are targets too once opened, and a closed fold's content cannot be hit tested.
  for (const fold of document.querySelectorAll('details')) fold.open = true;
  return [...document.querySelectorAll(SELECTOR)]
    .filter((el) => isVisible(el) && !sharesLineWithText(el))
    .flatMap((el) => {
      const height = hitHeight(el);
      return height >= minTarget ? [] : [`${describe(el)} ${height.toFixed(2)}px`];
    });
}

test.describe('tap targets on phones', () => {
  for (const width of WIDTHS) {
    test(`every standalone target is at least 44px high at ${String(width)} @data-smoke`, async ({
      browser,
    }, testInfo) => {
      test.skip(testInfo.project.name !== MATRIX_PROJECT, 'sets its own viewport');
      test.setTimeout(SWEEP_TIMEOUT_MS);
      const context = await browser.newContext({ viewport: { width, height: 800 } });
      const page = await context.newPage();
      const small: string[] = [];
      for (const route of sweepRoutes()) {
        await page.goto(route);
        for (const target of await page.evaluate(smallTargets, MIN_TARGET - ROUNDING)) {
          small.push(`${route} ${target}`);
        }
      }
      await context.close();
      expect(small).toEqual([]);
    });
  }
});
