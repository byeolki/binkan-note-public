import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { DerivedSite, QuestionLabel } from '../../src/contracts/types.ts';
import { GENRANK_CITED_PATH } from '../../src/components/genrank-cited-view.ts';
import { landingChips } from '../../src/components/landing-result.ts';
import { ONE_LIST_PATH } from '../../src/components/one-list-view.ts';
import { buildSite } from './astro-build.ts';
import { serveFrom } from './serve-dir.ts';

/*
 * Every standalone link or control on a phone has a tap area at least 44px high. A link inside a
 * running sentence is exempt (WCAG 2.5.8 inline exception): one whose block has text of its own on
 * the same line. The height is measured by hit testing down the middle of the target, so a padded
 * row and a pseudo-element hit area both count, and a neighbour drawn over it does not. Routes come
 * from the built dist/, so the check runs on the fixture build and on a real-data build alike.
 */

const MATRIX_PROJECT = 'desktop-1280';
const DIST = 'dist';
const MIN_TARGET = 44;
// Hit testing runs in quarter pixels; a box edge on a fractional pixel may lose up to half a pixel.
const ROUNDING = 0.5;
// 360 is the commonest Android width; a 44px row on a fractional pixel there reads 43.5px.
const WIDTHS = [320, 360, 390];
const SWEEP_TIMEOUT_MS = 300_000;

function questionPages(): { route: string; html: string }[] {
  const root = join(DIST, 'q');
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, 'index.html')))
    .map((entry) => ({
      route: `/q/${entry.name}/`,
      html: readFileSync(join(root, entry.name, 'index.html'), 'utf8'),
    }));
}

/** Every built category page: its deep link under the title is a target of its own. */
function categoryRoutes(): string[] {
  const root = join(DIST, 'c');
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, 'index.html')))
    .map((entry) => `/c/${entry.name}/`);
}

/**
 * The landing, /about, /changes, /copied, the GenRank-cited page, the question pages that between
 * them show every step kind, the steady block and the check-record buttons, and every category page.
 */
function sweepRoutes(): string[] {
  const questions = questionPages();
  const firstWith = (marker: string): string[] => {
    const found = questions.find(({ html }) => html.includes(marker));
    return found === undefined ? [] : [found.route];
  };
  const picked = [
    ...questions.slice(0, 1).map(({ route }) => route),
    ...firstWith('data-rival-what'),
    ...firstWith('data-toggle-what'),
    ...firstWith('data-step="most_cited_pages"'),
    ...firstWith('data-block="steady"'),
    ...firstWith('data-seen-url'),
  ];
  return [
    '/',
    '/about/',
    '/changes/',
    '/copied/',
    GENRANK_CITED_PATH,
    ONE_LIST_PATH,
    ...new Set(picked),
    ...categoryRoutes(),
  ];
}

