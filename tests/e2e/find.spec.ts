import { recordRowText } from '../../src/components/return-view.ts';
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';
import { resolveAudit } from '../../src/components/audit-data.ts';
import { editionLabelFor } from '../../src/components/copy.ts';
import {
  FIND_START_KEY,
  SAVED_NOTE,
  SHARE_COPIED,
  UNSAVED_NOTE,
  allDoneLine,
  awayHeading,
  findKey,
  foundSentence,
  nextLabel,
  notFoundNote,
  notFoundSentence,
  sharedText,
  tallyFind,
  tallyLine,
} from '../../src/components/find-record.ts';
import {
  FIND_BUTTON,
  LANDING_TARGETS,
  SCRIPTS_OFF_LINE,
  findTargets,
  leadQuoteUrl,
  type FindTarget,
} from '../../src/components/find-view.ts';
import { shortDate } from '../../src/components/label-copy.ts';
import { landingChips } from '../../src/components/landing-result.ts';
import { questionLabelPath } from '../../src/components/routes.ts';
import { loadSite } from '../../src/components/site-data.ts';
import type { QuestionLabel } from '../../src/contracts/types.ts';

/*
 * "표시 직접 찾아보기" on the built site: the tap opens the cited page in a new tab, the return is
 * timed with the page clock, and what the visitor presses is kept on the device only. Every
 * outside address is fulfilled by a stub on the context, so no request leaves the test; the tests
 * also check that the site itself asks no other host for anything. Expected texts come from the
 * same modules the build uses, so the spec reads the fixture build and a real build alike.
 */

const site = loadSite(process.env);
const audit = resolveAudit(site, process.env);
const PROJECT = 'mobile-390';
const PHONE = { width: 390, height: 844 };
const AWAY_MS = 48_000;
const CLOCK_START = new Date('2026-12-28T21:00:00+09:00');
/*
 * The page clock is paused after load, past any real time the load took, so only fastForward
 * moves it and a rounded second never gains the real time a popup takes to open and close.
 */
const CLOCK_PAUSE = new Date(CLOCK_START.getTime() + 60_000);
const MIN_TARGET_PX = 44;
const ROUNDING_PX = 0.5;

function targetsOf(label: QuestionLabel): FindTarget[] {
  return findTargets(label, leadQuoteUrl(label), site.surfaces, site.manifest.weeks);
}

/** The first chip with a page to look for a line on, its index among the chips and its targets. */
function chipWithTarget(): { label: QuestionLabel; key: string; targets: FindTarget[] } | null {
  for (const chip of audit === undefined ? [] : landingChips(audit)) {
    const targets = targetsOf(chip.question);
    if (targets.length > 0) return { label: chip.question, key: chip.categoryKey, targets };
  }
  return null;
}

/** The last chip with a target, which is not the first chip whenever two chips have one. */
function lastChipWithTarget(): { label: QuestionLabel; key: string } | null {
  const chips = (audit === undefined ? [] : landingChips(audit)).filter(
    (chip) => targetsOf(chip.question).length > 0,
  );
  const last = chips.at(-1);
  return last === undefined ? null : { label: last.question, key: last.categoryKey };
}

const first = chipWithTarget();

/** Answers every request to another host with a stub page and lists the ones the site made. */
async function stubOutside(context: BrowserContext, origin: string): Promise<string[]> {
  const outside: string[] = [];
  await context.route(
    (url) => url.origin !== origin,
    async (route) => {
      outside.push(route.request().url());
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: '<!doctype html><title>stub</title><p>stub</p>',
      });
    },
  );
  return outside;
}

interface Opened {
  page: Page;
  context: BrowserContext;
  outside: string[];
  close: () => Promise<void>;
}

async function openLanding(
  browser: Browser,
  baseURL: string | undefined,
  options: { blockStorage?: boolean; viewport?: { width: number; height: number } } = {},
): Promise<Opened> {
  const context = await browser.newContext({ viewport: options.viewport ?? PHONE });
  const origin = new URL(baseURL ?? 'http://127.0.0.1').origin;
  const outside = await stubOutside(context, origin);
  const page = await context.newPage();
  if (options.blockStorage === true) {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('blocked', 'SecurityError');
        },
      });
    });
  }
  await page.clock.install({ time: CLOCK_START });
  await page.goto('/');
  await page.clock.pauseAt(CLOCK_PAUSE);
  return { page, context, outside, close: () => context.close() };
}

