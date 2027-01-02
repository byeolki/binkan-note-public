import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { SiteAuditSchema } from '../../src/contracts/audit-schemas.ts';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import type { DerivedSite, QuestionLabel, SiteAudit } from '../../src/contracts/types.ts';
import { surfaceLabel } from '../../src/components/audit-data.ts';
import { isFinalEdition } from '../../src/components/edition-age.ts';
import { arrivalTagFor, brandSinceLine } from '../../src/components/brand-since.ts';
import { hasBrandStep } from '../../src/components/landing-result.ts';
import { questionWatchOnLine } from '../../src/components/kept-names-view.ts';
import {
  SEEN_INVITATION,
  SEEN_INVITATION_UNSAVED,
  SEEN_LABELS,
  brandSeenLine,
  questionSeenLine,
} from '../../src/components/page-seen.ts';
import { watchCalendarLinkText } from '../../src/components/watch-calendar.ts';
import { FINAL_EDITION_WEEK } from '../../src/config/collection.ts';
import { buildSite } from './astro-build.ts';
import { collectRequests, expectCalendarDownload } from './calendar-download.ts';
import { withSeenVariant, type SeenVariant } from './seen-variant.ts';
import { serveFrom } from './serve-dir.ts';
import { copyText } from './site-copy.ts';
import { expectTapHeight, expectWatchLabel, pageBox } from './watch-label.ts';

/*
 * The question page's "결제 전에 할 일", the brand picker, watch and copy without requests, the
 * visitor's check record on the brand pages, the weekly feed and /changes/, and the text rules
 * that hold across every built page.
 */