/** Runs in the page: each visible standalone target under the minimum, with its hit height. */
function smallTargets(minTarget: number): string[] {
  const SELECTOR = 'a[href], button, summary, input, select, [role="button"]';
  const PROBE_RANGE = 40;
  const STEP = 0.25;
  const isVisible = (el: Element): boolean => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return (
      rect.width > 1 &&
      rect.height > 1 &&
      style.visibility !== 'hidden' &&
      el.closest('[hidden], [aria-hidden="true"], .sr') === null
    );
  };
  const blockOf = (el: Element): Element => {
    let node: Element | null = el.parentElement;
    while (node !== null) {
      const display = getComputedStyle(node).display;
      if (!display.startsWith('inline') && display !== 'contents') return node;
      node = node.parentElement;
    }
    return document.body;
  };
  /** A text node of the target's block, outside the target, drawn on the target's line. */
  const sharesLineWithText = (el: Element): boolean => {
    const rect = el.getBoundingClientRect();
    const walker = document.createTreeWalker(blockOf(el), NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (el.contains(node) || (node.textContent ?? '').trim() === '') continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const line of range.getClientRects()) {
        const overlap = Math.min(line.bottom, rect.bottom) - Math.max(line.top, rect.top);
        if (overlap > line.height / 2) return true;
      }
    }
    return false;
  };
  const hitHeight = (el: Element): number => {
    // The skip link is drawn off-screen until a keyboard focuses it, so it is measured focused.
    if (el instanceof HTMLElement && el.matches('.skip-link')) el.focus();
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    const rect = el.getBoundingClientRect();
    const x = Math.min(Math.max(rect.left + rect.width / 2, 0), window.innerWidth - 1);
    const middle = rect.top + rect.height / 2;
    const hits = (y: number): boolean => {
      const hit = document.elementFromPoint(x, y);
      return hit !== null && (hit === el || el.contains(hit));
    };
    let top = middle;
    while (top > middle - PROBE_RANGE && hits(top - STEP)) top -= STEP;
    let bottom = middle;
    while (bottom < middle + PROBE_RANGE && hits(bottom + STEP)) bottom += STEP;
    const height = hits(middle) ? bottom - top + STEP : 0;
    if (el instanceof HTMLElement) el.blur();
    return height;
  };
  const describe = (el: Element): string => {
    const label = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40);
    const marks = [...el.classList].map((name) => `.${name}`).join('');
    const parent = el.parentElement?.className ?? '';
    return `${el.tagName.toLowerCase()}${marks} in .${parent} "${label}"`;
  };
  // Folded rows are targets too once opened, and a closed fold's content cannot be hit tested.
  for (const fold of document.querySelectorAll('details')) fold.open = true;
  return [...document.querySelectorAll(SELECTOR)]
    .filter((el) => isVisible(el) && !sharesLineWithText(el))
    .flatMap((el) => {
      const height = hitHeight(el);
      return height >= minTarget ? [] : [`${describe(el)} ${height.toFixed(2)}px`];
    });
}

/** The pages whose every link is tapped at its centre and edges, category pages included. */
function tapRoutes(): string[] {
  const questions = questionPages();
  const withToggle = questions.find(({ html }) => html.includes('data-toggle-what'));
  const question = withToggle ?? questions[0];
  return [
    '/',
    '/about/',
    '/changes/',
    '/copied/',
    ONE_LIST_PATH,
    ...(question === undefined ? [] : [question.route]),
    ...categoryRoutes(),
  ];
}

/**
 * Runs in the page: every visible link whose own box, tapped at its centre or near any of its four
 * edges, opens something else. Each line box of a wrapped link is tapped on its own, so a grown hit
 * area of a neighbour that covers part of the text is caught too.
 */
