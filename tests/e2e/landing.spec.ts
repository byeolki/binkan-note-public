import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import type { DerivedSite, SiteAudit } from '../../src/contracts/types.ts';
import { LEAD_BRANDS_CAUTION } from '../../src/components/landing-brands.ts';
import { editionLabelFor } from '../../src/components/copy.ts';
import { watchOnLine } from '../../src/components/kept-names-view.ts';
import { shortDate } from '../../src/components/label-copy.ts';
import { surfaceLabel } from '../../src/components/audit-data.ts';
import { landingCheck } from '../../src/components/landing-check.ts';
import { landingChips } from '../../src/components/landing-result.ts';
import { ONE_LIST_CHECKS } from '../../src/components/one-list-checks.ts';
import { LANDING_ONE_LIST_MAX_CHARS, chipOneLists } from '../../src/components/one-list-view.ts';
import {
  brandOwnCitedLine,
  chipOwnCited,
  landingOwnCitedLine,
  landingOwnCitedText,
} from '../../src/components/own-cited-view.ts';
import {
  CHECK_OUTCOME_INVITATION,
  SEEN_LABELS,
  SEEN_PREFIX,
  checkOutcomeLine,
  checkStatusLine,
  type SeenMark,
} from '../../src/components/page-seen.ts';
import { watchCalendarLinkText } from '../../src/components/watch-calendar.ts';
import { buildSite } from './astro-build.ts';
import { collectRequests, expectCalendarDownload } from './calendar-download.ts';
import { buildPrintsEditionBanner } from './edition-notice.ts';
import { withChipSeenVariant } from './seen-variant.ts';
import { serveFrom } from './serve-dir.ts';
import { expectTapHeight, expectWatchLabel, pageBox } from './watch-label.ts';

/*
 * The landing's first screen on the fixture build: the question search in each of its states (the
 * index request is slowed or failed with routing), the edition age line, the chip result and its
 * switch, watching a question without a request, deep links, widths and tap targets on phones.
 */

const site = JSON.parse(readFileSync('fixtures/snapshot/site-derived.json', 'utf8')) as DerivedSite;
const audit: SiteAudit = site.audit ?? SITE_AUDIT_FIXTURE;
const surfaceName = (id: string): string => surfaceLabel(site.surfaces, id);
const PHONE = { width: 390, height: 844 };
const PROJECT = 'mobile-390';
const INDEX = '**/search-index.json';
const MIN_TARGET_PX = 44;
/** A week before every fixture edition, for watches seeded as if stored earlier. */
const EARLIER_WEEK = '2026-11-29';
const SLOW_RESPONSE_MS = 4500;
const LONG_VARIANT_TIMEOUT_MS = 180_000;
const firstWord = (audit.questions[0]?.questionText ?? '').split(' ')[0] ?? '';

async function newPage(
  browser: Browser,
  options: { viewport?: { width: number; height: number }; javaScriptEnabled?: boolean } = {},
): Promise<{ page: Page; close: () => Promise<void> }> {
  const context = await browser.newContext({ viewport: PHONE, ...options });
  const page = await context.newPage();
  return { page, close: () => context.close() };
}

function stateBlock(page: Page, name: string) {
  return page.locator(`[data-search-state="${name}"]`).first();
}

test.describe('question search states', () => {
  // eslint-disable-next-line no-empty-pattern -- Playwright reads fixtures from a destructured first argument; this hook needs none
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJECT, 'phone only');
  });

  for (const route of ['/', '/no-such-page/']) {
    test(`${route}: loading, then slow after three seconds, then results`, async ({ page }) => {
      await page.route(INDEX, async (request) => {
        // Fetch while holding, not after: under a full parallel run the preview server can take
        // seconds, and added after the hold that time ran past the page's own index timeout.
        const [response] = await Promise.all([
          request.fetch(),
          new Promise((resolve) => setTimeout(resolve, SLOW_RESPONSE_MS)),
        ]);
        await request.fulfill({ response });
      });
      await page.goto(route);
      await page.locator('[data-search-input]').fill(firstWord);
      await expect(stateBlock(page, 'loading')).toBeVisible();
      await expect(stateBlock(page, 'slow')).toBeVisible({ timeout: 4000 });
      await expect(stateBlock(page, 'slow')).toContainText('오래 걸리고 있어요');
      await expect(stateBlock(page, 'loading')).toBeHidden();
      await expect(stateBlock(page, 'results')).toBeVisible({ timeout: 6000 });
      await expect(page.locator('[data-search-hits] a.qlink').first()).toBeVisible();
    });

    test(`${route}: failed with a retry that recovers`, async ({ page }) => {
      await page.route(INDEX, (request) => request.abort());
      await page.goto(route);
      await page.locator('[data-search-input]').fill(firstWord);
      await expect(stateBlock(page, 'failed')).toBeVisible();
      await expect(stateBlock(page, 'failed')).toContainText('불러오지 못했어요');
      await page.unroute(INDEX);
      await page.getByRole('button', { name: '다시 시도' }).click();
      await expect(stateBlock(page, 'results')).toBeVisible();
      await expect(stateBlock(page, 'failed')).toBeHidden();
    });

    test(`${route}: empty for a word no question holds`, async ({ page }) => {
      await page.goto(route);
      await expect(page.locator('[data-search-noscript]')).toBeHidden();
      await page.locator('[data-search-input]').fill('없는낱말쀍');
      await expect(stateBlock(page, 'empty')).toBeVisible();
      await expect(stateBlock(page, 'empty')).toContainText('없는낱말쀍');
      await expect(stateBlock(page, 'results')).toBeHidden();
    });
  }

  test('a result row carries its count and GenRank question link', async ({ page }) => {
    await page.goto('/');
    await page.locator('[data-search-input]').fill(firstWord);
    const row = page
      .locator('[data-search-hits] li')
      .filter({ has: page.locator('a.gr') })
      .first();
    await expect(row).toContainText('최소');
    await expect(row.locator('a.gr')).toHaveAttribute('href', /genrank\.com\/ko-kr\/q\//);
  });

  test('with scripts off every state stays hidden and the no-script line shows', async ({
    browser,
  }) => {
    const { page, close } = await newPage(browser, { javaScriptEnabled: false });
    for (const route of ['/', '/no-such-page/']) {
      await page.goto(route);
      await expect(
        page.getByText('스크립트가 꺼져 있어 검색을 쓸 수 없어요').first(),
      ).toBeVisible();
      for (const name of ['loading', 'slow', 'results', 'empty', 'failed']) {
        await expect(stateBlock(page, name)).toBeHidden();
      }
    }
    await close();
  });
});

test.describe('edition age line', () => {
  test('appears only when the edition is more than nine days old', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== PROJECT, 'phone only');
    test.skip(buildPrintsEditionBanner(), 'this build prints a build-time banner instead');
    const line = page.locator('[data-edition-age]');
    await page.goto('/about/');
    await expect(line).toHaveCount(1);
    const week = await line.getAttribute('data-week');
    expect(week).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const editionDay = new Date(`${String(week)}T12:00:00+09:00`);
    await page.clock.setFixedTime(editionDay);
    await page.goto('/about/');
    await expect(line).toBeHidden();
    await page.clock.setFixedTime(new Date(editionDay.getTime() + 12 * 86_400_000));
    await page.goto('/about/');
    await expect(line).toBeVisible();
    await expect(line).toContainText('늦어지거나 실패했어요');
  });
});

