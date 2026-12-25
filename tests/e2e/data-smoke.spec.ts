import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { QuestionAgreement, QuestionLabel } from '../../src/contracts/types.ts';
import { answersByEvidence, resolveAudit, surfaceLabel } from '../../src/components/audit-data.ts';
import { loadSite } from '../../src/components/site-data.ts';
import { editionLabelFor } from '../../src/components/copy.ts';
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
  answerWords,
  answerWordsLine,
} from '../../src/components/answer-words.ts';
import { allPageMeta } from '../../src/og/page-meta.ts';
import {
  agreementLine,
  agreementShortLine,
  editionAgreementLine,
  groupedCount,
  servicesCount,
  sharedState,
} from '../../src/components/agreement-view.ts';
import { ZERO_CHECKS, hasZeroCheck } from '../../src/components/shared-zero-checks.ts';
import { steadySentence } from '../../src/components/steady-view.ts';
import {
  bestDisclosedPair,
  chipAgreements,
  landingChips,
  leadAgreement,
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

/*
 * Data-agnostic smoke checks: they run against any build, fixture or real store, so they read
 * routes and labels from the served pages (or the built dist/ they are served from) instead of
 * hard-coded slugs. The lower-bound check reads the derived site the build read, from the same
 * DATA_DIR or SITE_JSON environment. The refresh workflow selects them with `--grep @data-smoke`
 * before each deploy.
 */

const ATTRIBUTION = '출처: GenRank.com';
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
const ANSWER_WORDS_SAMPLE = 6;
const CITED_WEEKS_SAMPLE = 8;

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
 * past the viewport, so a failure on a runner with other font metrics names its cause in the log.
 */
async function sidewaysOverflow(page: Page): Promise<string | undefined> {
  return page.evaluate(() => {
    const root = document.documentElement;
    const overflow = root.scrollWidth - root.clientWidth;
    if (overflow <= 0) return undefined;
    const viewport = root.clientWidth;
    const sticksOut = (element: Element): boolean =>
      element.getBoundingClientRect().right > viewport + 0.5;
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
      .slice(0, 3)
      .map(describe);
    return `+${String(overflow)}px at viewport ${String(viewport)}px: ${culprits.join('; ')}`;
  });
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

/** The README's first paragraph: the text between the title and the next blank line. */
function readmeLead(readme: string): string {
  const afterTitle = readme.replace(/^# [^\n]*\n+/u, '');
  return afterTitle.split(/\n\s*\n/u)[0] ?? '';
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
  // phone result shows its question and its button row; the positions are logged by the first
  // screen measurement in landing.spec.
  test('a phone result shows its question and its button row @data-smoke', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/');
    // The chip's label table beside the result carries the same data-result key.
    const result = page.locator('article[data-result]:visible');
    await expect(result).toHaveCount(1);
    await expect(result.locator('.result__q')).toBeVisible();
    await expect(result.locator('[data-todo-link]')).toBeVisible();
    await expect(result.locator('[data-todo-link]')).toHaveAttribute('href', /^\/q\/.+#todo$/u);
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
      // The page renders the scene from the excerpt, which needs an answer sentence holding the pair.
      const excerpt = pair === undefined ? undefined : pairExcerpt(chip.question, pair);
      const hasPair = excerpt !== undefined;
      const hasQuote = leadQuote(chip.question, quotedScene(excerpt)) !== undefined;
      await expect(result.locator('[data-lead-quote]')).toHaveCount(hasQuote ? 1 : 0);
      await expect(result.locator('[data-scene] s')).toHaveCount(hasPair ? 1 : 0);
      await expect(result.locator('[data-exhibit-toggle]')).toHaveCount(hasPair ? 1 : 0);
    }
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
    const page = await context.newPage();
    const overflowing: string[] = [];
    for (const route of routes) {
      await gotoInSweep(page, route);
      const overflow = await sidewaysOverflow(page);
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
   * category's result block. The README's first paragraph quotes the finding and the edition-wide
   * silent count for the edition it names; when it names the edition this build read, a new
   * edition cannot leave them stale without failing here.
   */
  test('the landing finding and the README first paragraph carry the derived numbers @data-smoke', async ({
    page,
  }) => {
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

    const lead = readmeLead(readFileSync('README.md', 'utf8'));
    test.skip(
      !lead.includes(editionLabelFor(audit.week)),
      'the README names another edition than this build',
    );
    const numbers = [
      finding.nameKo,
      `${String(finding.answers.n)}개 중 최소 ${String(finding.answers.k)}개`,
      finding.part.kind === 'disclosed_sentences'
        ? `최소 ${String(finding.part.sentences)}개`
        : `${String(finding.part.pagesCited)}곳 중 최소 ${String(finding.part.pages)}곳`,
    ];
    const silent = audit.headline.answersSilentOnDisclosure;
    if (silent.k > 0) {
      numbers.push(
        `AI 답변 ${String(silent.n)}개 중 최소 ${String(silent.k)}개는 답변 어디에도 협찬·광고·제휴 같은 말이 없었습니다`,
      );
    }
    // The paragraph leads with the first chip category's agreement and the edition-wide base rate.
    const first = leadAgreement(audit)?.label;
    if (first !== undefined) {
      const { agreement } = first;
      const state = sharedState({ ...first, agreement }, ZERO_CHECKS);
      numbers.push(
        first.questionText,
        `AI ${servicesCount(agreement.surfaces.length)}이`,
        agreement.brand.nameKo,
        `인용한 페이지 ${groupedCount(agreement.pages)}곳 중 AI 두 곳 이상이 함께 인용한 페이지는 ${
          state.kind === 'some'
            ? `최소 ${String(state.pages)}곳`
            : state.kind === 'checked_zero'
              ? '0곳'
              : '찾지 못했'
        }`,
      );
    }
    const totals = audit.headline.agreement;
    if (totals.sharedPages.k > 0) {
      numbers.push(editionAgreementLine(audit.questions.length, totals).replace(/이에요\.$/u, ''));
    }
    for (const text of numbers) expect(lead, text).toContain(text);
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
    const chips = landingChips(audit);
    const agreements = chipAgreements(audit, chips);
    for (const [index, chip] of chips.entries()) {
      const { question } = chip;
      const result = `[data-result="${chip.categoryKey}"]`;
      const shown = agreements[index] ?? null;
      expect(question.counts.disclosedPages.k, chip.name).toBeGreaterThan(0);
      if (shown === null) {
        await expect(page.locator(`${result} [data-agree]`)).toHaveCount(0);
        await expect(page.locator(`${result} [data-agree-short]`)).toHaveCount(0);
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
        namedAgreementLine(
          asked,
          agreementShortLine(label.agreement, sharedState(label, ZERO_CHECKS)),
        ),
      );
    }
    const agreeing = audit.questions.flatMap((label) =>
      label.agreement === null ? [] : [{ ...label, agreement: label.agreement }],
    );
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

  test('unknown address shows the not-found page @data-smoke', async ({ page }) => {
    const response = await page.goto(MISSING_PATH);
    expect(response?.status()).toBe(404);
    await expect(page.getByTestId('not-found-index')).toBeVisible();
  });
});
