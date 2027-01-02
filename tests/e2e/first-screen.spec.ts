import { expect, test, type Page } from '@playwright/test';
import { resolveAudit, surfaceLabel } from '../../src/components/audit-data.ts';
import { COPIED_PATH } from '../../src/components/copied-view.ts';
import { editionLabelFor } from '../../src/components/copy.ts';
import { FIND_PREFIX } from '../../src/components/find-record.ts';
import { landingChips } from '../../src/components/landing-result.ts';
import { landingPlate, plateLabelFor, plateMetaLead } from '../../src/components/lead-pair-view.ts';
import { loadSite } from '../../src/components/site-data.ts';

/*
 * The landing's first screen on a phone, read from whatever build is served (fixture or real data,
 * selected with `--grep @data-smoke` before a deploy): the lead pair plate above the chips, the
 * remaining pages right under the action bar, the edition-wide count below the fold, no layout
 * shift while the page and its fonts load on a slow connection (also on a return visit that shows
 * the record strip), keyboard focus that never lands under the pinned bar, and a bar that is pinned
 * only on screens tall enough to hold it whole.
 */

const PHONE = { width: 390, height: 844 };
const PROJECT = 'mobile-390';
const ATTRIBUTION = '출처: GenRank.com';
const MIN_TARGET = 44;
// The Core Web Vitals line for a good page.
const CLS_MAX = 0.1;
// Late shifts (a font subset, a script) land within a few seconds of the network going quiet.
const SETTLE_MS = 3000;
// DevTools' Slow 4G: 562.5ms latency, 1.6 Mbps down and 750 Kbps up, each x 0.9, in bytes/s.
const SLOW_4G = {
  offline: false,
  latency: 562.5,
  downloadThroughput: (1.6 * 1024 * 1024 * 0.9) / 8,
  uploadThroughput: (750 * 1024 * 0.9) / 8,
};
const CPU_SLOWDOWN = 4;
// More Tab presses than the landing has stops before the sheet's source line.
const MAX_TABS = 80;
// At 320 the plate and the chips run longer, so below 768px of height the bar sits in its slot.
const NARROW_SHORT = { width: 320, height: 700 };
const NARROW_TALL = { width: 320, height: 800 };
// Too short to hold the pinned bar under the result's top: the bar sits in its slot instead.
const SHORT_SCREENS = [
  { width: 360, height: 640 },
  { width: 375, height: 667 },
  { width: 390, height: 664 },
  NARROW_SHORT,
] as const;
const PINNED_SCREENS = [PHONE, { width: 360, height: 800 }] as const;
// Chrome's session window: shifts less than 1s apart, at most 5s long.
const SESSION_GAP_MS = 1000;
const SESSION_MAX_MS = 5000;

interface Shift {
  time: number;
  value: number;
  sources: string[];
}

/** Chrome's CLS: the largest sum of one session window of shifts without recent input. */
function cumulativeShift(shifts: readonly Shift[]): number {
  let best = 0;
  let sum = 0;
  let start = Number.NEGATIVE_INFINITY;
  let last = Number.NEGATIVE_INFINITY;
  for (const shift of [...shifts].sort((a, b) => a.time - b.time)) {
    if (shift.time - last >= SESSION_GAP_MS || shift.time - start >= SESSION_MAX_MS) {
      sum = 0;
      start = shift.time;
    }
    sum += shift.value;
    last = shift.time;
    best = Math.max(best, sum);
  }
  return best;
}

