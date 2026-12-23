import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, relative, sep } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { SiteAuditSchema } from '../../src/contracts/audit-schemas.ts';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import type { DerivedSite, QuestionLabel, SiteAudit } from '../../src/contracts/types.ts';
import { buildSite } from './astro-build.ts';

/*
 * The question page's "결제 전에 할 일", the brand picker, watch and copy without requests, the
 * weekly feed and /changes/, and the text rules that hold across every built page.
 */

const site = JSON.parse(readFileSync('fixtures/snapshot/site-derived.json', 'utf8')) as DerivedSite;
const audit: SiteAudit = site.audit ?? SITE_AUDIT_FIXTURE;
const DIST = 'dist';
const PHONE = { width: 390, height: 844 };
const MATRIX_PROJECT = 'desktop-1280';
const FLAG_PHRASE = /모두 협찬·제휴 표시가 있거나 [이그] 브랜드 쪽 페이지였어요/u;
// The copy button is on every page by construction, so it does not count as acting in place.
const IN_PLACE = '[data-filter-toggle], [data-clean-toggle]';
const pickQuestion = audit.questions.find((label) => label.brandSupport.length >= 3);
const compareQuestion = audit.questions.find(
  (label) =>
    label.brandSupport.length >= 2 &&
    label.brandSupport.some((brand) => brand.counts.noTextLabel > 0),
);
const flaggedQuestion = audit.questions.find((label) =>
  label.brandSupport.some((brand) => brand.allNamingPagesDisclosedOrOwn),
);

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

const builtPages = filesUnder(DIST)
  .filter((path) => path.endsWith('.html'))
  .map((path) => ({
    name: relative(DIST, path).split(sep).join('/'),
    html: readFileSync(path, 'utf8'),
  }));

/**
 * Our own text in <main> as the browser joins it: tags dropped, runs of white space as one space.
 * Quoted answers, quotes and third-party page titles (nofollow links) are left out, since their
 * spacing is the source's.
 */
function ownText(html: string): string {
  const main = /<main\b[\s\S]*?<\/main>/.exec(html)?.[0] ?? html;
  return main
    .replace(/<(script|style|blockquote|q)\b[\s\S]*?<\/\1>/g, '')
    .replace(/<a\b[^>]*rel="nofollow[^"]*"[^>]*>[\s\S]*?<\/a>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ');
}

async function openPage(
  browser: Browser,
  options: { viewport: { width: number; height: number }; javaScriptEnabled?: boolean },
): Promise<{ page: Page; close: () => Promise<void> }> {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  return { page, close: () => context.close() };
}

test.describe('결제 전에 할 일', () => {
  test('every question page lists steps, and one acts in place wherever the result has one', async ({
    page,
  }) => {
    for (const label of audit.questions) {
      await page.goto(`/q/${label.questionSlug}/`);
      const steps = page.locator('#todo li.step');
      expect(await steps.count(), label.questionSlug).toBeGreaterThan(0);
      const inPlace = await page.locator(`#todo :is(${IN_PLACE})`).count();
      // A result with no toggle effect and no read page left without a disclosure has nothing to
      // act on in place; its list still ends with the copy button and the re-ask links.
      const hasInPlaceItem = label.beforePaying.some(
        (item) =>
          item.kind === 'toggle' || (item.kind === 'no_disclosure_sources' && item.urls.length > 0),
      );
      if (hasInPlaceItem) expect(inPlace, label.questionSlug).toBeGreaterThan(0);
      else {
        expect(inPlace, label.questionSlug).toBe(0);
        await expect(page.locator('#todo [data-copy-question]')).toHaveCount(1);
      }
      await expect(page.locator('[data-todo-link]')).toHaveAttribute('href', '#todo');
      await expect(page.locator('[data-todo-link]')).toContainText(
        `${String(await steps.count())}가지`,
      );
    }
  });

  test('the source filter keeps only rows without a disclosure and says images are not read', async ({
    page,
  }) => {
    const label = audit.questions[0];
    test.skip(label === undefined, 'no question');
    await page.goto(`/q/${label?.questionSlug ?? ''}/`);
    const toggle = page.locator('[data-clean-toggle]');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-clean-said]')).toContainText('이미지');
    await toggle.click();
    await expect(page.locator('[data-source-url][data-clean-hidden]')).toHaveCount(0);
  });

  test('re-ask links carry the question text only', async ({ page }) => {
    const label = audit.questions[0];
    test.skip(label === undefined, 'no question');
    await page.goto(`/q/${label?.questionSlug ?? ''}/`);
    for (const href of await page
      .locator('[data-reask]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href') ?? ''))) {
      const params = [...new URL(href).searchParams.values()].join(' ');
      if (params !== '') expect(params).toBe(label?.questionText);
    }
  });
});