function stolenTaps(): string[] {
  // An edge tap lands this far inside the box: a finger's edge, not the anti-aliased last pixel.
  const EDGE_INSET = 1;
  const describe = (el: Element): string => {
    const label = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40);
    return `a.${[...el.classList].join('.')} in .${el.parentElement?.className ?? ''} "${label}"`;
  };
  const sideEdge = (where: string): boolean => where === 'left' || where === 'right';
  const isShown = (el: Element): boolean =>
    getComputedStyle(el).visibility !== 'hidden' &&
    el.closest('[hidden], [aria-hidden="true"], .sr') === null;
  for (const fold of document.querySelectorAll('details')) fold.open = true;
  const stolen: string[] = [];
  for (const link of document.querySelectorAll('a[href]')) {
    if (!isShown(link)) continue;
    if (link instanceof HTMLElement && link.matches('.skip-link')) link.focus();
    for (const [index] of [...link.getClientRects()].entries()) {
      // Measured again after each scroll, since the boxes move with the page.
      link.scrollIntoView({ block: 'center', inline: 'nearest' });
      const box = link.getClientRects()[index];
      if (box === undefined || box.width < 1 || box.height < 1) continue;
      window.scrollBy(0, box.top + box.height / 2 - window.innerHeight / 2);
      const moved = link.getClientRects()[index];
      if (moved === undefined) continue;
      const clampX = (x: number): number => Math.min(Math.max(x, 0), window.innerWidth - 1);
      const centreX = clampX(moved.left + moved.width / 2);
      const centreY = moved.top + moved.height / 2;
      const points: [string, number, number][] = [
        ['centre', centreX, centreY],
        ['top', centreX, moved.top + EDGE_INSET],
        ['bottom', centreX, moved.bottom - EDGE_INSET],
        ['left', clampX(moved.left + EDGE_INSET), centreY],
        ['right', clampX(moved.right - EDGE_INSET), centreY],
      ];
      for (const [where, x, y] of points) {
        const hit = document.elementFromPoint(x, y);
        if (hit !== null && (hit === link || link.contains(hit))) continue;
        const other = hit?.closest('a[href], button, summary');
        // A side edge may fall on the sub-pixel gap beside an inline box; only a tap that opens
        // another target counts there.
        if (sideEdge(where) && (other === null || other === undefined)) continue;
        const taken =
          other === null || other === undefined ? (hit?.tagName ?? 'nothing') : describe(other);
        stolen.push(`${describe(link)} line ${String(index + 1)} ${where} -> ${taken}`);
      }
    }
    if (link instanceof HTMLElement) link.blur();
  }
  return stolen;
}

test.describe('tap targets on phones', () => {
  for (const width of WIDTHS) {
    test(`every link takes the taps on its own text at ${String(width)} @data-smoke`, async ({
      browser,
    }, testInfo) => {
      test.skip(testInfo.project.name !== MATRIX_PROJECT, 'sets its own viewport');
      test.setTimeout(SWEEP_TIMEOUT_MS);
      const context = await browser.newContext({ viewport: { width, height: 800 } });
      const page = await context.newPage();
      const stolen: string[] = [];
      for (const route of tapRoutes()) {
        await page.goto(route);
        for (const miss of await page.evaluate(stolenTaps)) stolen.push(`${route} ${miss}`);
      }
      await context.close();
      expect(stolen).toEqual([]);
    });
  }

  for (const width of WIDTHS) {
    test(`every standalone target is at least 44px high at ${String(width)} @data-smoke`, async ({
      browser,
    }, testInfo) => {
      test.skip(testInfo.project.name !== MATRIX_PROJECT, 'sets its own viewport');
      test.setTimeout(SWEEP_TIMEOUT_MS);
      const context = await browser.newContext({ viewport: { width, height: 800 } });
      const page = await context.newPage();
      const small: string[] = [];
      for (const route of sweepRoutes()) {
        await page.goto(route);
        for (const target of await page.evaluate(smallTargets, MIN_TARGET - ROUNDING)) {
          small.push(`${route} ${target}`);
        }
      }
      await context.close();
      expect(small).toEqual([]);
    });
  }
});

/*
 * The brand rows and step 1 carry brand names and cited-page titles as they come. This build makes
 * both long (a spaced name with a bracket, an unbroken name, a long title and an unbroken title)
 * on a question with two brands and a page without a label, the landing's first question when it
 * qualifies, and sweeps that page and the landing's two-brand line with every fold open at each
 * phone width.
 */
const LONG_NAMES = [
  '코웨이 비렉스 (안마의자 브랜드) 프리미엄 하이브리드 스프링 매트리스',
  '슬립랩하이브리드스프링매트리스공방본점직영온라인스토어',
];
const LONG_TITLES = [
  '매트리스 고르는 법 총정리: 스프링, 메모리폼, 라텍스 차이와 허리 통증별 추천 기준, 실제 3개월 사용 후기까지 한 번에 정리했어요',
  '자취방매트리스바꾼후기슈퍼싱글퀸사이즈비교하이브리드스프링매트리스구매가이드',
];
const LONG_TEXT_WIDTHS = [320, 360, 390];

