import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { QuestionAgreement, QuestionLabel, SiteAudit } from '../../src/contracts/types.ts';
import { answersByEvidence, resolveAudit, surfaceLabel } from '../../src/components/audit-data.ts';
import { loadSite } from '../../src/components/site-data.ts';
import { editionLabelFor, withObject, withSubject, withTopic } from '../../src/components/copy.ts';
import { shortDate } from '../../src/components/label-copy.ts';
import { leadBrands } from '../../src/components/landing-brands.ts';
import {
  editionWeekOnlyLine,
  footprintLinkText,
  footprintNote,
  footprintRecord,
  footprintSentence,
  readNote,
  recordWindow,
  sourceRecord,
  sourceRowPath,
  weeksCountLine,
} from '../../src/components/cited-weeks-view.ts';
import { landingFinding } from '../../src/components/landing-finding.ts';
import {
  ANSWER_WORDS_MEANING_NOTE,
  ANSWER_WORDS_TERM,
  answerWords,
  answerWordsLine,
  landingFact,
  silentAllLine,
} from '../../src/components/answer-words.ts';
import { allPageMeta } from '../../src/og/page-meta.ts';
import {
  agreementLine,
  agreementShortLine,
  groupedCount,
  sharedState,
} from '../../src/components/agreement-view.ts';
import { ZERO_CHECKS, hasZeroCheck } from '../../src/components/shared-zero-checks.ts';
import { steadySentence } from '../../src/components/steady-view.ts';
import {
  aboutOwnCitedTotals,
  brandOwnCitedLine,
  chipOwnCited,
  landingOwnCitedLine,
  landingOwnCitedText,
} from '../../src/components/own-cited-view.ts';
import {
  bestDisclosedPair,
  chipAgreements,
  landingChips,
  leadQuote,
  namedAgreementLine,
  pairExcerpt,
  quotedScene,
} from '../../src/components/landing-result.ts';
import {
  bareFloorCounts,
  bareFloorCountsInText,
  cardText,
  distFileOf,
  pageFloors,
  questionRowSlugs,
  routeOf,
} from './lower-bounds.ts';
import { htmlText } from './html-text.ts';
import {
  findSources,
  findTargets,
  leadQuoteUrl,
  type FindTarget,
} from '../../src/components/find-view.ts';
import { questionLabelPath } from '../../src/components/routes.ts';
import { landingCheck } from '../../src/components/landing-check.ts';
import { keptLine } from '../../src/components/kept-names-view.ts';
import { SEEN_PREFIX, checkOutcomeLine } from '../../src/components/page-seen.ts';
import { ONE_LIST_CHECKS } from '../../src/components/one-list-checks.ts';
import {
  answerOneListLine,
  caseAnchor,
  categoryOneListLine,
  chipOneLists,
  MIN_LISTED_BRANDS,
  landingOneListSentence,
  oneListCount,
  oneListLede,
  routeCases,
} from '../../src/components/one-list-view.ts';

/*
 * Data-agnostic smoke checks: they run against any build, fixture or real store, so they read
 * routes and labels from the served pages (or the built dist/ they are served from) instead of
 * hard-coded slugs. The lower-bound check reads the derived site the build read, from the same
 * DATA_DIR or SITE_JSON environment. The refresh workflow selects them with `--grep @data-smoke`
 * before each deploy.
 */

const ATTRIBUTION = '출처: GenRank.com';
const surfaceName = (id: string): string => surfaceLabel(loadSite(process.env).surfaces, id);
const EDITION_PATTERN = /\d{4}년 \d{1,2}월 \d{1,2}일 에디션/;
const DERIVED_SOURCE = '자체 계산';
const MISSING_PATH = '/no-such-page-for-smoke/';
const PHONE = { width: 390, height: 844 };
const NARROW = { width: 320, height: 720 };
const DIST = 'dist';
const FEED = 'rss.xml';
const SWEEP_TIMEOUT_MS = 600_000;
const PHONE_WIDTHS = [320, 360, 390] as const;
const SWEEP_PROJECT = 'desktop-1280';
// A 200% text size on a 16px default, as large text on a phone sets it.
const LARGE_TEXT_ROOT = '200%';
const LARGE_TEXT_DEFAULT_PX = 32;
const PINNED_PROBE_SCROLL_PX = 300;
// Enough to name every box that sticks out on one page, not only the first few.
const OVERFLOW_CULPRITS_LISTED = 20;
// Tall enough in em to keep a pinned bar, but narrow enough in em that its buttons take two rows.
const LARGE_TEXT_TALL_PHONE = { width: 390, height: 1000 };
const ANSWER_WORDS_SAMPLE = 6;
const CITED_WEEKS_SAMPLE = 8;
const AGREEMENT_BASE_TIMEOUT_MS = 30_000;
const AGREEMENT_PAGE_TIMEOUT_MS = 2_000;

/** Every built HTML file under dist/, as a path relative to it. */
function builtHtmlFiles(dir = ''): string[] {
  return readdirSync(join(DIST, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = dir === '' ? entry.name : `${dir}/${entry.name}`;
    if (entry.isDirectory()) return builtHtmlFiles(path);
    return entry.name.endsWith('.html') ? [path] : [];
  });
}

/** The built pages and the feed, the files a visitor or a feed reader reads counts from. */
function builtFeedAndPages(): string[] {
  return [...builtHtmlFiles(), ...(existsSync(join(DIST, FEED)) ? [FEED] : [])];
}

async function openEveryFold(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const fold of document.querySelectorAll('details')) fold.open = true;
  });
}

const NETWORK_ERROR = /net::ERR_/u;
const RENDERER_CRASHED = /Page crashed|Target crashed/u;

/**
 * Opens a route in a long sweep, trying once more when the navigation itself fails at the
 * network layer: a static server under load can abort one of hundreds of requests, which says
 * nothing about the page. Any other error, or a second network failure, still fails the test.
 */
async function gotoInSweep(page: Page, route: string): Promise<void> {
  try {
    await page.goto(route, { waitUntil: 'load' });
  } catch (error) {
    if (!(error instanceof Error) || !NETWORK_ERROR.test(error.message)) throw error;
    await page.goto(route, { waitUntil: 'load' });
  }
}

/** Directories under `dist/<root>` that hold an index.html, as routes, `depth` levels down. */
function builtRoutes(root: string, depth: number): string[] {
  const walk = (dir: string, level: number): string[] => {
    if (level === 0) return existsSync(join(DIST, dir, 'index.html')) ? [`/${dir}/`] : [];
    const full = join(DIST, dir);
    if (!existsSync(full)) return [];
    return readdirSync(full, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap((entry) => walk(`${dir}/${entry.name}`, level - 1));
  };
  return walk(root, depth);
}

function trackForeignRequests(page: Page, baseURL: string | undefined): string[] {
  const origin = new URL(baseURL ?? 'http://127.0.0.1').origin;
  const foreign: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (url.startsWith('data:') || url.startsWith('blob:')) return;
    if (new URL(url).origin !== origin) foreign.push(url);
  });
  return foreign;
}

/**
 * How far the page scrolls sideways and, when it does, the innermost elements that stick out
 * past the viewport and are not clipped inside it, so a failure on a runner with other font
 * metrics names its cause in the log.
 */
async function sidewaysOverflow(page: Page): Promise<string | undefined> {
  return page.evaluate((limit) => {
    const root = document.documentElement;
    const overflow = root.scrollWidth - root.clientWidth;
    if (overflow <= 0) return undefined;
    const viewport = root.clientWidth;
    const pastEdge = (element: Element): boolean =>
      element.getBoundingClientRect().right > viewport + 0.5;
    // A box cut by an ancestor that clips inside the page adds no width, though its rect runs on.
    const clipped = (element: Element): boolean => {
      for (let node = element.parentElement; node && node !== root; node = node.parentElement) {
        if (getComputedStyle(node).overflowX !== 'visible' && !pastEdge(node)) return true;
      }
      return false;
    };
    const sticksOut = (element: Element): boolean => pastEdge(element) && !clipped(element);
    const describe = (element: Element): string => {
      const path: string[] = [];
      for (let node: Element | null = element; node && node !== root; node = node.parentElement) {
        const classes = [...node.classList]
          .slice(0, 2)
          .map((name) => `.${name}`)
          .join('');
        path.unshift(`${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ''}${classes}`);
      }
      const right = element.getBoundingClientRect().right.toFixed(1);
      return `${path.slice(-4).join(' > ')} right ${right}px`;
    };
    const culprits = [...document.body.querySelectorAll('*')]
      .filter((element) => sticksOut(element) && ![...element.children].some(sticksOut))
      .slice(0, limit)
      .map(describe);
    return `+${String(overflow)}px at viewport ${String(viewport)}px: ${culprits.join('; ')}`;
  }, OVERFLOW_CULPRITS_LISTED);
}

interface ActionBarRead {
  position: string;
  bottom: string;
  /** The bar's top in page coordinates at scroll 0 and after scrolling down. */
  topAtStart: number;
  topScrolled: number;
  scrolled: number;
}

/**
 * The shown action bar's computed position and offset, and its place in the page before and after
 * a scroll. A pinned bar moves with the screen, so its page top changes by the scroll; a bar in
 * its slot keeps it.
 */
async function readActionBar(page: Page): Promise<ActionBarRead | null> {
  return page.evaluate((probe) => {
    const bar = [...document.querySelectorAll('[data-block="actions"]')].find(
      (element) => element.getClientRects().length > 0,
    );
    if (bar === undefined) return null;
    const pageTop = (): number => bar.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: 0, behavior: 'instant' });
    const topAtStart = pageTop();
    window.scrollTo({ top: probe, behavior: 'instant' });
    const topScrolled = pageTop();
    const scrolled = window.scrollY;
    window.scrollTo({ top: 0, behavior: 'instant' });
    const style = getComputedStyle(bar);
    return { position: style.position, bottom: style.bottom, topAtStart, topScrolled, scrolled };
  }, PINNED_PROBE_SCROLL_PX);
}

// The page types besides the landing, the question and the category page that every build has.
const LARGE_TEXT_FIXED_ROUTES = [
  '/about/',
  '/one-list/',
  '/copied/',
  '/genrank-cited/',
  '/status/',
];

/**
 * One page of every type: the landing, the first chip's question page, the first category page
 * and the fixed pages. A fixed page the build does not hold is left out and logged.
 */