/** Taps a link that opens a new tab, closes that tab and returns the stub's address. */
async function tapAway(page: Page, link: Locator): Promise<string> {
  const [popup] = await Promise.all([page.context().waitForEvent('page'), link.click()]);
  await popup.waitForLoadState();
  const url = popup.url();
  await popup.close();
  return url;
}

/** Comes back to the tab: the clock moves on, then the page is told it is shown again. */
async function comeBack(page: Page, awayMs: number): Promise<void> {
  await page.clock.fastForward(awayMs);
  await page.bringToFront();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
}

/** Tells the page it was hidden or shown, as a tab switch does; headless pages stay visible. */
async function setVisibility(page: Page, state: 'hidden' | 'visible'): Promise<void> {
  await page.evaluate((value) => {
    Object.defineProperty(document, 'visibilityState', { value, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
}

function shownResult(page: Page): Locator {
  // The chip's label block carries data-result too; the result itself is the article.
  return page.locator('article[data-result]:visible');
}

/** The first screen's quote line names the page the button opens and the line to look for. */
async function expectQuoteLine(result: Locator, target: FindTarget): Promise<void> {
  const line = result.locator('[data-lead-quote]');
  await expect(line.locator('[data-find-line-from]')).toHaveText(target.domain);
  await expect(line.locator('[data-find-line-text]')).toHaveText(target.compact);
}

/** Every request to another host since the tap went to the opened target's own host. */
function expectOnlyTarget(outside: readonly string[], target: FindTarget): void {
  expect(outside).toContain(target.url);
  const host = new URL(target.url).origin;
  for (const url of outside) expect(new URL(url).origin, url).toBe(host);
}

test.describe('표시 직접 찾아보기', () => {
  // eslint-disable-next-line no-empty-pattern -- Playwright reads fixtures from a destructured first argument; this hook needs none
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJECT, 'phone only');
    test.skip(first === null, 'no chip has a page with a line to find');
  });

  test('the button is a real link to the first target, alone on its row, with the quote line naming it and the to-do link in the disclosure', async ({
    browser,
    baseURL,
  }) => {
    if (first === null) return;
    const { page, outside, close } = await openLanding(browser, baseURL);
    const result = shownResult(page);
    const [target] = first.targets;
    if (target === undefined) throw new Error('the chip has a target');
    const open = result.getByRole('link', { name: FIND_BUTTON });
    await expect(open).toHaveAttribute('href', target.url);
    await expect(open).toHaveAttribute('target', '_blank');
    await expect(open).toHaveAttribute('rel', /\bnoopener\b/u);
    await expect(open).toHaveAccessibleDescription(
      `새 탭에서 ${target.domain} 글이 열려요. 돌아오면 다녀오는 데 걸린 시간을 알려 드려요.`,
    );
    await expectQuoteLine(result, target);
    // The find button leads the action bar's row, beside the watch button when watching is
    // offered and beside 다른 질문 찾기 on the final edition; the to-do link waits behind the
    // result's disclosure.
    const watch = result.locator('[data-watch-button], [data-other-question]');
    const [openBox, resultBox] = await Promise.all([open.boundingBox(), result.boundingBox()]);
    const watchBox = (await watch.count()) > 0 ? await watch.boundingBox() : null;
    const rowRight = Math.max(
      (openBox?.x ?? 0) + (openBox?.width ?? 0),
      (watchBox?.x ?? 0) + (watchBox?.width ?? 0),
    );
    expect(rowRight - (openBox?.x ?? 0), 'full row').toBeGreaterThanOrEqual(
      0.9 * (resultBox?.width ?? 0),
    );
    expect(openBox?.width ?? 0, 'the wider button').toBeGreaterThan(watchBox?.width ?? 0);
    const todo = result.locator('[data-todo-link]');
    await expect(todo).toBeHidden();
    await result.locator('[data-block="more"] summary').click();
    await expect(todo).toBeVisible();
    await expect(todo).toHaveAccessibleName(/^결제 전에 할 일 \d+가지$/u);
    await expect(todo).toHaveText(/^결제 전에 할 일 \d+가지$/u);
    await expect(result.locator('[data-find-panel]')).toBeHidden();
    await page.waitForTimeout(300);
    expect(outside, 'no request to another host on load').toEqual([]);
    await close();
  });

  test('a 48-second trip shows the time, then 찾았어요 shows what the answers did and the next page, and the record survives a reload', async ({
    browser,
    baseURL,
  }) => {
    if (first === null) return;
    const { page, outside, close } = await openLanding(browser, baseURL);
    const result = shownResult(page);
    const [target, second] = first.targets;
    if (target === undefined) throw new Error('the chip has a target');
    const panel = result.locator('[data-find-panel]');
    expect(await tapAway(page, result.getByRole('link', { name: FIND_BUTTON }))).toBe(target.url);
    expectOnlyTarget(outside, target);
    const stored = await page.evaluate((key) => window.localStorage.getItem(key), FIND_START_KEY);
    expect(JSON.parse(stored ?? 'null')).toMatchObject({
      slug: first.label.questionSlug,
      url: target.url,
      week: first.label.week,
    });

    await comeBack(page, AWAY_MS);
    const away = panel.locator('[data-find-state="away"]');
    await expect(away).toBeVisible();
    await expect(away.locator('[data-find-focus]')).toHaveText(awayHeading(48));
    await expect(away.locator('[data-find-focus]')).toBeFocused();
    await expect(away.locator('[data-find-quote]')).toHaveText(target.quote);
    await expect(away).toContainText(
      `${target.domain} · ${shortDate(first.label.week)} 에디션에 읽은 문장`,
    );
    await expect(result.getByRole('link', { name: FIND_BUTTON })).toBeHidden();
    expect(
      await page.evaluate((key) => window.localStorage.getItem(key), FIND_START_KEY),
    ).toBeNull();

    await away.getByRole('button', { name: '찾았어요', exact: true }).click();
    const found = panel.locator('[data-find-state="found"]');
    await expect(found.locator('[data-find-focus]')).toHaveText(foundSentence(48));
    await expect(found.locator('[data-find-focus]')).toBeFocused();
    if (target.answer === null) await expect(found.locator('[data-find-answer]')).toBeHidden();
    else await expect(found.locator('[data-find-answer-text]')).toHaveText(target.answer.text);
    if (target.weeks === null) await expect(found.locator('[data-find-weeks]')).toBeHidden();
    else await expect(found.locator('[data-find-weeks]')).toHaveText(target.weeks);
    await expect(found.locator('[data-source-line]')).toContainText('출처: GenRank.com');
    await expect(found.locator('[data-source-line]')).toContainText(
      editionLabelFor(first.label.week),
    );
    await expect(found.locator('[data-source-line]')).toContainText('자체 계산');
    await expect(found.locator('[data-find-tally]')).toHaveText(
      tallyLine(tallyFind([{ found: true, seconds: 48 }])),
    );
    await expect(found).toContainText(SAVED_NOTE);
    await expect(found.getByRole('link', { name: '지우기' })).toHaveAttribute(
      'href',
      '/about/#device',
    );
    const next = found.locator('[data-find-trip="next"]');
    if (second === undefined) {
      await expect(next).toHaveCount(0);
      await expect(found.locator('[data-find-done]')).toHaveText(allDoneLine(1));
    } else {
      await expect(next).toHaveText(nextLabel(first.targets.length, 2));
      await expect(next).toHaveAttribute('href', second.url);
    }
    const record = await page.evaluate(
      (key) => window.localStorage.getItem(key),
      findKey(first.label.questionSlug),
    );
    expect(JSON.parse(record ?? 'null')).toEqual({
      [target.url]: { w: first.label.week, f: true, s: 48 },
    });

    await page.reload();
    // The record lists its question in the strip under the label sheet, so the next visit finds
    // it.
    const recordRow = page.locator('[data-watch-strip] .watch__row[data-watch-status="record"]');
    await expect(recordRow).toHaveCount(1);
    await expect(recordRow.locator('.watch__k')).toHaveText(
      recordRowText({ found: 1, notFound: 0, seenSaw: 0, seenNone: 0 }),
    );
    await expect(recordRow.locator('a')).toHaveAttribute('href', `/q/${first.label.questionSlug}/`);
    const open = shownResult(page).getByRole('link', { name: FIND_BUTTON });
    // The button moves on to the first page without a record, and the quote line with it.
    const shown = second ?? target;
    await expect(open).toHaveAttribute('href', shown.url);
    await expectQuoteLine(shownResult(page), shown);
    expect(
      await page.evaluate(
        (key) => window.localStorage.getItem(key),
        findKey(first.label.questionSlug),
      ),
    ).toBe(record);
    for (const url of outside) {
      expect(
        first.targets.some((item) => new URL(item.url).origin === new URL(url).origin),
        url,
      ).toBe(true);
    }
    await close();
  });

  test('the next page opens from the panel and the last one says all were looked at', async ({
    browser,
    baseURL,
  }) => {
    if (first === null) return;
    test.skip(first.targets.length < 2, 'the chip has one target');
    const { page, close } = await openLanding(browser, baseURL);
    const result = shownResult(page);
    const carried = first.targets.slice(0, LANDING_TARGETS);
    await tapAway(page, result.getByRole('link', { name: FIND_BUTTON }));
    for (const [index, target] of carried.entries()) {
      await comeBack(page, AWAY_MS);
      await expect(result.locator('[data-find-quote]')).toHaveText(target.quote);
      await result.getByRole('button', { name: '찾았어요', exact: true }).click();
      const found = result.locator('[data-find-state="found"]');
      const next = found.locator('[data-find-trip="next"]');
      const nextTarget = carried[index + 1];
      if (nextTarget !== undefined) {
        expect(await tapAway(page, next)).toBe(nextTarget.url);
        continue;
      }
      if (first.targets.length > carried.length) {
        // The question page lists the rest; the link stays in this tab.
        await expect(next).toHaveAttribute(
          'href',
          `${questionLabelPath(first.label.questionSlug)}#find`,
        );
        await expect(next).not.toHaveAttribute('target', '_blank');
      } else {
        await expect(next).toBeHidden();
        await expect(found.locator('[data-find-done]')).toHaveText(allDoneLine(carried.length));
      }
      await expect(found.locator('[data-find-tally]')).toContainText(
        `찾은 표시 ${String(carried.length)}곳`,
      );
    }
    await close();
  });

  test('a start stored before the tab was discarded opens its chip on load', async ({
    browser,
    baseURL,
  }) => {
    const last = lastChipWithTarget();
    if (last === null) return;
    const [target] = targetsOf(last.label);
    if (target === undefined) return;
    const { page, close } = await openLanding(browser, baseURL);
    const now = await page.evaluate(() => Date.now());
    await page.evaluate(
      ([key, value]) => {
        window.localStorage.setItem(key, value);
      },
      [
        FIND_START_KEY,
        JSON.stringify({
          slug: last.label.questionSlug,
          url: target.url,
          week: last.label.week,
          startedAt: now - 75_000,
        }),
      ] as const,
    );
    await page.reload();
    await expect(page.locator(`[data-chip="${last.key}"]`)).toHaveAttribute('aria-current', 'true');
    const result = shownResult(page);
    await expect(result).toHaveAttribute('data-result', last.key);
    await expect(result.locator('[data-find-state="away"] [data-find-focus]')).toHaveText(
      awayHeading(75),
    );
    await close();
  });

  test('못 찾았어요 says the line was there in the edition, and 다시 찾아보기 clears that page and times again', async ({
    browser,
    baseURL,
  }) => {
    if (first === null) return;
    const [target] = first.targets;
    if (target === undefined) return;
    const { page, close } = await openLanding(browser, baseURL);
    const result = shownResult(page);
    await tapAway(page, result.getByRole('link', { name: FIND_BUTTON }));
    await comeBack(page, AWAY_MS);
    await result.getByRole('button', { name: '못 찾았어요' }).click();
    const missed = result.locator('[data-find-state="missed"]');
    await expect(missed.locator('[data-find-focus]')).toHaveText(notFoundSentence(48));
    await expect(missed.locator('[data-find-missed-note]')).toHaveText(
      notFoundNote(shortDate(first.label.week)),
    );
    const key = findKey(first.label.questionSlug);
    expect(
      JSON.parse((await page.evaluate((name) => window.localStorage.getItem(name), key)) ?? '{}'),
    ).toEqual({ [target.url]: { w: first.label.week, f: false, s: 48 } });

    expect(await tapAway(page, missed.getByRole('link', { name: /^다시 찾아보기/u }))).toBe(
      target.url,
    );
    expect(await page.evaluate((name) => window.localStorage.getItem(name), key)).toBeNull();
    await expect(result.locator('[data-find-panel]')).toBeHidden();
    await expect(result.getByRole('link', { name: FIND_BUTTON })).toBeVisible();
    await comeBack(page, 12_000);
    await expect(result.locator('[data-find-state="away"] [data-find-focus]')).toHaveText(
      awayHeading(12),
    );
    await close();
  });

  test('a return under 3 seconds says nothing and keeps the start; one over 10 minutes shows no time', async ({
    browser,
    baseURL,
  }) => {
    if (first === null) return;
    const { page, close } = await openLanding(browser, baseURL);
    const result = shownResult(page);
    await tapAway(page, result.getByRole('link', { name: FIND_BUTTON }));
    await comeBack(page, 2_000);
    await expect(result.locator('[data-find-panel]')).toBeHidden();
    expect(
      await page.evaluate((key) => window.localStorage.getItem(key), FIND_START_KEY),
    ).not.toBeNull();
    await comeBack(page, 11 * 60_000);
    const away = result.locator('[data-find-state="away"]');
    await expect(away.locator('[data-find-focus]')).toHaveText(awayHeading(null));
    await away.getByRole('button', { name: '찾았어요', exact: true }).click();
    await expect(result.locator('[data-find-state="found"] [data-find-focus]')).toHaveText(
      foundSentence(null),
    );
    await close();
  });

  test('after a return under 3 seconds the trip is timed from the next time the visitor leaves', async ({
    browser,
    baseURL,
  }) => {
    if (first === null) return;
    const { page, close } = await openLanding(browser, baseURL);
    const result = shownResult(page);
    await tapAway(page, result.getByRole('link', { name: FIND_BUTTON }));
    await comeBack(page, 2_000);
    await expect(result.locator('[data-find-panel]')).toBeHidden();
    // Four minutes on our own page, then away for twenty seconds.
    await page.clock.fastForward(4 * 60_000);
    await setVisibility(page, 'hidden');
    await page.clock.fastForward(20_000);
    await setVisibility(page, 'visible');
    await expect(result.locator('[data-find-state="away"] [data-find-focus]')).toHaveText(
      awayHeading(20),
    );
    await close();
  });

  test('with storage blocked the trip still times in this tab and the panel says the record is not kept', async ({
    browser,
    baseURL,
  }) => {
    if (first === null) return;
    const { page, close } = await openLanding(browser, baseURL, { blockStorage: true });
    const result = shownResult(page);
    await tapAway(page, result.getByRole('link', { name: FIND_BUTTON }));
    await comeBack(page, AWAY_MS);
    await expect(result.locator('[data-find-state="away"] [data-find-focus]')).toHaveText(
      awayHeading(48),
    );
    await result.getByRole('button', { name: '찾았어요', exact: true }).click();
    const found = result.locator('[data-find-state="found"]');
    await expect(found.locator('[data-find-unsaved]')).toHaveText(UNSAVED_NOTE);
    await expect(found.locator('[data-find-saved]')).toBeHidden();
    await expect(found.locator('[data-find-tally]')).toHaveText(
      tallyLine(tallyFind([{ found: true, seconds: 48 }])),
    );
    await close();
  });

  test('기록 보내기 copies the record when there is no share sheet, and hands it to one when there is', async ({
    browser,
    baseURL,
  }) => {
    if (first === null) return;
    const expected = sharedText({
      question: first.label.questionText,
      seconds: 48,
      editionLabel: editionLabelFor(first.label.week),
    });
    const origin = new URL(baseURL ?? 'http://127.0.0.1').origin;
    const sceneUrl = new URL('/', origin).href;

    const copied = await openLanding(browser, baseURL);
    await copied.context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    await copied.page.evaluate(() => {
      Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    });
    const result = shownResult(copied.page);
    await tapAway(copied.page, result.getByRole('link', { name: FIND_BUTTON }));
    await comeBack(copied.page, AWAY_MS);
    await result.getByRole('button', { name: '찾았어요', exact: true }).click();
    await result.getByRole('button', { name: '기록 보내기' }).click();
    await expect(result.locator('[data-find-said]')).toHaveText(SHARE_COPIED);
    expect(await copied.page.evaluate(() => navigator.clipboard.readText())).toBe(
      `${expected} ${sceneUrl}`,
    );
    await copied.close();

    const shared = await openLanding(browser, baseURL);
    await shared.page.evaluate(() => {
      const calls: unknown[] = [];
      Object.defineProperty(window, '__shared', { value: calls });
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: (data: unknown) => {
          calls.push(data);
          return Promise.resolve();
        },
      });
    });
    const sharedResult = shownResult(shared.page);
    await tapAway(shared.page, sharedResult.getByRole('link', { name: FIND_BUTTON }));
    await comeBack(shared.page, AWAY_MS);
    await sharedResult.getByRole('button', { name: '찾았어요', exact: true }).click();
    await sharedResult.getByRole('button', { name: '기록 보내기' }).click();
    expect(await shared.page.evaluate(() => Reflect.get(window, '__shared') as unknown)).toEqual([
      { text: expected, url: sceneUrl },
    ]);
    await shared.close();
  });

  test('every control of the panel is at least 44px high at 320 and nothing scrolls sideways', async ({
    browser,
    baseURL,
  }) => {
    if (first === null) return;
    const { page, close } = await openLanding(browser, baseURL, {
      viewport: { width: 320, height: 844 },
    });
    const result = shownResult(page);
    const heights = async (): Promise<{ text: string; height: number }[]> =>
      result.locator('[data-find-panel] :is(a, button):visible').evaluateAll((nodes) =>
        nodes
          // Links inside a sentence are exempt; the onward line is a link of its own.
          .filter((node) => node.closest('p:not(.find__do, .find__onward)') === null)
          .map((node) => ({
            text: node.textContent.trim(),
            height: node.getBoundingClientRect().height,
          })),
      );
    const overflow = (): Promise<number> =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
    await tapAway(page, result.getByRole('link', { name: FIND_BUTTON }));
    await comeBack(page, AWAY_MS);
    for (const control of await heights()) {
      expect(control.height, control.text).toBeGreaterThanOrEqual(MIN_TARGET_PX - ROUNDING_PX);
    }
    expect(await overflow()).toBeLessThanOrEqual(0);
    await result.getByRole('button', { name: '찾았어요', exact: true }).click();
    for (const control of await heights()) {
      expect(control.height, control.text).toBeGreaterThanOrEqual(MIN_TARGET_PX - ROUNDING_PX);
    }
    expect(await overflow()).toBeLessThanOrEqual(0);
    await close();
  });

  test('with scripts off the button is a plain link and the line says no time is kept', async ({
    browser,
    baseURL,
  }) => {
    if (first === null) return;
    const [target] = first.targets;
    if (target === undefined) return;
    const context = await browser.newContext({ viewport: PHONE, javaScriptEnabled: false });
    const origin = new URL(baseURL ?? 'http://127.0.0.1').origin;
    await stubOutside(context, origin);
    const page = await context.newPage();
    await page.goto('/');
    const result = shownResult(page);
    await expect(result.getByRole('link', { name: FIND_BUTTON })).toHaveAttribute(
      'href',
      target.url,
    );
    await expect(result.getByText(SCRIPTS_OFF_LINE)).toBeVisible();
    await expect(result.locator('[data-find-panel]')).toBeHidden();
    await context.close();
  });
});