const site = JSON.parse(readFileSync('fixtures/snapshot/site-derived.json', 'utf8')) as DerivedSite;
const audit: SiteAudit = site.audit ?? SITE_AUDIT_FIXTURE;
const DIST = 'dist';
const PHONE = { width: 390, height: 844 };
const MATRIX_PROJECT = 'desktop-1280';
/** Watching promises a later edition, so the build of the final edition offers none. */
const isWatchOffered = !isFinalEdition(audit.week, FINAL_EDITION_WEEK);
const FINAL_SKIP = 'the final edition offers no watching';
/** The question-page blocks whose text is the site's own copy, read by the final-edition checks. */
const SITE_COPY_BLOCKS = ['[data-block="change"]', '.q-actions', '.q-tools', '.meta'];
// A watch stored on an earlier visit, in the plain form that reads as a watch of any edition.
const EARLIER_WEEK = '2026-11-29';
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
    // The final edition renders no watch button; the copy buttons still make no request there.
    if (isWatchOffered) {
      const watch = page.locator('[data-watch-button]');
      await watch.click();
      await expectWatchLabel(watch, true);
    }
    await page.locator('[data-copy-link]').click();
    await page.locator('[data-copy-question]').click();
    await expect(page.locator('[data-action-said]')).not.toBeEmpty();
    expect(requests).toEqual([]);
    if (isWatchOffered) {
      const stored = await page.evaluate(() => Object.keys(window.localStorage));
      expect(stored).toContain(`hyeopchan:watch:${label?.questionSlug ?? ''}@${audit.week}`);
    }
  });

  test('the watch button reads 지켜보는 중 while watched, after a reload too, without moving its row', async ({
    page,
  }) => {
    const label = audit.questions[0];
    test.skip(!isWatchOffered, FINAL_SKIP);
    test.skip(label === undefined, 'no question');
    await page.goto(`/q/${label?.questionSlug ?? ''}/`, { waitUntil: 'networkidle' });
    const watch = page.locator('[data-watch-button]');
    const neighbours = [
      page.locator('[data-block="actions"] [data-todo-link]'),
      page.locator('[data-copy-link]'),
      page.locator('[data-save-label]'),
    ];
    const neighbourBoxes = (): Promise<Awaited<ReturnType<typeof pageBox>>[]> =>
      Promise.all(neighbours.map((neighbour) => pageBox(neighbour)));
    const width = page.viewportSize()?.width ?? 0;
    await expectWatchLabel(watch, false);
    // On a phone the tools row starts under the pinned bar, and the bar's to-do link is pinned
    // with it: page coordinates of a pinned link change with every scroll. Bring the row into view
    // first, as a press would, so the boxes compare the press and the reload alone.
    await watch.scrollIntoViewIfNeeded();
    const offBox = await pageBox(watch);
    const offNeighbours = await neighbourBoxes();
    expectTapHeight(offBox, width);

    await watch.click();
    await expectWatchLabel(watch, true);
    expect(await pageBox(watch)).toEqual(offBox);
    expect(await neighbourBoxes()).toEqual(offNeighbours);

    await page.reload({ waitUntil: 'networkidle' });
    await expectWatchLabel(watch, true);
    await watch.scrollIntoViewIfNeeded();
    expect(await pageBox(watch)).toEqual(offBox);
    expect(await neighbourBoxes()).toEqual(offNeighbours);

    await watch.click();
    await expectWatchLabel(watch, false);
    expect(await pageBox(watch)).toEqual(offBox);
  });

  test('the watch stores the picked brands, else the two the page opens with', async ({ page }) => {
    const label = audit.questions.find((question) => question.brandSupport.length >= 2);
    test.skip(!isWatchOffered, FINAL_SKIP);
    test.skip(label === undefined, 'no question names two brands');
    if (label === undefined) return;
    const key = `hyeopchan:watch:${label.questionSlug}@${audit.week}`;
    const storedBrands = async (): Promise<[string, string][]> => {
      const value = await page.evaluate((name) => window.localStorage.getItem(name), key);
      return (JSON.parse(value ?? '{"b":[]}') as { b: [string, string][] }).b;
    };
    await page.goto(`/q/${label.questionSlug}/`);
    const watch = page.locator('[data-watch-button]');
    const said = page.locator('[data-action-said]');
    await watch.click();
    const defaults = await storedBrands();
    expect(defaults).toEqual(
      JSON.parse((await watch.getAttribute('data-watch-brands')) ?? '[]') as [string, string][],
    );
    expect(defaults).toHaveLength(2);
    await expect(said).toHaveText(
      `${questionWatchOnLine(
        defaults.map(([, name]) => name),
        audit.headline.nextEditionDate,
      )}\u00a0${watchCalendarLinkText(audit.headline.nextEditionDate)}`,
    );
    await watch.click();
    await expectWatchLabel(watch, false);

    const chip = page.locator('[data-brand-chip]:visible').last();
    const chipKey = (await chip.getAttribute('data-brand-chip')) ?? '';
    await chip.click();
    await expect(page).toHaveURL(new RegExp(`#b=${chipKey}$`, 'u'));
    await watch.click();
    const choices = JSON.parse((await watch.getAttribute('data-watch-choices')) ?? '[]') as [
      string,
      string,
      string,
    ][];
    const picked = choices.find(([choice]) => choice === chipKey);
    expect(await storedBrands()).toEqual([[picked?.[1], picked?.[2]]]);
    await expect(said).toHaveText(
      `${questionWatchOnLine([picked?.[2] ?? ''], audit.headline.nextEditionDate)}\u00a0${watchCalendarLinkText(audit.headline.nextEditionDate)}`,
    );
  });

  test('after a press the sentence offers the next edition as a calendar file, made without a request', async ({
    page,
  }) => {
    const label = audit.questions[0];
    test.skip(!isWatchOffered, FINAL_SKIP);
    test.skip(label === undefined, 'no question');
    const slug = label?.questionSlug ?? '';
    await page.goto(`/q/${slug}/`, { waitUntil: 'networkidle' });
    const requests = collectRequests(page);
    const watch = page.locator('[data-watch-button]');
    const calendar = page.locator('[data-action-said] [data-watch-calendar]');
    await expect(page.locator('[data-watch-calendar]')).toHaveCount(0);
    await watch.click();
    await expectWatchLabel(watch, true);
    await expectCalendarDownload(page, calendar, slug, audit.headline.nextEditionDate);
    await watch.click();
    await expectWatchLabel(watch, false);
    await expect(page.locator('[data-watch-calendar]')).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(requests).toEqual([]);
  });

  test('blocked storage shows no calendar link', async ({ page }) => {
    const label = audit.questions[0];
    test.skip(!isWatchOffered, FINAL_SKIP);
    test.skip(label === undefined, 'no question');
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('blocked', 'SecurityError');
        },
      });
    });
    await page.goto(`/q/${label?.questionSlug ?? ''}/`);
    await page.locator('[data-watch-button]').click();
    await expect(page.locator('[data-action-said]')).toContainText('저장이 막혀');
    await expect(page.locator('[data-watch-calendar]')).toHaveCount(0);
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

const seenQuestion = audit.questions.find((label) => hasBrandStep(label));
const SEEN_KEY_PREFIX = 'hyeopchan:seen:';

interface SeenPagesOnScreen {
  open: string[];
  folded: string[];
}