function withLongText(
  site: DerivedSite,
): { site: DerivedSite; slug: string; isOnLanding: boolean } | null {
  const audit = site.audit;
  const qualifies = (label: QuestionLabel): boolean =>
    label.brandSupport.length >= 2 &&
    label.brandSupport.some((brand) => brand.counts.noTextLabel > 0);
  // The landing's first result shows the same brands in its two-brand line, so it goes first.
  const landingQuestion = audit === undefined ? undefined : landingChips(audit)[0]?.question;
  const target =
    landingQuestion !== undefined && qualifies(landingQuestion)
      ? landingQuestion
      : audit?.questions.find(qualifies);
  if (audit === undefined || target === undefined) return null;
  const questions = audit.questions.map((label) =>
    label !== target
      ? label
      : {
          ...label,
          brandSupport: label.brandSupport.map((brand, index) => ({
            ...brand,
            nameKo: LONG_NAMES[index % LONG_NAMES.length] ?? brand.nameKo,
          })),
          sources: label.sources.map((source, index) => ({
            ...source,
            title: LONG_TITLES[index % LONG_TITLES.length] ?? source.title,
          })),
        },
  );
  return {
    site: { ...site, audit: { ...audit, questions } },
    slug: target.questionSlug,
    isOnLanding: target === landingQuestion,
  };
}

/** Every fold open, then the targets under 44px and any sideways scroll, each as a problem line. */
async function sweepOpen(page: Page, where: string): Promise<string[]> {
  await page.evaluate(() => {
    for (const fold of document.querySelectorAll('details')) fold.open = true;
  });
  const problems = (await page.evaluate(smallTargets, MIN_TARGET - ROUNDING)).map(
    (target) => `${where} ${target}`,
  );
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  if (overflow > 0) problems.push(`${where} scrolls sideways +${String(overflow)}px`);
  return problems;
}

