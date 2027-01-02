import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { buildSite } from './astro-build.ts';
import { bareFloorCounts, pageFloors, questionRowSlugs, routeOf } from './lower-bounds.ts';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import type { DerivedSite, SiteAudit } from '../../src/contracts/types.ts';

/*
 * The 협찬 성분표 pages on the fixture build: every route with JavaScript on and off at phone and
 * desktop widths, the toggle, the first phone screen, the copy rules and the answer-text bounds.
 * The audit comes from the fixture snapshot when it carries one, else from the typed contract
 * fixture, the same fallback the build uses.
 */

const SITE_JSON = 'fixtures/snapshot/site-derived.json';
const DIST = 'dist';
const site = JSON.parse(readFileSync(SITE_JSON, 'utf8')) as DerivedSite;
const audit: SiteAudit = site.audit ?? SITE_AUDIT_FIXTURE;

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
const NARROW = { width: 320, height: 720 };
const ATTRIBUTION = '출처: GenRank.com';
const EDITION = /\d{4}년 \d{1,2}월 \d{1,2}일 에디션/;
const BANNED_ANYWHERE = /가짜|광고글|표절|베낌/;
const BANNED_IN_TITLES = /감사|점검|진단|리포트|노출|가시성|언급률/;
const MATRIX_PROJECT = 'desktop-1280';
const PINNED_BAR_MAX_PX = 56;

const effectQuestion = audit.questions.find(
  (label) => label.toggleEffect.sentences + label.toggleEffect.answers > 0,
);
const zeroQuestion = audit.questions.find(
  (label) =>
    label.toggleEffect.sentences + label.toggleEffect.answers + label.toggleEffect.pages === 0,
);

const ROUTES = [
  '/',
  '/about/',
  '/status/',
  '/changes/',
  '/copied/',
  ...audit.questions.map((label) => `/q/${label.questionSlug}/`),
  ...audit.categories.map((category) => `/c/${category.categoryKey}/`),
  ...site.worklists.map((worklist) => `/b/${worklist.brand.id}/${worklist.category.key}/`),
];

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

async function openPage(
  browser: Browser,
  options: { viewport: { width: number; height: number }; javaScriptEnabled?: boolean },
): Promise<{ page: Page; close: () => Promise<void> }> {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  return { page, close: () => context.close() };
}

async function sidewaysOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

test.describe('every route, JavaScript on and off, phone and desktop', () => {
  for (const viewport of [PHONE, DESKTOP]) {
    for (const javaScriptEnabled of [true, false]) {
      for (const route of ROUTES) {
        test(`${route} at ${String(viewport.width)} with JS ${javaScriptEnabled ? 'on' : 'off'}`, async ({
          browser,
          baseURL,
        }, testInfo) => {
          test.skip(testInfo.project.name !== MATRIX_PROJECT, 'the matrix sets its own viewports');
          const { page, close } = await openPage(browser, { viewport, javaScriptEnabled });
          const origin = new URL(baseURL ?? 'http://127.0.0.1').origin;
          const foreign: string[] = [];
          const errors: string[] = [];
          page.on('request', (request) => {
            const url = request.url();
            if (!url.startsWith('data:') && new URL(url).origin !== origin) foreign.push(url);
          });
          page.on('pageerror', (error) => errors.push(error.message));
          const response = await page.goto(route, { waitUntil: 'networkidle' });
          expect(response?.status()).toBe(200);
          await expect(page.locator('h1')).toBeVisible();
          await expect(page.locator('.site-header')).not.toContainText(ATTRIBUTION);
          await expect(page.getByTestId('footer-source')).toContainText(ATTRIBUTION);
          await expect(page.getByTestId('footer-source')).toContainText(EDITION);
          const lines = page.locator('[data-source-line]');
          for (const text of await lines.allTextContents()) {
            expect(text).toContain(ATTRIBUTION);
            expect(text).toMatch(EDITION);
          }
          expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
          expect(foreign).toEqual([]);
          expect(errors).toEqual([]);
          await close();
        });
      }
    }
  }
});

