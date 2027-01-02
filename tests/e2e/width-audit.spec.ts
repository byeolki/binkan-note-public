import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, test, type Browser } from '@playwright/test';

/*
 * Per-width measurement of the built site: horizontal overflow, standalone tap targets under 44 px
 * and text under 4.5:1 contrast, at seven widths on the landing, the list pages, a question page,
 * a category page and the 404 page. It reads routes from dist/, so
 * it runs on the fixture build in CI and on a real-data build before the README table is updated.
 * Targets are counted exactly as tests/e2e/tap-targets.spec.ts asserts them on phones, so the table
 * and that test cannot disagree; at phone widths it asserts none is under 44 px, and overflow is
 * measured both as the page loads and with every fold open. With WIDTH_AUDIT_OUT set it also writes the measured table (JSON
 * and Markdown) to that path.
 */

const WIDTHS = [320, 360, 390, 768, 1024, 1440, 1920] as const;
const HEIGHT = 900;
const MIN_TARGET_PX = 44;
const WCAG_MIN_TARGET_PX = 24;
// Hit testing runs in quarter pixels; a box edge on a fractional pixel may lose up to half a pixel.
const ROUNDING = 0.5;
const MIN_CONTRAST = 4.5;
const MATRIX_PROJECT = 'desktop-1280';
const DIST = 'dist';
const PREFERRED_QUESTION = 'affordable-mattresses-ko';
const SWEEP_TIMEOUT_MS = 600_000;
// Phone widths, where a finger is the pointer and every standalone target must reach 44 px.
const TOUCH_WIDTHS: ReadonlySet<number> = new Set([320, 360, 390]);

interface SmallTarget {
  label: string;
  /** Hit height in px: the tap area found by hit testing down the middle of the target. */
  height: number;
}

interface PageLook {
  overflowPx: number;
  lowContrast: string[];
}

interface PageMeasure extends PageLook {
  smallTargets: SmallTarget[];
  /** Overflow with every fold opened, as after a visitor taps each '더 보기'. */
  openOverflowPx: number;
}

interface WidthRow {
  width: number;
  overflowPx: number;
  smallTargets: number;
  /** Of the targets under 44 px, those also under the 24 px minimum of WCAG 2.2 (2.5.8). */
  tinyTargets: number;
  lowContrast: number;
  details: Record<string, PageMeasure>;
}

function firstRoute(root: string, preferred?: string): string | null {
  const dir = join(DIST, root);
  if (!existsSync(dir)) return null;
  const names = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(dir, entry.name, 'index.html')))
    .map((entry) => entry.name)
    .sort();
  const name = preferred !== undefined && names.includes(preferred) ? preferred : names[0];
  return name === undefined ? null : `/${root}/${name}/`;
}

function auditedRoutes(): string[] {
  const fixed = ['/', '/changes/', '/copied/', '/about/', '/one-list/'].filter((route) =>
    existsSync(join(DIST, route, 'index.html')),
  );
  const notFound = existsSync(join(DIST, '404.html')) ? ['/404.html'] : [];
  const dynamic = [firstRoute('q', PREFERRED_QUESTION), firstRoute('c')].filter(
    (route): route is string => route !== null,
  );
  return [...fixed, ...dynamic, ...notFound];
}

/**
 * Runs in the page. Contrast composites colour and background (with ancestor opacity) up to the
 * first opaque layer; text over a background image is skipped because its contrast cannot be read
 * from styles.
 */
