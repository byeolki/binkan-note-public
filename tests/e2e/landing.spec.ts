import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import type { DerivedSite, SiteAudit } from '../../src/contracts/types.ts';
import { LEAD_BRANDS_CAUTION } from '../../src/components/landing-brands.ts';
import { landingChips } from '../../src/components/landing-result.ts';
import { buildSite } from './astro-build.ts';
import { buildPrintsEditionBanner } from './edition-notice.ts';
import { serveFrom } from './serve-dir.ts';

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

  test('the return reason is under the watch button before any press, and names only the date without scripts', async ({
    browser,
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('[data-result]:visible [data-watch-why]')).toHaveText(
      /^지켜보면 \d{1,2}월 \d{1,2}일 에디션에서 바뀔 때 알려 줘요$/,
      { useInnerText: true },
    );
    const off = await newPage(browser, { javaScriptEnabled: false });
    await off.page.goto('/');
    const why = off.page.locator('[data-result]:visible [data-watch-why]');
    await expect(why).toBeVisible();
    expect(await why.innerText()).toMatch(/^다음 에디션 \d{1,2}월 \d{1,2}일$/);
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
    await expect(page.locator('[data-result]:visible [data-lead-caution]')).toHaveText(
      LEAD_BRANDS_CAUTION,
    );
    await links.first().click();
    await expect(page).toHaveURL((url) => `${url.pathname}${url.hash}` === href);
    const picked = page.locator('[data-brand-chip][aria-pressed="true"]');
    await expect(picked).toHaveCount((href.split('=')[1] ?? '').split(',').length);
  });
});

/*
 * The 390x844 first screen holds, without scrolling, for every chip: the header, the h1 in at most
 * three lines, the who/when line, the finding, the chips, the result question with its count row,
 * the two-brand row with its caution, the struck sentence with its page's disclosure line, the
 * primary action and the watch button, and the watch reason under them. A late edition notice
 * and the fixture build's sample-data bar above the page are taken out of the sum, since neither
 * appears on an on-time real build. The question,
 * the struck sentence and its caption are clamped on phones and long brand names are cut inside
 * their links, so the budget holds for any data; the long-text variant proves it with the longest
 * texts.
 */
interface ScreenBlock {
  name: string;
  isRequired: boolean;
  bottom: number | null;
}

/** Block bottoms of the shown result's first screen, in the page's own coordinates. */
function firstScreenBlocks(): { h1Lines: number; blocks: ScreenBlock[] } {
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
  const parts: [string, Element | null, boolean][] = [
    ['header', document.querySelector('.site-header'), true],
    ['h1', document.querySelector('[data-block="h1"] h1'), true],
    ['who/when', document.querySelector('[data-block="sub"]'), true],
    ['finding', document.querySelector('[data-block="finding"]'), true],
    ['chips', document.querySelector('[data-block="chips"]'), true],
    ['result question and count', inResult('[data-block="count"]'), true],
    ['two brands', inResult('[data-block="brands"]'), inResult('[data-lead-brands]') !== null],
    ['struck sentence', inResult('[data-block="scene"]'), inResult('[data-scene]') !== null],
    ['action buttons', inResult('[data-todo-link]'), true],
    ['watch button', inResult('[data-watch-button]'), true],
    ['watch reason', inResult('[data-watch-why]'), true],
  ];
  const h1 = document.querySelector('[data-block="h1"] h1');
  return {
    h1Lines:
      h1 === null
        ? 0
        : Math.round(
            h1.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(h1).lineHeight),
          ),
    blocks: parts.map(([name, el, isRequired]) => ({
      name,
      isRequired,
      bottom: isShown(el)
        ? Math.round((el.getBoundingClientRect().bottom - offset) * 10) / 10
        : null,
    })),
  };
}

type ChipScreen = { chip: string } & ReturnType<typeof firstScreenBlocks>;

/** Opens `url` at 390x844 and measures the first screen once per chip. */
async function measureEveryChip(page: Page, url: string): Promise<ChipScreen[]> {
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  const screens: ChipScreen[] = [];
  for (const chip of await page.locator('[data-chip]').all()) {
    await chip.click();
    const key = (await chip.getAttribute('data-chip')) ?? '';
    screens.push({ chip: key, ...(await page.evaluate(firstScreenBlocks)) });
  }
  return screens;
}

function expectWithinBudget(screens: readonly ChipScreen[]): void {
  expect(screens.length).toBeGreaterThan(0);
  for (const screen of screens) {
    expect(screen.h1Lines, `${screen.chip} h1 lines`).toBeLessThanOrEqual(3);
    for (const block of screen.blocks) {
      const name = `${screen.chip} ${block.name}`;
      if (block.isRequired) expect(block.bottom, `${name} is shown`).not.toBeNull();
      if (block.bottom !== null) expect(block.bottom, name).toBeLessThanOrEqual(PHONE.height);
    }
  }
}

