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
import { chipKind } from '../../src/components/chips.ts';
import { OUT_OF_SCOPE_SHOWN, outOfScopeId } from '../../src/components/site-data.ts';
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
// How far below the question cards the next block may start at 1280 once the long list is folded.
const NEXT_BLOCK_MAX_OFFSET_PX = 600;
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

/** Chip kinds on the page for one question, in surface order, against the row's latest week. */
async function expectChipKinds(
  page: Page,
  row: MentionGridRow,
  surfaceIds: readonly string[],
  week: string,
): Promise<void> {
  const expected = surfaceIds.map((id) => {
    const cell = row.bySurface
      .find((entry) => entry.surfaceId === id)
      ?.weeks.find((w) => w.week === week);
    return cell === undefined ? 'not_measured' : chipKind(cell);
  });
  const shown = await page
    .locator(`[data-question="${row.questionSlug}"] [data-chip-kind]`)
    .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-chip-kind')));
  expect(shown, row.questionSlug).toEqual(expected);
}

test.describe('questions with mixed cell data', () => {
  // eslint-disable-next-line no-empty-pattern -- Playwright reads fixtures from an object pattern
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'one build, both widths set in the test');
  });

  test('chips and the 4-week table follow mixed cells without sideways scroll', async ({
    page,
  }) => {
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
          for (const row of featured.grid.slice(0, 6)) {
            await expectChipKinds(
              page,
              row,
              mixed.surfaces.map((surface) => surface.id),
              featured.window.toWeek,
            );
          }
        }
        await page.goto(`${base}${audit}`);
        // The open table names every week of every AI in text, measured or not.
        const firstRow = featured.grid[0];
        const weeks = firstRow?.bySurface[0]?.weeks.length ?? 0;
        await expect(
          page.locator('details[open] table.weeks tbody td[data-week-kind]'),
        ).toHaveCount(weeks * mixed.surfaces.length);
        const overflow = await page
          .locator('details[open] .table-scroll')
          .evaluate((el) => el.scrollWidth - el.clientWidth);
        expect(overflow, `4-week table scrolls at ${String(width)}`).toBeLessThanOrEqual(0);
        await page
          .locator('[data-block="questions"]')
          .screenshot({ path: join(SCREENS_DIR, `questions-mixed-${String(width)}.png`) });
      }

      // Without a gap verdict a comparison-only week stays a plain blank in the question strip.
      const quiet = quietWorklist(mixed);
      const quietAudit = `/b/${quiet.brand.id}/${quiet.category.key}/`;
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

  test('folds past the first rows and keeps the next block near the questions', async ({
    page,
  }) => {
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

        await expect(page.locator(`#${outOfScopeId(worklist)}`)).toBeVisible();

        const sideways = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(sideways, `sideways scroll at ${String(width)}`).toBeLessThanOrEqual(0);
        if (width === 1280) {
          const listBottom = await page
            .locator('[data-block="questions"] .q-list')
            .evaluate((el) => el.getBoundingClientRect().bottom);
          const pagesTop = await page
            .locator('[data-block="pages"]')
            .evaluate((el) => el.getBoundingClientRect().top);
          expect(pagesTop - listBottom).toBeLessThanOrEqual(NEXT_BLOCK_MAX_OFFSET_PX);
        }
        await page
          .locator('[data-block="questions"]')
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
