import { expect, test } from '@playwright/test';
import { resolveAudit } from '../../src/components/audit-data.ts';
import { editionLabelFor } from '../../src/components/copy.ts';
import { SITE_NAME } from '../../src/components/label-copy.ts';
import { ONE_LIST_CHECKS } from '../../src/components/one-list-checks.ts';
import {
  ONE_LIST_ANCHOR,
  ONE_LIST_PATH,
  ONE_LIST_TITLE,
  caseAnchor,
  oneListCount,
  oneListLede,
  routeCases,
} from '../../src/components/one-list-view.ts';
import { loadSite } from '../../src/components/site-data.ts';
import { oneListMeta } from '../../src/og/page-meta.ts';

/*
 * The /one-list/ page on whatever build is served, fixture or real store: its own title,
 * description and share card, the source and edition line, the sentence and rows the derived site
 * gives, the method box, no count beside a service name, no sideways scroll on phones, and the
 * /about section that links to it. The fixture names fewer than four brands per answer, so there
 * the page states that it found none.
 */

const site = loadSite(process.env);
const audit = resolveAudit(site, process.env);
const cases = audit === undefined ? [] : routeCases(audit.questions, ONE_LIST_CHECKS);
const ATTRIBUTION = '출처: GenRank.com';
// The source line keeps "자체 계산" on one line with a no-break space.
const DERIVED = /자체\s계산/u;
const PHONE_WIDTHS = [320, 360, 390] as const;
const MATRIX_PROJECT = 'desktop-1280';

/** Spots where a service name sits right next to a number: a per-service count. */
function serviceCounts(text: string, names: readonly string[]): string[] {
  return names.flatMap((name) => {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
    const pattern = new RegExp(`${escaped}\\S{0,2}\\s?\\d|\\d\\S{0,3}\\s?${escaped}`, 'gu');
    return [...text.matchAll(pattern)].map((match) => match[0]);
  });
}

test.describe('/one-list/', () => {
  test('carries its own title, description, share card, source line and edition', async ({
    page,
  }) => {
    const meta = oneListMeta(site, audit);
    await page.goto(ONE_LIST_PATH);
    await expect(page).toHaveTitle(`${ONE_LIST_TITLE} | ${SITE_NAME}`);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      meta.description,
    );
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      /\/og\/one-list\.png$/u,
    );
    await expect(page.locator('h1')).toHaveText(ONE_LIST_TITLE);
    const sources = page.locator('[data-source-line]');
    expect(await sources.count()).toBeGreaterThan(0);
    for (const line of await sources.allTextContents()) {
      expect(line).toContain(ATTRIBUTION);
      expect(line).toMatch(/\d{4}년 \d{1,2}월 \d{1,2}일 에디션/u);
      expect(line).toMatch(DERIVED);
    }
  });

  test('states the derived sentence and lists one row per case with its links', async ({
    page,
  }) => {
    test.skip(audit === undefined, 'no audit in this build');
    if (audit === undefined) return;
    const count = oneListCount(audit.questions, cases);
    await page.goto(ONE_LIST_PATH);
    const lede = page.locator('[data-one-list-lede]');
    await expect(lede).toHaveText(oneListLede(editionLabelFor(audit.week), count));
    await expect(lede).toContainText(DERIVED);
    await expect(lede).toHaveAttribute('data-listing', String(count.listing));
    await expect(lede).toHaveAttribute('data-holding', String(count.holding));
    const rows = page.locator('[data-one-list-row]');
    await expect(rows).toHaveCount(cases.length);
    for (const item of cases) {
      const row = page.locator(`[id="${caseAnchor(item)}"]`);
      await expect(row.locator('[data-one-list-question]')).toHaveAttribute(
        'href',
        `/q/${item.questionSlug}/`,
      );
      await expect(row.locator('a[data-deep-link="question"]')).toHaveAttribute(
        'href',
        item.genrankUrl,
      );
      await expect(row.locator('[data-one-list-page]')).toHaveCount(1);
      await expect(row).toHaveAttribute('data-names', String(item.names.length));
    }
  });

  test('keeps the method box and prints no count beside a service name', async ({ page }) => {
    await page.goto(ONE_LIST_PATH);
    const method = page.locator('[data-one-list-method]');
    test.skip((await method.count()) === 0, 'no audit in this build');
    await expect(method).toContainText('읽지 못한 페이지는 세지 않아서 최소예요');
    await expect(method).toContainText('이름은 GenRank.com이 답변에서 뽑은 브랜드 목록을 썼어요');
    await expect(method).toContainText('이 글을 그대로 옮겼다는 뜻은 아니에요');
    await expect(method).toContainText('첫 화면에 보이는 사례만 본문을 손으로 확인했어요');
    const text = (await page.locator('main').textContent()) ?? '';
    expect(
      serviceCounts(
        text,
        site.surfaces.map((surface) => surface.name),
      ),
    ).toEqual([]);
    expect(text).not.toMatch(/베꼈|순위 조작|매출 순위/u);
  });

  test('/about explains the rule and links to the page', async ({ page }) => {
    await page.goto(`/about/#${ONE_LIST_ANCHOR}`);
    const section = page.locator(`section#${ONE_LIST_ANCHOR}`);
    await expect(section.locator('h2')).toHaveText(ONE_LIST_TITLE);
    await expect(section).toContainText('4곳 이상');
    await expect(section).toContainText('최소');
    await expect(section.locator('[data-one-list-link]')).toHaveAttribute('href', ONE_LIST_PATH);
    await expect(
      page.locator(`nav.toc a[href="#${ONE_LIST_ANCHOR}"]`),
      'the table of contents lists it',
    ).toHaveCount(1);
  });

  test('every row puts the host and links on the line after the page title at 1280 @data-smoke', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== MATRIX_PROJECT, 'sets its own viewport');
    test.skip(cases.length === 0, 'this build has no one-list case');
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    await page.goto(ONE_LIST_PATH);
    const rows = await page.locator('p.cp__meta').evaluateAll((metas) =>
      metas.map((meta) => {
        const first = meta.querySelector('.cp__sim')?.getBoundingClientRect();
        const part = meta.querySelector('.cp__part')?.getBoundingClientRect();
        return first === undefined || part === undefined ? null : part.top - first.bottom;
      }),
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const gap of rows) expect(gap ?? -1).toBeGreaterThanOrEqual(-1);
    await context.close();
  });

  for (const width of PHONE_WIDTHS) {
    test(`does not scroll sideways at ${String(width)}`, async ({ browser }, testInfo) => {
      test.skip(testInfo.project.name !== MATRIX_PROJECT, 'sets its own viewport');
      const context = await browser.newContext({ viewport: { width, height: 844 } });
      const page = await context.newPage();
      await page.goto(ONE_LIST_PATH);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      await context.close();
    });
  }
});