test.describe('narrow screens', () => {
  test('no route scrolls sideways at 320', async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== MATRIX_PROJECT, 'sets its own viewport');
    const { page, close } = await openPage(browser, { viewport: NARROW });
    const overflowing: string[] = [];
    for (const route of [...ROUTES, '/no-such-page/']) {
      await page.goto(route);
      const overflow = await sidewaysOverflow(page);
      if (overflow > 0) overflowing.push(`${route} +${String(overflow)}px`);
    }
    expect(overflowing).toEqual([]);
    await close();
  });
});

/*
 * The widths where a 14-column grid squeezes the tables most: just above the 60em rem jump, the
 * common laptop widths, and a large phone. A collision is text that spills out of its cell, two
 * column heads whose text runs closer than COLUMN_GAP_PX, or a cell that pokes out of its table.
 * Screen-reader-only text sits in a one-pixel box on purpose, so text inside such a box is skipped.
 */
const COLLISION_WIDTHS = [480, 960, 1024, 1100, 1152, 1200];
const COLUMN_GAP_PX = 6;

async function tableCollisions(page: Page, minGap: number): Promise<string[]> {
  return page.evaluate((gap) => {
    const problems: string[] = [];
    // Tables inside folds count too, so every fold is opened before the sweep measures.
    for (const fold of document.querySelectorAll('details')) fold.open = true;
    const isShown = (element: HTMLElement): boolean =>
      element.offsetParent !== null && element.checkVisibility();
    const isClipped = (element: Element | null): boolean => {
      for (let node = element; node !== null; node = node.parentElement) {
        const box = node.getBoundingClientRect();
        if (box.width <= 1 || box.height <= 1) return true;
      }
      return false;
    };
    const textRects = (cell: Element): DOMRect[] => {
      const rects: DOMRect[] = [];
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        if (isClipped(node.parentElement)) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        rects.push(...[...range.getClientRects()].filter((rect) => rect.width > 0));
      }
      return rects;
    };
    const name = (cell: Element): string => (cell.textContent ?? '').trim().slice(0, 30);
    for (const table of document.querySelectorAll('main table')) {
      if (!(table instanceof HTMLElement) || !isShown(table)) continue;
      const scroller = table.closest('.table-scroll');
      const frame = (scroller ?? table).getBoundingClientRect();
      for (const cell of table.querySelectorAll('th, td')) {
        if (!(cell instanceof HTMLElement) || !isShown(cell)) continue;
        const box = cell.getBoundingClientRect();
        if (scroller === null && box.right > frame.right + 1) {
          problems.push(`cell outside its table: ${name(cell)}`);
        }
        for (const rect of textRects(cell)) {
          if (rect.right > box.right + 1 || rect.left < box.left - 1) {
            problems.push(`text outside its cell: ${name(cell)}`);
            break;
          }
        }
      }
      for (const row of table.querySelectorAll('thead tr')) {
        const heads = [...row.children].filter(
          (cell): cell is HTMLElement => cell instanceof HTMLElement && isShown(cell),
        );
        heads.slice(1).forEach((head, index) => {
          const before = heads[index];
          if (before === undefined) return;
          for (const a of textRects(before)) {
            for (const b of textRects(head)) {
              const sameLine = a.top < b.bottom && b.top < a.bottom;
              if (sameLine && b.left - a.right < gap) {
                problems.push(`column heads too close: ${name(before)} | ${name(head)}`);
              }
            }
          }
        });
      }
    }
    return [...new Set(problems)];
  }, minGap);
}

test.describe('tables at squeezed widths', () => {
  const routes = [
    '/',
    ...(effectQuestion === undefined ? [] : [`/q/${effectQuestion.questionSlug}/`]),
    ...audit.categories.slice(0, 1).map((category) => `/c/${category.categoryKey}/`),
  ];
  for (const width of COLLISION_WIDTHS) {
    test(`no table text collides at ${String(width)}`, async ({ browser }, testInfo) => {
      test.skip(testInfo.project.name !== MATRIX_PROJECT, 'sets its own viewport');
      const { page, close } = await openPage(browser, { viewport: { width, height: 900 } });
      for (const route of routes) {
        await page.goto(route);
        await page.evaluate(() => document.fonts.ready);
        expect(await tableCollisions(page, COLUMN_GAP_PX), `${route} at ${String(width)}`).toEqual(
          [],
        );
      }
      await close();
    });
  }
});

/*
 * The first phone screen, by named blocks rather than copy, so wording and block contents can
 * change while the reading order stays checked.
 */
