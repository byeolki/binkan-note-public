import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  OUT_OF_SCOPE_REASON,
  moreOutOfScopeLine,
  outOfScopeTitle,
} from '../../src/components/copy.ts';
import { OUT_OF_SCOPE_SHOWN, gapsHeadingId, outOfScopeId } from '../../src/components/site-data.ts';
import type {
  CellState,
  DerivedSite,
  MentionGridRow,
  Worklist,
} from '../../src/contracts/types.ts';

const SITE_JSON = 'fixtures/snapshot/site-derived.json';
const SCREENS_DIR = 'test-results/screens';
const WIDTHS = [390, 1280] as const;
const VIEWPORT_HEIGHT = 844;
// A brand near the bottom of the top 30 can have this many never-named questions.
const LONG_OUT_OF_SCOPE = 30;
// How far below the grid the gap list may start at 1280 once the long list is folded.
const GAP_LIST_MAX_OFFSET_PX = 600;
// The card layout's breakpoint, 58rem.
const PHONE_BREAK_PX = 928;
// Sub-pixel rounding between text ranges and the cell box.
const EDGE_TOLERANCE_PX = 0.5;
const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

type SurfaceCells = MentionGridRow['bySurface'][number];

function isAnswered(state: CellState): boolean {
  return state === 'mentioned' || state === 'not_mentioned';
}

/** Recomputes both counts from the cells, as the loader checks them. */
function recount(surface: SurfaceCells): SurfaceCells {
  const answered = surface.weeks.filter((cell) => isAnswered(cell.state));
  const count = {
    k: answered.filter((cell) => cell.state === 'mentioned').length,
    n: answered.length,
  };
  if (surface.rivalCount === undefined) return { ...surface, count };
  const rivalCount = { k: answered.filter((cell) => cell.rivalNamed === true).length, n: count.n };
  return { ...surface, count, rivalCount };
}

function withWeekState(surface: SurfaceCells, index: number, state: CellState): SurfaceCells {
  const weeks = surface.weeks.map((cell, i) => {
    if (i !== index) return cell;
    const { rivalNamed, ...rest } = cell;
    if (isAnswered(state) && rivalNamed !== undefined) return { ...rest, state, rivalNamed };
    return { ...rest, state };
  });
  return recount({ ...surface, weeks });
}

function allNoAnswer(surface: SurfaceCells): SurfaceCells {
  return surface.weeks.reduce((acc, _cell, i) => withWeekState(acc, i, 'no_answer'), surface);
}

function withoutRivalSide(surface: SurfaceCells): SurfaceCells {
  const weeks = surface.weeks.map((cell) => ({ week: cell.week, state: cell.state }));
  return recount({ surfaceId: surface.surfaceId, weeks, count: surface.count });
}

function brandOnlyWeek(surface: SurfaceCells, index: number): SurfaceCells {
  const weeks = surface.weeks.map((cell, i) =>
    i === index ? { ...cell, state: 'mentioned' as const, rivalNamed: false } : cell,
  );
  return recount({ ...surface, weeks });
}

type Edit = (surface: SurfaceCells) => SurfaceCells;

function editRow(row: MentionGridRow, edits: readonly (Edit | undefined)[]): MentionGridRow {
  return {
    ...row,
    bySurface: row.bySurface.map((surface, i) => edits[i]?.(surface) ?? surface),
  };
}

/**
 * The snapshot with the featured worklist's first two rows carrying every cell kind the sample
 * lacks: partly measured windows, unanswered weeks, an all-unanswered cell, a surface without a
 * comparison side and a week where only the brand is named. The edits sit in every column of the
 * three-column phone cards.
 */