const LONG_QUESTION =
  '자취방에 둘 저렴하고 허리에 좋은 슈퍼싱글 매트리스 브랜드를 가격대별로 추천해 줘';
const LONG_SENTENCE =
  '하이브리드 스프링 매트리스는 포켓 스프링 위에 메모리폼과 라텍스를 겹겹이 쌓아 체압을 고르게 나누고, 허리와 어깨가 닿는 부분의 밀도를 다르게 만들어 옆으로 누워 자는 사람도 편안하며, 통기성이 좋아 여름에도 덥지 않고 가격 대비 내구성이 뛰어나 자취생에게 가장 많이 추천되는 제품입니다.';
const LONG_DOMAIN = 'very-long-review-subdomain.example-blog-platform.co.kr';
const LONG_BRAND = '그리팅 (Greating - 현대이지웰/현대백화점) 프리미엄 하이브리드 스프링 매트리스';
const LONG_BRAND_UNBROKEN = '슬립랩하이브리드스프링매트리스공방본점직영온라인스토어';
// The longest name among the purchase categories the finding can name.
const LONG_CATEGORY = '여행사 및 예약 플랫폼';

/** The fixture with every chip's first-screen text at its longest. */
function withLongFirstScreen(source: DerivedSite): DerivedSite {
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
            nameKo: index % 2 === 0 ? LONG_BRAND : LONG_BRAND_UNBROKEN,
          })),
        },
  );
  const byCategory = sourceAudit.headline.byCategory.map((entry) =>
    entry.purchase ? { ...entry, nameKo: LONG_CATEGORY } : entry,
  );
  const { leadPair } = sourceAudit.headline;
  const lead =
    leadPair !== null && chipSlugs.has(leadPair.questionSlug)
      ? { ...leadPair, questionText: LONG_QUESTION }
      : leadPair;
  return {
    ...source,
    audit: {
      ...sourceAudit,
      questions,
      headline: { ...sourceAudit.headline, byCategory, leadPair: lead },
    },
  };
}

test.describe('first screen budget', () => {
  // eslint-disable-next-line no-empty-pattern -- Playwright reads fixtures from a destructured first argument; this hook needs none
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJECT, 'phone only');
  });

  test('every named block of every chip ends at or above 844px at 390x844', async ({ browser }) => {
    const { page, close } = await newPage(browser);
    expectWithinBudget(await measureEveryChip(page, '/'));
    await close();
  });

  test('the budget holds with the longest texts in every variable part', async ({ browser }) => {
    test.setTimeout(LONG_VARIANT_TIMEOUT_MS);
    const dir = mkdtempSync(join(tmpdir(), 'bn-long-first-screen-'));
    try {
      const siteJson = join(dir, 'site.json');
      writeFileSync(siteJson, JSON.stringify(withLongFirstScreen(site)));
      const outDir = join(dir, 'dist');
      buildSite(siteJson, outDir);
      const { page, close } = await newPage(browser);
      await serveFrom(page, outDir);
      const screens = await measureEveryChip(page, 'http://long-first-screen.test/');
      await expect(page.locator('[data-finding-sentence]')).toContainText(LONG_CATEGORY);
      await expect(page.locator('[data-result]:visible .result__q-text')).toHaveText(LONG_QUESTION);
      expectWithinBudget(screens);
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
 * The same measurement on the deployed data, logged and never asserted: the weekly refresh runs
 * the smoke tests before it deploys, and one edition's longer text must not hold the site back on
 * the previous edition. The hard check runs on the fixture and the long-text variant above.
 */
test.describe('first screen measurement @data-smoke', () => {
  test('logs every block bottom of every chip at 390x844', async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== PROJECT, 'phone only');
    const { page, close } = await newPage(browser);
    const screens = await measureEveryChip(page, '/');
    const worst = Math.max(
      ...screens.flatMap((screen) => screen.blocks.map((block) => block.bottom ?? 0)),
    );
    const report = JSON.stringify({ worst, budget: PHONE.height, screens });
    testInfo.annotations.push({ type: 'first-screen-390x844', description: report });
    console.log(`first-screen-390x844 ${report}`);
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
    // Page coordinates, since the click itself may scroll the button into view.
    const pageTop = (): Promise<number> =>
      button.evaluate((node) => node.getBoundingClientRect().top + window.scrollY);
    const before = await pageTop();
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    // The press confirms in the line under the button and leaves the button where it was.
    const why = page.locator('[data-result]:visible [data-watch-why]');
    await expect(why).toHaveText(
      /^지켜보는 중 · \d{1,2}월 \d{1,2}일 에디션에서 바뀌면 첫 화면 맨 위에/,
    );
    await expect(page.locator('[data-watch-strip]')).toBeHidden();
    expect(await pageTop()).toBe(before);
    await page.waitForTimeout(300);
    expect(requests).toEqual([]);

    await page.reload();
    await expect(page.locator('[data-watch-strip] .watch__row')).toHaveCount(1);
    await expect(why).toHaveText(/^지켜보는 중 · /);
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
          'main .result__brands a',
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