/**
 * The question with a pair on a disclosed page, turned into one where the switch only folds the
 * disclosed pages: no pair, no struck sentence, no struck answer. The real data has many such
 * questions; the committed fixture has none.
 */
function foldOnly(label: QuestionLabel): QuestionLabel {
  const effect = { sentences: 0, answers: 0, pages: label.toggleEffect.pages };
  return {
    ...label,
    copiedPairs: 0,
    pairs: [],
    toggleEffect: effect,
    counts: { ...label.counts, pairs: { k: 0, n: 0 } },
    answers: label.answers.map((answer) => ({
      ...answer,
      strike: null,
      sentences: answer.sentences.map((sentence) => ({ ...sentence, pairIds: [], strike: null })),
    })),
    beforePaying: label.beforePaying
      .filter((item) => item.kind !== 'disclosed_pair')
      .map((item) => (item.kind === 'toggle' ? { ...item, effect } : item)),
  };
}

/** The audit with one question turned by `foldOnly`, its edition totals kept consistent. */
function withFoldOnly(source: SiteAudit, slug: string): SiteAudit {
  const turned = source.questions.find((label) => label.questionSlug === slug);
  const removed = turned?.pairs.filter((pair) => pair.pageDisclosed).length ?? 0;
  return SiteAuditSchema.parse({
    ...source,
    headline: {
      ...source.headline,
      pairsOnDisclosedPages: {
        ...source.headline.pairsOnDisclosedPages,
        k: source.headline.pairsOnDisclosedPages.k - removed,
      },
    },
    questions: source.questions.map((label) =>
      label.questionSlug === slug ? foldOnly(label) : label,
    ),
  });
}

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.xml': 'application/xml',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

/** Answers every request of `page` from `outDir`, as the preview server would. */
async function serveFrom(page: Page, outDir: string): Promise<void> {
  await page.route('**/*', async (route) => {
    const { pathname } = new URL(route.request().url());
    const decoded = decodeURIComponent(pathname);
    const path = join(outDir, decoded.endsWith('/') ? `${decoded}index.html` : decoded);
    const file = existsSync(path) && statSync(path).isFile() ? path : join(path, 'index.html');
    if (!existsSync(file)) {
      await route.fulfill({ status: 404, body: '' });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
      body: readFileSync(file),
    });
  });
}