test.describe('first-screen result', () => {
  // eslint-disable-next-line no-empty-pattern -- Playwright reads fixtures from a destructured first argument; this hook needs none
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJECT, 'phone only');
  });

  test('a chip shows its result in place with scripts and opens the question without', async ({
    browser,
    page,
  }) => {
    await page.goto('/');
    const chip = page.locator('[data-chip]').first();
    await chip.click();
    await expect(page).toHaveURL(/\/$/);
    await expect(chip).toHaveAttribute('aria-current', 'true');
    const key = await chip.getAttribute('data-chip');
    await expect(page.locator(`article[data-result="${key ?? ''}"]`)).toBeVisible();
    const said = (await chip.getAttribute('data-chip-said')) ?? '';
    expect(said).toContain('질문의 결과를 보여 줘요');
    await expect(page.locator('[data-chip-status][role="status"]')).toHaveText(said);

    const off = await newPage(browser, { javaScriptEnabled: false });
    await off.page.goto('/');
    await expect(off.page.locator('[data-chip]').first()).toHaveAttribute('href', /^\/q\//);
    await off.close();
  });

  test('every result is in the first HTML, one shown, each with its own source line', async ({
    page,
  }) => {
    await page.goto('/');
    const results = page.locator('article[data-result]');
    expect(await results.count()).toBe(await page.locator('[data-chip]').count());
    await expect(page.locator('article[data-result]:visible')).toHaveCount(1);
    for (const result of await results.all()) {
      await expect(result.locator('[data-first-source] [data-source-line]')).toContainText(
        '출처: GenRank.com',
      );
    }
  });

  // The one-list line takes the agreement sentence's place only for a hand-checked case; the
  // fixture's answers name too few brands for one, so every chip keeps its agreement sentence.
  test('a chip without a checked one-list case keeps its agreement sentence', async ({ page }) => {
    const chips = landingChips(audit);
    const lines = chipOneLists(audit.questions, chips, ONE_LIST_CHECKS, (id) => id);
    expect(lines.every((line) => line === null)).toBe(true);
    await page.goto('/');
    await expect(page.locator('[data-one-list]')).toHaveCount(0);
    for (const chip of chips) {
      const line = page.locator(`[data-result="${chip.categoryKey}"] [data-agree-short]`);
      if ((await line.count()) === 0) continue;
      await expect(line).toContainText('AI ');
      await expect(line.locator('a')).toHaveCount(0);
    }
  });

  test('the switch strikes the shown sentence without moving the pair', async ({ page }) => {
    await page.goto('/');
    const exhibit = page.locator('[data-exhibit]:visible');
    test.skip((await exhibit.count()) === 0, 'the first result has no pair on a disclosed page');
    const side = exhibit.locator('.side');
    const pageTop = (): Promise<number> =>
      side.evaluate((node) => node.getBoundingClientRect().top + window.scrollY);
    const before = await pageTop();
    await exhibit.getByRole('button', { name: '협찬 빼고 보기' }).click();
    await expect(exhibit).toHaveAttribute('data-filter', 'on');
    const struck = exhibit.locator('.excerpt [data-struck]');
    expect(await struck.evaluate((node) => getComputedStyle(node).textDecorationLine)).toContain(
      'line-through',
    );
    expect(await pageTop()).toBe(before);
  });

  test('the to-do link leads to the question list of things to do, beside the find button when there is one', async ({
    page,
  }) => {
    await page.goto('/');
    const result = page.locator('[data-result]:visible');
    const todo = result.locator('[data-todo-link]');
    await expect(todo).toHaveAttribute('href', /^\/q\/[^/]+\/#todo$/);
    await expect(todo).toHaveAccessibleName(/^결제 전에 할 일 \d+가지$/u);
    const find = result.locator('[data-find-open]');
    if ((await find.count()) === 0) {
      await expect(todo).toHaveClass(/\bbtn--primary\b/u);
      return;
    }
    // The find button is the primary action; the to-do link is the outlined one beside it.
    await expect(find).toHaveClass(/\bbtn--primary\b/u);
    await expect(todo).not.toHaveClass(/\bbtn--primary\b/u);
    await expect(find).toHaveAttribute('target', '_blank');
  });

  test('copying the scene link copies the landing address and says so', async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({ viewport: PHONE });
    const origin = new URL(baseURL ?? 'http://127.0.0.1').origin;
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    const page = await context.newPage();
    await page.goto('/');
    const button = page.locator('[data-result]:visible [data-copy-link]');
    await expect(button).toHaveText('이 장면 링크 복사');
    await button.click();
    await expect(page.locator('[data-result]:visible [data-action-said]')).toHaveText(
      '이 장면의 첫 화면 링크를 복사했어요.',
    );
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${origin}/`);

    const chips = page.locator('[data-chip]');
    test.skip((await chips.count()) < 2, 'one chip only');
    await chips.nth(1).click();
    await page.locator('[data-result]:visible [data-copy-link]').click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    const key = (await chips.nth(1).getAttribute('data-chip')) ?? '';
    expect(copied).toBe(`${origin}/#c=${key}`);
    await page.goto(copied);
    await expect(page.locator(`article[data-result="${key}"]`)).toBeVisible();
    await expect(chips.nth(1)).toHaveAttribute('aria-current', 'true');
    await context.close();
  });

  test('the watch promise and then the count of last edition names are under the watch button before any press, and the next date without scripts', async ({
    browser,
    page,
  }) => {
    await page.goto('/');
    const why = page.locator('[data-result]:visible [data-watch-why]');
    const promise = why.locator('[data-watch-promise]');
    await expect(promise).toHaveText(
      /^지켜보면 \d{1,2}월 \d{1,2}일 에디션에도 (두|이) 브랜드가 꼽히는지 첫 화면 맨 위에 알려 줘요$/,
    );
    await expect(why.locator('[data-kept-line]')).toHaveText(
      /^\d{1,2}월 \d{1,2}일에 꼽힌 이름 \d+개 중 \d+개가 이번엔 없어요$/,
    );
    await expect(why.locator('[data-kept-row] a[data-derived-note]')).toHaveAttribute(
      'href',
      '/about/#kept',
    );
    expect(
      await why.evaluate((node) => {
        const first = node.querySelector('[data-watch-promise]');
        const kept = node.querySelector('[data-kept-row]');
        return (
          first !== null &&
          kept !== null &&
          (first.compareDocumentPosition(kept) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
        );
      }),
      'the promise comes before the count of names',
    ).toBe(true);
    // The measurement notes stay on /about/#kept, which the count's derived link opens.
    await expect(why.locator('[data-kept-notes]')).toHaveCount(0);
    const off = await newPage(browser, { javaScriptEnabled: false });
    await off.page.goto('/');
    const offWhy = off.page.locator('[data-result]:visible [data-watch-why]');
    await expect(offWhy.locator('[data-kept-line]')).toBeVisible();
    await expect(offWhy.locator('[data-watch-promise]')).toBeHidden();
    expect(await offWhy.locator('[data-noscript-only]').innerText()).toMatch(
      /^다음 에디션 \d{1,2}월 \d{1,2}일$/,
    );
    await off.close();
  });

  test('the two default brands link to the question page with both picked', async ({ page }) => {
    await page.goto('/');
    const links = page.locator('[data-result]:visible [data-lead-brand]');
    test.skip((await links.count()) === 0, 'the first question names no brand');
    const href = (await links.first().getAttribute('href')) ?? '';
    expect(href).toMatch(/^\/q\/[^/]+\/#b=[^,]+(,[^,]+)?$/);
    for (const item of await page.locator('[data-result]:visible [data-lead-brand-item]').all()) {
      expect(await item.innerText()).not.toContain('최소');
    }
    // The caution is printed once, under the brands, with the mark on the counts above it.
    const caution = page.locator('[data-result]:visible [data-lead-caution]');
    await expect(caution).toHaveCount(1);
    await expect(caution).toBeVisible();
    await expect(caution).toContainText(LEAD_BRANDS_CAUTION);
    await expect(caution.locator('[data-derived-note]')).toHaveText('수는 자체 계산');
    await links.first().click();
    await expect(page).toHaveURL((url) => `${url.pathname}${url.hash}` === href);
    const picked = page.locator('[data-brand-chip][aria-pressed="true"]');
    await expect(picked).toHaveCount((href.split('=')[1] ?? '').split(',').length);
  });
});

/*
 * The first screen holds, without scrolling, for every chip at 390, 360 and 320 (844px high) and at
 * 1440x900: the header, the h1, the who/when line, the chips, the result question, the count line
 * with its disclosure quote on phones (the label beside the result replaces both on wide screens),
 * the two-brand row, the source line and the action row (the find button and the to-do link beside
 * it, or the to-do link alone when the result has no line to find); from 360px also the watch button,
 * which takes its own row under the primary on phones, and at 390 the watch promise under it. The
 * rest of what watching tells is measured but not gated. The comparison, the agreement sentence and
 * its figure sit under the check and are not measured. A late edition
 * notice and the fixture build's sample-data bar above the page are taken out of the sum, since
 * neither appears on an on-time real build. The question is clamped to two lines on phones; brand
 * names are never cut, so the long-text variant checks the budget with the longest of each text and
 * the longest real default brand names, and a second variant checks that longer names stay whole.
 */
interface ScreenBlock {
  name: string;
  isRequired: boolean;
  /** Whether the block must end within the first screen. */
  isGated: boolean;
  bottom: number | null;
}

/**
 * Block bottoms of the shown result's first screen, in the page's own coordinates, and whether
 * its source line ends above the action row.
 */
function firstScreenBlocks(): {
  sourceAboveActions: boolean;
  sourceText: string;
  h1Lines: number;
  blocks: ScreenBlock[];
} {
  const isShown = (el: Element | null): el is HTMLElement =>
    el instanceof HTMLElement && el.getClientRects().length > 0;
  const notices = [
    ...document.querySelectorAll(
      '[data-edition-age], [data-testid="stale-banner"], [data-testid="overdue-banner"], [data-testid="sample-banner"]',
    ),
  ].filter(isShown);
  const offset = notices.reduce((sum, el) => sum + el.getBoundingClientRect().height, 0);
  const result = document.querySelector('[data-result]:not([hidden])');
  const inResult = (selector: string): Element | null => result?.querySelector(selector) ?? null;
  const isPhone = window.innerWidth < 960;
  const parts: [string, Element | null, boolean, boolean][] = [
    ['header', document.querySelector('.site-header'), true, true],
    ['h1', document.querySelector('[data-block="h1"] h1'), true, true],
    ['who/when', document.querySelector('[data-block="sub"]'), true, true],
    ['chips', document.querySelector('[data-block="chips"]'), true, true],
    ['result question', inResult('.result__q'), true, true],
    ['count line', inResult('[data-block="count"]'), isPhone, true],
    ['disclosure quote', inResult('[data-lead-quote]'), false, true],
    [
      'two brands',
      inResult('[data-block="brands"]'),
      inResult('[data-lead-brands]') !== null,
      true,
    ],
    ['source line', inResult('[data-first-source]'), true, true],
    ['find button', inResult('[data-find-open]'), false, true],
    ['action buttons', inResult('[data-todo-link]'), true, true],
    ['watch button', inResult('[data-watch-button]'), true, window.innerWidth >= 360],
    ['watch promise', inResult('[data-watch-promise]'), true, isPhone && window.innerWidth >= 390],
    ['watch reason', inResult('[data-watch-why]'), true, false],
  ];
  const h1 = document.querySelector('[data-block="h1"] h1');
  const source = inResult('[data-first-source]');
  const actions = inResult('[data-block="actions"]');
  return {
    sourceAboveActions:
      isShown(source) &&
      isShown(actions) &&
      source.getBoundingClientRect().bottom <= actions.getBoundingClientRect().top,
    sourceText: source?.textContent.replace(/\s+/gu, ' ').trim() ?? '',
    h1Lines:
      h1 === null
        ? 0
        : Math.round(
            h1.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(h1).lineHeight),
          ),
    blocks: parts.map(([name, el, isRequired, isGated]) => ({
      name,
      isRequired,
      isGated,
      bottom: isShown(el)
        ? Math.round((el.getBoundingClientRect().bottom - offset) * 10) / 10
        : null,
    })),
  };
}