function measureLook(minContrast: number): PageLook {
  // Text hidden from assistive technology is decoration (an arrow between two editions), which
  // WCAG 1.4.3 exempts; `.sr` text is for screen readers only and never painted.
  type Rgba = [number, number, number, number];
  const parse = (value: string): Rgba => {
    const match = /rgba?\(([^)]+)\)/.exec(value);
    if (match === null) return [0, 0, 0, 0];
    const parts = (match[1] ?? '')
      .split(/[\s,/]+/)
      .filter(Boolean)
      .map(Number);
    return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
  };
  const over = (top: Rgba, bottom: Rgba): Rgba => {
    const alpha = top[3] + bottom[3] * (1 - top[3]);
    if (alpha === 0) return [0, 0, 0, 0];
    const mix = (index: 0 | 1 | 2) =>
      (top[index] * top[3] + bottom[index] * bottom[3] * (1 - top[3])) / alpha;
    return [mix(0), mix(1), mix(2), alpha];
  };
  const luminance = ([r, g, b]: Rgba): number => {
    const channel = (value: number) => {
      const s = value / 255;
      return s <= 0.039_28 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  };
  const isShown = (element: Element): boolean => {
    const rects = element.getClientRects();
    if (rects.length === 0 || !element.checkVisibility()) return false;
    const style = getComputedStyle(element);
    return style.visibility !== 'hidden' && element.closest('.sr') === null;
  };
  const describe = (element: Element): string =>
    `${element.tagName.toLowerCase()}${element.className && typeof element.className === 'string' ? '.' + element.className.trim().split(/\s+/).join('.') : ''} "${(element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 24)}"`;

  const overflowPx = document.documentElement.scrollWidth - document.documentElement.clientWidth;

  const lowContrast: string[] = [];
  const seen = new Set<Element>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (parent === null || seen.has(parent) || (node.textContent ?? '').trim() === '') continue;
    seen.add(parent);
    if (!isShown(parent) || parent.closest('script, style, noscript') !== null) continue;
    if (parent.closest('[disabled], [aria-disabled="true"], [aria-hidden="true"]') !== null)
      continue;
    let background: Rgba = [0, 0, 0, 0];
    let opacity = 1;
    let overImage = false;
    for (let layer: Element | null = parent; layer !== null; layer = layer.parentElement) {
      const style = getComputedStyle(layer);
      opacity *= Number(style.opacity);
      if (background[3] < 1) {
        if (style.backgroundImage !== 'none') overImage = true;
        background = over(background, parse(style.backgroundColor));
      }
    }
    if (overImage && background[3] < 1) continue;
    background = over(background, [255, 255, 255, 1]);
    const ink = parse(getComputedStyle(parent).color);
    const foreground = over([ink[0], ink[1], ink[2], ink[3] * opacity], background);
    const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
    const ratio = ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
    if (ratio < minContrast) lowContrast.push(`${describe(parent)} ${ratio.toFixed(2)}`);
  }
  return { overflowPx, lowContrast };
}

/**
 * Runs in the page: each visible standalone target under the minimum, with its hit height. The
 * same rules as tests/e2e/tap-targets.spec.ts: every fold opened, a target exempt when its block
 * has text of its own on the target's line (WCAG 2.5.8 inline exception), and the height measured
 * by hit testing, so a padded row and a pseudo-element hit area count and a neighbour drawn over
 * the target does not.
 */
function measureTargets(minTarget: number): SmallTarget[] {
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
  for (const fold of document.querySelectorAll('details')) fold.open = true;
  const small = [...document.querySelectorAll(SELECTOR)]
    .filter((el) => isVisible(el) && !sharesLineWithText(el))
    .flatMap((el) => {
      const height = hitHeight(el);
      return height >= minTarget ? [] : [{ label: describe(el), height }];
    });
  window.scrollTo(0, 0);
  return small;
}