async function blockTops(page: Page, blocks: readonly string[], scope = 'body'): Promise<number[]> {
  return Promise.all(
    blocks.map(
      async (name) =>
        (await page.locator(`${scope} [data-block="${name}"]`).first().boundingBox())?.y ??
        Number.POSITIVE_INFINITY,
    ),
  );
}

test.describe('first phone screen', () => {
  // The finding sits in the right column, so a phone reads it only after the result.
  test('the landing reads the h1, the who/when line, the chips, the result with its evidence and button row, the check and the agreement line, then the finding', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== MATRIX_PROJECT, 'sets its own viewport');
    const { page, close } = await openPage(browser, { viewport: PHONE });
    await page.clock.setFixedTime(new Date(`${audit.week}T12:00:00+09:00`));
    await page.goto('/');
    const shown = 'article[data-result]:visible';
    // The result renders these four always and the rest only with their data, so a missing one
    // of the four fails the order check rather than drop out of it.
    const alwaysShown = new Set(['result', 'count', 'source', 'actions']);
    const presentOf = async (names: readonly string[]): Promise<string[]> => {
      const present: string[] = [];
      for (const name of names) {
        if (
          alwaysShown.has(name) ||
          (await page.locator(`${shown} [data-block="${name}"]`).count()) > 0
        ) {
          present.push(name);
        }
      }
      return present;
    };
    // The edition-wide count sits under the disclosure, after the action bar.
    const present = await presentOf([
      'result',
      'count',
      'quote',
      'source',
      'actions',
      'fact',
      'check',
      'agree-line',
    ]);
    const actions = await page
      .locator('[data-result]:visible [data-block="actions"]')
      .boundingBox();
    // Only a fixture build shows the sample-data banner, so the budget leaves it out, as the
    // first-screen budget in landing.spec does.
    const banner = await page.getByTestId('sample-banner').boundingBox();
    const top = (actions?.y ?? Number.POSITIVE_INFINITY) - (banner?.height ?? 0);
    expect(top + 44).toBeLessThan(PHONE.height);
    // At scroll 0 the bar is pinned over the sheet; in reading order it sits in its own slot
    // under the sheet, so the order is read with the bar released into that slot.
    await page.addStyleTag({ content: '[data-block="actions"] { position: static !important; }' });
    const tops = [
      ...(await blockTops(page, ['h1', 'sub', 'chips'])),
      ...(await blockTops(page, present, shown)),
      ...(await blockTops(page, ['finding'])),
    ];
    expect(tops.every(Number.isFinite)).toBe(true);
    expect([...tops].sort((a, b) => a - b)).toEqual(tops);
    await close();
  });

  test('a question page reads its label, with the question as the label name, then the answers', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== MATRIX_PROJECT, 'sets its own viewport');
    test.skip(effectQuestion === undefined, 'no question with a toggle effect');
    const { page, close } = await openPage(browser, { viewport: PHONE });
    await page.goto(`/q/${effectQuestion?.questionSlug ?? ''}/`);
    // The question is the label's name, printed inside the label under its band.
    const tops = await blockTops(page, ['label', 'question', 'answers']);
    expect([...tops].sort((a, b) => a - b)).toEqual(tops);
    expect(tops[1]).toBeLessThan(PHONE.height);
    await close();
  });
});