test.describe('표시 직접 찾아보기 on question pages', () => {
  // eslint-disable-next-line no-empty-pattern -- Playwright reads fixtures from a destructured first argument; this hook needs none
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJECT, 'phone only');
  });

  test('a question with a line to find carries every target and names the line under the row', async ({
    browser,
    baseURL,
  }) => {
    const label = audit?.questions.find((item) => targetsOf(item).length > 0);
    test.skip(label === undefined, 'no question has a line to find');
    if (label === undefined) return;
    const targets = targetsOf(label);
    const [target] = targets;
    if (target === undefined) return;
    const context = await browser.newContext({ viewport: PHONE });
    const origin = new URL(baseURL ?? 'http://127.0.0.1').origin;
    const outside = await stubOutside(context, origin);
    const page = await context.newPage();
    await page.clock.install({ time: CLOCK_START });
    await page.goto(questionLabelPath(label.questionSlug));
    await page.clock.pauseAt(CLOCK_PAUSE);
    const actions = page.locator('[data-block="actions"]');
    await expect(actions).toHaveAttribute('id', 'find');
    await expect(actions.getByRole('link', { name: FIND_BUTTON })).toHaveAttribute(
      'href',
      target.url,
    );
    await expect(actions.locator('[data-find-line-text]')).toHaveText(target.compact);
    const carried = JSON.parse(
      (await actions.locator('[data-find-targets]').textContent()) ?? '[]',
    ) as FindTarget[];
    expect(carried.map((item) => item.url)).toEqual(targets.map((item) => item.url));
    await expect(actions.locator('[data-todo-link]')).toHaveAccessibleName(
      /^결제 전에 할 일 \d+가지$/u,
    );
    await tapAway(page, actions.getByRole('link', { name: FIND_BUTTON }));
    await comeBack(page, AWAY_MS);
    await expect(actions.locator('[data-find-state="away"] h2')).toHaveText(awayHeading(48));
    expectOnlyTarget(outside, target);
    await context.close();
  });

  test('below 60em the to-do link shares the find button row and shows only 할 일 N가지', async ({
    browser,
  }) => {
    const label = audit?.questions.find((item) => targetsOf(item).length > 0);
    test.skip(label === undefined, 'no question has a line to find');
    if (label === undefined) return;
    const context = await browser.newContext({ viewport: PHONE });
    const page = await context.newPage();
    await page.goto(questionLabelPath(label.questionSlug));
    const actions = page.locator('[data-block="actions"]');
    const open = actions.getByRole('link', { name: FIND_BUTTON });
    const todo = actions.locator('[data-todo-link]');
    await expect(todo).toHaveAccessibleName(/^결제 전에 할 일 \d+가지$/u);
    // "결제 전에 " stays in the name but is clipped from view on phones.
    const lead = await todo.locator('.find__todo-lead').boundingBox();
    expect(lead?.width ?? 0, 'the clipped lead words').toBeLessThanOrEqual(1);
    const [openBox, todoBox] = await Promise.all([open.boundingBox(), todo.boundingBox()]);
    expect(openBox?.y, 'one row').toBe(todoBox?.y);
    await context.close();
  });

  test('from 60em the to-do link beside the find button reads 결제 전에 할 일 with the space kept', async ({
    browser,
  }) => {
    const label = audit?.questions.find((item) => targetsOf(item).length > 0);
    test.skip(label === undefined, 'no question has a line to find');
    if (label === undefined) return;
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto(questionLabelPath(label.questionSlug));
    const lead = page.locator('[data-block="actions"] [data-todo-link] .find__todo-lead');
    // The lead's box is wider than its words alone only when the trailing space still renders.
    const widths = await lead.evaluate((node) => {
      const text = node.firstChild;
      const range = document.createRange();
      range.setStart(text ?? node, 0);
      range.setEnd(text ?? node, (text?.textContent ?? '').trimEnd().length);
      return {
        box: node.getBoundingClientRect().width,
        words: range.getBoundingClientRect().width,
      };
    });
    expect(widths.words).toBeGreaterThan(0);
    expect(widths.box - widths.words).toBeGreaterThanOrEqual(2);
    await context.close();
  });

  test('a question without a line to find keeps the to-do link as the primary action', async ({
    page,
  }) => {
    const label = audit?.questions.find((item) => targetsOf(item).length === 0);
    test.skip(label === undefined, 'every question has a line to find');
    if (label === undefined) return;
    await page.goto(questionLabelPath(label.questionSlug));
    const actions = page.locator('[data-block="actions"]');
    await expect(actions.locator('[data-find-open]')).toHaveCount(0);
    await expect(actions.locator('[data-find-panel]')).toHaveCount(0);
    await expect(actions.locator('.btn--primary[data-todo-link]')).toHaveText(
      /^결제 전에 할 일 \d+가지$/u,
    );
  });
});