async function measureWidth(browser: Browser, width: number, routes: string[]): Promise<WidthRow> {
  const context = await browser.newContext({
    viewport: { width, height: HEIGHT },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  const details: Record<string, PageMeasure> = {};
  for (const route of routes) {
    const response = await page.goto(route);
    expect(response?.status(), route).toBe(200);
    // Looks first, on the page as it loads; measuring targets opens every fold, and the second
    // look then reaches the text inside the folds.
    const look = await page.evaluate(measureLook, MIN_CONTRAST);
    const smallTargets = await page.evaluate(measureTargets, MIN_TARGET_PX - ROUNDING);
    const openOverflowPx = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    const lookOpen = await page.evaluate(measureLook, MIN_CONTRAST);
    details[route] = {
      ...look,
      lowContrast: [...new Set([...look.lowContrast, ...lookOpen.lowContrast])],
      smallTargets,
      openOverflowPx,
    };
  }
  await context.close();
  const measures = Object.values(details);
  return {
    width,
    overflowPx: Math.max(
      ...measures.flatMap((measure) => [measure.overflowPx, measure.openOverflowPx]),
    ),
    smallTargets: measures.reduce((sum, measure) => sum + measure.smallTargets.length, 0),
    tinyTargets: measures.reduce(
      (sum, measure) =>
        sum + measure.smallTargets.filter((target) => target.height < WCAG_MIN_TARGET_PX).length,
      0,
    ),
    lowContrast: measures.reduce((sum, measure) => sum + measure.lowContrast.length, 0),
    details,
  };
}

function markdownTable(rows: readonly WidthRow[], routes: readonly string[]): string {
  const lines = [
    `Pages: ${routes.join(', ')}`,
    '',
    '| width | horizontal overflow px (max, folds closed or open) | standalone targets under 44 px | of those under 24 px | text under 4.5:1 |',
    '|---|---|---|---|---|',
    ...rows.map(
      (row) =>
        `| ${String(row.width)} | ${String(row.overflowPx)} | ${String(row.smallTargets)} | ${String(row.tinyTargets)} | ${String(row.lowContrast)} |`,
    ),
  ];
  return `${lines.join('\n')}\n`;
}

test.describe('per-width measurement', () => {
  test('no width scrolls sideways or has text under 4.5:1, and phones have no small target', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== MATRIX_PROJECT, 'sets its own viewports');
    test.setTimeout(SWEEP_TIMEOUT_MS);
    const routes = auditedRoutes();
    expect(routes.length).toBeGreaterThan(0);
    const rows: WidthRow[] = [];
    for (const width of WIDTHS) rows.push(await measureWidth(browser, width, routes));

    const table = markdownTable(rows, routes);
    await testInfo.attach('width-audit.md', { body: table, contentType: 'text/markdown' });
    const out = process.env['WIDTH_AUDIT_OUT'];
    if (out !== undefined && out !== '') {
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(`${out}.json`, JSON.stringify(rows, null, 2));
      writeFileSync(`${out}.md`, table);
    }

    for (const row of rows) {
      expect(row.overflowPx, `overflow at ${String(row.width)}`).toBeLessThanOrEqual(0);
      const lowContrast = Object.entries(row.details).flatMap(([route, measure]) =>
        measure.lowContrast.map((item) => `${route} ${item}`),
      );
      expect(lowContrast, `contrast at ${String(row.width)}`).toEqual([]);
      if (!TOUCH_WIDTHS.has(row.width)) continue;
      const small = Object.entries(row.details).flatMap(([route, measure]) =>
        measure.smallTargets.map((target) => `${route} ${target.label} ${String(target.height)}px`),
      );
      expect(small, `targets under 44 px at ${String(row.width)}`).toEqual([]);
    }
  });
});

/** The first built question page with a steady block, or null when no question has one. */
function steadyRoute(): string | null {
  const root = join(DIST, 'q');
  if (!existsSync(root)) return null;
  const slug = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .find((name) => {
      const file = join(root, name, 'index.html');
      return existsSync(file) && readFileSync(file, 'utf8').includes('data-block="steady"');
    });
  return slug === undefined ? null : `/q/${slug}/`;
}

test.describe('steady block widths', () => {
  test('the block never sticks out sideways at 320, 360, 390 or 1440, folds closed or open', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== MATRIX_PROJECT, 'sets its own viewports');
    const route = steadyRoute();
    test.skip(route === null, 'no question of this build has a steady block');
    const context = await browser.newContext({ viewport: { width: 320, height: HEIGHT } });
    const page = await context.newPage();
    await page.goto(route ?? '/');
    const sticking: string[] = [];
    for (const isOpen of [false, true]) {
      if (isOpen) {
        await page.evaluate(() => {
          for (const fold of document.querySelectorAll('details')) fold.open = true;
        });
      }
      for (const width of [320, 360, 390, 1440]) {
        await page.setViewportSize({ width, height: HEIGHT });
        const measure = await page.locator('[data-block="steady"]').evaluate((block) => {
          const viewport = document.documentElement.clientWidth;
          const out = [block, ...block.querySelectorAll('*')].filter(
            (element) =>
              element.closest('.sr') === null &&
              element.getBoundingClientRect().right > viewport + 0.5,
          ).length;
          return {
            out,
            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          };
        });
        if (measure.out > 0 || measure.overflow > 0) {
          sticking.push(
            `${String(width)}${isOpen ? ' open' : ''}: ${String(measure.out)} elements, +${String(measure.overflow)}px`,
          );
        }
      }
    }
    expect(sticking).toEqual([]);
    await context.close();
  });
});
