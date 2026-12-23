import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import type { DerivedSite, SiteAudit } from '../../src/contracts/types.ts';

/*
 * The question page's "결제 전에 할 일", the brand picker, watch and copy without requests, the
 * weekly feed and /changes/, and the text rules that hold across every built page.
 */

const site = JSON.parse(readFileSync('fixtures/snapshot/site-derived.json', 'utf8')) as DerivedSite;
const audit: SiteAudit = site.audit ?? SITE_AUDIT_FIXTURE;
const DIST = 'dist';
const PHONE = { width: 390, height: 844 };
const MATRIX_PROJECT = 'desktop-1280';
const FLAG_PHRASE = '모두 협찬·제휴 표시가 있거나 이 브랜드 쪽 페이지였어요';
const IN_PLACE = '[data-copy-question], [data-filter-toggle], [data-clean-toggle]';
const pickQuestion = audit.questions.find((label) => label.brandSupport.length >= 3);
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
  test('every question page lists steps and at least one acts in place', async ({ page }) => {
    for (const label of audit.questions) {
      await page.goto(`/q/${label.questionSlug}/`);
      const steps = page.locator('#todo li.step');
      expect(await steps.count(), label.questionSlug).toBeGreaterThan(0);
      expect(
        await page.locator(`#todo :is(${IN_PLACE})`).count(),
        label.questionSlug,
      ).toBeGreaterThan(0);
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

test.describe('brand picker', () => {
  test('two chips filter the rows and the choice survives a reload', async ({ page }) => {
    test.skip(pickQuestion === undefined, 'no question with three brands');
    const route = `/q/${pickQuestion?.questionSlug ?? ''}/`;
    await page.goto(route);
    await expect(page.locator('[data-brand-row]')).toHaveCount(
      pickQuestion?.brandSupport.length ?? 0,
    );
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
    await expect(page.locator('[data-brand-row]:visible')).not.toHaveCount(2);
  });

  test('with JavaScript off every brand row is in the first HTML', async ({ browser }) => {
    test.skip(pickQuestion === undefined, 'no question with three brands');
    const { page, close } = await openPage(browser, { viewport: PHONE, javaScriptEnabled: false });
    await page.goto(`/q/${pickQuestion?.questionSlug ?? ''}/`);
    await expect(page.locator('[data-brand-row]')).toHaveCount(
      pickQuestion?.brandSupport.length ?? 0,
    );
    await expect(page.locator('[data-brand-picker]')).toBeHidden();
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
    const flaggedOn = builtPages.filter(({ html }) => html.includes(FLAG_PHRASE));
    expect(flaggedOn.length).toBeGreaterThan(0);
    for (const { name } of flaggedOn) expect(name, name).toMatch(/^q\/[^/]+\/index\.html$/);
  });
});

test.describe('narrow widths', () => {
  for (const width of [320, 360, 390]) {
    test(`no page scrolls sideways at ${String(width)}`, async ({ browser }, testInfo) => {
      test.skip(testInfo.project.name !== MATRIX_PROJECT, 'sets its own viewport');
      const { page, close } = await openPage(browser, { viewport: { width, height: 800 } });
      const overflowing: string[] = [];
      const routes = builtPages
        .map(({ name }) => `/${name.replace(/index\.html$/, '').replace(/\.html$/, '/')}`)
        .filter((route) => route !== '/404/');
      for (const route of routes) {
        await page.goto(route);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        if (overflow > 0) overflowing.push(`${route} +${String(overflow)}px`);
      }
      expect(overflowing).toEqual([]);
      await close();
    });
  }
});