type ChipScreen = { chip: string; width: number; height: number } & ReturnType<
  typeof firstScreenBlocks
>;

/** The first-screen budgets: phones against 844px, wide screens against a 900px window. */
const SCREENS = [
  { width: 390, height: 844 },
  { width: 360, height: 844 },
  { width: 320, height: 844 },
  { width: 1440, height: 900 },
] as const;

/** Opens `url` at the page's viewport and measures the first screen once per chip. */
async function measureEveryChip(page: Page, url: string): Promise<ChipScreen[]> {
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  const { width, height } = page.viewportSize() ?? PHONE;
  const screens: ChipScreen[] = [];
  for (const chip of await page.locator('[data-chip]').all()) {
    await chip.click();
    const key = (await chip.getAttribute('data-chip')) ?? '';
    screens.push({ chip: key, width, height, ...(await page.evaluate(firstScreenBlocks)) });
  }
  return screens;
}

/** Every chip at every budget width, each on its own page. */
async function measureEveryScreen(
  browser: Browser,
  url: string,
  serveDir?: string,
): Promise<ChipScreen[]> {
  const screens: ChipScreen[] = [];
  for (const viewport of SCREENS) {
    const { page, close } = await newPage(browser, { viewport });
    if (serveDir !== undefined) await serveFrom(page, serveDir);
    screens.push(...(await measureEveryChip(page, url)));
    await close();
  }
  return screens;
}

/** The widths where the brands row must show every name whole. */
const BRAND_WIDTHS = [320, 360, 390] as const;

/**
 * The shown result's brand links and notes that are cut (content wider than the box, an ellipsis,
 * or text past the row's right edge), how many rows the brands take under their label (by the top
 * of each name's first line), the most text lines any brand link takes, the notes that do not sit
 * under their own brand's text from its left edge, how many notes there are and the most lines one
 * takes, and the page's sideways overflow.
 */
function brandRow(): {
  cut: string[];
  rows: number;
  linkLines: number;
  notesAside: string[];
  notes: number;
  noteLines: number;
  overflow: number;
} {
  const result = document.querySelector('[data-result]:not([hidden])');
  const row = result?.querySelector('.result__brands-row');
  const rowRight = row?.getBoundingClientRect().right ?? Number.POSITIVE_INFINITY;
  const items = [...(result?.querySelectorAll('[data-lead-brand-item]') ?? [])];
  const boxes = [
    ...(result?.querySelectorAll('[data-lead-brand], .result__brand-note') ?? []),
  ].filter((el): el is HTMLElement => el instanceof HTMLElement);
  const texts = [
    ...(result?.querySelectorAll('.result__brand-name, .result__brand-note') ?? []),
  ].filter((el): el is HTMLElement => el instanceof HTMLElement);
  const isCutBox = (el: HTMLElement): boolean =>
    el.scrollWidth > el.clientWidth || el.getBoundingClientRect().right > rowRight + 0.5;
  const isCutText = (el: HTMLElement): boolean =>
    getComputedStyle(el).textOverflow === 'ellipsis' ||
    [...el.getClientRects()].some((rect) => rect.right > rowRight + 0.5);
  const cut = [...boxes.filter(isCutBox), ...texts.filter(isCutText)].map((el) =>
    el.textContent.trim(),
  );
  const linkLines = Math.max(
    0,
    ...[...(result?.querySelectorAll('.result__brand-text') ?? [])].map((el) =>
      Math.round(
        el.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(el).lineHeight),
      ),
    ),
  );
  const firstLineTops = new Set(
    items.map((el) =>
      Math.round(el.querySelector('.result__brand-name')?.getClientRects()[0]?.top ?? 0),
    ),
  );
  const notes = items.flatMap((item) => {
    const note = item.querySelector('.result__brand-note');
    const link = item.querySelector('[data-lead-brand]');
    const text = item.querySelector('.result__brand-text');
    return note === null || link === null || text === null ? [] : [{ note, link, text }];
  });
  const notesAside = notes
    .filter(({ note, link, text }) => {
      const box = note.getBoundingClientRect();
      return (
        box.top < text.getBoundingClientRect().bottom - 0.5 ||
        Math.abs(box.left - link.getBoundingClientRect().left) > 0.5
      );
    })
    .map(({ note }) => note.textContent.trim());
  const noteLines = Math.max(
    0,
    ...notes.map(({ note }) =>
      Math.round(
        note.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(note).lineHeight),
      ),
    ),
  );
  const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  return {
    cut,
    rows: firstLineTops.size,
    linkLines,
    notesAside,
    notes: notes.length,
    noteLines,
    overflow,
  };
}

type BrandScreen = { chip: string; width: number } & ReturnType<typeof brandRow>;

/** Opens `url` at each phone width and reads the brands row of every chip. */
async function measureBrandRows(browser: Browser, url: string, serveDir?: string) {
  const screens: BrandScreen[] = [];
  for (const width of BRAND_WIDTHS) {
    const { page, close } = await newPage(browser, { viewport: { width, height: PHONE.height } });
    if (serveDir !== undefined) await serveFrom(page, serveDir);
    await page.goto(url);
    await page.evaluate(() => document.fonts.ready);
    for (const chip of await page.locator('[data-chip]').all()) {
      await chip.click();
      const key = (await chip.getAttribute('data-chip')) ?? '';
      screens.push({ chip: key, width, ...(await page.evaluate(brandRow)) });
    }
    await close();
  }
  return screens;
}