/** Runs before any page script: keeps every layout shift without recent input on the window. */
function observeShifts(): void {
  const shifts: Shift[] = [];
  Reflect.set(window, '__shifts', shifts);
  const nodeName = (node: unknown): string => {
    if (!(node instanceof Element)) return '#text';
    const marks = [...node.attributes]
      .filter((attribute) => attribute.name.startsWith('data-') || attribute.name === 'class')
      .map((attribute) => `[${attribute.name}]`)
      .join('');
    return `${node.tagName.toLowerCase()}${marks}`;
  };
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      const value: unknown = Reflect.get(entry, 'value');
      if (Reflect.get(entry, 'hadRecentInput') === true || typeof value !== 'number') continue;
      const sources: unknown = Reflect.get(entry, 'sources');
      shifts.push({
        time: Math.round(entry.startTime),
        value,
        sources: Array.isArray(sources)
          ? sources.map((source: unknown) => nodeName(Reflect.get(Object(source), 'node')))
          : [],
      });
    }
  }).observe({ type: 'layout-shift', buffered: true });
}

function isShift(value: unknown): value is Shift {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'time') === 'number' &&
    typeof Reflect.get(value, 'value') === 'number' &&
    Array.isArray(Reflect.get(value, 'sources'))
  );
}

async function readShifts(page: Page): Promise<Shift[]> {
  const shifts: unknown = await page.evaluate(() => Reflect.get(window, '__shifts'));
  return Array.isArray(shifts) ? shifts.filter(isShift) : [];
}

/** Loads the landing on Slow 4G with a 4x slower CPU and every layout shift recorded. */
async function throttle(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', SLOW_4G);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU_SLOWDOWN });
  await page.addInitScript(observeShifts);
}

// Read with Element.matches and querySelector, so only standard CSS: no Playwright :visible.
const SHEET_SOURCE_LINK =
  'article[data-result]:not([hidden]) [data-first-source] [data-source-line] a';

/** Presses Tab from the top of the page until the sheet's source-line link holds focus. */
async function tabToSheetSource(page: Page): Promise<boolean> {
  for (let presses = 0; presses < MAX_TABS; presses += 1) {
    await page.keyboard.press('Tab');
    const isThere = await page.evaluate(
      (selector) => document.activeElement?.matches(selector) === true,
      SHEET_SOURCE_LINK,
    );
    if (isThere) return true;
  }
  return false;
}

const site = loadSite(process.env);
const audit = resolveAudit(site, process.env);
const plate =
  audit === undefined
    ? null
    : landingPlate(audit, landingChips(audit)[0]?.question, (id) =>
        surfaceLabel(site.surfaces, id),
      );