test.describe('long brand names and page titles on phones', () => {
  test('the brand rows, step 1 and the landing two-brand line hold with folds open: no sideways scroll, 44px targets', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== MATRIX_PROJECT, 'sets its own viewport');
    test.setTimeout(SWEEP_TIMEOUT_MS);
    const site = JSON.parse(
      readFileSync('fixtures/snapshot/site-derived.json', 'utf8'),
    ) as DerivedSite;
    const variant = withLongText(site);
    test.skip(variant === null, 'no question with two brands and a page without a label');
    if (variant === null) return;
    const dir = mkdtempSync(join(tmpdir(), 'bn-long-text-'));
    try {
      const siteJson = join(dir, 'site.json');
      writeFileSync(siteJson, JSON.stringify(variant.site));
      const outDir = join(dir, 'dist');
      buildSite(siteJson, outDir);
      const problems: string[] = [];
      for (const width of LONG_TEXT_WIDTHS) {
        const context = await browser.newContext({ viewport: { width, height: 800 } });
        const page = await context.newPage();
        await serveFrom(page, outDir);
        await page.goto(`http://long-text.test/q/${variant.slug}/`);
        await expect(
          page.locator('[data-brand-row]', { hasText: LONG_NAMES[0] ?? '' }),
        ).toHaveCount(1);
        problems.push(...(await sweepOpen(page, `${String(width)} question`)));
        if (variant.isOnLanding) {
          await page.goto('http://long-text.test/');
          // The brands sit right under the action bar, outside the result's disclosure.
          await expect(page.locator('[data-lead-brands]:visible')).toContainText(
            LONG_NAMES[0] ?? '',
          );
          problems.push(...(await sweepOpen(page, `${String(width)} landing`)));
        }
        await context.close();
      }
      expect(problems).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

/*
 * A lead brand that no read page names carries a note under its link (LandingResult.astro). The
 * fixture's landing brands are all named, and its counts must match its pages, so the test writes
 * that markup into the first lead brand of the built landing: a long name, which takes two lines
 * and fills the link's 44px box, without its count, and the longest note under it.
 */
const NOTE_PARTS = ['읽은 곳엔 이름 없음', '못 읽은 곳 12'];

function addNoteUnderLongName([name, parts]: [string, string[]]): boolean {
  const item = document.querySelector('[data-lead-brands] [data-lead-brand-item]');
  const nameEl = item?.querySelector('.result__brand-name');
  if (item === null || item === undefined || nameEl === null || nameEl === undefined) return false;
  nameEl.textContent = name;
  item.querySelector('.result__brand-n')?.remove();
  const note = document.createElement('span');
  note.className = 'result__brand-note';
  parts.forEach((part, index) => {
    if (index > 0) note.append(' · ');
    const piece = document.createElement('span');
    piece.className = 'nowrap';
    piece.textContent = part;
    note.append(piece);
  });
  item.append(note);
  return true;
}

/** Runs in the page: each lead brand whose note's text starts above its name's last text line. */
function notesOverNames(): string[] {
  // Content areas include the font's descender room, which Hangul ink does not reach.
  const DESCENDER_ROOM = 2;
  const textRects = (el: Element | null): DOMRect[] => {
    if (el === null) return [];
    const range = document.createRange();
    range.selectNodeContents(el);
    return [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
  };
  return [...document.querySelectorAll('[data-lead-brands] [data-lead-brand-item]')]
    .filter((item) => item.checkVisibility() && item.getClientRects().length > 0)
    .flatMap((item) => {
      const nameBottom = Math.max(
        ...textRects(item.querySelector('.result__brand-name')).map((rect) => rect.bottom),
      );
      const noteTop = Math.min(
        ...textRects(item.querySelector('.result__brand-note')).map((rect) => rect.top),
      );
      if (!Number.isFinite(nameBottom) || !Number.isFinite(noteTop)) return [];
      const overlap = nameBottom - noteTop;
      return overlap > DESCENDER_ROOM ? [`note over its name by ${overlap.toFixed(2)}px`] : [];
    });
}

test.describe('lead brands with a note on phones', () => {
  test('a note under a two-line brand name leaves the name readable and every tap to the link', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== MATRIX_PROJECT, 'sets its own viewport');
    const problems: string[] = [];
    for (const width of LONG_TEXT_WIDTHS) {
      const context = await browser.newContext({ viewport: { width, height: 800 } });
      const page = await context.newPage();
      await page.goto('/');
      const hasBrand = await page.evaluate(addNoteUnderLongName, [
        LONG_NAMES[0] ?? '',
        NOTE_PARTS,
      ] as [string, string[]]);
      test.skip(!hasBrand, 'the landing shows no lead brand');
      const at = `${String(width)} landing`;
      problems.push(...(await page.evaluate(notesOverNames)).map((miss) => `${at} ${miss}`));
      problems.push(
        ...(await page.evaluate(stolenTaps))
          .filter((miss) => miss.includes('result__brand'))
          .map((miss) => `${at} ${miss}`),
      );
      await context.close();
    }
    expect(problems).toEqual([]);
  });
});

/*
 * The action bar's second slot holds the watch button before the final edition and the link to the
 * question search on it; either is a full button row at the narrowest phone width.
 */
test.describe('the action bar second slot at 320', () => {
  test('is at least 44px tall in either mode', async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== MATRIX_PROJECT, 'sets its own viewport');
    const context = await browser.newContext({ viewport: { width: 320, height: 844 } });
    const page = await context.newPage();
    await page.goto('/');
    const second = page.locator(
      '[data-result]:visible [data-block="actions"] > :is([data-watch-button], [data-other-question])',
    );
    await expect(second).toHaveCount(1);
    const box = await second.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(MIN_TARGET - ROUNDING);
    await context.close();
  });
});