function expectWholeBrandNames(screens: readonly BrandScreen[]): void {
  expect(screens.length).toBeGreaterThan(0);
  for (const screen of screens) {
    const where = `${screen.chip} at ${String(screen.width)}px`;
    expect(screen.cut, where).toEqual([]);
    expect(screen.overflow, `${where} overflow`).toBeLessThanOrEqual(0);
  }
}

/**
 * The brands block keeps its shape when a name or a note wraps: both names start on one line under
 * the label, and every note sits under its own brand.
 */
function expectTidyBrandBlock(screens: readonly BrandScreen[]): void {
  expect(screens.length).toBeGreaterThan(0);
  for (const screen of screens) {
    const where = `${screen.chip} at ${String(screen.width)}px`;
    expect(screen.rows, `${where} first lines`).toBeLessThanOrEqual(1);
    expect(screen.notesAside, `${where} notes`).toEqual([]);
  }
}

function expectWithinBudget(screens: readonly ChipScreen[]): void {
  expect(screens.length).toBeGreaterThan(0);
  for (const screen of screens) {
    const where = `${screen.chip} at ${String(screen.width)}x${String(screen.height)}`;
    if (screen.width === PHONE.width) {
      expect(screen.h1Lines, `${where} h1 lines`).toBeLessThanOrEqual(3);
    }
    // GenRank's numbers on the first screen carry their source and edition before the action row.
    expect(screen.sourceAboveActions, `${where} source line above the action row`).toBe(true);
    expect(screen.sourceText, `${where} source line`).toMatch(
      /출처: GenRank\.com.*\d{4}년 \d{1,2}월 \d{1,2}일 에디션/u,
    );
    for (const block of screen.blocks) {
      const name = `${where} ${block.name}`;
      if (block.isRequired) expect(block.bottom, `${name} is shown`).not.toBeNull();
      if (block.isGated && block.bottom !== null) {
        expect(block.bottom, name).toBeLessThanOrEqual(screen.height);
      }
    }
  }
}

const LONG_QUESTION =
  '자취방에 둘 저렴하고 허리에 좋은 슈퍼싱글 매트리스 브랜드를 가격대별로 추천해 줘';
const LONG_SENTENCE =
  '하이브리드 스프링 매트리스는 포켓 스프링 위에 메모리폼과 라텍스를 겹겹이 쌓아 체압을 고르게 나누고, 허리와 어깨가 닿는 부분의 밀도를 다르게 만들어 옆으로 누워 자는 사람도 편안하며, 통기성이 좋아 여름에도 덥지 않고 가격 대비 내구성이 뛰어나 자취생에게 가장 많이 추천되는 제품입니다.';
const LONG_DOMAIN = 'very-long-review-subdomain.example-blog-platform.co.kr';
// The two longest names among the brands the landing shows by default (the two most named of a
// question) in the GenRank data of 2026-12-20, for the height budget.
const LONGEST_REAL_BRANDS = [
  '지누스 그린티 럭스S 하이브리드 퀸',
  '부킹닷컴 (Booking.com)',
] as const;
// Longer than any name in the data, one of them a word keep-all cannot break: no height budget,
// only that every name stays whole and the page never scrolls sideways.
const EXTREME_BRANDS = [
  '그리팅 (Greating - 현대이지웰/현대백화점) 프리미엄 하이브리드 스프링 매트리스',
  '슬립랩하이브리드스프링매트리스공방본점직영온라인스토어',
] as const;
// The longest name among the purchase categories the finding can name.
const LONG_CATEGORY = '여행사 및 예약 플랫폼';

/** The fixture with every chip's first-screen text at its longest and its brands named `brands`. */
function withLongFirstScreen(
  source: DerivedSite,
  brands: readonly [string, string] = LONGEST_REAL_BRANDS,
): DerivedSite {
  const sourceAudit = source.audit ?? SITE_AUDIT_FIXTURE;
  const chipSlugs = new Set(landingChips(sourceAudit).map((chip) => chip.question.questionSlug));
  const questions = sourceAudit.questions.map((label) =>
    !chipSlugs.has(label.questionSlug)
      ? label
      : {
          ...label,
          questionText: LONG_QUESTION,
          // The contract ties the copy item to the question text.
          beforePaying: label.beforePaying.map((item) =>
            item.kind === 'copy_question' ? { ...item, text: LONG_QUESTION } : item,
          ),
          answers: label.answers.map((answer) => ({
            ...answer,
            sentences: answer.sentences.map((sentence) =>
              sentence.pairIds.length === 0 ? sentence : { ...sentence, text: LONG_SENTENCE },
            ),
          })),
          sources: label.sources.map((item) => ({ ...item, domain: LONG_DOMAIN })),
          brandSupport: label.brandSupport.map((brand, index) => ({
            ...brand,
            nameKo: brands[index % 2] ?? brands[0],
          })),
        },
  );
  const byCategory = sourceAudit.headline.byCategory.map((entry) =>
    entry.purchase ? { ...entry, nameKo: LONG_CATEGORY } : entry,
  );
  const ownCitedTexts = fullOwnCitedQuestions(sourceAudit);
  const longQuestions = questions.map((label) => {
    const text = ownCitedTexts.get(label.questionSlug);
    if (text === undefined || chipSlugs.has(label.questionSlug)) return label;
    return {
      ...label,
      questionText: text,
      beforePaying: label.beforePaying.map((item) =>
        item.kind === 'copy_question' ? { ...item, text } : item,
      ),
    };
  });
  const { leadPair } = sourceAudit.headline;
  const lead =
    leadPair !== null && chipSlugs.has(leadPair.questionSlug)
      ? { ...leadPair, questionText: LONG_QUESTION }
      : leadPair;
  return {
    ...source,
    audit: {
      ...sourceAudit,
      questions: longQuestions,
      headline: { ...sourceAudit.headline, byCategory, leadPair: lead },
    },
  };
}

const segmenter = new Intl.Segmenter('ko', { granularity: 'grapheme' });
const graphemesOf = (text: string): string[] =>
  Array.from(segmenter.segment(text), (part) => part.segment);

/**
 * For each chip's own-site question that is not itself a chip question, a question text that makes
 * the full own-site line as long as the line may be, so the budget is checked at its longest.
 */
function fullOwnCitedQuestions(source: SiteAudit): Map<string, string> {
  const texts = new Map<string, string>();
  for (const chip of landingChips(source)) {
    const line = landingOwnCitedLine(chipOwnCited(source.questions, chip.categoryKey));
    if (line === null) continue;
    const { questionText, questionSlug } = line.pick.question;
    const rest = graphemesOf(landingOwnCitedText(line)).length - graphemesOf(questionText).length;
    const room = LANDING_ONE_LIST_MAX_CHARS - rest;
    texts.set(questionSlug, graphemesOf(LONG_QUESTION).slice(0, room).join('').trimEnd());
  }
  return texts;
}

/** The own-site line keeps to this many lines on 360px and 390px phones. */
const OWN_CITED_MAX_LINES = 3;
const OWN_CITED_WIDTHS = [360, 390] as const;

/** Text lines the shown result's own-site line takes. */
async function ownCitedLines(page: Page): Promise<number> {
  return page.locator('[data-result]:visible [data-own-cited]').evaluate((element) => {
    const height = element.getBoundingClientRect().height;
    return Math.round(height / Number.parseFloat(getComputedStyle(element).lineHeight));
  });
}

const squash = (text: string | null): string => (text ?? '').replace(/\s+/gu, ' ').trim();

/*
 * The own-site line under the two brands of a chip whose category has a question where a company's
 * name came only with its own site; the expected text is computed from the fixture's derived rows.
 */