test.describe('the landing first screen at 390', () => {
  // eslint-disable-next-line no-empty-pattern -- Playwright reads fixtures from a destructured first argument; this hook needs none
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJECT, 'phone only');
    test.skip(audit === undefined, 'no audit in this build');
  });

  test('opens on the lead pair plate, above the chips, with its sentence, source line and link to every pair @data-smoke', async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/');
    const shown = page.locator('[data-lead-pair]');
    if (plate === null) {
      await expect(shown).toHaveCount(0);
      return;
    }
    await expect(shown).toBeVisible();
    const box = await shown.boundingBox();
    const chips = await page.locator('[data-block="chips"]').boundingBox();
    expect(box?.y ?? Number.POSITIVE_INFINITY).toBeLessThan(chips?.y ?? 0);
    expect((box?.y ?? 0) + (box?.height ?? 0), 'the plate ends in the first screen').toBeLessThan(
      PHONE.height,
    );
    await expect(shown).toHaveAttribute('aria-label', plateLabelFor(plate.isSame));
    await expect(shown.locator('[data-lead-pair-lead]')).toHaveText(
      plateMetaLead(audit?.questions.length ?? 0),
    );
    await expect(shown.locator('.lead-pair__meta')).toContainText(plate.surfaceName);
    const question = shown.locator('[data-lead-pair-question]');
    if (plate.linksQuestion) {
      await expect(question).toHaveAttribute('href', plate.questionPath);
      await expect(question).toHaveText(plate.questionText);
    } else {
      await expect(question).toHaveCount(0);
      await expect(page.locator('article[data-result]:visible .result__q-text')).toHaveText(
        plate.questionText,
      );
    }
    await expect(shown.locator('[data-lead-pair-answer] q')).toHaveText(plate.answerSentence);
    if (!plate.showsPageSentence) {
      await expect(shown.locator('[data-lead-pair-page]')).toHaveCount(0);
    } else {
      await expect(shown.locator('[data-lead-pair-page] q')).toHaveText(plate.pageSentence);
    }
    await expect(shown.locator('[data-lead-pair-line]')).toHaveText(plate.pageLine);
    const source = shown.locator('[data-source-line]');
    await expect(source).toContainText(ATTRIBUTION);
    await expect(source).toContainText(editionLabelFor(audit?.week ?? ''));
    await expect(source).toContainText(plate.similarityNote);
    const all = shown.locator('[data-lead-pair-all]');
    await expect(all).toHaveText(plate.allPairsLink);
    await expect(all).toHaveAttribute('href', COPIED_PATH);
    expect((await all.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(MIN_TARGET);
  });

  test('keeps the remaining pages right under the action bar and the edition-wide count below the fold @data-smoke', async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/');
    const result = page.locator('article[data-result]:visible');
    const brands = result.locator('[data-block="brands"]');
    if ((await brands.count()) > 0) {
      await expect(result.locator('[data-block="actions"] + [data-block="brands"]')).toHaveCount(1);
      await expect(brands.locator('[data-lead-caution]')).toBeVisible();
      await expect(result.locator('[data-block="more"] [data-lead-brands]')).toHaveCount(0);
    }
    const fact = result.locator('[data-block="fact"]');
    if ((await fact.count()) > 0) {
      expect((await fact.boundingBox())?.y ?? 0, 'the count starts below the fold').toBeGreaterThan(
        PHONE.height,
      );
      await expect(fact.locator('[data-source-line]')).toContainText(ATTRIBUTION);
    }
  });

  test('does not shift while it loads on a slow connection @data-smoke', async ({ browser }) => {
    const context = await browser.newContext({ viewport: PHONE });
    const page = await context.newPage();
    await throttle(page);
    await page.goto('/', { waitUntil: 'load' });
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(SETTLE_MS);
    const shifts = await readShifts(page);
    console.log(`landing shifts at 390 ${JSON.stringify(shifts)}`);
    expect(cumulativeShift(shifts), JSON.stringify(shifts)).toBeLessThan(CLS_MAX);
    await context.close();
  });

  test('does not shift on a return visit with a find record of the edition @data-smoke', async ({
    browser,
  }) => {
    const slug = audit?.questions[0]?.questionSlug;
    test.skip(slug === undefined, 'no question in this build');
    const context = await browser.newContext({ viewport: PHONE });
    const page = await context.newPage();
    await page.goto('/');
    await page.evaluate(
      ({ key, week }) => {
        window.localStorage.clear();
        window.localStorage.setItem(
          key,
          JSON.stringify({ 'https://return-visit.example/post': { w: week, f: true, s: 12 } }),
        );
      },
      { key: `${FIND_PREFIX}${slug ?? ''}`, week: audit?.week ?? '' },
    );
    await throttle(page);
    await page.reload({ waitUntil: 'load' });
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(SETTLE_MS);
    await expect(page.locator('[data-watch-strip]')).toBeVisible();
    await expect(page.locator('[data-watch-status="record"]')).toHaveCount(1);
    const shifts = await readShifts(page);
    console.log(`landing return-visit shifts at 390 ${JSON.stringify(shifts)}`);
    expect(cumulativeShift(shifts), JSON.stringify(shifts)).toBeLessThan(CLS_MAX);
    await context.close();
  });

  for (const { viewport, position } of [
    { viewport: PHONE, position: 'sticky' },
    { viewport: NARROW_TALL, position: 'sticky' },
    { viewport: NARROW_SHORT, position: 'static' },
  ] as const) {
    const size = `${String(viewport.width)}x${String(viewport.height)}`;
    test(`keeps the focused sheet source link above the bar at ${size}, where the bar is ${position} @data-smoke`, async ({
      browser,
    }) => {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      await page.goto('/');
      await page.evaluate(() => document.fonts.ready);
      expect(await tabToSheetSource(page), 'Tab reaches the sheet source link').toBe(true);
      const boxes = await page.evaluate((selector) => {
        const link = document.querySelector(selector)?.getBoundingClientRect();
        const bar = document.querySelector(
          'article[data-result]:not([hidden]) [data-block="actions"]',
        );
        return {
          linkBottom: link?.bottom ?? Number.POSITIVE_INFINITY,
          barTop: bar?.getBoundingClientRect().top ?? 0,
          position: bar === null ? '' : getComputedStyle(bar).position,
        };
      }, SHEET_SOURCE_LINK);
      expect(boxes.position, 'bar position').toBe(position);
      expect(boxes.linkBottom, 'the focused link ends above the bar').toBeLessThanOrEqual(
        boxes.barTop,
      );
      await context.close();
    });
  }

  /** The shown bar's position, its box and its buttons' bottoms at scroll 0. */
  async function readBarAtStart(page: Page): Promise<{
    position: string;
    barBottom: number;
    buttons: { top: number; bottom: number }[];
    height: number;
  }> {
    return page.evaluate(() => {
      window.scrollTo({ top: 0, behavior: 'instant' });
      const bar = document.querySelector(
        'article[data-result]:not([hidden]) [data-block="actions"]',
      );
      if (bar === null) return { position: '', barBottom: 0, buttons: [], height: 0 };
      const buttons = [...bar.querySelectorAll('.btn')]
        .filter((button) => button.getClientRects().length > 0)
        .map((button) => {
          const { top, bottom } = button.getBoundingClientRect();
          return { top, bottom };
        });
      return {
        position: getComputedStyle(bar).position,
        barBottom: bar.getBoundingClientRect().bottom,
        buttons,
        height: window.innerHeight,
      };
    });
  }

  // The pinned bar cannot rise above the result's top; where that top is less than a bar's height
  // above the bottom edge, a pinned bar would hang off the screen with its buttons cut.
  for (const viewport of SHORT_SCREENS) {
    const size = `${String(viewport.width)}x${String(viewport.height)}`;
    test(`at ${size} the bar sits in its slot and no button is cut by the bottom edge @data-smoke`, async ({
      browser,
    }) => {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      await page.goto('/');
      await page.evaluate(() => document.fonts.ready);
      const bar = await readBarAtStart(page);
      expect(bar.position, 'bar position').toBe('static');
      expect(bar.buttons.length, 'buttons in the bar').toBeGreaterThan(0);
      for (const { top, bottom } of bar.buttons) {
        // Wholly on screen or wholly below it; a cut button starts above the edge and ends past it.
        const isCut = top < bar.height - 0.5 && bottom > bar.height + 0.5;
        expect(isCut, `button ${String(top)} to ${String(bottom)} at ${size}`).toBe(false);
      }
      await context.close();
    });
  }

  for (const viewport of PINNED_SCREENS) {
    const size = `${String(viewport.width)}x${String(viewport.height)}`;
    test(`at ${size} the bar is pinned with its bottom on the bottom edge @data-smoke`, async ({
      browser,
    }) => {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      await page.goto('/');
      await page.evaluate(() => document.fonts.ready);
      const bar = await readBarAtStart(page);
      expect(bar.position, 'bar position').toBe('sticky');
      expect(Math.abs(bar.height - bar.barBottom), 'bar on the bottom edge').toBeLessThanOrEqual(1);
      expect(bar.buttons.length, 'buttons in the bar').toBeGreaterThan(0);
      for (const { bottom } of bar.buttons) {
        expect(bottom, `button bottom at ${size}`).toBeLessThanOrEqual(bar.height + 0.5);
      }
      await context.close();
    });
  }
});