test.describe('협찬 빼고 보기', () => {
  test('on a question with an effect the control states it and changes the DOM', async ({
    page,
  }) => {
    test.skip(effectQuestion === undefined, 'no question with a toggle effect');
    await page.goto(`/q/${effectQuestion?.questionSlug ?? ''}/`);
    const button = page.locator('#answers-section [data-filter-toggle]');
    await expect(page.locator('[data-filter-effect]:visible')).toContainText(
      '이 질문에서 가려지는 것',
    );
    await expect(button).toBeVisible();
    await expect(page.locator('[data-strike-reason]:visible')).toHaveCount(0);
    // Phones fold each answer's source list; open them so the rows can be seen to hide.
    await page
      .locator('details[data-sources-fold]')
      .evaluateAll((folds) => folds.forEach((fold) => fold.setAttribute('open', '')));
    await expect(page.locator('[data-disclosed-group]').first()).toBeVisible();

    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-filter-root]')).toHaveAttribute('data-filter', 'on');
    const struck =
      (effectQuestion?.toggleEffect.sentences ?? 0) + (effectQuestion?.toggleEffect.answers ?? 0);
    expect(await page.locator('[data-strike-reason]:visible').count()).toBeGreaterThanOrEqual(
      struck,
    );
    await expect(page.locator('[data-disclosed-group]:visible')).toHaveCount(0);
    await expect(page.locator('[data-folded-note]').first()).toBeVisible();
    await expect(page.locator('[data-strike-reason]:visible').first()).toContainText('자체 표시');
    // The reason explains the strike, so it must not be struck itself.
    await expect(page.locator('.s [data-strike-reason]')).toHaveCount(0);

    await button.click();
    await expect(page.locator('[data-strike-reason]:visible')).toHaveCount(0);
    await expect(page.locator('[data-disclosed-group]').first()).toBeVisible();
  });

  test('on a phone the pinned bar is one button row and the effect line scrolls away', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== MATRIX_PROJECT, 'sets its own viewport');
    test.skip(effectQuestion === undefined, 'no question with a toggle effect');
    const { page, close } = await openPage(browser, { viewport: PHONE });
    await page.goto(`/q/${effectQuestion?.questionSlug ?? ''}/`);
    await expect(page.locator('[data-filter-lead]')).toContainText('이 질문에서 가려지는 것');
    const bar = await page.locator('[data-filter-control]').boundingBox();
    expect(bar?.height ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(PINNED_BAR_MAX_PX);
    await close();
  });

  test('with JavaScript off every sentence and its marks are in the first HTML', async ({
    browser,
  }) => {
    test.skip(effectQuestion === undefined, 'no question with a toggle effect');
    const { page, close } = await openPage(browser, { viewport: PHONE, javaScriptEnabled: false });
    await page.goto(`/q/${effectQuestion?.questionSlug ?? ''}/`);
    const sentences = effectQuestion?.answers.flatMap((answer) => answer.sentences) ?? [];
    await expect(page.locator('[data-sentence]')).toHaveCount(sentences.length);
    await expect(page.locator('[data-pair-mark]')).toHaveCount(
      sentences.reduce((sum, sentence) => sum + sentence.pairIds.length, 0),
    );
    await expect(page.locator('[data-filter-toggle]:visible')).toHaveCount(0);
    await expect(page.locator('[data-filter-control]')).toBeHidden();
    await expect(page.locator('#filter-effect')).toBeHidden();
    await expect(page.locator('[data-filter-lead]')).toBeHidden();
    await expect(page.locator('[data-filter-noscript]')).toContainText('자바스크립트');
    await expect(page.locator('[data-disclosed-group]').first()).toBeAttached();
    await close();
  });

  test('with JavaScript on the no-script line stays out of view', async ({ page }) => {
    test.skip(effectQuestion === undefined, 'no question with a toggle effect');
    await page.goto(`/q/${effectQuestion?.questionSlug ?? ''}/`);
    await expect(page.locator('[data-filter-control]')).toBeVisible();
    await expect(page.getByText('자바스크립트가 켜져 있어야')).toHaveCount(0);
  });

  test('on a question where it hides nothing no control is rendered', async ({ page }) => {
    test.skip(zeroQuestion === undefined, 'no zero-effect question');
    await page.goto(`/q/${zeroQuestion?.questionSlug ?? ''}/`);
    await expect(page.locator('[data-filter-toggle]')).toHaveCount(0);
    await expect(page.locator('[data-filter-none]')).toContainText('이미지는 읽지 않았어요');
  });
});