test.describe('자기 사이트를 인용한 답변 on the first screen', () => {
  const chips = landingChips(audit);
  const lines = chips.map((chip) =>
    landingOwnCitedLine(chipOwnCited(audit.questions, chip.categoryKey)),
  );

  // eslint-disable-next-line no-empty-pattern -- Playwright reads fixtures from a destructured first argument; this hook needs none
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJECT, 'phone only');
  });

  test('sits under the caution, inside the brands block, with its source and edition', async ({
    page,
  }) => {
    expect(lines[0], 'the fixture first chip has an own-site line').not.toBeNull();
    await page.goto('/');
    for (const [index, chip] of chips.entries()) {
      const line = lines[index] ?? null;
      const result = page.locator(`[data-result="${chip.categoryKey}"]`);
      const shown = result.locator('[data-own-cited]');
      if (line === null) {
        await expect(shown, chip.categoryKey).toHaveCount(0);
        continue;
      }
      await expect(shown, chip.categoryKey).toHaveCount(1);
      const text = squash(await shown.textContent());
      expect(text).toBe(landingOwnCitedText(line));
      expect(text).toMatch(/^'.+'에 \d+주간 .+ 나온 답변 \d+개 모두 .+ 사이트를 인용했/u);
      expect(text).toContain('자체 계산');
      const place = await shown.evaluate((element) => ({
        afterCaution: element.previousElementSibling?.matches('[data-lead-caution]') ?? false,
        inBrands: element.parentElement?.matches('[data-block="brands"]') ?? false,
      }));
      expect(place).toEqual({ afterCaution: true, inBrands: true });
      const source = squash(await result.locator('[data-first-source]').textContent());
      expect(source).toContain('출처: GenRank.com');
      expect(source).toContain(editionLabelFor(audit.week));
    }
  });

  test('its (보기) opens the company brand row on the question page', async ({ page }) => {
    const index = lines.findIndex((line) => line !== null);
    const line = lines[index] ?? null;
    const chip = chips[index];
    test.skip(line === null || chip === undefined, 'no chip with an own-site line');
    if (line === null || chip === undefined) return;
    await page.goto('/');
    if (index > 0) await page.locator(`[data-chip="${chip.categoryKey}"]`).click();
    await page.locator(`[data-result="${chip.categoryKey}"] [data-own-cited-link]`).click();
    await expect(page).toHaveURL((url) => `${url.pathname}${url.hash}` === line.href);
    const key = line.href.split('#b=')[1] ?? '';
    const row = page.locator(`[data-brand-row="${key}"]`);
    await expect(row).toBeVisible();
    await expect(row.locator('[data-brand-own-cited]')).toContainText(
      brandOwnCitedLine(line.pick) ?? '',
    );
    await expect(row.locator('[data-brand-own-cited] a')).toHaveAttribute(
      'href',
      '/about/#own-cited',
    );
  });

  test('keeps to three lines at 360 and 390', async ({ browser }) => {
    test.skip(lines[0] === null, 'the first chip has no own-site line');
    for (const width of OWN_CITED_WIDTHS) {
      const { page, close } = await newPage(browser, { viewport: { width, height: PHONE.height } });
      await page.goto('/');
      await page.evaluate(() => document.fonts.ready);
      expect(await ownCitedLines(page), String(width)).toBeLessThanOrEqual(OWN_CITED_MAX_LINES);
      await close();
    }
  });
});