async function largeTextRoutes(page: Page): Promise<string[]> {
  await page.goto('/');
  const question = await page
    .locator('[data-result]:visible .result__q a')
    .first()
    .getAttribute('href');
  const category = await page.locator('[data-category] h3 a').first().getAttribute('href');
  expect(question).toMatch(/^\/q\//);
  expect(category).toMatch(/^\/c\//);
  const fixed = LARGE_TEXT_FIXED_ROUTES.filter((route) => {
    const built = existsSync(join(DIST, route, 'index.html'));
    if (!built) console.log(`large-text skip ${route}: not in this build`);
    return built;
  });
  return ['/', question ?? '/', category ?? '/', ...fixed];
}

interface ClippedTextRead {
  /** How many shown edition labels and sheet questions were measured. */
  editions: number;
  sheetQuestions: number;
  /** Each measured box that is cut: wider or taller than its box, or past a clipping ancestor. */
  clipped: string[];
}

/**
 * Whether every shown edition label and the sheet's question can be read whole. A box clipped
 * inside an `overflow: hidden` ancestor adds no page width, so the sideways check cannot see it;
 * this compares the box with its own scroll size and its right edge with the nearest clipping
 * ancestor's inner edge. The left edge is not read: source lines hang their first dot outside
 * their clip on purpose.
 */
async function readClippedText(page: Page): Promise<ClippedTextRead> {
  return page.evaluate(() => {
    const root = document.documentElement;
    const isShown = (element: Element): boolean =>
      element.getClientRects().length > 0 && element.checkVisibility();
    const clipRight = (element: Element): number => {
      for (let node = element.parentElement; node && node !== root; node = node.parentElement) {
        if (getComputedStyle(node).overflowX !== 'visible') {
          return node.getBoundingClientRect().left + node.clientLeft + node.clientWidth;
        }
      }
      return root.clientWidth;
    };
    const describe = (element: Element, problem: string): string => {
      const text = (element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
      return `${element.tagName.toLowerCase()}.${[...element.classList].join('.')} "${text}" ${problem}`;
    };
    const problemsOf = (element: Element): string[] => {
      const problems: string[] = [];
      if (element.scrollWidth > element.clientWidth + 1) {
        problems.push(
          `scrollWidth ${String(element.scrollWidth)} > ${String(element.clientWidth)}`,
        );
      }
      if (element.scrollHeight > element.clientHeight + 1) {
        problems.push(
          `scrollHeight ${String(element.scrollHeight)} > ${String(element.clientHeight)}`,
        );
      }
      const right = element.getBoundingClientRect().right;
      const limit = clipRight(element);
      if (right > limit + 0.5) problems.push(`right ${right.toFixed(1)} > ${limit.toFixed(1)}`);
      return problems.map((problem) => describe(element, problem));
    };
    const editions = [...document.querySelectorAll('[data-edition]')].filter(isShown);
    const questions = [...document.querySelectorAll('.sheet__name .result__q-text')].filter(
      isShown,
    );
    return {
      editions: editions.length,
      sheetQuestions: questions.length,
      clipped: [...editions, ...questions].flatMap(problemsOf),
    };
  });
}

interface LargeTextRead {
  rootSize: string;
  scrollWidth: number;
  overflow: string | undefined;
  bar: ActionBarRead | null;
  text: ClippedTextRead;
}

/** Opens a route and reads what the large-text tests check on it. */
async function readLargeText(page: Page, route: string): Promise<LargeTextRead> {
  await page.goto(route, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  const rootSize = await page.evaluate(() => getComputedStyle(document.documentElement).fontSize);
  const overflow = await sidewaysOverflow(page);
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  const bar = await readActionBar(page);
  const text = await readClippedText(page);
  return { rootSize, scrollWidth, overflow, bar, text };
}

/** Soft checks that nothing measured is cut, and that the landing gave something to measure. */
function expectWholeText(route: string, text: ClippedTextRead): void {
  expect.soft(text.clipped, `${route} cut edition labels or sheet question`).toEqual([]);
  if (route !== '/') return;
  expect.soft(text.editions, `${route} edition labels measured`).toBeGreaterThan(0);
  expect.soft(text.sheetQuestions, `${route} sheet questions measured`).toBeGreaterThan(0);
}

async function expectSourcedPage(page: Page, path: string): Promise<void> {
  const response = await page.goto(path);
  expect(response?.status(), path).toBe(200);
  await expect(page.locator('.site-header')).not.toContainText(ATTRIBUTION);
  await expect(page.getByTestId('footer-source')).toContainText(ATTRIBUTION);
  await expect(page.getByTestId('footer-source')).toContainText(EDITION_PATTERN);
  for (const line of await page.locator('[data-source-line]').allTextContents()) {
    expect(line, path).toContain(ATTRIBUTION);
    expect(line, path).toMatch(EDITION_PATTERN);
  }
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(0);
}

const README_FIRST_SECTION = '\n## 실행 방법';

/** The README's lead: everything before its first section, which holds the numbered findings. */
function readmeLead(readme: string): string {
  const end = readme.indexOf(README_FIRST_SECTION);
  if (end === -1) throw new Error(`README.md has no "${README_FIRST_SECTION.trim()}" section`);
  return readme.slice(0, end);
}

/**
 * The README's start week example, from the first chip's landing check line: the question, the
 * service and brand of that line's start, its week and how many of the block's rows came with it.
 */
function readmeStartExample(audit: SiteAudit): string | undefined {
  const chip = landingChips(audit)[0];
  if (chip === undefined) return undefined;
  const start = landingCheck(chip.question, surfaceName)?.start;
  if (start === undefined || start === null) return undefined;
  const brand = leadBrands(chip.question)?.brands.find((item) => item.entityId === start.entityId);
  if (brand === undefined) return undefined;
  const entry = chip.question.brandSupport
    .find((item) => item.entityId === start.entityId)
    ?.starts?.find(
      (item) =>
        item.startWeek !== null &&
        start.urls.every((url) => item.arrivalUrls.includes(url)) &&
        start.sentence.startsWith(
          `${withTopic(brand.name)} ${withSubject(surfaceName(item.surfaceId))} `,
        ),
    );
  if (entry === undefined || entry.startWeek === null) return undefined;
  return `'${chip.question.questionText}'에서 ${withSubject(surfaceName(entry.surfaceId))} ${withObject(brand.name)} 처음 꼽은 ${shortDate(entry.startWeek)} 주에 이름이 나온 글 ${String(start.urls.length)}곳도 처음 인용했습니다`;
}

interface DrawnFigure {
  sentence: string;
  rows: { ticks: number; drawn: number }[];
  ticks: { row: number; col: number; shared: boolean }[];
  joins: { col: number; from: number; to: number }[];
  hasJoinKey: boolean;
}

/** What one agreement figure on the page prints and draws, read from its markup. */
async function drawnFigure(page: Page, scope: string): Promise<DrawnFigure> {
  return page
    .locator(`${scope} [data-agree]`)
    .first()
    .evaluate((figure) => {
      const number = (el: Element, name: string): number => Number(el.getAttribute(name));
      const ticks = [...figure.querySelectorAll('rect[data-row]')].map((rect) => ({
        row: number(rect, 'data-row'),
        col: number(rect, 'data-col'),
        shared: rect.hasAttribute('data-shared'),
      }));
      return {
        sentence: figure.querySelector('[data-agree-sentence]')?.textContent.trim() ?? '',
        rows: [...figure.querySelectorAll('[data-agree-row]')].map((row, index) => ({
          ticks: number(row, 'data-agree-ticks'),
          drawn: ticks.filter((tick) => tick.row === index).length,
        })),
        ticks,
        joins: [...figure.querySelectorAll('line[data-col]')].map((line) => ({
          col: number(line, 'data-col'),
          from: number(line, 'data-from'),
          to: number(line, 'data-to'),
        })),
        hasJoinKey: figure.querySelector('[data-key="join"]') !== null,
      };
    });
}

/**
 * The figure's sentence is the derived sentence, each row draws one tick per page it cited, the
 * shared pages drawn equal the derived count, every join ends on ticks in its own slot and passes
 * only empty slots, and a flat zero appears only with a hand-check record.
 */
function expectFigureMatches(
  drawn: DrawnFigure,
  label: QuestionLabel & { agreement: QuestionAgreement },
  asked: string | null = null,
): void {
  const where = label.questionSlug;
  const { agreement } = label;
  expect(drawn.sentence, where).toBe(
    namedAgreementLine(asked, agreementLine(agreement, sharedState(label, ZERO_CHECKS))),
  );
  // The cited-page total is an exact count, so none is said plainly rather than as "0곳".
  expect(drawn.sentence, where).toContain(
    agreement.pages === 0
      ? '인용한 페이지는 없어요.'
      : `인용한 페이지 ${groupedCount(agreement.pages)}곳`,
  );
  expect(
    drawn.rows.map((row) => row.ticks),
    where,
  ).toEqual(agreement.rows.map((row) => new Set(row.pages.map((page) => page.url)).size));
  for (const row of drawn.rows) expect(row.drawn, where).toBe(row.ticks);
  const sharedTicks = drawn.ticks.filter((tick) => tick.shared).length;
  expect(sharedTicks >= 2 * agreement.sharedPages.k, where).toBe(true);
  if (drawn.joins.length > 0) {
    expect(new Set(drawn.joins.map((join) => join.col)).size, where).toBe(agreement.sharedPages.k);
    expect(drawn.hasJoinKey, where).toBe(true);
  }
  const at = (row: number, col: number): boolean =>
    drawn.ticks.some((tick) => tick.row === row && tick.col === col);
  for (const join of drawn.joins) {
    expect(at(join.from, join.col) && at(join.to, join.col), `${where} join ends`).toBe(true);
    for (let row = join.from + 1; row < join.to; row += 1) {
      expect(at(row, join.col), `${where} join crosses row ${String(row)}`).toBe(false);
    }
  }
  if (drawn.sentence.includes('페이지는 0곳이에요')) {
    expect(agreement.possibleTwinPages, where).toBe(0);
    expect(
      hasZeroCheck(ZERO_CHECKS, {
        week: label.week,
        questionSlug: label.questionSlug,
        pages: agreement.pages,
      }),
      `${where} prints 0곳 without a hand check`,
    ).toBe(true);
  }
}

test.describe('real-data smoke', () => {
  test('landing leads with a finished result and the headline fact @data-smoke', async ({
    page,
    baseURL,
  }) => {
    const foreign = trackForeignRequests(page, baseURL);
    await expectSourcedPage(page, '/');
    await expect(page.getByTestId('headline-fact')).toContainText('최소');
    await expect(page.locator('[data-result]:visible .result__q a').first()).toHaveAttribute(
      'href',
      /^\/q\//,
    );
    await expect(page.locator('[data-source-line]').first()).toContainText(DERIVED_SOURCE);
    expect(foreign).toEqual([]);
  });

  // Pixel positions are gated on the fixture build (landing.spec). On real data a new edition's
  // two-line question or longer brand must not hold the deploy back, so this checks only that the
  // phone result shows its question and its primary action; the positions are logged by the first
  // screen measurement in landing.spec.
  test('a phone result shows its question and its primary action @data-smoke', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/');
    // The chip's label table beside the result carries the same data-result key.
    const result = page.locator('article[data-result]:visible');
    await expect(result).toHaveCount(1);
    await expect(result.locator('.result__q')).toBeVisible();
    await expect(
      result.locator('[data-find-open], [data-block="actions"] > [data-todo-link]').first(),
    ).toBeVisible();
    // With a find button the to-do link waits in the disclosure; it is there either way.
    await expect(result.locator('[data-todo-link]')).toHaveCount(1);
    await expect(result.locator('[data-todo-link]')).toHaveAttribute('href', /^\/q\/.+#todo$/u);
  });

  test('every chip result states the edition-wide fact from the audit over its own source line @data-smoke', async ({
    page,
  }) => {
    const audit = resolveAudit(loadSite(process.env), process.env);
    test.skip(audit === undefined, 'no audit in this build');
    if (audit === undefined) return;
    const fact = landingFact(audit.headline.answersSilentOnDisclosure, audit.questions.length);
    console.log(`landing fact ${fact?.sentence ?? 'none'}`);
    await page.setViewportSize(PHONE);
    await page.goto('/');
    for (const chip of landingChips(audit)) {
      const block = page.locator(`[data-result="${chip.categoryKey}"] [data-block="fact"]`);
      if (fact === null) {
        await expect(block, chip.categoryKey).toHaveCount(0);
        continue;
      }
      await expect(block.locator('.small-label'), chip.categoryKey).toHaveText(
        `질문 ${String(audit.questions.length)}개 전체에서`,
      );
      const text = (await block.locator('[data-fact-line]').textContent())
        ?.replace(/\s+/gu, ' ')
        .trim();
      expect(text, chip.categoryKey).toBe(fact.sentence);
      expect(text, chip.categoryKey).toMatch(/\d+개 중 최소 \d+개/u);
      await expect(block.locator('[data-fact-words]'), chip.categoryKey).toHaveAttribute(
        'href',
        '/about/#answer-words',
      );
      const source = block.locator('[data-fact-line] ~ [data-source-line]');
      await expect(source, chip.categoryKey).toContainText(ATTRIBUTION);
      await expect(source, chip.categoryKey).toContainText(EDITION_PATTERN);
      await expect(source, chip.categoryKey).toContainText(/자체\s계산/u);
    }
  });

  test('every chip result leads with its disclosed pages and, with a pair, the struck sentence @data-smoke', async ({
    page,
  }) => {
    const audit = resolveAudit(loadSite(process.env), process.env);
    test.skip(audit === undefined, 'no audit in this build');
    if (audit === undefined) return;
    await page.setViewportSize(PHONE);
    await page.goto('/');
    for (const chip of landingChips(audit)) {
      const { n, k } = chip.question.counts.disclosedPages;
      const result = page.locator(`[data-result="${chip.categoryKey}"]`);
      expect(k, chip.name).toBeGreaterThan(0);
      await expect(result.locator('[data-block="count"]')).toContainText(
        `인용 페이지 ${String(n)}곳 중 최소 ${String(k)}곳에 표시`,
      );
      const pair = bestDisclosedPair(chip.question);
      // The page renders the comparison from the excerpt, which needs an answer sentence holding the pair.
      const excerpt = pair === undefined ? undefined : pairExcerpt(chip.question, pair);
      const hasPair = excerpt !== undefined;
      // With a line to find, the quote line names the button's first page.
      const hasQuote =
        leadQuote(chip.question, quotedScene(excerpt)) !== undefined ||
        findSources(chip.question, null).length > 0;
      await expect(result.locator('[data-lead-quote]')).toHaveCount(hasQuote ? 1 : 0);
      await expect(result.locator('[data-exhibit] [data-struck]')).toHaveCount(hasPair ? 1 : 0);
      await expect(result.locator('[data-exhibit-toggle]')).toHaveCount(hasPair ? 1 : 0);
    }
  });

  test('every chip with a line to find carries it, and each line is the one its question page lists for that page @data-smoke', async ({
    page,
  }) => {
    const site = loadSite(process.env);
    const audit = resolveAudit(site, process.env);
    test.skip(audit === undefined, 'no audit in this build');
    if (audit === undefined) return;
    await page.goto('/');
    const carried = new Map<string, FindTarget[]>();
    for (const chip of landingChips(audit)) {
      const result = page.locator(`article[data-result="${chip.categoryKey}"]`);
      // A chip whose cited pages hold no quoted line keeps the plain to-do row.
      const hasTarget =
        findTargets(chip.question, leadQuoteUrl(chip.question), site.surfaces, site.manifest.weeks)
          .length > 0;
      await expect(result.locator('[data-find-open]'), chip.name).toHaveCount(hasTarget ? 1 : 0);
      if (!hasTarget) continue;
      const targets = JSON.parse(
        (await result.locator('[data-find-targets]').textContent()) ?? '[]',
      ) as FindTarget[];
      expect(targets.length, chip.name).toBeGreaterThan(0);
      await expect(result.locator('[data-find-open]')).toHaveAttribute(
        'href',
        targets[0]?.url ?? '',
      );
      carried.set(chip.question.questionSlug, targets);
    }
    for (const [slug, targets] of carried) {
      await page.goto(questionLabelPath(slug));
      for (const target of targets) {
        const listed = await page
          .locator(`li[data-source-url="${target.url}"] q.disclosure-quote`)
          .allTextContents();
        expect(
          listed.map((text) => text.trim()),
          `${slug} ${target.url}`,
        ).toContain(target.quote);
      }
    }
  });

  test('the question pages with a line to find, and only those, carry the find button @data-smoke', () => {
    const site = loadSite(process.env);
    const audit = resolveAudit(site, process.env);
    test.skip(audit === undefined, 'no audit in this build');
    if (audit === undefined) return;
    const expected = audit.questions
      .filter(
        (label) =>
          findTargets(label, leadQuoteUrl(label), site.surfaces, site.manifest.weeks).length > 0,
      )
      .map((label) => label.questionSlug)
      .sort();
    const carrying = audit.questions
      .filter((label) =>
        readFileSync(join(DIST, 'q', label.questionSlug, 'index.html'), 'utf8').includes(
          'data-find-open',
        ),
      )
      .map((label) => label.questionSlug)
      .sort();
    expect(carrying).toEqual(expected);
    console.log(
      `find-button questions ${String(carrying.length)} of ${String(audit.questions.length)}`,
    );
  });

  test('every landing result and question row has its GenRank question link @data-smoke', async ({
    page,
  }) => {
    await page.goto('/');
    for (const block of await page.locator('[data-result] .result__q, [data-question-row]').all()) {
      await expect(block.locator('a.gr')).toHaveAttribute(
        'href',
        /^https:\/\/www\.genrank\.com\/ko-kr\/q\//,
      );
    }
  });

  test('the first question row opens a label page with answers and sources @data-smoke', async ({
    page,
  }) => {
    await page.goto('/');
    const href = await page.locator('[data-question-row] a').first().getAttribute('href');
    expect(href).toMatch(/^\/q\//);
    await expectSourcedPage(page, href ?? '/');
    await expect(page.locator('[data-label] table')).toBeVisible();
    expect(await page.locator('[data-answer]').count()).toBeGreaterThan(0);
    await expect(page.locator('[data-block="sources"]')).toBeVisible();
  });

  test('a category page lists its questions @data-smoke', async ({ page }) => {
    await page.goto('/');
    const href = await page.locator('[data-category] h3 a').first().getAttribute('href');
    expect(href).toMatch(/^\/c\//);
    await expectSourcedPage(page, href ?? '/');
    expect(await page.locator('[data-question-row]').count()).toBeGreaterThan(0);
  });

  test('about page explains the method and shows provenance @data-smoke', async ({ page }) => {
    await expectSourcedPage(page, '/about/');
    await expect(page.locator('#rules')).toBeVisible();
    await expect(page.locator('#provenance')).toContainText('API 요청 수');
  });

  // Titles, hosts and brand names come from third-party data, so every built question and brand
  // page is swept, not a sample: one long word is enough to push a phone page sideways.
  test('no question or brand page scrolls sideways at 320 @data-smoke', async ({ browser }) => {
    test.setTimeout(SWEEP_TIMEOUT_MS);
    const routes = [...builtRoutes('q', 1), ...builtRoutes('b', 2)];
    expect(routes.length).toBeGreaterThan(0);
    const context = await browser.newContext({ viewport: NARROW });
    let page = await context.newPage();
    const overflowing: string[] = [];
    const loadAndMeasure = async (route: string): Promise<string | undefined> => {
      await gotoInSweep(page, route);
      return sidewaysOverflow(page);
    };
    for (const route of routes) {
      let overflow: string | undefined;
      try {
        overflow = await loadAndMeasure(route);
      } catch (error) {
        // One renderer reused for hundreds of pages can crash under the job's memory limit, during
        // the navigation or the measurement, which says nothing about the page; a fresh page loads
        // it once more, and a second crash fails.
        if (!(error instanceof Error) || !RENDERER_CRASHED.test(error.message)) throw error;
        await page.close();
        page = await context.newPage();
        overflow = await loadAndMeasure(route);
      }
      if (overflow !== undefined) overflowing.push(`${route} ${overflow}`);
    }
    await context.close();
    expect(overflowing).toEqual([]);
  });

  // The change fold and the source lists open on a tap, so a phone page must hold with all of
  // them open, not only as it loads.
  test('no question page scrolls sideways at 320, 360 or 390 with every fold open @data-smoke', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== SWEEP_PROJECT, 'sets its own viewports');
    test.setTimeout(SWEEP_TIMEOUT_MS);
    const routes = builtRoutes('q', 1);
    expect(routes.length).toBeGreaterThan(0);
    const overflowing: string[] = [];
    for (const width of PHONE_WIDTHS) {
      const context = await browser.newContext({ viewport: { width, height: 800 } });
      const page = await context.newPage();
      for (const route of routes) {
        await page.goto(route, { waitUntil: 'load' });
        await openEveryFold(page);
        const overflow = await sidewaysOverflow(page);
        if (overflow !== undefined) overflowing.push(`${route} ${overflow}`);
      }
      await context.close();
    }
    expect(overflowing).toEqual([]);
  });

  // A page or user style that enlarges the root scales every rem size but not the em of a media
  // query, so the bar's rem-based offset has to keep it in its slot there; the pages must reflow.
  test('at 390x844 with a 200% root set before load no page scrolls sideways and the action bar is not pinned @data-smoke', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== SWEEP_PROJECT, 'sets its own viewport');
    const context = await browser.newContext({ viewport: PHONE });
    await context.addInitScript((size) => {
      const enlarge = (): void => {
        document.documentElement.style.setProperty('font-size', size, 'important');
      };
      if (document.documentElement !== null) {
        enlarge();
        return;
      }
      new MutationObserver((_, observer) => {
        if (document.documentElement === null) return;
        enlarge();
        observer.disconnect();
      }).observe(document, { childList: true });
    }, LARGE_TEXT_ROOT);
    const page = await context.newPage();
    // Soft checks, so one run lists every route that scrolls sideways and what sticks out on it.
    const routes = await largeTextRoutes(page);
    const barRoutes: string[] = [];
    for (const route of routes) {
      const { rootSize, scrollWidth, overflow, bar, text } = await readLargeText(page, route);
      console.log(
        `large-text root ${route} ${JSON.stringify({ scrollWidth, overflow, bar, text })}`,
      );
      expect.soft(rootSize, route).toBe(`${String(LARGE_TEXT_DEFAULT_PX)}px`);
      expect.soft(scrollWidth, `${route} ${overflow ?? ''}`).toBeLessThanOrEqual(PHONE.width);
      expect.soft(overflow, route).toBeUndefined();
      expectWholeText(route, text);
      if (bar === null) continue;
      barRoutes.push(route);
      expect.soft(bar.position, `${route} bar position`).not.toBe('fixed');
      if (bar.position === 'sticky') {
        expect.soft(Number.parseFloat(bar.bottom), `${route} pinned bar offset`).toBeLessThan(0);
      }
      expect.soft(bar.scrolled, `${route} scrolls down`).toBeGreaterThan(0);
      expect
        .soft(Math.abs(bar.topScrolled - bar.topAtStart), `${route} bar moves with the screen`)
        .toBeLessThanOrEqual(1);
    }
    // The landing and the question page carry the action bar.
    expect(barRoutes, 'pages with an action bar').toEqual(
      expect.arrayContaining(routes.slice(0, 2)),
    );
    await context.close();
  });

  // A larger browser text size is what a media query reads, so there the height query itself
  // takes the bar out of its pinned place, and on a tall phone the width query does: 390x1000 at
  // 32px is 31.25em tall but only 12.2em wide.
  for (const viewport of [PHONE, LARGE_TEXT_TALL_PHONE]) {
    const size = `${String(viewport.width)}x${String(viewport.height)}`;
    test(`at ${size} with a 32px browser text size the action bar is static and no page scrolls sideways @data-smoke`, async ({
      browser,
    }, testInfo) => {
      test.skip(testInfo.project.name !== SWEEP_PROJECT, 'sets its own viewport');
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      const session = await context.newCDPSession(page);
      await session.send('Page.enable');
      await session.send('Page.setFontSizes', {
        fontSizes: { standard: LARGE_TEXT_DEFAULT_PX },
      });
      // Soft checks, so one run lists every route that scrolls sideways and what sticks out on it.
      const routes = await largeTextRoutes(page);
      const barRoutes: string[] = [];
      for (const route of routes) {
        const { rootSize, scrollWidth, overflow, bar, text } = await readLargeText(page, route);
        console.log(
          `large browser text ${size} ${route} ${JSON.stringify({ scrollWidth, overflow, bar, text })}`,
        );
        expect.soft(rootSize, route).toBe(`${String(LARGE_TEXT_DEFAULT_PX)}px`);
        expect.soft(scrollWidth, `${route} ${overflow ?? ''}`).toBeLessThanOrEqual(viewport.width);
        expect.soft(overflow, route).toBeUndefined();
        expectWholeText(route, text);
        if (bar === null) continue;
        barRoutes.push(route);
        expect.soft(bar.position, `${route} bar position`).toBe('static');
      }
      expect(barRoutes, 'pages with an action bar').toEqual(
        expect.arrayContaining(routes.slice(0, 2)),
      );
      await context.close();
    });
  }

  test('the landing with the finding and the two-brand line open holds at 320, 360 and 390 @data-smoke', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== SWEEP_PROJECT, 'sets its own viewports');
    const overflowing: string[] = [];
    for (const width of PHONE_WIDTHS) {
      const context = await browser.newContext({ viewport: { width, height: 800 } });
      const page = await context.newPage();
      await page.goto('/', { waitUntil: 'load' });
      await openEveryFold(page);
      const overflow = await sidewaysOverflow(page);
      if (overflow !== undefined) overflowing.push(`${String(width)} ${overflow}`);
      await context.close();
    }
    expect(overflowing).toEqual([]);
  });

  /*
   * The finding is built from the derived data, so the landing must print exactly its numbers: the
   * finding, the silent count of its category under it and the category's own count in that
   * category's result block.
   */
  test('the landing finding carries the derived numbers @data-smoke', async ({ page }) => {
    const site = loadSite(process.env);
    const audit = resolveAudit(site, process.env);
    test.skip(audit === undefined, 'no audit in this build');
    if (audit === undefined) return;
    const finding = landingFinding(audit);
    await page.goto('/');
    if (finding === undefined) {
      await expect(page.locator('[data-block="finding"]')).toHaveCount(0);
      return;
    }
    const block = page.locator('[data-block="finding"]');
    await expect(block.locator('[data-finding-sentence]')).toHaveText(finding.sentence);
    if (finding.silentSentence === null) {
      await expect(block.locator('[data-finding-silent]')).toHaveCount(0);
    } else {
      await expect(block.locator('[data-finding-silent]')).toHaveText(finding.silentSentence);
    }
    if (finding.partSentence !== null) {
      const result = page.locator(`[data-result="${finding.categoryKey}"]`);
      if ((await result.count()) > 0) {
        await expect(result.locator('[data-finding-part]')).toHaveText(finding.partSentence);
      }
    }
    await expect(block).toContainText(editionLabelFor(audit.week));
    await expect(block).toContainText(DERIVED_SOURCE);
    await expect(block.locator('a.gr[data-deep-link="category"]')).toHaveAttribute(
      'href',
      /^https:\/\/www\.genrank\.com\/ko-kr\/c\//,
    );
  });

  /*
   * The README lead states edition-wide counts and examples of the edition it names. Every
   * expected string here is built from the derived data this build read. A build of an edition the
   * README does not name skips the test, so a new edition still deploys. The fixture build is
   * skipped: the lead describes the real store.
   */
  test('the README lead states the derived numbers of this edition @data-smoke', () => {
    const site = loadSite(process.env);
    test.skip(site.manifest.dataMode === 'sample', 'the README lead describes the real store');
    const audit = resolveAudit(site, process.env);
    expect(audit, 'a real-data build carries an audit').toBeDefined();
    if (audit === undefined) return;
    const lead = readmeLead(readFileSync('README.md', 'utf8'));
    test.skip(!lead.includes(editionLabelFor(audit.week)), 'the README lead names another edition');
    const expected = [`${editionLabelFor(audit.week)}, ${DERIVED_SOURCE}, ${ATTRIBUTION}`];

    const starts = audit.headline.starts;
    expect(starts, 'start totals').toBeDefined();
    if (starts !== undefined) {
      const weeks = `${String(starts.weeks)}주`;
      expected.push(
        `${weeks} 모두 답한 AI 서비스별로 센 이름 ${groupedCount(starts.slots)}개 중 ${groupedCount(starts.started)}개는 ${weeks} 안에 처음 꼽혔고, 그중 최소 ${groupedCount(starts.arrived)}개는 이름이 나온 글도 같은 AI가 그 주에 처음 인용했습니다`,
      );
    }
    // The example follows the first chip's landing start line; an edition without one keeps none.
    const startExample = readmeStartExample(audit);
    if (startExample === undefined) {
      expect(lead, 'a start example without a first chip start line').not.toMatch(
        /처음 꼽은 \d+월 \d+일 주에/u,
      );
    } else {
      expected.push(startExample);
    }

    const oneList = oneListCount(audit.questions, routeCases(audit.questions, ONE_LIST_CHECKS));
    expected.push(
      `브랜드를 ${String(MIN_LISTED_BRANDS)}곳 이상 꼽은 답변 ${groupedCount(oneList.listing)}개 중 최소 ${groupedCount(oneList.holding)}개는 꼽은 이름이 인용한 글 한 편에 다 있습니다`,
    );

    const silent = audit.headline.answersSilentOnDisclosure;
    expect(silent.n, 'silent answers are counted among the answers citing a disclosed page').toBe(
      audit.headline.answersCitingDisclosed.k,
    );
    expected.push(
      `표시 페이지를 인용한 답변 ${groupedCount(silent.n)}개 중 최소 ${groupedCount(silent.k)}개에는 ${ANSWER_WORDS_TERM} 같은 말이 없었습니다`,
    );

    const cited = site.genrankCited;
    const latest = cited?.series.at(-1);
    const earliest = cited?.series[0];
    expect(latest, 'GenRank.com citations of this edition').toBeDefined();
    if (cited !== undefined && latest !== undefined && earliest !== undefined) {
      expect(latest.week).toBe(audit.week);
      expected.push(
        `출처를 단 ${surfaceName(cited.focusSurfaceId)} 답변 ${groupedCount(latest.focus.n)}개 중 ${groupedCount(latest.focus.k)}개가 GenRank.com 페이지를 인용했습니다(${shortDate(earliest.week)} ${String(earliest.focus.k)}개)`,
      );
    }

    // The row, not the landing line: a long company name can keep the line off the first screen
    // while its question page still shows the row.
    const firstChip = landingChips(audit)[0];
    const ownCited =
      firstChip === undefined ? undefined : chipOwnCited(audit.questions, firstChip.categoryKey);
    if (ownCited === undefined) {
      expect(lead, 'an own-site item without a passing first chip row').not.toContain(
        '사이트를 인용했고, 인용 안 한',
      );
    } else {
      const { question, row, name, weeks } = ownCited;
      expected.push(
        `'${question.questionText}'에 ${String(weeks)}주간 ${withSubject(name)} 나온 답변 ${groupedCount(row.both)}개는 모두 ${name} 사이트를 인용했고, 인용 안 한 ${groupedCount(row.neither)}개엔 없었습니다`,
      );
    }
    console.log(`readme lead expects ${JSON.stringify(expected)}`);
    for (const text of expected) expect(lead, text).toContain(text);
  });

  // The line states only which listed words the answer's text holds, so it must match the data.
  test('answers citing a disclosed page say whether their text holds a disclosure word @data-smoke', async ({
    page,
  }) => {
    const audit = resolveAudit(loadSite(process.env), process.env);
    test.skip(audit === undefined, 'no audit in this build');
    if (audit === undefined) return;
    const labels = audit.questions
      .filter((label) => label.answers.some((answer) => answer.disclosureWordMentions !== null))
      .slice(0, ANSWER_WORDS_SAMPLE);
    test.skip(labels.length === 0, 'no answer of this build cites a disclosed page');
    for (const label of labels) {
      await page.goto(`/q/${label.questionSlug}/`);
      for (const answer of label.answers) {
        const line = page.locator(`[data-answer="${answer.surfaceId}"] [data-answer-words]`);
        const words = answerWords(answer);
        if (words === null) {
          await expect(line).toHaveCount(0);
          continue;
        }
        const quote =
          words.kind === 'mention' ? `: ${words.mention.quote} ${ANSWER_WORDS_MEANING_NOTE}` : '';
        await expect(line).toHaveText(`${answerWordsLine(words)}${quote}`);
        await expect(line.locator('s, [data-struck]')).toHaveCount(0);
      }
    }
  });

  // The marks and counts restate stored citations, so each must equal the derived record.
  test('disclosed sources show their week record as the derived data counts it @data-smoke', async ({
    page,
  }) => {
    const site = loadSite(process.env);
    const audit = resolveAudit(site, process.env);
    test.skip(audit === undefined, 'no audit in this build');
    if (audit === undefined) return;
    const labels = audit.questions
      .filter((label) => label.sources.some((source) => source.citedWeeks !== null))
      .slice(0, CITED_WEEKS_SAMPLE);
    test.skip(labels.length === 0, 'no question of this build cites a disclosed page');
    const span = recordWindow(audit.week).length;
    for (const label of labels) {
      await page.goto(`/q/${label.questionSlug}/`);
      const shown = await page.evaluate(() =>
        [...document.querySelectorAll('[data-source-url]')].flatMap((row) => {
          const record = row.querySelector('[data-cited-weeks]');
          if (record === null) return [];
          return [
            {
              url: row.getAttribute('data-source-url') ?? '',
              filled: [...record.querySelectorAll('[data-cited]')].map(
                (mark) => mark.getAttribute('data-week') ?? '',
              ),
              marks: record.querySelectorAll('[data-week]').length,
              count: record.querySelector('[data-cited-weeks-count]')?.textContent?.trim() ?? '',
              note: record.querySelector('[data-cited-weeks-note]')?.textContent?.trim() ?? null,
              unmeasured:
                record.querySelector('[data-cited-weeks-unmeasured]')?.textContent?.trim() ?? null,
            },
          ];
        }),
      );
      for (const source of label.sources) {
        const rows = shown.filter((row) => row.url === source.url);
        if (source.citedWeeks === null) {
          expect(rows, `${label.questionSlug} ${source.url}`).toEqual([]);
          continue;
        }
        const weeks = source.citedWeeks.map((entry) => entry.week);
        const answers = source.citedWeeks.reduce((sum, entry) => sum + entry.answers, 0);
        expect(rows.length, `${label.questionSlug} ${source.url}`).toBeGreaterThan(0);
        const isEditionWeekOnly = weeks.length === 1 && weeks[0] === label.week;
        // A kept week missing from the store adds its own element; the count and note stay as is.
        const unmeasured =
          sourceRecord(source, label.week, site.manifest.weeks)?.unmeasuredLine ?? null;
        for (const row of rows) {
          expect(row.unmeasured, source.url).toBe(unmeasured);
          if (isEditionWeekOnly) {
            expect(row.marks, source.url).toBe(0);
            expect(row.note, source.url).toBeNull();
            expect(row.count, source.url).toBe(editionWeekOnlyLine(span, label.week, answers));
            continue;
          }
          expect(row.filled, source.url).toEqual(weeks);
          expect(row.count, source.url).toBe(weeksCountLine(span, weeks.length, answers));
          expect(row.note, source.url).toBe(readNote(label.week));
        }
      }
    }
  });

  test('each category names its longest-running disclosed page as derived @data-smoke', async ({
    page,
  }) => {
    const site = loadSite(process.env);
    const audit = resolveAudit(site, process.env);
    test.skip(audit === undefined, 'no audit in this build');
    if (audit === undefined) return;
    for (const category of audit.categories) {
      await page.goto(`/c/${category.categoryKey}/`);
      const line = page.locator('[data-longest-disclosed]');
      const footprint = category.longestRunningDisclosed;
      if (footprint === null) {
        await expect(line).toHaveCount(0);
        continue;
      }
      const record = footprintRecord(footprint, category.week, site.manifest.weeks);
      await expect(line.locator('[data-longest-sentence]')).toHaveText(
        footprintSentence(footprint, record),
      );
      const label = audit.questions.find((item) => item.questionSlug === footprint.questionSlug);
      const target = label?.sources.find((item) => item.url === footprint.url);
      await expect(line.locator('a')).toHaveText(
        footprintLinkText(
          label?.questionText ?? null,
          label === undefined || target === undefined
            ? null
            : sourceRecord(target, label.week, site.manifest.weeks),
        ),
      );
      await expect(line.locator('a')).toHaveAttribute(
        'href',
        sourceRowPath(
          footprint.questionSlug,
          label === undefined ? [] : answersByEvidence(label),
          footprint.url,
        ),
      );
      await expect(line.locator('[data-cited-weeks-note]')).toHaveText(
        footprintNote(record, category.week),
      );
      await expect(page.locator('[data-block="category-facts"] [data-source-line]')).toContainText(
        editionLabelFor(category.week),
      );
    }
  });

  // The sample above opens a few pages; this reads every built question page without a browser.
  test('every question page has one disclosure-word line per covered answer, of the right kind @data-smoke', () => {
    const audit = resolveAudit(loadSite(process.env), process.env);
    test.skip(audit === undefined, 'no audit in this build');
    if (audit === undefined) return;
    const countOf = (html: string, kind: 'silent' | 'mention'): number =>
      html.split(`data-answer-words="${kind}"`).length - 1;
    const mismatches = audit.questions.flatMap((label) => {
      const html = readFileSync(join(DIST, 'q', label.questionSlug, 'index.html'), 'utf8');
      const mentionAnswers = label.answers.filter(
        (answer) => (answer.disclosureWordMentions?.length ?? 0) > 0,
      ).length;
      const silentAnswers = label.answers.filter(
        (answer) => answer.disclosureWordMentions?.length === 0,
      ).length;
      const built = { silent: countOf(html, 'silent'), mention: countOf(html, 'mention') };
      return built.silent === silentAnswers && built.mention === mentionAnswers
        ? []
        : [
            `${label.questionSlug}: built ${String(built.silent)} silent / ${String(built.mention)} mention, ` +
              `data ${String(silentAnswers)} / ${String(mentionAnswers)}`,
          ];
    });
    expect(mismatches).toEqual([]);
  });

  test('every lower-bound count of the derived data says "최소" where it is written @data-smoke', () => {
    const audit = resolveAudit(loadSite(process.env), process.env);
    test.skip(audit === undefined, 'this build has no audit, so it writes no lower-bound count');
    if (audit === undefined) return;
    const files = builtFeedAndPages();
    expect(files.length).toBeGreaterThan(0);
    const bare = files.flatMap((file) => {
      const html = readFileSync(join(DIST, file), 'utf8');
      const floors = pageFloors(audit, routeOf(file), questionRowSlugs(html));
      return bareFloorCounts(html, floors).map((hit) => `${file}: ${hit}`);
    });
    expect(bare).toEqual([]);
  });

  test('the lower-bound check flags an answer fold summary written without "최소" @data-smoke', () => {
    const audit = resolveAudit(loadSite(process.env), process.env);
    test.skip(audit === undefined, 'this build has no audit, so it writes no lower-bound count');
    if (audit === undefined) return;
    const summary = /거의 같은 문장 최소 (\d+)개가 들어 있어요/u;
    const found = builtFeedAndPages()
      .filter((file) => file.startsWith('q/'))
      .map((file) => ({ file, html: readFileSync(join(DIST, file), 'utf8') }))
      .find(({ html }) => summary.test(html));
    test.skip(found === undefined, 'no answer of this build folds a paired sentence away');
    if (found === undefined) return;
    const floors = pageFloors(audit, routeOf(found.file), questionRowSlugs(found.html));
    expect(bareFloorCounts(found.html, floors)).toEqual([]);
    const bare = found.html.replace(summary, '거의 같은 문장 $1개가 들어 있어요');
    expect(bareFloorCounts(bare, floors)).toContainEqual(
      expect.stringMatching(/거의 같은 문장 \[\d+개\]가 들어/u),
    );
  });

  test('every agreement figure prints the derived counts and draws them @data-smoke', async ({
    page,
  }) => {
    const audit = resolveAudit(loadSite(process.env), process.env);
    test.skip(audit === undefined, 'no audit in this build');
    if (audit === undefined) return;
    await page.goto('/');
    const site = loadSite(process.env);
    const chips = landingChips(audit);
    const agreements = chipAgreements(audit, chips);
    // A chip with a hand-checked one-list case shows that line in the agreement sentence's place.
    const oneLists = chipOneLists(audit.questions, chips, ONE_LIST_CHECKS, (id) =>
      surfaceLabel(site.surfaces, id),
    );
    for (const [index, chip] of chips.entries()) {
      const { question } = chip;
      const result = `[data-result="${chip.categoryKey}"]`;
      const shown = agreements[index] ?? null;
      const oneList = oneLists[index] ?? null;
      expect(question.counts.disclosedPages.k, chip.name).toBeGreaterThan(0);
      if (oneList !== null) {
        await expect(page.locator(`${result} [data-agree-short]`)).toHaveAttribute(
          'data-one-list',
          oneList.item.questionSlug,
        );
      }
      if (shown === null) {
        await expect(page.locator(`${result} [data-agree]`)).toHaveCount(0);
        await expect(page.locator(`${result} [data-agree-short]`)).toHaveCount(
          oneList === null ? 0 : 1,
        );
        continue;
      }
      const { label, asked } = shown;
      // The category's agreement question stands in only on the first chip, only when it differs,
      // and is then named; whichever question is shown cites a disclosed page.
      expect(asked === null, chip.name).toBe(label.questionSlug === question.questionSlug);
      if (index > 0) expect(asked, chip.name).toBeNull();
      expect(label.counts.disclosedPages.k, `${chip.name} agreement question`).toBeGreaterThan(0);
      const block = `/q/${label.questionSlug}/#agreement`;
      await expect(page.locator(`${result} [data-agree]`)).toHaveAttribute(
        'data-agree-slug',
        label.questionSlug,
      );
      expectFigureMatches(await drawnFigure(page, result), label, asked);
      await expect(page.locator(`${result} [data-agree-link]`)).toHaveAttribute('href', block);
      await expect(page.locator(`${result} [data-agree-asked]`)).toHaveCount(
        asked === null ? 0 : 1,
      );
      if (asked !== null) {
        await expect(page.locator(`${result} [data-agree-asked]`)).toHaveAttribute('href', block);
      }
      await expect(page.locator(`${result} [data-agree-short]`)).toContainText(
        oneList === null
          ? namedAgreementLine(
              asked,
              agreementShortLine(label.agreement, sharedState(label, ZERO_CHECKS)),
            )
          : landingOneListSentence(oneList),
      );
    }
    const agreeing = audit.questions.flatMap((label) =>
      label.agreement === null ? [] : [{ ...label, agreement: label.agreement }],
    );
    // One page visit per agreeing question, so the budget grows with the edition.
    test.setTimeout(AGREEMENT_BASE_TIMEOUT_MS + AGREEMENT_PAGE_TIMEOUT_MS * agreeing.length);
    for (const label of agreeing) {
      await page.goto(`/q/${label.questionSlug}/`);
      expectFigureMatches(await drawnFigure(page, '#agreement'), label);
      await expect(page.locator('#agreement [data-agree-list]')).toHaveCount(
        label.agreement.rows.length,
      );
      for (const heading of await page.locator('[data-agree-list-heading]').allTextContents()) {
        expect(heading.split('먼저 말한 브랜드').length, heading).toBeLessThanOrEqual(2);
      }
    }
  });

  test('the lower-bound check flags a shared count written without "최소" @data-smoke', () => {
    const audit = resolveAudit(loadSite(process.env), process.env);
    test.skip(audit === undefined, 'this build has no audit');
    if (audit === undefined) return;
    test.skip(audit.headline.agreement.sharedPages.k === 0, 'no shared page in this edition');
    const html = readFileSync(join(DIST, 'index.html'), 'utf8');
    const floors = pageFloors(audit, '/', questionRowSlugs(html));
    expect(bareFloorCounts(html, floors)).toEqual([]);
    const bare = html.replace(
      /같은 질문에서 AI 두 곳 이상이 함께 인용한 페이지가 최소 (\d+)곳/u,
      '같은 질문에서 AI 두 곳 이상이 함께 인용한 페이지가 $1곳',
    );
    expect(bare).not.toBe(html);
    expect(bareFloorCounts(bare, floors)).toContainEqual(
      expect.stringMatching(/함께 인용한 페이지가 \[\d+곳\]/u),
    );
  });

  test('every share card writes the lower-bound counts of its page with "최소" @data-smoke', () => {
    const site = loadSite(process.env);
    const audit = resolveAudit(site, process.env);
    test.skip(audit === undefined, 'this build has no audit, so its cards carry no lower bound');
    if (audit === undefined) return;
    const bare = allPageMeta(site, audit).flatMap((meta) => {
      const html = readFileSync(join(DIST, distFileOf(meta.route)), 'utf8');
      const floors = pageFloors(audit, meta.route, questionRowSlugs(html));
      return bareFloorCountsInText(cardText(meta.card), floors).map(
        (hit) => `${meta.imagePath}: ${hit}`,
      );
    });
    expect(bare).toEqual([]);
  });

  // Facts only: the block's words and marks restate derived counts, read from the built HTML.
  test('steady blocks restate the derived counts on exactly the qualifying pages @data-smoke', () => {
    const site = loadSite(process.env);
    const audit = resolveAudit(site, process.env);
    test.skip(audit === undefined, 'no audit in this build');
    if (audit === undefined) return;
    const blocks = audit.questions.flatMap((label) => {
      const html = readFileSync(join(DIST, distFileOf(`/q/${label.questionSlug}/`)), 'utf8');
      const block = /<section\b[^>]*data-block="steady"[\s\S]*?<\/section>/.exec(html)?.[0];
      return block === undefined ? [] : [{ label, block }];
    });
    expect(blocks.length).toBe(audit.headline.steady.questions);
    for (const { label, block } of blocks) {
      const slug = label.questionSlug;
      expect(label.steady, slug).not.toBeNull();
      if (label.steady === null) continue;
      const { shown } = label.steady;
      const ai = surfaceLabel(site.surfaces, shown.surfaceId);
      const rowOf = (key: string): string =>
        new RegExp(`data-steady-row="${key}"[\\s\\S]*?data-steady-count`).exec(block)?.[0] ?? '';
      const marks = (row: string): number => (row.match(/class="cw__mark\b/g) ?? []).length;
      const filled = (row: string): number =>
        (row.match(/class="cw__mark\b[^>]*\bdata-on(?=[\s>])/g) ?? []).length;
      expect([marks(rowOf('brand')), filled(rowOf('brand'))], slug).toEqual([8, 8]);
      expect([marks(rowOf('page')), filled(rowOf('page'))], slug).toEqual([
        8,
        shown.longestPage.weeks.length,
      ]);
      const sentence = /data-steady-sentence[^>]*>([\s\S]*?)<\/p>/.exec(block)?.[1] ?? '';
      expect(htmlText(sentence), slug).toBe(steadySentence(ai, shown.brand.nameKo, label.steady));
      // The cited page's own title is third-party text and may hold any number or sign.
      const words = htmlText(
        block.replace(/<a\b[^>]*rel="nofollow[^"]*"[^>]*>[\s\S]*?<\/a>/g, ' '),
      );
      expect(words, slug).not.toContain('%');
      // Checked only where no printed count shares the number.
      const oneWeek = shown.addresses - shown.inTwoWeeks;
      const printed = [
        shown.addresses,
        shown.inTwoWeeks,
        shown.inFourWeeks,
        label.steady.qualifying,
      ];
      if (!printed.includes(oneWeek)) {
        expect(words, slug).not.toMatch(new RegExp(`(?<![\\d,])${String(oneWeek)}곳`, 'u'));
      }
      expect(words, slug).toContain(ATTRIBUTION);
      expect(words, slug).toContain(editionLabelFor(label.week));
      expect(words, slug).toContain(DERIVED_SOURCE);
    }
  });

  /*
   * The one-list line appears only for a case recorded in the hand-check record for this edition,
   * and a build of an edition with chip cases but no record entry fails in `chipOneLists`, so this
   * pixel check gates only lines a commit put there.
   */
  test('the landing one-list lines name checked cases, fit three lines at 360 and 390 and keep the action row within 844px @data-smoke', async ({
    browser,
  }) => {
    const site = loadSite(process.env);
    const audit = resolveAudit(site, process.env);
    test.skip(audit === undefined, 'no audit in this build');
    if (audit === undefined) return;
    const chips = landingChips(audit);
    const oneLists = chipOneLists(audit.questions, chips, ONE_LIST_CHECKS, (id) =>
      surfaceLabel(site.surfaces, id),
    );
    test.skip(
      oneLists.every((line) => line === null),
      'no chip of this edition has a checked case',
    );
    for (const width of PHONE_WIDTHS) {
      const context = await browser.newContext({ viewport: { width, height: 844 } });
      const page = await context.newPage();
      await page.goto('/');
      await page.evaluate(() => document.fonts.ready);
      for (const [index, chip] of chips.entries()) {
        const line = oneLists[index] ?? null;
        await page.locator(`[data-chip="${chip.categoryKey}"]`).click();
        const result = page.locator(`[data-result="${chip.categoryKey}"]`);
        const where = `${chip.name} at ${String(width)}`;
        if (line === null) {
          await expect(result.locator('[data-one-list]'), where).toHaveCount(0);
          continue;
        }
        const shown = result.locator('[data-one-list]');
        await expect(shown, where).toContainText(landingOneListSentence(line));
        await expect(shown, where).toContainText(DERIVED_SOURCE);
        // Body text colour (--ink-body), not the grey of the agreement note it replaces.
        await expect(shown, where).toHaveCSS('color', 'rgb(34, 34, 34)');
        await expect(shown.locator('[data-one-list-link]'), where).toHaveAttribute(
          'href',
          line.href,
        );
        const lines = await shown.evaluate((el) =>
          Math.round(
            el.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(el).lineHeight),
          ),
        );
        // The 320px column is too narrow for three lines, so only the wider phones hold it to three.
        if (width >= 360) expect(lines, `${where} lines`).toBeLessThanOrEqual(3);
        const bottom = await result
          .locator('[data-find-open], [data-block="actions"] > [data-todo-link]')
          .first()
          .evaluate((el) => el.getBoundingClientRect().bottom + window.scrollY);
        expect(bottom, `${where} action row bottom`).toBeLessThanOrEqual(844);
      }
      await context.close();
    }
  });

  test('/one-list/, the question pages and the category pages state the derived one-list counts @data-smoke', async ({
    page,
  }) => {
    const site = loadSite(process.env);
    const audit = resolveAudit(site, process.env);
    test.skip(audit === undefined, 'no audit in this build');
    if (audit === undefined) return;
    const cases = routeCases(audit.questions, ONE_LIST_CHECKS);
    const count = oneListCount(audit.questions, cases);
    await expectSourcedPage(page, '/one-list/');
    await expect(page.locator('[data-one-list-lede]')).toHaveText(
      oneListLede(editionLabelFor(audit.week), count),
    );
    await expect(page.locator('[data-one-list-row]')).toHaveCount(cases.length);
    for (const item of cases) {
      const row = page.locator(`[id="${caseAnchor(item)}"]`);
      await expect(row.locator('[data-one-list-question]')).toHaveAttribute(
        'href',
        `/q/${item.questionSlug}/`,
      );
      await expect(row.locator('a[data-deep-link="question"]')).toHaveCount(1);
      await expect(row.locator('[data-one-list-page]')).toHaveCount(1);
    }
    for (const item of cases.slice(0, CITED_WEEKS_SAMPLE)) {
      await page.goto(`/q/${item.questionSlug}/`);
      const surface = page.locator(`[data-answer="${item.surfaceId}"] [data-answer-one-list]`);
      await expect(surface, item.questionSlug).toContainText(answerOneListLine(item));
      await expect(surface, item.questionSlug).toContainText(DERIVED_SOURCE);
    }
    for (const category of audit.categories) {
      const questions = audit.questions.filter(
        (label) => label.categoryKey === category.categoryKey,
      );
      const line = categoryOneListLine(oneListCount(questions, cases));
      await page.goto(`/c/${category.categoryKey}/`);
      const shown = page.locator('[data-category-one-list]');
      if (line === null) {
        await expect(shown, category.categoryKey).toHaveCount(0);
      } else {
        await expect(shown, category.categoryKey).toContainText(line);
      }
    }
  });

  test("every chip check lists its lead brands' open pages with the first-screen M and its source @data-smoke", async ({
    page,
  }) => {
    const audit = resolveAudit(loadSite(process.env), process.env);
    test.skip(audit === undefined, 'no audit in this build');
    if (audit === undefined) return;
    await page.setViewportSize(PHONE);
    await page.goto('/');
    const rowCounts: number[] = [];
    for (const chip of landingChips(audit)) {
      const check = landingCheck(chip.question, surfaceName);
      const result = page.locator(`[data-result="${chip.categoryKey}"]`);
      const block = result.locator('[data-landing-check]');
      if (check === null) {
        await expect(block, chip.categoryKey).toHaveCount(0);
        continue;
      }
      rowCounts.push(check.rows.length);
      await expect(block.locator('[data-seen-url]'), chip.categoryKey).toHaveCount(
        check.rows.length,
      );
      const firstScreen = await result
        .locator('[data-lead-brand]')
        .evaluateAll((links) => links.map((link) => Number(link.getAttribute('data-no-label'))));
      expect(
        check.brands.map((brand) => brand.total),
        chip.categoryKey,
      ).toEqual(firstScreen);
      const source = block.locator('[data-source-line]');
      await expect(source).toContainText(ATTRIBUTION);
      await expect(source).toContainText(EDITION_PATTERN);
      await expect(source).toContainText(/자체\s계산/u);
    }
    console.log(`landing-check rows ${JSON.stringify(rowCounts)}`);
    expect(rowCounts.length).toBeGreaterThan(0);
  });

  test('every chip writes the count of last edition names as derived, with 자체 계산 and its source @data-smoke', async ({
    page,
  }) => {
    const audit = resolveAudit(loadSite(process.env), process.env);
    test.skip(audit === undefined, 'no audit in this build');
    if (audit === undefined) return;
    await page.goto('/');
    const lines: string[] = [];
    for (const chip of landingChips(audit)) {
      const result = page.locator(`[data-result="${chip.categoryKey}"]`);
      // The count sits in the result's disclosure; its text is read without opening it.
      const more = result.locator('[data-block="more"]');
      const expected = keptLine(chip.question.keptNames);
      if (expected === null) {
        await expect(more.locator('[data-kept-line]'), chip.categoryKey).toHaveCount(0);
        continue;
      }
      lines.push(expected);
      await expect(more.locator('[data-kept-line]'), chip.categoryKey).toHaveText(expected);
      await expect(
        more.locator('[data-kept-row] a[data-derived-note]'),
        chip.categoryKey,
      ).toHaveText(DERIVED_SOURCE);
      const source = result.locator('[data-first-source] [data-source-line]');
      await expect(source).toContainText(ATTRIBUTION);
      await expect(source).toContainText(EDITION_PATTERN);
    }
    console.log(`kept lines ${JSON.stringify(lines)}`);
  });

  test('/about/#kept prints the derived totals with the source, the edition and 자체 계산 @data-smoke', async ({
    page,
  }) => {
    const audit = resolveAudit(loadSite(process.env), process.env);
    const totals = audit?.headline.keptNames;
    test.skip(totals === undefined || totals === null, 'this build has no kept-name totals');
    if (totals === undefined || totals === null) return;
    console.log(`kept totals ${JSON.stringify(totals)}`);
    await page.goto('/about/#kept');
    const section = page.locator('[data-block="kept-method"]');
    const line = section.locator('[data-kept-totals]');
    await expect(line).toHaveAttribute('data-previous-week', totals.previousWeek);
    await expect(line).toHaveAttribute('data-n', String(totals.count.n));
    await expect(line).toHaveAttribute('data-k', String(totals.count.k));
    await expect(line).toContainText(
      `이름 ${groupedCount(totals.count.n)}개 중 ${groupedCount(totals.count.n - totals.count.k)}개`,
    );
    await expect(line).toContainText(DERIVED_SOURCE);
    await expect(section.locator('[data-kept-notes]')).toHaveCount(totals.notes.length > 0 ? 1 : 0);
    const source = section.locator('[data-source-line]');
    await expect(source).toContainText(ATTRIBUTION);
    await expect(source).toContainText(EDITION_PATTERN);
    await expect(source).toContainText(/자체\s계산/u);
  });

  test('/about/#answer-words prints the edition total of silent answers above the table @data-smoke', async ({
    page,
  }) => {
    const audit = resolveAudit(loadSite(process.env), process.env);
    const line =
      audit === undefined ? null : silentAllLine(audit.headline.answersSilentOnDisclosure);
    test.skip(line === null, 'this build has no silent answers');
    if (line === null) return;
    await page.goto('/about/#answer-words');
    const section = page.locator('#answer-words');
    await expect(section.getByTestId('silent-all')).toHaveText(`${line} (자체 계산)`);
    const tableBelowTotal = section.locator(
      '[data-testid="silent-all"] ~ .table-scroll [data-testid="silent-by-surface"]',
    );
    await expect(tableBelowTotal).toHaveCount(1);
  });

  /*
   * The first chip's own-site line restates the derived row, and /about/#own-cited the derived
   * totals. The edition week's answers that neither name the company nor cite its site are printed
   * for one read by a person per edition: the line's "없었어요" rests on them.
   */
  test('the first chip own-site line and /about/#own-cited state the derived counts @data-smoke', async ({
    page,
  }) => {
    const audit = resolveAudit(loadSite(process.env), process.env);
    const totals = audit?.headline.ownCited;
    test.skip(audit === undefined || totals === undefined, 'this build has no own-site counts');
    if (audit === undefined || totals === undefined) return;
    const chips = landingChips(audit);
    await page.goto('/');
    for (const [index, chip] of chips.entries()) {
      const line = landingOwnCitedLine(chipOwnCited(audit.questions, chip.categoryKey));
      const shown = page.locator(`[data-result="${chip.categoryKey}"] [data-own-cited]`);
      if (line === null) {
        await expect(shown, chip.categoryKey).toHaveCount(0);
        continue;
      }
      const text = (await shown.textContent())?.replace(/\s+/gu, ' ').trim();
      expect(text, chip.categoryKey).toBe(landingOwnCitedText(line));
      console.log(`own-site line ${chip.categoryKey}: ${text ?? ''} -> ${line.href}`);
      if (index !== 0) continue;
      const { row, name, question } = line.pick;
      const label = audit.questions.find((item) => item.questionSlug === question.questionSlug);
      const neither = (label?.answers ?? []).filter((answer) => {
        const said = answer.sentences.map((sentence) => sentence.text).join(' ');
        const cites = answer.citedUrls.some((url) => {
          const host = new URL(url).hostname.replace(/^www\./u, '');
          return host === row.host || host.endsWith(`.${row.host}`);
        });
        return !cites && !said.includes(name);
      });
      console.log(
        `own-site row ${question.questionSlug} ${name} ${JSON.stringify(row)}; brand row: ${brandOwnCitedLine(line.pick) ?? ''}`,
      );
      for (const answer of neither) {
        const said = answer.sentences.map((sentence) => sentence.text).join(' ');
        console.log(`neither answer ${audit.week} ${answer.surfaceId}: ${said}`);
      }
    }
    await page.goto('/about/#own-cited');
    const section = page.locator('[data-block="own-cited-method"]');
    const totalsLine = section.locator('[data-own-cited-totals]');
    await expect(totalsLine).toHaveAttribute('data-both', String(totals.both));
    await expect(totalsLine).toHaveAttribute('data-named-only', String(totals.namedOnly));
    await expect(totalsLine).toHaveAttribute('data-cited-only', String(totals.citedOnly));
    await expect(totalsLine).toHaveAttribute('data-neither', String(totals.neither));
    await expect(totalsLine).toHaveText(aboutOwnCitedTotals(totals, shortDate(audit.week)));
    console.log(`own-site totals ${JSON.stringify(totals)}`);
    const source = section.locator('[data-source-line]');
    await expect(source).toContainText(ATTRIBUTION);
    await expect(source).toContainText(EDITION_PATTERN);
    await expect(source).toContainText(/자체\s계산/u);
    await expect(section).toContainText('왜 함께 나오는지는 말하지 않아요');
  });

  test('a press on one chip check stays on its own question @data-smoke', async ({ page }) => {
    const audit = resolveAudit(loadSite(process.env), process.env);
    test.skip(audit === undefined, 'no audit in this build');
    if (audit === undefined) return;
    const chips = landingChips(audit).filter(
      (chip) => landingCheck(chip.question, surfaceName) !== null,
    );
    const [first, second] = chips;
    test.skip(second === undefined, 'fewer than two chips with a check');
    if (first === undefined || second === undefined) return;
    await page.setViewportSize(PHONE);
    await page.goto('/');
    const firstCheck = landingCheck(first.question, surfaceName);
    const url = firstCheck?.rows[0]?.url ?? '';
    const block = (key: string) => page.locator(`[data-result="${key}"] [data-landing-check]`);
    await page.locator(`[data-chip="${first.categoryKey}"]`).click();
    await block(first.categoryKey).locator('[data-seen-mark="saw"]').first().click();
    await expect(block(first.categoryKey).locator('[data-check-outcome]')).toHaveText(
      checkOutcomeLine(firstCheck?.brands ?? [], new Map([[url, 'saw']])),
    );
    await page.locator(`[data-chip="${second.categoryKey}"]`).click();
    await expect(
      block(second.categoryKey).locator('[data-seen-mark][aria-pressed="true"]'),
    ).toHaveCount(0);
    const keys = await page.evaluate(
      (prefix) => Object.keys(window.localStorage).filter((key) => key.startsWith(prefix)),
      SEEN_PREFIX,
    );
    expect(keys).toEqual([`${SEEN_PREFIX}${first.question.questionSlug}`]);
  });

  test('unknown address shows the not-found page @data-smoke', async ({ page }) => {
    const response = await page.goto(MISSING_PATH);
    expect(response?.status()).toBe(404);
    await expect(page.getByTestId('not-found-index')).toBeVisible();
  });
});

const SITEMAP_LOC = /<loc>([^<]+)<\/loc>/gu;
const ROBOTS_SITEMAP_LINE = 'Sitemap: https://binkan-note.pages.dev/sitemap-index.xml';

function sitemapLocs(file: string): string[] {
  return [...readFileSync(join(DIST, file), 'utf8').matchAll(SITEMAP_LOC)].map(
    (match) => match[1] ?? '',
  );
}

/**
 * The origin the build wrote its sitemap with: SITE_URL when this process has it, else the base of
 * the one address in dist/sitemap-index.xml, so the check holds when this process's env differs
 * from the build's. Undefined when neither exists.
 */
function sitemapSite(): string | undefined {
  const site = process.env['SITE_URL'];
  if (site !== undefined && site !== '') return site;
  if (!existsSync(join(DIST, 'sitemap-index.xml'))) return undefined;
  const locs = sitemapLocs('sitemap-index.xml');
  expect(locs, 'sitemap-index.xml addresses').toHaveLength(1);
  return new URL('.', locs[0] ?? '').href;
}

/*
 * The sitemap is written after the build from the HTML files in dist/, with the build's SITE_URL
 * as origin; a build without SITE_URL writes none, since its addresses would not be absolute.
 */
test.describe('sitemap and robots.txt', () => {
  test('robots.txt allows every page and names the sitemap index @data-smoke', async ({
    request,
  }) => {
    const response = await request.get('/robots.txt');
    expect(response.status()).toBe(200);
    const lines = (await response.text()).split('\n');
    expect(lines.slice(0, 4)).toEqual(['User-agent: *', 'Allow: /', '', ROBOTS_SITEMAP_LINE]);
  });

  test('the sitemap lists every built page but the 404, each as an address of a built page @data-smoke', async ({
    request,
  }) => {
    const site = sitemapSite();
    if (site === undefined) {
      expect(existsSync(join(DIST, 'sitemap.xml'))).toBe(false);
      return;
    }
    // robots.txt is a static file, so its sitemap line must name the origin this build used.
    expect(ROBOTS_SITEMAP_LINE).toBe(`Sitemap: ${new URL('sitemap-index.xml', site).href}`);
    expect(sitemapLocs('sitemap-index.xml')).toEqual([new URL('sitemap.xml', site).href]);
    const locs = sitemapLocs('sitemap.xml');
    expect(new Set(locs).size).toBe(locs.length);
    const files = locs.map((loc) => {
      const url = new URL(loc);
      expect(url.origin).toBe(new URL(site).origin);
      return `${decodeURIComponent(url.pathname).slice(1)}index.html`;
    });
    for (const file of files) expect(existsSync(join(DIST, file)), file).toBe(true);
    const pages = builtHtmlFiles().filter((file) => file !== '404.html');
    expect([...files].sort()).toEqual([...pages].sort());
    const served = await request.get('/sitemap-index.xml');
    expect(served.status()).toBe(200);
    expect(await served.text()).toContain('<sitemapindex');
  });
});

/*
 * "추천이 시작된 주" on the 12-20 edition: the hand-checked mattress case on the first screen and
 * its question page, and the /about totals against the derived headline. The case checks skip on
 * any other edition.
 */
test.describe('추천이 시작된 주', () => {
  const MATTRESS_SLUG = 'affordable-mattresses-ko';
  const CASE_WEEK = '2026-12-20';
  const CASE_LINE =
    '씰리 (Sealy)는 구글 AI 개요가 8주 중 12월 20일 주에 처음 꼽았고, 이름이 나온 인용 글 1곳도 같은 AI가 그 주에 처음 인용했어요 (보기) 자체 계산';
  const RANKE_ROW =
    'https://m.blog.naver.com/ranke0/224254375268?recommendCode=2&recommendTrackingCode=2';
  const CASE_TAGS = [
    '씰리 (Sealy) · 구글 AI 개요가 12월 20일 주에 처음 인용 · 그 주에 처음 꼽음',
    '씰리 (Sealy) · 네이버 AI 브리핑이 12월 13일 주에 처음 인용 · 그 주에 처음 꼽음',
  ];
  const SEALY_LINE =
    '8주 중 처음 꼽힌 주 · 네이버 AI 브리핑 12월 13일 주 · 이름이 나온 글 1곳도 같은 AI가 그 주에 처음 인용 / 8주 중 처음 꼽힌 주 · 구글 AI 개요 12월 20일 주 · 이름이 나온 글 1곳도 같은 AI가 그 주에 처음 인용 자체 계산';
  const YEOBAEK_LINE =
    '8주 중 처음 꼽힌 주 · 네이버 AI 브리핑 12월 20일 주 · 이름이 나온 글 2곳도 같은 AI가 그 주에 처음 인용 자체 계산';
  const YEOBAEK_TAG =
    '여백 에센셜 매트리스 · 네이버 AI 브리핑이 12월 20일 주에 처음 인용 · 그 주에 처음 꼽음';

  function caseAudit() {
    const audit = resolveAudit(loadSite(process.env), process.env);
    return audit?.week === CASE_WEEK ? audit : undefined;
  }

  test('the mattress chip check leads with the sentence about its own first row @data-smoke', async ({
    page,
  }) => {
    const audit = caseAudit();
    test.skip(audit === undefined, 'the hand-checked case is of the 12-20 edition');
    if (audit === undefined) return;
    const chip = landingChips(audit).find((item) => item.question.questionSlug === MATTRESS_SLUG);
    test.skip(chip === undefined, 'the mattress question is not a chip');
    if (chip === undefined) return;
    await page.setViewportSize(PHONE);
    await page.goto('/');
    await page.locator(`[data-chip="${chip.categoryKey}"]`).click();
    const block = page.locator(`[data-result="${chip.categoryKey}"] [data-landing-check]`);
    const line = block.locator('[data-start-line]');
    await expect(line).toContainText(CASE_LINE);
    await expect(line.locator('[data-derived-note]')).toHaveAttribute('href', '/about/#since');
    const rows = block.locator('li');
    await expect(rows.first().locator('[data-seen-url]')).toHaveAttribute(
      'data-seen-url',
      RANKE_ROW,
    );
    expect(await block.locator('[data-arrival-tag]').allInnerTexts()).toEqual(CASE_TAGS);
    const source = block.locator('[data-source-line]');
    await expect(source).toContainText(ATTRIBUTION);
    await expect(source).toContainText(EDITION_PATTERN);
  });

  test('the mattress question page writes the 씰리 and 여백 lines and tags every counted page @data-smoke', async ({
    page,
  }) => {
    test.skip(caseAudit() === undefined, 'the hand-checked case is of the 12-20 edition');
    await page.goto(`/q/${MATTRESS_SLUG}/`);
    const lineOf = (name: string) =>
      page.locator(`[data-brand-row][aria-label="${name}"] [data-brand-since]`);
    await expect(lineOf('씰리 (Sealy)')).toHaveText(SEALY_LINE);
    await expect(lineOf('여백 에센셜 매트리스')).toHaveText(YEOBAEK_LINE);
    // 여백's two arrival pages are its own blog posts, listed in the answer's cited pages only.
    await expect(page.locator('[data-arrival-tag]', { hasText: YEOBAEK_TAG })).toHaveCount(2);
    await expect(page.locator('[data-since-notes]')).toHaveCount(1);
  });

  test('/about/#since prints the derived totals with the source, the edition and 자체 계산 @data-smoke', async ({
    page,
  }) => {
    const audit = resolveAudit(loadSite(process.env), process.env);
    const totals = audit?.headline.starts;
    test.skip(totals === undefined, 'this build has no start totals');
    if (totals === undefined) return;
    console.log(`since totals ${JSON.stringify(totals)}`);
    await page.goto('/about/#since');
    const section = page.locator('[data-block="since-method"]');
    const line = section.locator('[data-since-totals]');
    await expect(line).toHaveAttribute('data-slots', String(totals.slots));
    await expect(line).toHaveAttribute('data-whole', String(totals.whole));
    await expect(line).toHaveAttribute('data-started', String(totals.started));
    await expect(line).toHaveAttribute('data-arrived', String(totals.arrived));
    await expect(line).toContainText(DERIVED_SOURCE);
    await expect(line).not.toContainText('최소');
    const source = section.locator('[data-source-line]');
    await expect(source).toContainText(ATTRIBUTION);
    await expect(source).toContainText(EDITION_PATTERN);
    await expect(source).toContainText(/자체\s계산/u);
  });
});