test.describe('copy rules in the built HTML', () => {
  const pages = filesUnder(DIST)
    .filter((path) => path.endsWith('.html'))
    .map((path) => ({
      name: relative(DIST, path).split(sep).join('/'),
      html: readFileSync(path, 'utf8'),
    }));

  test('no banned word appears outside quote elements', async ({ page }) => {
    for (const route of [...ROUTES, '/no-such-page/']) {
      await page.goto(route);
      const text = await page.evaluate(() => {
        const body = document.body.cloneNode(true) as HTMLElement;
        body.querySelectorAll('blockquote, q, script, style').forEach((node) => node.remove());
        return body.textContent;
      });
      expect(text, route).not.toMatch(BANNED_ANYWHERE);
    }
  });

  test('titles, h1 and descriptions avoid the banned title words and name the product', () => {
    for (const { name, html } of pages) {
      const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? '';
      const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1]?.replace(/<[^>]+>/g, '') ?? '';
      const description = /<meta name="description" content="([^"]*)"/.exec(html)?.[1] ?? '';
      expect(title, name).toContain('협찬 성분표');
      for (const text of [title, h1, description]) expect(text, name).not.toMatch(BANNED_IN_TITLES);
    }
  });

  test('no source item holds the same disclosure quote twice', async ({ page }) => {
    for (const label of audit.questions) {
      await page.goto(`/q/${label.questionSlug}/`);
      const repeats = await page.evaluate(() =>
        [...document.querySelectorAll('li.source')].flatMap((item) => {
          const quotes = [...item.querySelectorAll('.disclosure-quote')].map((quote) =>
            (quote.textContent ?? '').replace(/\s+/g, ' ').trim(),
          );
          return quotes.filter((quote, index) => quotes.indexOf(quote) !== index);
        }),
      );
      expect(repeats, label.questionSlug).toEqual([]);
    }
  });

  test('every page that shows a label shows the image limit and "최소"', () => {
    for (const { name, html } of pages.filter((page) => page.html.includes('data-label'))) {
      expect(html, name).toContain('이미지는 읽지 않아서, 표시 수는 최소예요.');
    }
  });

  test('every lower-bound count of the fixture audit says "최소" where it is written', () => {
    const feed = { name: 'rss.xml', html: readFileSync(join(DIST, 'rss.xml'), 'utf8') };
    const bare = [...pages, feed].flatMap(({ name, html }) =>
      bareFloorCounts(html, pageFloors(audit, routeOf(name), questionRowSlugs(html))).map(
        (hit) => `${name}: ${hit}`,
      ),
    );
    expect(bare).toEqual([]);
  });

  test('the lower-bound check flags counts written without "최소"', () => {
    const category = audit.categories.find((item) => item.copiedPairs > 0);
    const row = audit.questions.find(
      (label) =>
        label.categoryKey === category?.categoryKey &&
        label.copiedPairs > 0 &&
        label.counts.answersCitingDisclosed.k > 0,
    );
    expect(category).toBeDefined();
    expect(row).toBeDefined();
    if (category === undefined || row === undefined) return;
    const route = `/c/${category.categoryKey}/`;
    const html = readFileSync(join(DIST, 'c', category.categoryKey, 'index.html'), 'utf8');
    const floors = pageFloors(audit, route, questionRowSlugs(html));
    expect(bareFloorCounts(html, floors)).toEqual([]);
    const bareHtml = html
      .replaceAll(`최소 ${String(category.copiedPairs)}쌍`, `${String(category.copiedPairs)}쌍`)
      .replaceAll('(최소)', '');
    const hits = bareFloorCounts(bareHtml, floors);
    expect(hits).toContainEqual(expect.stringContaining(`[${String(category.copiedPairs)}쌍]`));
    expect(hits).toContainEqual(expect.stringContaining(`${row.questionSlug}: 답변 cell`));
  });

  test('the lower-bound check reads paired-sentence counts, in the share lead and the answer fold', () => {
    const label = audit.questions.find((item) =>
      item.answers.some((answer) => answer.sentences.some((s) => s.pairIds.length > 0)),
    );
    expect(label).toBeDefined();
    if (label === undefined) return;
    const route = `/q/${label.questionSlug}/`;
    const html = readFileSync(join(DIST, 'q', label.questionSlug, 'index.html'), 'utf8');
    const floors = pageFloors(audit, route);
    expect(bareFloorCounts(html, floors)).toEqual([]);
    const paired = label.answers
      .flatMap((answer) => answer.sentences)
      .filter((sentence) => sentence.pairIds.length > 0).length;
    const lead = `답변 문장 최소 ${String(paired)}개가`;
    expect(html).toContain(lead);
    // The fixture answers are too short to fold, so a fold summary like the one the page writes for
    // a long answer goes into the answer's quote, where the check must still read it.
    const fold = `<summary>답변 나머지 펼치기 · 거의 같은 문장 ${String(paired)}개가 들어 있어요</summary>`;
    expect(html).toContain('<blockquote class="doc"');
    const bareHtml = html
      .replaceAll(lead, `답변 문장 적어도 ${String(paired)}개가`)
      .replace(/(<blockquote class="doc"[^>]*>)/, `$1${fold}`);
    const hits = bareFloorCounts(bareHtml, floors);
    expect(hits).toContainEqual(expect.stringContaining(`적어도 [${String(paired)}개]가`));
    expect(hits).toContainEqual(
      expect.stringContaining(`거의 같은 문장 [${String(paired)}개]가 들어`),
    );
  });

  test('no old brand-audit route or copy is built', () => {
    expect(existsSync(join(DIST, 'brands'))).toBe(false);
    const names = pages.map((page) => page.name);
    expect(names.filter((name) => /\/actions\/|^b\/[^/]+\/[^/]+\/q\//.test(name))).toEqual([]);
    for (const { name, html } of pages) {
      expect(html, name).not.toMatch(/빠진 질문|체크리스트|격차|빈칸노트/);
    }
  });

  test('old routes redirect to the new pages', () => {
    const redirects = readFileSync(join(DIST, '_redirects'), 'utf8');
    expect(redirects).toContain('/brands/ /#questions 301');
    expect(redirects).toContain('/b/:entity/:category/actions/ /b/:entity/:category/ 301');
    expect(redirects).toContain('/b/:entity/:category/q/:slug/ /q/:slug/ 301');
  });
});