test.describe("'협찬 빼고 보기' on a question where it only folds pages", () => {
  test('the step and both statuses speak of folded pages and never of a strike', async ({
    browser,
    browserName,
  }, testInfo) => {
    test.skip(browserName !== 'chromium', 'one engine is enough');
    test.skip(testInfo.project.name !== MATRIX_PROJECT, 'one build is enough');
    test.setTimeout(180_000);
    const source = audit.questions.find(
      (label) =>
        label.toggleEffect.pages > 0 &&
        label.toggleEffect.answers === 0 &&
        label.beforePaying.some((item) => item.kind === 'toggle'),
    );
    test.skip(source === undefined || site.audit === undefined, 'no question to turn');
    if (source === undefined || site.audit === undefined) return;
    const dir = mkdtempSync(join(tmpdir(), 'bn-fold-only-'));
    try {
      const variant: DerivedSite = {
        ...site,
        audit: withFoldOnly(site.audit, source.questionSlug),
      };
      const siteJson = join(dir, 'site.json');
      writeFileSync(siteJson, JSON.stringify(variant));
      const outDir = join(dir, 'dist');
      buildSite(siteJson, outDir);

      const { page, close } = await openPage(browser, { viewport: PHONE });
      await serveFrom(page, outDir);
      await page.goto(`/q/${source.questionSlug}/`);
      const step = page.locator('#todo [data-step="toggle"]');
      const status = step.locator('[data-filter-step-state]');
      const pages = String(source.toggleEffect.pages);
      await expect(step.locator('[data-toggle-what]')).toContainText(
        `이 질문의 인용 페이지 가운데 협찬·제휴 표시를 찾은 ${pages}곳을`,
      );
      await expect(step.locator('[data-toggle-what]')).toContainText('줄을 긋는 문장이 없어요');
      await expect(status).toHaveText(
        `꺼짐 · 켜면 아래 인용 페이지 목록에서 표시를 찾은 ${pages}곳이 접혀요`,
      );
      const affectedLists = page.locator('details[data-fold-disclosed]');
      expect(await affectedLists.count()).toBeGreaterThan(0);
      await expect(page.locator('details[data-fold-disclosed][open]')).toHaveCount(0);
      await expect(page.locator('[data-folded-note]:visible')).toHaveCount(0);
      await step.locator('[data-filter-toggle]').click();
      // On a phone the lists are folded, so the switch opens the ones it changed.
      await expect(page.locator('details[data-fold-disclosed]:not([open])')).toHaveCount(0);
      await expect(page.locator('[data-folded-note]:visible')).toHaveCount(
        await affectedLists.count(),
      );
      await expect(status).toHaveText(
        `켜짐 · 아래 인용 페이지 목록에서 표시를 찾은 ${pages}곳을 접었어요`,
      );
      await expect(step).not.toContainText('줄을 그');
      await expect(page.locator('[data-disclosed-group]:visible')).toHaveCount(0);
      await step.locator('[data-filter-toggle]').click();
      await expect(status).toContainText('꺼짐');
      await close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test.describe('brand picker', () => {
  test('two chips filter the rows and the choice survives a reload', async ({ page }) => {
    test.skip(pickQuestion === undefined, 'no question with three brands');
    const route = `/q/${pickQuestion?.questionSlug ?? ''}/`;
    const keysOf = (selector: string, key: string) => () =>
      page
        .locator(selector)
        .evaluateAll((items, name) => items.map((item) => item.getAttribute(name)), key);
    const rowOrder = keysOf('[data-brand-row]', 'data-brand-row');
    const defaultOrder = keysOf('[data-brand-row][data-default-row]', 'data-brand-row');
    const stepOrder = keysOf('[data-brand-step]', 'data-brand-step');
    await page.goto(route);
    await expect(page.locator('[data-brand-row]')).toHaveCount(
      pickQuestion?.brandSupport.length ?? 0,
    );
    const firstRows = await rowOrder();
    const firstDefaults = await defaultOrder();
    const firstSteps = await stepOrder();
    const chips = page.locator('[data-brand-chip]');
    await chips.nth(0).click();
    await chips.nth(1).click();
    await expect(chips.nth(2)).toBeDisabled();
    await expect(page.locator('[data-brand-row]:visible')).toHaveCount(2);
    expect(new URL(page.url()).hash).toMatch(/^#b=/);

    await page.goto(route);
    await expect(page.locator('[data-brand-chip][aria-pressed="true"]')).toHaveCount(2);
    await expect(page.locator('[data-brand-row]:visible')).toHaveCount(2);

    await page.locator('[data-brand-chip][aria-pressed="true"]').first().click();
    await page.locator('[data-brand-chip][aria-pressed="true"]').first().click();
    // With no choice the two default rows stand in, and the rest wait behind their fold.
    await expect(page.locator('[data-brand-row][data-default-row]:visible')).toHaveCount(2);
    await expect(page.locator('[data-brand-row]:not([data-default-row]):visible')).toHaveCount(0);
    await expect(page.locator('[data-brands-note]')).toBeVisible();
    // The last unpick left the second default brand on top; no choice must mean first-HTML order.
    await expect.poll(defaultOrder).toEqual(firstDefaults);
    await expect.poll(rowOrder).toEqual(firstRows);
    await expect.poll(stepOrder).toEqual(firstSteps);

    await chips.nth(1).click();
    await expect(page.locator('[data-brand-row]:visible')).toHaveCount(1);
    await chips.nth(1).click();
    await expect.poll(defaultOrder).toEqual(firstDefaults);
    await expect.poll(rowOrder).toEqual(firstRows);
    await expect.poll(stepOrder).toEqual(firstSteps);
  });

  test('picked brands come in pick order with their pages, and a brand filter keeps those pages', async ({
    page,
  }) => {
    test.skip(
      compareQuestion === undefined,
      'no question with two brands and a page without a label',
    );
    const brands = compareQuestion?.brandSupport ?? [];
    const withPages = brands.find((brand) => brand.counts.noTextLabel > 0);
    const other = brands.find((brand) => brand !== withPages);
    if (withPages === undefined || other === undefined) return;
    const kept = new Set(
      withPages.pages.filter((item) => item.pageClass === 'no_text_label').map((item) => item.url),
    );
    await page.goto(`/q/${compareQuestion?.questionSlug ?? ''}/`);
    const pick = async (name: string): Promise<void> => {
      const chip = page.locator('[data-brand-chip]', { hasText: name }).first();
      if (!(await chip.isVisible())) await page.locator('.pick__more > summary').click();
      await chip.click();
    };
    await pick(withPages.nameKo);
    await pick(other.nameKo);
    const rows = page.locator('[data-brand-row]:visible');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toHaveAttribute('aria-label', withPages.nameKo);
    await expect(rows.nth(1)).toHaveAttribute('aria-label', other.nameKo);
    await expect(rows.nth(0)).toContainText(
      `글자로 된 표시를 못 찾은 곳 ${String(withPages.counts.noTextLabel)}`,
    );
    await expect(rows.nth(0)).toContainText('표시를 못 찾았다고 협찬이 없었다는 뜻은 아니에요.');
    await expect(rows.nth(0)).not.toContainText(/못 찾은 곳 최소|0곳 중 0곳/u);
    const pageLinks = rows.nth(0).locator('[data-brand-pages] a[href]:visible');
    expect(await pageLinks.count()).toBe(Math.min(3, kept.size));
    for (const href of await pageLinks.evaluateAll((links) =>
      links.map((link) => link.getAttribute('href') ?? ''),
    )) {
      expect(kept.has(href), href).toBe(true);
    }

    const step = page.locator('#todo [data-step="brand_pages"]');
    await expect(page.locator('#todo .step').first()).toHaveAttribute('data-step', 'brand_pages');
    const entries = step.locator('[data-brand-step]:visible');
    await expect(entries).toHaveCount(2);
    await expect(entries.nth(0)).toContainText(withPages.nameKo);
    await expect(entries.nth(1)).toContainText(other.nameKo);
    await expect(step).not.toContainText(/더 (많은|깨끗|낫)|앞서/u);

    await page.reload();
    await expect(page.locator('[data-brand-row]:visible').nth(0)).toHaveAttribute(
      'aria-label',
      withPages.nameKo,
    );

    const filter = step.locator('[data-brand-filter]:visible');
    await expect(filter).toHaveCount(1);
    await filter.click();
    await expect(filter).toHaveAttribute('aria-pressed', 'true');
    await expect(step.locator('[data-brand-filter-said]')).toContainText('이미지');
    const visibleUrls = await page
      .locator('[data-source-url]:not([data-clean-hidden])')
      .evaluateAll((items) => items.map((item) => item.getAttribute('data-source-url') ?? ''));
    expect(visibleUrls.length).toBeGreaterThan(0);
    for (const url of visibleUrls) expect(kept.has(url), url).toBe(true);
    await expect(page.locator('[data-source-url]:not([data-clean-hidden])').first()).toBeVisible();

    const clean = page.locator('[data-clean-toggle]');
    if ((await clean.count()) > 0) {
      await clean.click();
      await expect(filter).toHaveAttribute('aria-pressed', 'false');
      await clean.click();
      await filter.click();
    }
    await expect(filter).toHaveAttribute('aria-pressed', 'true');
    // The entry leaves the screen with its brand, so the button is found by key, not visibility.
    const filterKey = (await filter.getAttribute('data-brand-filter')) ?? '';
    await pick(withPages.nameKo);
    await expect(step.locator(`[data-brand-filter="${filterKey}"]`)).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect(page.locator('[data-source-url][data-clean-hidden]')).toHaveCount(0);
    await expect(step.locator('[data-brand-step]:visible')).toHaveCount(1);
  });

  test('with JavaScript off the two default brands, their pages and step 1 are in the first HTML', async ({
    browser,
  }) => {
    test.skip(compareQuestion === undefined, 'no question with two brands');
    const { page, close } = await openPage(browser, { viewport: PHONE, javaScriptEnabled: false });
    await page.goto(`/q/${compareQuestion?.questionSlug ?? ''}/`);
    await expect(page.locator('[data-brand-row]:visible')).toHaveCount(2);
    await expect(page.locator('[data-brand-pages] a[href]:visible').first()).toBeVisible();
    await expect(
      page.locator('#todo [data-step="brand_pages"] [data-brand-step]:visible'),
    ).toHaveCount(2);
    await close();
  });

  test('with JavaScript off every brand row is in the first HTML', async ({ browser }) => {
    test.skip(pickQuestion === undefined, 'no question with three brands');
    const { page, close } = await openPage(browser, { viewport: PHONE, javaScriptEnabled: false });
    await page.goto(`/q/${pickQuestion?.questionSlug ?? ''}/`);
    await expect(page.locator('[data-brand-row]')).toHaveCount(
      pickQuestion?.brandSupport.length ?? 0,
    );
    await expect(page.locator('[data-brand-picker]')).toBeHidden();
    await expect(page.locator('[data-brand-row]:visible')).toHaveCount(2);
    await expect(page.locator('[data-brands-note] [data-noscript-only]')).toBeVisible();
    await close();
  });
});

test.describe('watch and copy', () => {
  test('make no request', async ({ page, context }) => {
    const label = audit.questions[0];
    test.skip(label === undefined, 'no question');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto(`/q/${label?.questionSlug ?? ''}/`, { waitUntil: 'networkidle' });
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    const watch = page.locator('[data-watch-button]');
    await watch.click();
    await expect(watch).toHaveAttribute('aria-pressed', 'true');
    await page.locator('[data-copy-link]').click();
    await page.locator('[data-copy-question]').click();
    await expect(page.locator('[data-action-said]')).not.toBeEmpty();
    expect(requests).toEqual([]);
    const stored = await page.evaluate(() => Object.keys(window.localStorage));
    expect(stored).toContain(`hyeopchan:watch:${label?.questionSlug ?? ''}@${audit.week}`);
  });

  test('the script-only controls keep their place before scripts run', async ({ browser }) => {
    const label = audit.questions[0];
    test.skip(label === undefined, 'no question');
    const { page, close } = await openPage(browser, { viewport: PHONE });
    await page.goto(`/q/${label?.questionSlug ?? ''}/`);
    await expect(page.locator('[data-script-only][hidden]')).toHaveCount(0);
    await close();
  });
});

test.describe('feed and /changes/', () => {
  test('/rss.xml parses as RSS 2.0 with an item per edition and per changed question', async ({
    page,
    request,
  }) => {
    const response = await request.get('/rss.xml');
    expect(response.status()).toBe(200);
    const xml = await response.text();
    await page.goto('/');
    const report = await page.evaluate((text) => {
      const doc = new DOMParser().parseFromString(text, 'application/xml');
      const channel = doc.querySelector('rss > channel');
      const items = [...doc.querySelectorAll('rss > channel > item')];
      return {
        hasError: doc.querySelector('parsererror') !== null,
        version: doc.documentElement.getAttribute('version'),
        channel: ['title', 'link', 'description'].map(
          (name) => channel?.querySelector(`:scope > ${name}`)?.textContent ?? '',
        ),
        items: items.map((item) =>
          ['title', 'link', 'guid'].map((name) => item.querySelector(name)?.textContent ?? ''),
        ),
      };
    }, xml);
    expect(report.hasError).toBe(false);
    expect(report.version).toBe('2.0');
    expect(report.channel.every((text) => text !== '')).toBe(true);
    const editions = audit.headline.previous === null ? 1 : 2;
    expect(report.items).toHaveLength(editions + audit.changedQuestions.length);
    for (const item of report.items) expect(item.every((text) => text !== '')).toBe(true);
    expect(new Set(report.items.map((item) => item[2])).size).toBe(report.items.length);
  });

  test('every page links the feed from the head and the footer', async ({ page }) => {
    await page.goto('/about/');
    await expect(page.locator('link[rel="alternate"][type="application/rss+xml"]')).toHaveAttribute(
      'href',
      '/rss.xml',
    );
    await expect(page.locator('footer a[href="/rss.xml"]')).toHaveCount(1);
  });

  test('/changes/ lists the changed questions in order with their GenRank link', async ({
    page,
  }) => {
    await page.goto('/changes/');
    const rows = page.locator('[data-changed-question]');
    await expect(rows).toHaveCount(audit.changedQuestions.length);
    const slugs = await rows.evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('data-changed-question')),
    );
    expect(slugs).toEqual(audit.changedQuestions.map((entry) => entry.questionSlug));
    for (const row of await rows.all()) {
      await expect(row).toContainText('원 질문');
      // Both counts are lower bounds; their difference is never printed as a number.
      expect(await row.textContent()).not.toMatch(/[+−]\d/);
    }
    await expect(page.locator('main')).toContainText('읽지 못');
    await expect(page.locator('main')).toContainText('출처: GenRank.com');
  });
});

test.describe('text rules across built pages', () => {
  test('no number phrase has a stray space around its brackets or before its particle', () => {
    for (const { name, html } of builtPages) {
      const text = ownText(html);
      expect(text, name).not.toMatch(/\( | \)/);
      expect(text, name).not.toMatch(/\) [가로이](?=[\s.,]|$)/);
    }
  });

  test('only question pages pair a brand name with the all-disclosed sentence', () => {
    test.skip(flaggedQuestion === undefined, 'no flagged brand in the fixture');
    const flaggedOn = builtPages.filter(({ html }) => FLAG_PHRASE.test(html));
    expect(flaggedOn.length).toBeGreaterThan(0);
    for (const { name } of flaggedOn) expect(name, name).toMatch(/^q\/[^/]+\/index\.html$/);
  });

  test('the rival-page step keeps the flagged sentence to read pages, with its disclaimer', async ({
    page,
  }) => {
    const label = audit.questions.find((item) =>
      item.beforePaying.some((step) => step.kind === 'rival_page'),
    );
    test.skip(label === undefined, 'no rival-page step in the fixture');
    await page.goto(`/q/${label?.questionSlug ?? ''}/`);
    const what = page.locator('#todo [data-rival-what]');
    await expect(what).toContainText('읽은 인용 페이지 가운데');
    await expect(what).toContainText('협찬이라는 뜻은 아니에요');
    await expect(what).not.toContainText('인용 페이지는 모두');
  });
});

test.describe('narrow widths', () => {
  for (const width of [320, 360, 390]) {
    test(`no page scrolls sideways at ${String(width)}, folds closed or open`, async ({
      browser,
    }, testInfo) => {
      test.skip(testInfo.project.name !== MATRIX_PROJECT, 'sets its own viewport');
      const { page, close } = await openPage(browser, { viewport: { width, height: 800 } });
      const overflowing: string[] = [];
      const routes = builtPages
        .map(({ name }) => `/${name.replace(/index\.html$/, '').replace(/\.html$/, '/')}`)
        .filter((route) => route !== '/404/');
      for (const route of routes) {
        await page.goto(route);
        const closed = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        if (closed > 0) overflowing.push(`${route} +${String(closed)}px`);
        // A visitor opens '더 보기' and the source lists with a tap; the open page must hold too.
        const opened = await page.evaluate(() => {
          for (const fold of document.querySelectorAll('details')) fold.open = true;
          return document.documentElement.scrollWidth - document.documentElement.clientWidth;
        });
        if (opened > 0) overflowing.push(`${route} with folds open +${String(opened)}px`);
      }
      expect(overflowing).toEqual([]);
      await close();
    });
  }
});
