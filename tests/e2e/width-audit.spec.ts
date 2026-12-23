import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, test, type Browser } from '@playwright/test';

/*
 * Per-width measurement of the built site: horizontal overflow, standalone tap targets under 44 px
 * and text under 4.5:1 contrast, at six widths on five page kinds. It reads routes from dist/, so
 * it runs on the fixture build in CI and on a real-data build before the README table is updated.
 * With WIDTH_AUDIT_OUT set it also writes the measured table (JSON and Markdown) to that path.
 */

const WIDTHS = [320, 360, 390, 768, 1024, 1440] as const;
const HEIGHT = 900;
const MIN_TARGET_PX = 44;
const WCAG_MIN_TARGET_PX = 24;
const MIN_CONTRAST = 4.5;
const MATRIX_PROJECT = 'desktop-1280';
const DIST = 'dist';
const PREFERRED_QUESTION = 'affordable-mattresses-ko';
const SWEEP_TIMEOUT_MS = 600_000;

interface SmallTarget {
  label: string;
  width: number;
  height: number;
}

interface PageMeasure {
  overflowPx: number;
  smallTargets: SmallTarget[];
  lowContrast: string[];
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
  const fixed = ['/', '/changes/', '/about/'].filter((route) =>
    existsSync(join(DIST, route, 'index.html')),
  );
  const dynamic = [firstRoute('q', PREFERRED_QUESTION), firstRoute('c')].filter(
    (route): route is string => route !== null,
  );
  return [...fixed, ...dynamic];
}

/**
 * Runs in the page. A target is standalone unless it is an inline element sharing its line box
 * with other text (WCAG 2.5.8 inline exception). Its size is the hit area found by probing
 * elementFromPoint outwards from its centre, so a pseudo-element that enlarges the hit area counts.
 * Contrast composites colour and background (with ancestor opacity) up to the first opaque layer;
 * text over a background image is skipped because its contrast cannot be read from styles.
 */
function measureInPage(args: { minTarget: number; minContrast: number }): PageMeasure {
  const { minTarget, minContrast } = args;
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
    if (rects.length === 0) return false;
    const style = getComputedStyle(element);
    return style.visibility !== 'hidden' && element.closest('.sr') === null;
  };
  const describe = (element: Element): string =>
    `${element.tagName.toLowerCase()}${element.className && typeof element.className === 'string' ? '.' + element.className.trim().split(/\s+/).join('.') : ''} "${(element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 24)}"`;

  const overflowPx = document.documentElement.scrollWidth - document.documentElement.clientWidth;

  const blockOf = (element: Element): Element => {
    let node: Element | null = element.parentElement;
    while (node !== null) {
      const display = getComputedStyle(node).display;
      if (display !== 'inline' && display !== 'contents') return node;
      node = node.parentElement;
    }
    return document.body;
  };
  const isInline = (element: Element): boolean => {
    if (!getComputedStyle(element).display.startsWith('inline')) return false;
    const own = (element.textContent ?? '').replace(/\s+/g, '');
    const block = (blockOf(element).textContent ?? '').replace(/\s+/g, '');
    return block.length > own.length;
  };
  const reach = (element: Element, x: number, y: number, dx: number, dy: number): number => {
    let distance = 0;
    for (let step = 1; step <= minTarget; step += 1) {
      const hit = document.elementFromPoint(x + dx * step, y + dy * step);
      if (hit === null || !(hit === element || element.contains(hit) || hit.contains(element))) {
        break;
      }
      distance = step;
    }
    return distance;
  };
  const selector =
    'a[href], button, summary, input:not([type="hidden"]), select, textarea, [role="button"]';
  const smallTargets: SmallTarget[] = [];
  for (const element of document.querySelectorAll(selector)) {
    if (!isShown(element) || isInline(element)) continue;
    if (element.closest('[disabled], [aria-disabled="true"]') !== null) continue;
    element.scrollIntoView({ block: 'center', inline: 'center' });
    const box = element.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) continue;
    // Still outside the viewport after scrolling: parked off-screen until focused (skip link).
    if (box.bottom <= 0 || box.right <= 0 || box.top >= innerHeight || box.left >= innerWidth) {
      continue;
    }
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const height = reach(element, x, y, 0, -1) + reach(element, x, y, 0, 1) + 1;
    const width = reach(element, x, y, -1, 0) + reach(element, x, y, 1, 0) + 1;
    // Probing steps a whole pixel, so the box itself is the floor; the probe only adds the area a
    // pseudo-element lends. A target covered at its centre (by a sticky bar) keeps its own box.
    const atCentre = document.elementFromPoint(x, y);
    const covered = atCentre === null || !(atCentre === element || element.contains(atCentre));
    const tall = covered ? box.height : Math.max(box.height, height);
    const wide = covered ? box.width : Math.max(box.width, width);
    if (tall < minTarget - 0.5 || wide < minTarget - 0.5) {
      smallTargets.push({
        label: describe(element),
        width: Math.round(wide),
        height: Math.round(tall),
      });
    }
  }
  window.scrollTo(0, 0);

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
  return { overflowPx, smallTargets, lowContrast };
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
    details[route] = await page.evaluate(measureInPage, {
      minTarget: MIN_TARGET_PX,
      minContrast: MIN_CONTRAST,
    });
  }
  await context.close();
  const measures = Object.values(details);
  return {
    width,
    overflowPx: Math.max(...measures.map((measure) => measure.overflowPx)),
    smallTargets: measures.reduce((sum, measure) => sum + measure.smallTargets.length, 0),
    tinyTargets: measures.reduce(
      (sum, measure) =>
        sum +
        measure.smallTargets.filter(
          (target) => Math.min(target.width, target.height) < WCAG_MIN_TARGET_PX,
        ).length,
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
    '| width | horizontal overflow px (max) | standalone targets under 44 px | of those under 24 px | text under 4.5:1 |',
    '|---|---|---|---|---|',
    ...rows.map(
      (row) =>
        `| ${String(row.width)} | ${String(row.overflowPx)} | ${String(row.smallTargets)} | ${String(row.tinyTargets)} | ${String(row.lowContrast)} |`,
    ),
  ];
  return `${lines.join('\n')}\n`;
}

test.describe('per-width measurement', () => {
  test('no width scrolls sideways or has text under 4.5:1, and small targets are listed', async ({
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
    }
  });
});