/** The URLs of one brand row's mark groups as the markup holds them, open and folded apart. */
function seenPagesOf(row: Locator): Promise<SeenPagesOnScreen> {
  return row.evaluate((node) => {
    const urlsOf = (groups: Element[]): string[] =>
      groups.map((group) => group.getAttribute('data-seen-url') ?? '');
    const groups = [...node.querySelectorAll('[data-seen-url]')];
    const isFolded = (group: Element): boolean =>
      group.closest('details.brand__more-pages') !== null;
    return {
      open: urlsOf(groups.filter((group) => !isFolded(group))),
      folded: urlsOf(groups.filter(isFolded)),
    };
  });
}

async function allSeenUrls(page: Page): Promise<string[]> {
  return page
    .locator('[data-seen-url]')
    .evaluateAll((groups) => groups.map((group) => group.getAttribute('data-seen-url') ?? ''));
}

async function seenKeys(page: Page): Promise<string[]> {
  return page.evaluate(
    (prefix) => Object.keys(window.localStorage).filter((key) => key.startsWith(prefix)),
    SEEN_KEY_PREFIX,
  );
}

/** Builds the widened variant, serves it to a phone page and runs `check` on its question. */
async function onSeenVariant(
  browser: Browser,
  check: (page: Page, variant: SeenVariant) => Promise<void>,
): Promise<void> {
  const variant = withSeenVariant(audit);
  test.skip(variant === null, 'no question with two unflagged brands and four sources');
  if (variant === null) return;
  const dir = mkdtempSync(join(tmpdir(), 'bn-seen-'));
  try {
    const siteJson = join(dir, 'site.json');
    writeFileSync(siteJson, JSON.stringify({ ...site, audit: variant.audit }));
    const outDir = join(dir, 'dist');
    buildSite(siteJson, outDir);
    const { page, close } = await openPage(browser, { viewport: PHONE });
    await serveFrom(page, outDir);
    await page.goto(`/q/${variant.slug}/#todo`);
    await check(page, variant);
    await close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test.describe('내 확인 기록', () => {
  const route = `/q/${seenQuestion?.questionSlug ?? ''}/`;

  test('a mark presses its button, recounts the brand line and the list line, and survives a reload', async ({
    page,
  }) => {
    test.skip(seenQuestion === undefined, 'no question with the brand step');
    await page.goto(`${route}#todo`);
    const said = page.locator('[data-seen-said]');
    await expect(said).toHaveText(SEEN_INVITATION);
    const group = page.locator('[data-seen-url]:visible').first();
    const url = (await group.getAttribute('data-seen-url')) ?? '';
    const row = page.locator('[data-brand-row]').filter({ has: group });
    const line = row.locator('[data-brand-seen]');
    const pages = await seenPagesOf(row);
    await expect(line).toHaveText(brandSeenLine(pages, new Map()).text);

    await group.getByRole('button', { name: SEEN_LABELS.saw }).click();
    const marks = new Map([[url, 'saw' as const]]);
    const expectMarked = async (): Promise<void> => {
      await expect(group.locator('[data-seen-mark="saw"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(group.locator('[data-seen-mark="none"]')).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      await expect(line).toHaveText(brandSeenLine(pages, marks).text);
      await expect(said).toHaveText(questionSeenLine(await allSeenUrls(page), marks, true));
      await expect(said).toContainText('내가 누른 것만 센 수');
    };
    await expectMarked();
    expect(await seenKeys(page)).toEqual([`${SEEN_KEY_PREFIX}${seenQuestion?.questionSlug ?? ''}`]);

    await page.reload();
    await expectMarked();
  });

  test('pressing the pressed button takes the mark back and the list line returns to the invitation', async ({
    page,
  }) => {
    test.skip(seenQuestion === undefined, 'no question with the brand step');
    await page.goto(`${route}#todo`);
    const group = page.locator('[data-seen-url]:visible').first();
    const saw = group.locator('[data-seen-mark="saw"]');
    const none = group.locator('[data-seen-mark="none"]');
    const said = page.locator('[data-seen-said]');
    await saw.click();
    await none.click();
    await expect(saw).toHaveAttribute('aria-pressed', 'false');
    await expect(none).toHaveAttribute('aria-pressed', 'true');
    await expect(said).toContainText('못 본 곳 1곳');
    await none.click();
    await expect(none).toHaveAttribute('aria-pressed', 'false');
    await expect(said).toHaveText(SEEN_INVITATION);
    await expect(page.locator('[data-brand-seen][data-seen-done]')).toHaveCount(0);
    expect(await seenKeys(page)).toEqual([]);
  });

  test('marking every open page of a brand ends its line with 확인 끝, and a folded page counts apart', async ({
    browser,
    browserName,
  }, testInfo) => {
    test.skip(browserName !== 'chromium', 'one engine is enough');
    test.skip(testInfo.project.name !== MATRIX_PROJECT, 'one build is enough');
    test.setTimeout(180_000);
    await onSeenVariant(browser, async (page, variant) => {
      const row = page.locator(`[data-brand-row]`, {
        has: page.locator('details.brand__more-pages'),
      });
      await expect(row).toHaveAttribute('aria-label', variant.wide.nameKo);
      const line = row.locator('[data-brand-seen]');
      const pages = await seenPagesOf(row);
      expect(pages.open).toHaveLength(3);
      expect(pages.folded).toHaveLength(1);
      await expect(line).toHaveText('내 확인 · 먼저 볼 3곳 중 0곳 확인');
      const open = row.locator('[data-seen-url]:visible');
      await open.nth(0).locator('[data-seen-mark="saw"]').click();
      await open.nth(1).locator('[data-seen-mark="none"]').click();
      await expect(line).toHaveText(
        '내 확인 · 먼저 볼 3곳 중 2곳 확인 · 표시 본 곳 1곳 · 못 본 곳 1곳',
      );
      await expect(line).not.toHaveAttribute('data-seen-done');
      await open.nth(2).locator('[data-seen-mark="none"]').click();
      await expect(line).toHaveText(
        '내 확인 · 먼저 볼 3곳 확인 끝 · 표시 본 곳 1곳 · 못 본 곳 2곳',
      );
      await expect(line).toHaveAttribute('data-seen-done', '');

      await row.locator('.brand__more-pages > summary').click();
      const folded = row.locator('details.brand__more-pages [data-seen-url]');
      await folded.locator('[data-seen-mark="saw"]').click();
      await expect(line).toHaveText(
        '내 확인 · 먼저 볼 3곳 확인 끝 · 나머지 목록에서 1곳 더 · 표시 본 곳 2곳 · 못 본 곳 2곳',
      );
      await expect(page.locator('[data-seen-said]')).toContainText(
        '이 질문에서 열어 본 페이지 4곳',
      );
    });
  });

  test('a page listed under two brands shows one mark in both rows, before and after a brand pick', async ({
    browser,
    browserName,
  }, testInfo) => {
    test.skip(browserName !== 'chromium', 'one engine is enough');
    test.skip(testInfo.project.name !== MATRIX_PROJECT, 'one build is enough');
    test.setTimeout(180_000);
    await onSeenVariant(browser, async (page, variant) => {
      const shared = page.locator(`[data-seen-url="${variant.sharedUrl}"]`);
      await expect(shared).toHaveCount(2);
      await shared.first().locator('[data-seen-mark="saw"]').click();
      await expect(shared.locator('[data-seen-mark="saw"][aria-pressed="true"]')).toHaveCount(2);
      const sharingRow = page.locator(`[data-brand-row][aria-label="${variant.sharing.nameKo}"]`);
      await expect(sharingRow.locator('[data-brand-seen]')).toHaveText(
        '내 확인 · 먼저 볼 1곳 확인 끝 · 표시 본 곳 1곳 · 못 본 곳 0곳',
      );
      // Marked once, counted once for the question.
      await expect(page.locator('[data-seen-said]')).toContainText(
        '이 질문에서 열어 본 페이지 1곳',
      );

      const chip = page.locator('[data-brand-chip]', { hasText: variant.sharing.nameKo }).first();
      await chip.click();
      await expect(page.locator('[data-brand-row]:visible')).toHaveCount(1);
      await expect(
        sharingRow.locator('[data-seen-mark="saw"][aria-pressed="true"]:visible'),
      ).toHaveCount(1);
      await sharingRow.locator('[data-seen-mark="saw"]').click();
      await chip.click();
      await expect(page.locator('[data-brand-row]:visible')).toHaveCount(2);
      await expect(shared.locator('[aria-pressed="true"]')).toHaveCount(0);
      await expect(page.locator('[data-seen-said]')).toHaveText(SEEN_INVITATION);
    });
  });

  test('with storage blocked the marks hold until the reload and the list line says so', async ({
    page,
  }) => {
    test.skip(seenQuestion === undefined, 'no question with the brand step');
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('blocked', 'SecurityError');
        },
      });
    });
    await page.goto(`${route}#todo`);
    await expect(page.locator('[data-seen-said]')).toHaveText(SEEN_INVITATION_UNSAVED);
    const group = page.locator('[data-seen-url]:visible').first();
    const saw = group.locator('[data-seen-mark="saw"]');
    await saw.click();
    await expect(saw).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-seen-said]')).toContainText(
      '이 브라우저는 저장이 막혀 있어 화면을 닫으면 사라져요',
    );
    await page.reload();
    await expect(saw).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('[data-seen-said]')).toHaveText(SEEN_INVITATION_UNSAVED);
    expect(errors).toEqual([]);
  });

  test('with JavaScript off no mark button, brand line or list line shows and the brand rows are in the first HTML', async ({
    browser,
  }) => {
    test.skip(seenQuestion === undefined, 'no question with the brand step');
    const { page, close } = await openPage(browser, { viewport: PHONE, javaScriptEnabled: false });
    await page.goto(route);
    await expect(page.locator('[data-seen-url]').first()).toBeAttached();
    await expect(page.locator('[data-seen-mark]:visible')).toHaveCount(0);
    await expect(page.locator('[data-brand-seen]:visible')).toHaveCount(0);
    await expect(page.locator('[data-seen-said]:visible')).toHaveCount(0);
    await expect(page.locator('[data-brand-step-what]')).not.toContainText(SEEN_LABELS.saw, {
      useInnerText: true,
    });
    await expect(page.locator('[data-brand-row]:visible').first()).toBeVisible();
    await expect(page.locator('[data-brand-pages] a[href]:visible').first()).toBeVisible();
    await close();
  });

  test('marking makes no request', async ({ page }) => {
    test.skip(seenQuestion === undefined, 'no question with the brand step');
    await page.goto(`${route}#todo`, { waitUntil: 'networkidle' });
    const keysBefore = await page.evaluate(() => Object.keys(window.localStorage));
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    const group = page.locator('[data-seen-url]:visible').first();
    await group.locator('[data-seen-mark="saw"]').click();
    await group.locator('[data-seen-mark="none"]').click();
    await group.locator('[data-seen-mark="none"]').click();
    await group.locator('[data-seen-mark="saw"]').click();
    await expect(group.locator('[data-seen-mark="saw"]')).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(300);
    expect(requests).toEqual([]);
    const written = (await page.evaluate(() => Object.keys(window.localStorage))).filter(
      (key) => !keysBefore.includes(key),
    );
    expect(written.length).toBeGreaterThan(0);
    for (const key of written) expect(key.startsWith(SEEN_KEY_PREFIX), key).toBe(true);
  });

  test('/about/ counts the questions with a check record and clears them with the watches and brands', async ({
    page,
  }) => {
    test.skip(seenQuestion === undefined, 'no question with the brand step');
    await page.goto(`${route}#todo`);
    await page.locator('[data-seen-url]:visible [data-seen-mark="saw"]').first().click();
    // The final edition renders no watch button, so only the check record is counted there.
    if (isWatchOffered) await page.locator('[data-watch-button]').click();
    await page.goto('/about/#device');
    const said = page.locator('[data-watch-clear-said]');
    await expect(said).toHaveText(
      new RegExp(
        `^지켜보는 질문 ${isWatchOffered ? '1' : '0'}개, 브랜드를 고른 질문 \\d+개, 확인 기록이 있는 질문 1개, 찾기 기록이 있는 질문 0개$`,
        'u',
      ),
    );
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    await page.getByRole('button', { name: '지우기' }).click();
    await expect(said).toHaveText(
      '지웠어요. 지켜보는 질문도, 고른 브랜드도, 확인 기록도, 찾기 기록도 없어요.',
    );
    expect(requests).toEqual([]);
    expect(await seenKeys(page)).toEqual([]);
    await page.goto(`${route}#todo`);
    await expect(page.locator('[data-seen-said]')).toHaveText(SEEN_INVITATION);
  });

  test('a question page left open shows the record cleared on /about/ in another tab', async ({
    page,
    context,
  }) => {
    test.skip(seenQuestion === undefined, 'no question with the brand step');
    await page.goto(`${route}#todo`);
    const saw = page.locator('[data-seen-url]:visible [data-seen-mark="saw"]').first();
    await saw.click();
    await expect(saw).toHaveAttribute('aria-pressed', 'true');
    const about = await context.newPage();
    await about.goto('/about/#device');
    await about.getByRole('button', { name: '지우기' }).click();
    await expect(about.locator('[data-watch-clear-said]')).toContainText('지웠어요.');
    await expect(saw).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('[data-seen-said]')).toHaveText(SEEN_INVITATION);
    await about.close();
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

/*
 * On the final edition no later edition comes, so a question page renders no watch button, names
 * no next edition, and says nothing about a watch stored on an earlier visit; /changes/ and the
 * correction note on /about/ promise no later edition either. The pages come from the build and
 * the edition from the page, so it also runs on the deployed data.
 */
test.describe('the final edition on question pages @data-smoke', () => {
  const questionPages = builtPages.filter(({ name }) => /^q\/[^/]+\/index\.html$/.test(name));
  const routeOf = (name: string): string => `/${name.replace(/index\.html$/, '')}`;
  // One page with the change rows and one without, so both lines that name editions are read.
  const routes = [
    questionPages.find(({ html }) => html.includes('q-change__next')),
    questionPages.find(({ html }) => html.includes('q-change--none')),
  ].flatMap((built) => (built === undefined ? [] : [routeOf(built.name)]));

  const NOT_FINAL = 'the build shows an edition before the final one';

  async function showsFinalEdition(page: Page): Promise<boolean> {
    const week = await page
      .locator('[data-source-line][data-week]')
      .first()
      .getAttribute('data-week');
    return week !== null && isFinalEdition(week, FINAL_EDITION_WEEK);
  }

  test('a question page offers no watching and names no next edition, with or without scripts', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== MATRIX_PROJECT, 'one project');
    test.skip(FINAL_EDITION_WEEK === null, 'collection goes on');
    expect(routes.length).toBeGreaterThan(0);
    for (const javaScriptEnabled of [true, false]) {
      const { page, close } = await openPage(browser, { viewport: PHONE, javaScriptEnabled });
      for (const route of routes) {
        await page.goto(route);
        if (!(await showsFinalEdition(page))) {
          await close();
          test.skip(true, NOT_FINAL);
          return;
        }
        const where = `${route} ${javaScriptEnabled ? 'with scripts' : 'without scripts'}`;
        if (javaScriptEnabled) {
          const slug = route.split('/')[2] ?? '';
          await page.evaluate(
            ([key, value]) => {
              window.localStorage.setItem(key, value);
            },
            [`hyeopchan:watch:${slug}@${EARLIER_WEEK}`, '1'] as const,
          );
          await page.reload({ waitUntil: 'networkidle' });
        }
        for (const selector of ['[data-watch-button]', '[data-watch-calendar]']) {
          await expect(page.locator(selector), `${where} ${selector}`).toHaveCount(0);
        }
        await expect(page.locator('[data-action-said]'), where).toBeEmpty();
        // textContent, so the folded change rows are read too; whole AI answers are left out.
        const ownCopy = await copyText(page, SITE_COPY_BLOCKS);
        for (const phrase of ['다음 에디션', '에디션에도', '지켜보']) {
          expect(ownCopy, `${where} ${phrase}`).not.toContain(phrase);
        }
      }
      await close();
    }
  });

  test('/changes/ and the correction note on /about/ promise no later edition, and the device note speaks of earlier watches', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== MATRIX_PROJECT, 'one project');
    test.skip(FINAL_EDITION_WEEK === null, 'collection goes on');
    await page.goto('/changes/');
    test.skip(!(await showsFinalEdition(page)), NOT_FINAL);
    await expect(page.locator('main')).not.toContainText('다음 에디션');
    await page.goto('/about/#correction');
    await expect(page.locator('#correction')).not.toContainText('다음 에디션');
    // No page of the final edition offers watching, so the device note names earlier editions.
    await expect(page.locator('#device')).toContainText("이전 에디션에서 '이 질문 지켜보기'로");
    await expect(page.locator('#device')).not.toContainText('지켜보기를 누르거나');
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

  test('no question page prints a raw HTML entity @data-smoke', () => {
    // Answers and cited pages keep entities their sources wrote (&middot;, &amp;, &lsquo;); one
    // left undecoded reaches the HTML escaped once more, as "&amp;middot;".
    const rawEntity = /&amp;(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);/iu;
    const questionPages = builtPages.filter(({ name }) => /^q\/[^/]+\/index\.html$/.test(name));
    expect(questionPages.length).toBeGreaterThan(0);
    for (const { name, html } of questionPages) {
      const text = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, '');
      expect(text, name).not.toMatch(rawEntity);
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

test.describe('steady block', () => {
  const steadyLabel = audit.questions.find((label) => label.steady !== null);
  const plainLabel = audit.questions.find((label) => label.steady === null);

  for (const viewport of [PHONE, { width: 1440, height: 900 }]) {
    test(`sits after the agreement and before the answers, its two rows of marks aligned, at ${String(viewport.width)}`, async ({
      browser,
    }, testInfo) => {
      test.skip(testInfo.project.name !== MATRIX_PROJECT, 'sets its own viewport');
      test.skip(steadyLabel === undefined, 'no fixture question has a steady answer');
      const { page, close } = await openPage(browser, { viewport });
      await page.goto(`/q/${steadyLabel?.questionSlug ?? ''}/`);
      const block = page.locator('[data-block="steady"]');
      await expect(block).toHaveCount(1);
      const isInPlace = await block.evaluate((element) => {
        const follows = (a: Element, b: Element): boolean =>
          (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
        const agreement = document.querySelector('[data-block="agreement"]');
        const answers = document.querySelector('[data-block="answers"]');
        return (
          (agreement === null || follows(agreement, element)) &&
          answers !== null &&
          follows(element, answers)
        );
      });
      expect(isInPlace).toBe(true);
      const [brand, cited] = await block.evaluate((element) =>
        ['brand', 'page'].map((row) =>
          [...element.querySelectorAll(`[data-steady-row="${row}"] .cw__mark`)].map(
            (mark) => mark.getBoundingClientRect().left,
          ),
        ),
      );
      expect(brand).toHaveLength(8);
      expect(cited).toHaveLength(8);
      for (const [index, x] of (brand ?? []).entries()) {
        expect(Math.abs(x - (cited?.[index] ?? Number.NaN))).toBeLessThanOrEqual(1);
      }
      await close();
    });
  }

  test("links to the shown service's answer and to /about/#steady", async ({ page }) => {
    test.skip(steadyLabel === undefined, 'no fixture question has a steady answer');
    if (steadyLabel?.steady === undefined || steadyLabel.steady === null) return;
    await page.goto(`/q/${steadyLabel.questionSlug}/`);
    const href = await page.locator('[data-steady-answer-link]').getAttribute('href');
    expect(href).toMatch(/^#answer-\d+$/);
    await expect(page.locator(href ?? '#none')).toHaveAttribute(
      'data-answer',
      steadyLabel.steady.shown.surfaceId,
    );
    await page.locator('[data-steady-about-link]').click();
    await expect(page).toHaveURL(/\/about\/#steady$/);
    await expect(page.locator('#steady')).toBeVisible();
  });

  test('is absent where no service qualifies', async ({ page }) => {
    test.skip(plainLabel === undefined, 'every fixture question has a steady answer');
    await page.goto(`/q/${plainLabel?.questionSlug ?? ''}/`);
    await expect(page.locator('[data-block="steady"]')).toHaveCount(0);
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

  test('at 390 the crumbs are one row and every action row ends at the primary button', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== MATRIX_PROJECT, 'sets its own viewport');
    const { page, close } = await openPage(browser, { viewport: PHONE });
    let withMiddleCrumb = 0;
    for (const label of audit.questions) {
      await page.goto(`/q/${label.questionSlug}/`);
      // Only a page with a middle crumb drops its own crumb; a lone question crumb may still wrap.
      if ((await page.locator('.crumbs li').count()) >= 3) {
        withMiddleCrumb += 1;
        const crumbTops = await page
          .locator('.crumbs li:visible')
          .evaluateAll((items) =>
            items.map((item) => Math.round(item.getBoundingClientRect().top)),
          );
        expect(crumbTops.length, label.questionSlug).toBe(2);
        expect(new Set(crumbTops).size, label.questionSlug).toBe(1);
      }

      // The action bar and the tools row under it.
      const buttons = await page
        .locator('.q-actions > .btn:visible, .q-tools > .btn:visible')
        .evaluateAll((items) =>
          items.map((item) => {
            const box = item.getBoundingClientRect();
            return {
              top: Math.round(box.top),
              right: box.right,
              // The find button leads the row on a page with a line to find, else the to-do link.
              isPrimary: item.classList.contains('btn--primary'),
            };
          }),
        );
      const primary = buttons.find((button) => button.isPrimary);
      expect(primary, label.questionSlug).toBeDefined();
      const rowEnds = new Map<number, number>();
      for (const button of buttons) {
        rowEnds.set(button.top, Math.max(rowEnds.get(button.top) ?? 0, button.right));
      }
      expect(rowEnds.size, label.questionSlug).toBeGreaterThan(1);
      // With the find button the first row ends at the to-do link beside it, so rows are
      // compared with each other.
      const edge = Math.max(...rowEnds.values());
      for (const end of rowEnds.values()) {
        expect(Math.abs(end - edge), label.questionSlug).toBeLessThanOrEqual(1);
      }
    }
    expect(withMiddleCrumb).toBeGreaterThan(0);
    await close();
  });
});

/*
 * The line under each brand row's "말한 AI" line says since when each AI service has named the
 * brand, and a page row the service first cited that same week carries the tag, in the brand row
 * and in that service's cited pages. All are in the first HTML, so a page with scripts off shows
 * the same lines. The fixture's one start with an arrival page is checked against its own text.
 */
test.describe('추천이 시작된 주 on the question page', () => {
  const surfaceName = (id: string): string => surfaceLabel(site.surfaces, id);
  const FIXTURE_CASE = {
    slug: 'mattress-best-value',
    brand: '포근침대',
    line: '8주 중 처음 꼽힌 주 · Gemini 12월 13일 주 · 이름이 나온 글 1곳도 같은 AI가 그 주에 처음 인용 자체 계산',
    page: 'https://blog.naver.com/sample-diary/224000000003',
    tag: '포근침대 · Gemini가 12월 13일 주에 처음 인용 · 그 주에 처음 꼽음',
  };
  const sinceQuestion =
    audit.questions.find((label) =>
      label.brandSupport.some((brand) =>
        (brand.starts ?? []).some((start) => start.arrivalUrls.length > 0),
      ),
    ) ?? audit.questions.find((label) => label.brandSupport.length > 0);

  // eslint-disable-next-line no-empty-pattern -- Playwright reads fixtures from a destructured first argument; this hook needs none
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== MATRIX_PROJECT, 'one project');
    test.skip(sinceQuestion === undefined, 'no question with brands');
  });

  async function expectSinceLines(page: Page, label: QuestionLabel): Promise<void> {
    for (const brand of label.brandSupport) {
      const row = page.locator(`[data-brand-row][aria-label="${brand.nameKo}"]`);
      const line = row.locator('[data-brand-since]');
      const expected = brandSinceLine(brand.starts, surfaceName);
      if (expected === null) {
        await expect(line, brand.nameKo).toHaveCount(0);
        continue;
      }
      await expect(line, brand.nameKo).toHaveCount(1);
      await expect(line).toContainText(`${expected} 자체 계산`);
      await expect(line).not.toContainText('최소');
      const follows = await line.evaluate(
        (element) => element.previousElementSibling?.matches('.brand__who') ?? false,
      );
      expect(follows, brand.nameKo).toBe(true);
      for (const item of await row.locator('[data-brand-pages] li').all()) {
        const url = (await item.locator('a').first().getAttribute('href')) ?? '';
        const tag = arrivalTagFor(url, [{ name: brand.nameKo, starts: brand.starts }], surfaceName);
        const shown = item.locator('[data-arrival-tag]');
        if (tag === null) await expect(shown).toHaveCount(0);
        else await expect(shown).toHaveText(tag);
      }
    }
    await expect(page.locator('[data-brand-row] [data-since-notes]')).toHaveCount(0);
    expect(await page.locator('[data-since-notes]').count()).toBeLessThanOrEqual(1);
    if (label.questionSlug !== FIXTURE_CASE.slug) return;
    const row = page.locator(`[data-brand-row][aria-label="${FIXTURE_CASE.brand}"]`);
    await expect(row.locator('[data-brand-since]')).toHaveText(FIXTURE_CASE.line);
    await expect(row.locator('[data-brand-since] [data-derived-note]')).toHaveAttribute(
      'href',
      '/about/#since',
    );
    const tagged = page.locator(`[data-source-url="${FIXTURE_CASE.page}"] [data-arrival-tag]`);
    await expect(tagged).toHaveText([FIXTURE_CASE.tag]);
    await expect(
      row.locator(`[data-brand-pages] li:has(a[href="${FIXTURE_CASE.page}"]) [data-arrival-tag]`),
    ).toHaveText(FIXTURE_CASE.tag);
  }

  test('each brand row has one since line under "말한 AI" and the arrival pages carry the tag', async ({
    page,
  }) => {
    if (sinceQuestion === undefined) return;
    await page.goto(`/q/${sinceQuestion.questionSlug}/`);
    await expectSinceLines(page, sinceQuestion);
  });

  test('scripts off shows the same lines', async ({ browser }) => {
    if (sinceQuestion === undefined) return;
    const { page, close } = await openPage(browser, { viewport: PHONE, javaScriptEnabled: false });
    await page.goto(`/q/${sinceQuestion.questionSlug}/`);
    await expectSinceLines(page, sinceQuestion);
    await close();
  });
});