test.describe('answer text bounds', () => {
  test('no non-HTML file under dist holds an answer sentence', () => {
    const sentences = audit.questions.flatMap((label) =>
      label.answers.flatMap((answer) => answer.sentences.map((sentence) => sentence.text)),
    );
    expect(sentences.length).toBeGreaterThan(0);
    const holders = filesUnder(DIST)
      .filter((path) => !path.endsWith('.html'))
      .flatMap((path) => {
        const content = readFileSync(path).toString('utf8');
        return sentences.filter((sentence) => content.includes(sentence)).map(() => path);
      });
    expect([...new Set(holders)]).toEqual([]);
  });

  test('the search index lists questions and categories only', () => {
    const index = JSON.parse(readFileSync(join(DIST, 'search-index.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    expect(Object.keys(index).sort()).toEqual(['categories', 'questions']);
  });

  test('the not-found search finds a question by a word in it', async ({ page }) => {
    const first = audit.questions[0];
    test.skip(first === undefined, 'no question in the audit');
    await page.goto('/no-such-page/');
    const word = first?.questionText.split(' ')[0] ?? '';
    await page.locator('[data-search-input]').fill(word);
    await expect(page.locator('[data-search-hits] a.qlink').first()).toBeVisible();
  });
});

test.describe('re-ask links', () => {
  test('carry the question text as it is and say the answer may differ', async ({ page }) => {
    const label = effectQuestion ?? audit.questions[0];
    test.skip(label === undefined, 'no question in the audit');
    await page.goto(`/q/${label?.questionSlug ?? ''}/`);
    const links = page.locator('[data-reask]');
    expect(await links.count()).toBeGreaterThan(0);
    for (const href of await links.evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('href') ?? ''),
    )) {
      expect(href).toMatch(/^https:\/\//);
    }
    await expect(page.locator('#todo [data-step="closing"]')).toContainText('다를 수 있어요');
  });
});

test.describe('a build without an audit', () => {
  test('renders the "no audit yet" state and no question pages', async ({
    browserName,
  }, testInfo) => {
    test.skip(browserName !== 'chromium', 'one engine is enough');
    test.skip(testInfo.project.name !== MATRIX_PROJECT, 'one build is enough');
    test.setTimeout(180_000);
    const dir = mkdtempSync(join(tmpdir(), 'bn-no-audit-'));
    try {
      const variant: DerivedSite = { ...site };
      delete variant.audit;
      const siteJson = join(dir, 'site.json');
      writeFileSync(siteJson, JSON.stringify(variant));
      const outDir = join(dir, 'dist');
      buildSite(siteJson, outDir);
      expect(readFileSync(join(outDir, 'index.html'), 'utf8')).toContain('data-audit-missing');
      expect(existsSync(join(outDir, 'q'))).toBe(false);
      const worklist = site.worklists[0];
      if (worklist !== undefined) {
        const brand = readFileSync(
          join(outDir, 'b', worklist.brand.id, worklist.category.key, 'index.html'),
          'utf8',
        );
        expect(brand).toContain('추천한 질문');
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