function mixedSite(site: DerivedSite): DerivedSite {
  const copy = structuredClone(site);
  const featured = copy.worklists.find(
    (w) => w.brand.id === copy.featured.entityId && w.category.key === copy.featured.categoryKey,
  );
  if (featured === undefined) throw new Error('fixture has no featured worklist');
  const [first, second, ...rest] = featured.grid;
  if (first === undefined || second === undefined) throw new Error('featured grid is too short');
  featured.grid = [
    editRow(first, [
      (s) => withWeekState(s, 0, 'not_measured'),
      (s) => withWeekState(s, 1, 'no_answer'),
      allNoAnswer,
      withoutRivalSide,
      (s) => brandOnlyWeek(s, 0),
      (s) => withWeekState(withWeekState(s, 0, 'not_measured'), 1, 'not_measured'),
    ]),
    editRow(second, [
      allNoAnswer,
      (s) => withoutRivalSide(withWeekState(s, 2, 'no_answer')),
      (s) => withWeekState(s, 0, 'not_measured'),
      (s) => withWeekState(s, 3, 'no_answer'),
      withoutRivalSide,
      allNoAnswer,
    ]),
    ...rest,
  ];
  const quiet = copy.worklists.find((w) => w.gaps.length === 0 && w.grid.length > 0);
  const [quietFirst, ...quietRest] = quiet?.grid ?? [];
  if (quiet === undefined || quietFirst === undefined) {
    throw new Error('fixture has no worklist without gaps');
  }
  // A week where only the comparison side was named, in a worklist with no gap verdict at all.
  quiet.grid = [editRow(quietFirst, [(s) => withWeekState(s, 0, 'not_mentioned')]), ...quietRest];
  return copy;
}

/** The worklist `mixedSite` gave a comparison-only week without any gap verdict. */
function quietWorklist(site: DerivedSite): Worklist {
  const quiet = site.worklists.find((w) => w.gaps.length === 0 && w.grid.length > 0);
  if (quiet === undefined) throw new Error('mock has no worklist without gaps');
  return quiet;
}

function serveDir(root: string): Promise<Server> {
  const server = createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://x').pathname);
    let file = join(root, normalize(pathname));
    if (!file.startsWith(root)) {
      response.writeHead(403).end();
      return;
    }
    if (pathname.endsWith('/')) file = join(file, 'index.html');
    try {
      if (!statSync(file).isFile()) throw new Error(`not a file: ${file}`);
      response.writeHead(200, {
        'content-type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
      });
      response.end(readFileSync(file));
    } catch {
      // Any missing path is a plain 404, as the deployed host answers.
      response.writeHead(404).end();
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve(server);
    });
  });
}

interface Escape {
  cell: string;
  text: string;
  overflowLeft: number;
  overflowRight: number;
}

/** Visible text and marks in each grid cell that reach past the cell's own box. */
async function cellEscapes(page: Page, tolerance: number): Promise<Escape[]> {
  return page.locator('[data-block="grid"] td.cell').evaluateAll((cells, tol) => {
    const found: Escape[] = [];
    cells.forEach((cell, index) => {
      const box = cell.getBoundingClientRect();
      const rects: { rect: DOMRect; text: string }[] = [];
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const text = node.textContent?.trim() ?? '';
        const parent = node.parentElement;
        // Clipped text is for screen readers only and draws nothing outside the cell.
        if (text === '' || parent === null || parent.closest('.sr-only') !== null) continue;
        if (getComputedStyle(parent).clipPath !== 'none') continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) rects.push({ rect, text });
      }
      for (const mark of cell.querySelectorAll('.mark')) {
        rects.push({ rect: mark.getBoundingClientRect(), text: 'mark' });
      }
      for (const { rect, text } of rects) {
        if (rect.width === 0) continue;
        const overflowLeft = box.left - rect.left;
        const overflowRight = rect.right - box.right;
        if (overflowLeft > tol || overflowRight > tol) {
          found.push({ cell: `#${String(index)}`, text, overflowLeft, overflowRight });
        }
      }
    });
    return found;
  }, tolerance);
}

/**
 * The mock's first row on the audit page: a surface without the comparison side keeps one
 * `.cell-row` like the others, and a partly measured cell names its weeks once, beside the brand
 * count on wide screens and on the surface-name line on phones.
 */
async function expectMixedRowLayout(page: Page, width: number): Promise<void> {
  const cells = page.locator('[data-block="grid"] tbody tr').first().locator('td.cell');
  const noRival = cells.nth(3);
  await expect(noRival.locator('.cell-row')).toHaveCount(1);
  await expect(noRival.locator('.cell-text')).toHaveCount(0);
  const partial = cells.nth(0);
  await expect(partial.locator('.cell-row')).toHaveCount(2);
  const lead = partial.locator('.cell-lead');
  await expect(lead).toHaveText('3주 중');
  if (width < PHONE_BREAK_PX) {
    await expect(partial.locator('.cell-surface')).toContainText('· 3주 중');
    await expect(partial.locator('.cell-surface')).toBeVisible();
    expect(await lead.evaluate((el) => getComputedStyle(el).clipPath)).not.toBe('none');
  } else {
    await expect(lead).toBeVisible();
    expect(await lead.evaluate((el) => getComputedStyle(el).clipPath)).toBe('none');
  }
}