test.describe('first screen budget', () => {
  // eslint-disable-next-line no-empty-pattern -- Playwright reads fixtures from a destructured first argument; this hook needs none
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJECT, 'phone only');
  });

  test('every chip ends its action row within 844px at 390, 360 and 320 and within 900px at 1440, the watch button from 360 and its promise at 390', async ({
    browser,
  }) => {
    expectWithinBudget(await measureEveryScreen(browser, '/'));
  });

  test('no brand name or note in the brands row is cut at 320, 360 or 390px', async ({
    browser,
  }) => {
    const screens = await measureBrandRows(browser, '/');
    expectWholeBrandNames(screens);
    expectTidyBrandBlock(screens);
  });

  test('the budget holds with the longest texts in every variable part', async ({ browser }) => {
    test.setTimeout(LONG_VARIANT_TIMEOUT_MS);
    const dir = mkdtempSync(join(tmpdir(), 'bn-long-first-screen-'));
    try {
      const siteJson = join(dir, 'site.json');
      writeFileSync(siteJson, JSON.stringify(withLongFirstScreen(site)));
      const outDir = join(dir, 'dist');
      buildSite(siteJson, outDir);
      const screens = await measureEveryScreen(browser, 'http://long-first-screen.test/', outDir);
      expectWithinBudget(screens);
      const { page, close } = await newPage(browser);
      await serveFrom(page, outDir);
      await page.goto('http://long-first-screen.test/');
      await expect(page.locator('[data-finding-sentence]')).toContainText(LONG_CATEGORY);
      await expect(page.locator('[data-result]:visible .result__q-text')).toHaveText(LONG_QUESTION);
      if (fullOwnCitedQuestions(audit).size > 0) {
        await expect(page.locator('[data-result]:visible [data-own-cited]')).toHaveCount(1);
        for (const width of OWN_CITED_WIDTHS) {
          await page.setViewportSize({ width, height: PHONE.height });
          expect(
            await ownCitedLines(page),
            `own-site line at ${String(width)}`,
          ).toBeLessThanOrEqual(OWN_CITED_MAX_LINES);
        }
        await page.setViewportSize(PHONE);
      }
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      await close();
      const brandScreens = await measureBrandRows(
        browser,
        'http://long-first-screen.test/',
        outDir,
      );
      expectWholeBrandNames(brandScreens);
      expectTidyBrandBlock(brandScreens);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('brand names longer than any in the data stay whole without sideways scroll', async ({
    browser,
  }) => {
    test.setTimeout(LONG_VARIANT_TIMEOUT_MS);
    const dir = mkdtempSync(join(tmpdir(), 'bn-extreme-brands-'));
    try {
      const siteJson = join(dir, 'site.json');
      writeFileSync(siteJson, JSON.stringify(withLongFirstScreen(site, EXTREME_BRANDS)));
      const outDir = join(dir, 'dist');
      buildSite(siteJson, outDir);
      const screens = await measureBrandRows(browser, 'http://extreme-brands.test/', outDir);
      expectWholeBrandNames(screens);
      expectTidyBrandBlock(screens);
      expect(
        Math.max(...screens.map((screen) => screen.linkLines)),
        'a name in two lines',
      ).toBeGreaterThanOrEqual(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

/*
 * The same measurement on the deployed data, logged and never asserted: the weekly refresh runs
 * the smoke tests before it deploys, and one edition's longer text must not hold the site back on
 * the previous edition. The hard check runs on the fixture and the long-text variant above. The
 * brands row of every chip at 320, 360 and 390 is logged with it.
 */
test.describe('first screen measurement @data-smoke', () => {
  test('logs every block bottom of every chip at each budget width', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== PROJECT, 'phone only');
    const screens = await measureEveryScreen(browser, '/');
    const worst = Object.fromEntries(
      SCREENS.map(({ width }) => [
        width,
        Math.max(
          ...screens
            .filter((screen) => screen.width === width)
            .flatMap((screen) =>
              screen.blocks.filter((block) => block.isGated).map((block) => block.bottom ?? 0),
            ),
        ),
      ]),
    );
    const brandRows = await measureBrandRows(browser, '/');
    const report = JSON.stringify({ worst, screens, brandRows });
    testInfo.annotations.push({ type: 'first-screen', description: report });
    console.log(`first-screen ${report}`);
  });
});

test.describe('watching a question', () => {
  test('stores it on this device without a request, lifts it on return, and /about clears it', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== PROJECT, 'phone only');
    await page.goto('/', { waitUntil: 'networkidle' });
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    const button = page.locator('[data-result]:visible [data-watch-button]');
    // Page coordinates, since the click itself may scroll the button into view.
    const pageTop = (): Promise<number> =>
      button.evaluate((node) => node.getBoundingClientRect().top + window.scrollY);
    const before = await pageTop();
    await button.click();
    await expectWatchLabel(button, true);
    // The press confirms in the line under the button, naming the two brands it stored, and
    // leaves the button where it was.
    const why = page.locator('[data-result]:visible [data-watch-why]');
    const names = JSON.parse((await button.getAttribute('data-watch-brands')) ?? '[]') as [
      string,
      string,
    ][];
    expect(names).toHaveLength(2);
    await expect(why).toHaveText(
      `${watchOnLine(
        names.map(([, name]) => name),
        audit.headline.nextEditionDate,
      )}\u00a0·\u00a0${watchCalendarLinkText(audit.headline.nextEditionDate)}`,
    );
    await expect(page.locator('[data-watch-strip]')).toBeHidden();
    expect(await pageTop()).toBe(before);
    await page.waitForTimeout(300);
    expect(requests).toEqual([]);
    const slug = (await button.getAttribute('data-slug')) ?? '';
    const stored = await page.evaluate(
      (key) => window.localStorage.getItem(key),
      `hyeopchan:watch:${slug}@${audit.week}`,
    );
    expect(JSON.parse(stored ?? 'null')).toEqual({ v: 2, b: names });

    await page.reload();
    const row = page.locator('[data-watch-strip] .watch__row');
    await expect(row).toHaveCount(1);
    await expect(row.locator('.watch__k')).toHaveText(
      `지켜보는 질문 · ${names.map(([, name]) => name).join(', ')} · 다음 에디션에 다시 알려 줘요`,
    );
    await expect(why).toHaveText(/^지켜보는 중 · /);
    // The calendar link follows a press only, so a watch read back on return shows none.
    await expect(why.locator('[data-watch-calendar]')).toHaveCount(0);
    await expect(page.locator('[data-watch-strip] a')).toHaveAttribute('href', `/q/${slug}/`);

    await page.goto('/about/#device');
    await page.getByRole('button', { name: '지우기' }).click();
    await expect(page.locator('[data-watch-clear-said]')).toContainText('지웠어요');
    await page.goto('/');
    await expect(page.locator('[data-watch-strip]')).toBeHidden();
  });

  test('the watch button reads 지켜보는 중 while watched, after a reload too, without moving its row', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== PROJECT, 'phone only');
    await page.goto('/', { waitUntil: 'networkidle' });
    const actions = page.locator('[data-result]:visible [data-block="actions"]');
    const button = actions.locator('[data-watch-button]');
    const todo = actions.locator('[data-todo-link]');
    const width = page.viewportSize()?.width ?? 0;
    await expectWatchLabel(button, false);
    const offBox = await pageBox(button);
    const todoBox = await pageBox(todo);
    expectTapHeight(offBox, width);

    await button.click();
    await expectWatchLabel(button, true);
    expect(await pageBox(button)).toEqual(offBox);
    expect(await pageBox(todo)).toEqual(todoBox);

    await page.reload({ waitUntil: 'networkidle' });
    await expectWatchLabel(button, true);
    const reloadedBox = await pageBox(button);
    expect(reloadedBox.width).toBe(offBox.width);
    expect(reloadedBox.height).toBe(offBox.height);
    expectTapHeight(reloadedBox, width);

    await button.click();
    await expectWatchLabel(button, false);
    expect(await pageBox(button)).toEqual(reloadedBox);
  });

  test('a watch from an earlier edition says per brand whether it is named again', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== PROJECT, 'phone only');
    const label = landingChips(audit)[0]?.question;
    const listed = label?.brandSupport[0];
    test.skip(label === undefined || listed === undefined, 'the first chip names no brand');
    if (label === undefined || listed === undefined) return;
    const unknown = { entityId: 'ent-not-in-this-edition', name: '없는 매트리스' };
    await page.addInitScript(
      ([key, value]) => {
        window.localStorage.setItem(key, value);
      },
      [
        `hyeopchan:watch:${label.questionSlug}@${EARLIER_WEEK}`,
        JSON.stringify({
          v: 2,
          b: [
            [listed.entityId, listed.nameKo],
            [unknown.entityId, unknown.name],
          ],
        }),
      ] as const,
    );
    await page.goto('/');
    const row = page.locator('[data-watch-strip] .watch__row');
    await expect(row).toHaveCount(1);
    await expect(row).toHaveAttribute('data-watch-status', 'brands');
    await expect(row.locator('.watch__k')).toHaveText(
      `지켜보는 질문 · ${shortDate(audit.week)} 에디션 · ${listed.nameKo} 이번에도 꼽힘 (AI ${String(listed.namedBy.length)}곳) · ${unknown.name} 이 이름으로는 없음 · 자체 계산`,
    );
    await expect(row.locator('a')).toHaveAttribute('href', `/q/${label.questionSlug}/`);
    // The line under the button names the stored brands, not the ones the button would store now.
    await expect(page.locator('[data-result]:visible [data-watch-why]')).toHaveText(
      watchOnLine([listed.nameKo, unknown.name], audit.headline.nextEditionDate),
    );
    await expect(page.locator('[data-watch-source]')).toHaveText(
      `출처: GenRank.com · ${editionLabelFor(audit.week)}`,
    );
  });

  test('with one stored watch shown above the chips the primary action still ends within 844px at 390', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== PROJECT, 'phone only');
    const label = landingChips(audit)[0]?.question;
    const listed = label?.brandSupport[0];
    test.skip(label === undefined || listed === undefined, 'the first chip names no brand');
    if (label === undefined || listed === undefined) return;
    await page.setViewportSize(PHONE);
    await page.addInitScript(
      ([key, value]) => {
        window.localStorage.setItem(key, value);
      },
      [
        `hyeopchan:watch:${label.questionSlug}@${EARLIER_WEEK}`,
        JSON.stringify({ v: 2, b: [[listed.entityId, listed.nameKo]] }),
      ] as const,
    );
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator('[data-watch-strip] .watch__row')).toHaveCount(1);
    const { blocks } = await page.evaluate(firstScreenBlocks);
    const primary = blocks.find((block) => block.name === 'action buttons');
    expect(primary?.bottom ?? null, 'primary action is shown').not.toBeNull();
    expect(primary?.bottom ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(PHONE.height);
  });

  test('a watch stored before brands keeps its question-level text and no source line', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== PROJECT, 'phone only');
    const label = landingChips(audit)[0]?.question;
    test.skip(label === undefined, 'no chip');
    if (label === undefined) return;
    await page.addInitScript((key) => {
      window.localStorage.setItem(key, '1');
    }, `hyeopchan:watch:${label.questionSlug}@${EARLIER_WEEK}`);
    await page.goto('/');
    const row = page.locator('[data-watch-strip] .watch__row');
    await expect(row).toHaveCount(1);
    await expect(row).toHaveAttribute('data-watch-status', /^(changed|same)$/u);
    await expect(page.locator('[data-watch-source]')).toBeHidden();
    // No brand is stored, so the line under the button names none.
    await expect(page.locator('[data-result]:visible [data-watch-why]')).toHaveText(
      watchOnLine([], audit.headline.nextEditionDate),
    );
  });

  test('blocked storage leaves the landing working', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== PROJECT, 'phone only');
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('blocked', 'SecurityError');
        },
      });
    });
    await page.goto('/');
    await page.locator('[data-result]:visible [data-watch-button]').click();
    await expect(page.locator('[data-result]:visible [data-action-said]')).toContainText(
      '저장이 막혀',
    );
    await expect(page.locator('[data-watch-strip]')).toBeHidden();
    await expect(page.locator('[data-watch-calendar]')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('after a press the watch line offers the next edition as a calendar file, made without a request', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== PROJECT, 'phone only');
    await page.goto('/', { waitUntil: 'networkidle' });
    const requests = collectRequests(page);
    const button = page.locator('[data-result]:visible [data-watch-button]');
    const calendar = page.locator('[data-result]:visible [data-watch-why] [data-watch-calendar]');
    await expect(page.locator('[data-watch-calendar]')).toHaveCount(0);
    await button.click();
    await expectWatchLabel(button, true);
    await expectCalendarDownload(
      page,
      calendar,
      (await button.getAttribute('data-slug')) ?? '',
      audit.headline.nextEditionDate,
    );
    await button.click();
    await expectWatchLabel(button, false);
    await expect(page.locator('[data-watch-calendar]')).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(requests).toEqual([]);
  });
});

test.describe('deep links and phone widths', () => {
  // eslint-disable-next-line no-empty-pattern -- Playwright reads fixtures from a destructured first argument; this hook needs none
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJECT, 'phone only');
  });

  test('every compact GenRank link names GenRank.com and opens a c, e or q page', async ({
    page,
  }) => {
    await page.goto('/');
    const links = await page.locator('a.gr').all();
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      await expect(link).toHaveAttribute('aria-label', /GenRank\.com/);
      await expect(link).toHaveAttribute('href', /^https:\/\/www\.genrank\.com\/ko-kr\/[ceq]\//);
    }
    expect(await page.locator('main').innerText()).not.toContain('↗');
  });

  for (const width of [320, 360, 390]) {
    test(`the landing does not scroll sideways at ${String(width)}`, async ({ browser }) => {
      const { page, close } = await newPage(browser, { viewport: { width, height: 800 } });
      await page.goto('/');
      // The finding, the two-brand line and every fold are measured open, as a visitor can see them.
      await page.evaluate(() => {
        for (const fold of document.querySelectorAll('details')) fold.open = true;
      });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      await close();
    });
  }

  for (const width of [320, 390]) {
    test(`standalone controls are at least 44px tall at ${String(width)}`, async ({ browser }) => {
      const { page, close } = await newPage(browser, { viewport: { width, height: 800 } });
      await page.goto('/');
      await page.locator('[data-search-input]').fill(firstWord);
      await expect(stateBlock(page, 'results')).toBeVisible();
      const small = await page.evaluate((min) => {
        const selector = [
          'main .chip',
          'main .btn',
          'main .toggle',
          'main .find__input',
          'main .state__go',
          'main .hits a',
          'main .result__q .gr',
          'main .picker__find',
          'main .change summary',
          'main .result__fig summary',
          'main .qindex__g .gr',
          'main .watch__row a',
          // The own-site line's link is a word inside its sentence, not one of the row's brand links.
          'main .result__brands a:not(.result__own a)',
          'main .step__links a',
          'main .result__check-more a',
        ].join(', ');
        return [...document.querySelectorAll<HTMLElement>(selector)]
          .filter((node) => node.offsetParent !== null)
          .map((node) => ({
            text: (node.textContent ?? '').trim(),
            box: node.getBoundingClientRect(),
          }))
          .filter(({ box }) => box.height < min - 0.5)
          .map(({ text, box }) => `${text.slice(0, 20)} ${String(Math.round(box.height))}px`);
      }, MIN_TARGET_PX);
      expect(small).toEqual([]);
      await close();
    });
  }
});

