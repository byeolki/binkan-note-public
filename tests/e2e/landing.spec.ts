import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import type { DerivedSite, SiteAudit } from '../../src/contracts/types.ts';
import { buildPrintsEditionBanner } from './edition-notice.ts';

/*
 * The landing's first screen on the fixture build: the question search in each of its states (the
 * index request is slowed or failed with routing), the edition age line, the chip result and its
 * switch, watching a question without a request, deep links, widths and tap targets on phones.
 */

const site = JSON.parse(readFileSync('fixtures/snapshot/site-derived.json', 'utf8')) as DerivedSite;
const audit: SiteAudit = site.audit ?? SITE_AUDIT_FIXTURE;
const PHONE = { width: 390, height: 844 };
const PROJECT = 'mobile-390';
const INDEX = '**/search-index.json';
const MIN_TARGET_PX = 44;
const SLOW_RESPONSE_MS = 4500;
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
        await new Promise((resolve) => setTimeout(resolve, SLOW_RESPONSE_MS));
        await request.continue();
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
      await expect(result.locator('[data-source-line]')).toContainText('출처: GenRank.com');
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

  test('the primary action leads to the question list of things to do', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-result]:visible [data-todo-link]')).toHaveAttribute(
      'href',
      /^\/q\/[^/]+\/#todo$/,
    );
    await expect(page.locator('[data-result]:visible [data-todo-link]')).toHaveText(
      /결제 전에 할 일 \d+가지/,
    );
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

  test('the return reason is beside the watch button before any press', async ({ browser }) => {
    const off = await newPage(browser, { javaScriptEnabled: false });
    await off.page.goto('/');
    const why = off.page.locator('[data-result]:visible [data-watch-why]');
    await expect(why).toHaveText(
      /^다음 에디션 \d{1,2}월 \d{1,2}일 · 지켜보면 수가 바뀔 때 첫 화면 맨 위에 알려 줘요$/,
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
    await links.first().click();
    await expect(page).toHaveURL((url) => `${url.pathname}${url.hash}` === href);
    const picked = page.locator('[data-brand-chip][aria-pressed="true"]');
    await expect(picked).toHaveCount((href.split('=')[1] ?? '').split(',').length);
  });
});

/*
 * The 390x844 first screen holds, without scrolling: the header, the h1 in at most three lines, the
 * who/when line, the finding, the chips, the result question with its count line, the struck
 * sentence with its page's disclosure line, and the action row with the watch reason. A late
 * edition notice above the page is taken out of the sum, since it appears only on a late build.
 */
test.describe('first screen budget @data-smoke', () => {
  test('every named block ends at or above 844px at 390x844', async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== PROJECT, 'phone only');
    const { page, close } = await newPage(browser);
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    const measured = await page.evaluate(() => {
      const visible = (el: Element | null): el is HTMLElement =>
        el instanceof HTMLElement && el.getClientRects().length > 0;
      const notices = [
        ...document.querySelectorAll(
          '[data-edition-age], [data-testid="stale-banner"], [data-testid="overdue-banner"]',
        ),
      ].filter(visible);
      const offset = notices.reduce((sum, el) => sum + el.getBoundingClientRect().height, 0);
      const result = document.querySelector('[data-result]:not([hidden])');
      const blocks: [string, Element | null][] = [
        ['header', document.querySelector('.site-header')],
        ['h1', document.querySelector('[data-block="h1"] h1')],
        ['who/when', document.querySelector('[data-block="sub"]')],
        ['finding', document.querySelector('[data-block="finding"]')],
        ['chips', document.querySelector('[data-block="chips"]')],
        ['result question and count', result?.querySelector('[data-block="count"]') ?? null],
        ['two brands', result?.querySelector('[data-block="brands"]') ?? null],
        ['struck sentence', result?.querySelector('[data-block="scene"]') ?? null],
        ['action buttons', result?.querySelector('[data-todo-link]') ?? null],
        ['watch and reason', result?.querySelector('[data-block="watch"]') ?? null],
      ];
      const h1 = document.querySelector('[data-block="h1"] h1');
      const h1Lines =
        h1 === null
          ? 0
          : Math.round(
              h1.getBoundingClientRect().height /
                Number.parseFloat(getComputedStyle(h1).lineHeight),
            );
      return {
        offset,
        h1Lines,
        bottoms: blocks.map(([name, el]) => ({
          name,
          present: visible(el),
          bottom: visible(el)
            ? Math.round((el.getBoundingClientRect().bottom - offset) * 10) / 10
            : null,
        })),
      };
    });
    testInfo.annotations.push({
      type: 'first-screen-390x844',
      description: JSON.stringify(measured),
    });
    console.log(`first-screen-390x844 ${JSON.stringify(measured)}`);
    expect(measured.h1Lines).toBeLessThanOrEqual(3);
    for (const name of [
      'header',
      'h1',
      'who/when',
      'finding',
      'chips',
      'result question and count',
    ]) {
      expect(measured.bottoms.find((block) => block.name === name)?.present, name).toBe(true);
    }
    for (const block of measured.bottoms) {
      if (block.bottom !== null) expect(block.bottom, block.name).toBeLessThanOrEqual(844);
    }
    await close();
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
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-watch-strip]')).toBeVisible();
    await page.waitForTimeout(300);
    expect(requests).toEqual([]);

    await page.reload();
    await expect(page.locator('[data-watch-strip] .watch__row')).toHaveCount(1);
    const slug = await button.getAttribute('data-slug');
    await expect(page.locator('[data-watch-strip] a')).toHaveAttribute('href', `/q/${slug ?? ''}/`);

    await page.goto('/about/#device');
    await page.getByRole('button', { name: '지우기' }).click();
    await expect(page.locator('[data-watch-clear-said]')).toContainText('지웠어요');
    await page.goto('/');
    await expect(page.locator('[data-watch-strip]')).toBeHidden();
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
    expect(errors).toEqual([]);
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
          'main .qindex__g .gr',
          'main .watch__row a',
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