test.describe('grid with mixed cell data', () => {
  // eslint-disable-next-line no-empty-pattern -- Playwright reads fixtures from an object pattern
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'one build, both widths set in the test');
  });

  test('every cell keeps its text inside its column at 390 and 1280', async ({ page }) => {
    test.setTimeout(240_000);
    const site = JSON.parse(readFileSync(SITE_JSON, 'utf8')) as DerivedSite;
    const mixed = mixedSite(site);
    const featured = mixed.worklists.find(
      (w) =>
        w.brand.id === mixed.featured.entityId && w.category.key === mixed.featured.categoryKey,
    );
    if (featured === undefined) throw new Error('mock has no featured worklist');
    const audit = `/b/${featured.brand.id}/${featured.category.key}/`;
    const firstQuestion = `${audit}q/${featured.grid[0]?.questionSlug ?? ''}/`;

    const dir = mkdtempSync(join(tmpdir(), 'bn-grid-mixed-'));
    let server: Server | undefined;
    try {
      const siteJson = join(dir, 'site.json');
      writeFileSync(siteJson, JSON.stringify(mixed));
      const outDir = join(dir, 'dist');
      execFileSync('npx', ['astro', 'build', '--outDir', outDir], {
        env: { ...process.env, SITE_JSON: siteJson },
        stdio: 'pipe',
      });
      server = await serveDir(outDir);
      const { port } = server.address() as AddressInfo;
      const base = `http://127.0.0.1:${String(port)}`;
      mkdirSync(SCREENS_DIR, { recursive: true });

      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
        for (const path of ['/', audit, firstQuestion]) {
          await page.goto(`${base}${path}`);
          const sideways = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          );
          expect(sideways, `sideways scroll on ${path} at ${String(width)}`).toBeLessThanOrEqual(0);
          if (path === firstQuestion) {
            // The first row mixes surfaces with and without the comparison side.
            await expect(page.getByTestId('strip-rival-explainer')).toContainText(
              `한 주에 칸 두 개인 AI는 윗칸이 ${featured.brand.name}, 아랫칸이 비교 브랜드입니다.`,
            );
            continue;
          }
          expect(await page.locator('[data-block="grid"] td.cell').count()).toBeGreaterThan(0);
          expect(
            await cellEscapes(page, EDGE_TOLERANCE_PX),
            `cell text outside its column on ${path} at ${String(width)}`,
          ).toEqual([]);
        }
        await page.goto(`${base}${audit}`);
        await expectMixedRowLayout(page, width);
        await expect(page.locator('[data-block="grid"] tbody .mark-gap').first()).toBeVisible();
        await page
          .locator('[data-block="grid"]')
          .screenshot({ path: join(SCREENS_DIR, `grid-mixed-${String(width)}.png`) });
      }

      // Without a gap verdict a comparison-only week stays a plain blank, in the grid and strip.
      const quiet = quietWorklist(mixed);
      const quietAudit = `/b/${quiet.brand.id}/${quiet.category.key}/`;
      await page.goto(`${base}${quietAudit}`);
      await expect(
        page.locator('[data-block="grid"] .mark-not_mentioned[aria-label*="비교 브랜드 나옴"]'),
      ).not.toHaveCount(0);
      await expect(page.locator('.mark-gap')).toHaveCount(0);
      await expect(page.getByTestId('grid-legend-gap')).toHaveCount(0);
      await page.goto(`${base}${quietAudit}q/${quiet.grid[0]?.questionSlug ?? ''}/`);
      await expect(page.locator('.strip-state', { hasText: '비교 브랜드만 나옴' })).not.toHaveCount(
        0,
      );
      await expect(page.locator('.mark-gap')).toHaveCount(0);
    } finally {
      await new Promise<void>((resolve) => {
        if (server === undefined) {
          resolve();
          return;
        }
        server.close(() => {
          resolve();
        });
      });
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

/** The snapshot with the featured worklist naming `count` out-of-scope questions of real length. */
function longOutOfScopeSite(
  site: DerivedSite,
  count: number,
): { site: DerivedSite; worklist: Worklist } {
  const copy = structuredClone(site);
  const featured = copy.worklists.find(
    (w) => w.brand.id === copy.featured.entityId && w.category.key === copy.featured.categoryKey,
  );
  if (featured === undefined) throw new Error('fixture has no featured worklist');
  featured.outOfScope = Array.from({ length: count }, (_, i) => ({
    slug: `q-out-long-${String(i)}`,
    text: `동네에서 오래 앉아 있기 좋은 조용한 카페를 찾고 있는데 어디가 좋을까요 ${String(i + 1)}`,
    genrankUrl: `https://www.genrank.com/ko-kr/q/q-out-long-${String(i)}`,
  }));
  featured.outOfScopeQuestions = count;
  return { site: copy, worklist: featured };
}

test.describe('long out-of-scope list', () => {
  // eslint-disable-next-line no-empty-pattern -- Playwright reads fixtures from an object pattern
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'one build, both widths set in the test');
  });

  test('folds past the first rows and keeps the gap list near the grid', async ({ page }) => {
    test.setTimeout(240_000);
    const source = JSON.parse(readFileSync(SITE_JSON, 'utf8')) as DerivedSite;
    const { site, worklist } = longOutOfScopeSite(source, LONG_OUT_OF_SCOPE);
    const audit = `/b/${worklist.brand.id}/${worklist.category.key}/`;
    const dir = mkdtempSync(join(tmpdir(), 'bn-out-of-scope-'));
    let server: Server | undefined;
    try {
      const siteJson = join(dir, 'site.json');
      writeFileSync(siteJson, JSON.stringify(site));
      const outDir = join(dir, 'dist');
      execFileSync('npx', ['astro', 'build', '--outDir', outDir], {
        env: { ...process.env, SITE_JSON: siteJson },
        stdio: 'pipe',
      });
      server = await serveDir(outDir);
      const { port } = server.address() as AddressInfo;
      const base = `http://127.0.0.1:${String(port)}`;
      mkdirSync(SCREENS_DIR, { recursive: true });

      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
        await page.goto(`${base}${audit}`);
        const block = page.getByTestId('out-of-scope-rows');
        const fold = page.getByTestId('more-out-of-scope');
        await expect(block.locator('[data-out-of-scope]')).toHaveCount(LONG_OUT_OF_SCOPE);
        await expect(fold.locator('[data-out-of-scope]')).toHaveCount(
          LONG_OUT_OF_SCOPE - OUT_OF_SCOPE_SHOWN,
        );
        await expect(fold.locator('summary')).toHaveText(
          moreOutOfScopeLine(LONG_OUT_OF_SCOPE - OUT_OF_SCOPE_SHOWN),
        );
        await expect(fold).not.toHaveAttribute('open');
        // The heading and the reason stay outside the fold, so the no-gap and scope lines hold.
        await expect(block.locator('.out-of-scope-title')).toHaveText(
          outOfScopeTitle(LONG_OUT_OF_SCOPE),
        );
        await expect(fold.locator('.out-of-scope-title')).toHaveCount(0);
        await expect(block.locator('.out-of-scope-note')).toHaveText(OUT_OF_SCOPE_REASON);
        await expect(fold.locator('.out-of-scope-note')).toHaveCount(0);

        const scopeLink = page.getByTestId('out-of-scope').locator('a');
        await expect(scopeLink).toHaveAttribute('href', `#${outOfScopeId(worklist)}`);
        await expect(page.locator(`#${outOfScopeId(worklist)}`)).toBeVisible();

        const sideways = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(sideways, `sideways scroll at ${String(width)}`).toBeLessThanOrEqual(0);
        if (width === 1280) {
          const gridBottom = await page
            .locator('[data-block="grid"] .grid-scroll')
            .evaluate((el) => el.getBoundingClientRect().bottom);
          const gapTop = await page
            .locator(`#${gapsHeadingId(worklist)}`)
            .evaluate((el) => el.getBoundingClientRect().top);
          expect(gapTop - gridBottom).toBeLessThanOrEqual(GAP_LIST_MAX_OFFSET_PX);
        }
        await page
          .locator('[data-block="grid"]')
          .screenshot({ path: join(SCREENS_DIR, `out-of-scope-long-${String(width)}.png`) });
      }
    } finally {
      await new Promise<void>((resolve) => {
        if (server === undefined) {
          resolve();
          return;
        }
        server.close(() => {
          resolve();
        });
      });
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