/*
 * The check under the first chip's action row: its pages with the question page's two buttons, the
 * brand line over them and the recount of each lead brand's M, all from the record the question
 * page keeps, so a press on one page shows on the other.
 */
test.describe('첫 화면에서 바로 확인', () => {
  const firstChip = landingChips(audit)[0];
  const check = firstChip === undefined ? null : landingCheck(firstChip.question, surfaceName);
  const slug = firstChip?.question.questionSlug ?? '';
  const urls = check?.rows.map((row) => row.url) ?? [];

  // eslint-disable-next-line no-empty-pattern -- Playwright reads fixtures from a destructured first argument; this hook needs none
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJECT, 'phone only');
    test.skip(check === null, 'the first chip has no page to check');
  });

  const block = (page: Page) => page.locator('[data-result]:visible [data-landing-check]');
  const marksOf = (entries: [string, SeenMark][]): Map<string, SeenMark> => new Map(entries);
  const seenKeys = (page: Page): Promise<string[]> =>
    page.evaluate(
      (prefix) => Object.keys(window.localStorage).filter((key) => key.startsWith(prefix)),
      SEEN_PREFIX,
    );

  async function expectLines(page: Page, marks: Map<string, SeenMark>): Promise<void> {
    if (check === null) return;
    await expect(block(page).locator('[data-check-status]')).toHaveText(
      checkStatusLine(urls, marks, true).text,
    );
    await expect(block(page).locator('[data-check-outcome]')).toHaveText(
      checkOutcomeLine(check.brands, marks),
    );
  }

  test('sits right under the action row with its rows, zero-state lines and source', async ({
    page,
  }) => {
    await page.goto('/');
    const section = block(page);
    await expect(section.locator('h3')).toHaveText('남는 인용 페이지, 여기서 바로 확인');
    // Rendered text: the lead also holds the no-script ending, hidden while scripts run.
    await expect(section.locator('.result__check-lead')).toHaveText(
      `아래 ${String(urls.length)}곳을 열어 이미지로 된 협찬·제휴 표시가 있는지 보고, 돌아와서 눌러 두세요.`,
      { useInnerText: true },
    );
    await expect(section.locator('[data-seen-url]')).toHaveCount(urls.length);
    await expect(section.locator('[data-check-outcome]')).toHaveText(CHECK_OUTCOME_INVITATION);
    await expectLines(page, new Map());
    await expect(section.locator('[data-source-line]')).toContainText('출처: GenRank.com');
    await expect(section.locator('[data-source-line] [data-edition]')).toHaveText(/에디션/u);
    await expect(section.locator('[data-source-line]')).toContainText(/자체\s계산/u);
    await expect(section.locator('[data-check-more]')).toHaveAttribute('href', `/q/${slug}/#todo`);
    const follows = await page
      .locator('[data-result]:visible [data-block="actions"]')
      .evaluate((actions) => actions.nextElementSibling?.matches('[data-landing-check]') ?? false);
    expect(follows).toBe(true);
  });

  test('a press recounts in place without a request, survives a reload, shows on the question page and takes back', async ({
    page,
  }) => {
    await page.goto('/', { waitUntil: 'networkidle' });
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    const [url = ''] = urls;
    const group = block(page).locator(`[data-seen-url="${url}"]`);
    const saw = group.locator('[data-seen-mark="saw"]');
    await saw.click();
    const marked = marksOf([[url, 'saw']]);
    await expect(saw).toHaveAttribute('aria-pressed', 'true');
    await expect(group.locator('[data-seen-mark="none"]')).toHaveAttribute('aria-pressed', 'false');
    await expectLines(page, marked);
    await expect(block(page).locator('[data-check-outcome]')).toContainText(
      '내가 누른 것만 반영한 수',
    );
    await page.waitForTimeout(300);
    expect(requests).toEqual([]);
    expect(await seenKeys(page)).toEqual([`${SEEN_PREFIX}${slug}`]);

    await page.reload();
    await expect(saw).toHaveAttribute('aria-pressed', 'true');
    await expectLines(page, marked);

    await page.goto(`/q/${slug}/#todo`);
    const there = page.locator(`[data-brands] [data-seen-url="${url}"]`).first();
    await expect(there.locator('[data-seen-mark="saw"]')).toHaveAttribute('aria-pressed', 'true');
    // The reverse: a press on the question page shows on the landing.
    await there.locator('[data-seen-mark="none"]').click();
    await page.goto('/');
    await expect(group.locator('[data-seen-mark="none"]')).toHaveAttribute('aria-pressed', 'true');
    await expectLines(page, marksOf([[url, 'none']]));

    await group.locator('[data-seen-mark="none"]').click();
    await expect(group.locator('[data-seen-mark="none"]')).toHaveAttribute('aria-pressed', 'false');
    await expect(block(page).locator('[data-check-outcome]')).toHaveText(CHECK_OUTCOME_INVITATION);
    await expectLines(page, new Map());
    expect(await seenKeys(page)).toEqual([]);
  });

  test('marking every row ends the brand line with 확인 끝', async ({ page }) => {
    await page.goto('/');
    const marks: [string, SeenMark][] = [];
    for (const [index, url] of urls.entries()) {
      const mark: SeenMark = index % 2 === 0 ? 'saw' : 'none';
      await block(page)
        .locator(`[data-seen-url="${url}"]`)
        .getByRole('button', { name: SEEN_LABELS[mark] })
        .click();
      marks.push([url, mark]);
    }
    const status = block(page).locator('[data-check-status]');
    await expect(status).toContainText('확인\u00a0끝');
    await expect(status).toHaveAttribute('data-seen-done', '');
    await expectLines(page, marksOf(marks));
  });

  test('with scripts off the rows open and only the no-script line stands in for the buttons', async ({
    browser,
  }) => {
    const { page, close } = await newPage(browser, { javaScriptEnabled: false });
    await page.goto('/');
    const section = page.locator('[data-result]:not([hidden]) [data-landing-check]');
    await expect(section.locator('.step__links a')).toHaveCount(urls.length);
    await expect(section.locator('.step__links a').first()).toBeVisible();
    await expect(section.locator('.seen')).toHaveCount(urls.length);
    for (const group of await section.locator('.seen').all()) await expect(group).toBeHidden();
    await expect(section.locator('[data-check-status]')).toBeHidden();
    await expect(section.locator('[data-check-outcome]')).toBeHidden();
    await expect(section.locator('[data-noscript-only]').last()).toHaveText(
      '스크립트가 꺼져 있어 확인 기록은 남길 수 없어요. 글은 열어 볼 수 있어요.',
    );
    // innerText, since textContent also holds the script-only half the page hides.
    const lead = await section.locator('.result__check-lead').innerText();
    expect(lead).toContain('있는지 보세요.');
    expect(lead).not.toContain('눌러 두세요');
    await close();
  });

  test('blocked storage keeps the marks until reload and says so', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('blocked', 'SecurityError');
        },
      });
    });
    await page.goto('/');
    const [url = ''] = urls;
    const saw = block(page).locator(`[data-seen-url="${url}"] [data-seen-mark="saw"]`);
    await saw.click();
    await expect(saw).toHaveAttribute('aria-pressed', 'true');
    const marks = marksOf([[url, 'saw']]);
    await expect(block(page).locator('[data-check-status]')).toHaveText(
      checkStatusLine(urls, marks, false).text,
    );
    await expect(block(page).locator('[data-check-status]')).toContainText('저장이 막혀');
    await page.reload();
    await expect(saw).toHaveAttribute('aria-pressed', 'false');
    expect(errors).toEqual([]);
  });

  test('a press on the question page in another tab, or a page restored from the cache, redraws the landing', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: PHONE });
    const landing = await context.newPage();
    await landing.goto('/');
    const question = await context.newPage();
    await question.goto(`/q/${slug}/#todo`);
    const [url = ''] = urls;
    await question
      .locator(`[data-brands] [data-seen-url="${url}"] [data-seen-mark="saw"]`)
      .first()
      .click();
    const group = block(landing).locator(`[data-seen-url="${url}"]`);
    await expect(group.locator('[data-seen-mark="saw"]')).toHaveAttribute('aria-pressed', 'true');
    await expectLines(landing, marksOf([[url, 'saw']]));
    await question.close();

    // A back/forward cache restore re-reads what changed while the page was away.
    await landing.evaluate(
      ([key, value]) => {
        window.localStorage.setItem(key, value);
        window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      },
      [`${SEEN_PREFIX}${slug}`, JSON.stringify({ [url]: 'none' })] as const,
    );
    await expect(group.locator('[data-seen-mark="none"]')).toHaveAttribute('aria-pressed', 'true');
    await expectLines(landing, marksOf([[url, 'none']]));
    await context.close();
  });

  test('storage that reads but refuses writes keeps the press and says it is not saved', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException('full', 'QuotaExceededError');
      };
    });
    await page.goto('/');
    const [url = ''] = urls;
    const saw = block(page).locator(`[data-seen-url="${url}"] [data-seen-mark="saw"]`);
    await saw.click();
    await expect(saw).toHaveAttribute('aria-pressed', 'true');
    const marks = marksOf([[url, 'saw']]);
    await expect(block(page).locator('[data-check-status]')).toHaveText(
      checkStatusLine(urls, marks, false).text,
    );
    await expect(block(page).locator('[data-check-outcome]')).toHaveText(
      checkOutcomeLine(check?.brands ?? [], marks),
    );
    expect(await seenKeys(page)).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('a mark on the folded page of a widened brand lowers its M and the block does not scroll sideways', async ({
    browser,
  }) => {
    test.setTimeout(LONG_VARIANT_TIMEOUT_MS);
    const variant = withChipSeenVariant(audit, slug);
    test.skip(variant === null, 'the first chip question has no brand to widen');
    if (variant === null) return;
    const label = variant.audit.questions.find((item) => item.questionSlug === slug);
    const wideCheck = label === undefined ? null : landingCheck(label, surfaceName);
    if (wideCheck === null) throw new Error('the widened question has pages to check');
    const dir = mkdtempSync(join(tmpdir(), 'bn-landing-check-'));
    try {
      const siteJson = join(dir, 'site.json');
      writeFileSync(siteJson, JSON.stringify({ ...site, audit: variant.audit }));
      const outDir = join(dir, 'dist');
      buildSite(siteJson, outDir);
      const { page, close } = await newPage(browser);
      await serveFrom(page, outDir);
      await page.goto('http://landing-check.test/');
      const rowUrls = wideCheck.rows.map((row) => row.url);
      await expect(block(page).locator('[data-seen-url]')).toHaveCount(rowUrls.length);
      const folded = variant.wide.pages
        .filter((item) => item.pageClass === 'no_text_label')
        .map((item) => item.url)
        .find((url) => !rowUrls.includes(url));
      if (folded === undefined) throw new Error('the widened brand has a folded page');
      // A mark on the folded page, as the question page records it, lowers M here too.
      await page.evaluate(
        ([key, value]) => {
          window.localStorage.setItem(key, value);
        },
        [`${SEEN_PREFIX}${slug}`, JSON.stringify({ [folded]: 'saw' })] as const,
      );
      await page.reload();
      const outcome = block(page).locator('[data-check-outcome]');
      await expect(outcome).toHaveText(
        checkOutcomeLine(wideCheck.brands, marksOf([[folded, 'saw']])),
      );
      await expect(outcome).toContainText('아직\u00a0안\u00a0누른\u00a0곳');
      await expect(block(page).locator('[data-check-status]')).toHaveText(
        checkStatusLine(rowUrls, new Map(), true).text,
      );
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      await close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

/*
 * The week a lead brand first entered an AI service's answer: the first line of the check block on
 * the one fixture chip that has a start with an arrival page among its rows, nothing on the others,
 * and that row first with its tag. The expected text is the fixture's, written out.
 */
test.describe('추천이 시작된 주 on the first screen', () => {
  const chips = landingChips(audit);
  const checks = chips.map((chip) => landingCheck(chip.question, surfaceName));
  const FIXTURE_START = {
    slug: 'mattress-best-value',
    line: '포근침대는 Gemini가 8주 중 12월 13일 주에 처음 꼽았고, 이름이 나온 인용 글 1곳도 같은 AI가 그 주에 처음 인용했어요 (보기) 자체 계산',
    href: '/q/mattress-best-value/#b=entcloud,entsleep',
    row: 'https://blog.naver.com/sample-diary/224000000003',
    tag: '포근침대 · Gemini가 12월 13일 주에 처음 인용 · 그 주에 처음 꼽음',
  };

  // eslint-disable-next-line no-empty-pattern -- Playwright reads fixtures from a destructured first argument; this hook needs none
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJECT, 'phone only');
  });

  test('shows the start sentence only on the chip that has one, as the block first line', async ({
    page,
  }) => {
    expect(chips.some((chip) => chip.question.questionSlug === FIXTURE_START.slug)).toBe(true);
    await page.goto('/');
    for (const chip of chips) {
      const line = page.locator(`[data-result="${chip.categoryKey}"] [data-start-line]`);
      if (chip.question.questionSlug !== FIXTURE_START.slug) {
        await expect(line, chip.categoryKey).toHaveCount(0);
        continue;
      }
      await expect(line, chip.categoryKey).toHaveCount(1);
      await expect(line).toContainText(FIXTURE_START.line);
      const isFirstLine = await line.evaluate(
        (element) => element.previousElementSibling?.matches('h3') ?? false,
      );
      expect(isFirstLine).toBe(true);
      await expect(line.locator('[data-start-link]')).toHaveAttribute('href', FIXTURE_START.href);
      await expect(line.locator('[data-derived-note]')).toHaveAttribute('href', '/about/#since');
      // The measurement notes stay on /about/#since, which the derived link opens.
      await expect(line).not.toContainText('측정 조건');
    }
  });

  test('its (보기) opens the question page with the brand picked', async ({ page }) => {
    const index = chips.findIndex((chip) => chip.question.questionSlug === FIXTURE_START.slug);
    const chip = chips[index];
    test.skip(chip === undefined, 'the fixture chip with a start is missing');
    if (chip === undefined) return;
    await page.goto('/');
    if (index > 0) await page.locator(`[data-chip="${chip.categoryKey}"]`).click();
    await page.locator(`[data-result="${chip.categoryKey}"] [data-start-link]`).click();
    await expect(page).toHaveURL((url) => `${url.pathname}${url.hash}` === FIXTURE_START.href);
    await expect(page.locator('[data-brand-chip][aria-pressed="true"]')).toHaveCount(2);
  });

  test('lists the counted row first with its exact tag, and no tag on the other rows', async ({
    page,
  }) => {
    await page.goto('/');
    for (const [index, chip] of chips.entries()) {
      const check = checks[index] ?? null;
      if (check === null) continue;
      const rows = page.locator(`[data-result="${chip.categoryKey}"] [data-landing-check] li`);
      await expect(rows, chip.categoryKey).toHaveCount(check.rows.length);
      const isCase = chip.question.questionSlug === FIXTURE_START.slug;
      for (const rowIndex of check.rows.keys()) {
        const row = rows.nth(rowIndex);
        const tag = row.locator('[data-arrival-tag]');
        if (!isCase || rowIndex > 0) {
          await expect(tag, `${chip.categoryKey} row ${String(rowIndex)}`).toHaveCount(0);
          continue;
        }
        await expect(row.locator('[data-seen-url]')).toHaveAttribute(
          'data-seen-url',
          FIXTURE_START.row,
        );
        await expect(tag).toHaveText(FIXTURE_START.tag);
      }
    }
  });
});
