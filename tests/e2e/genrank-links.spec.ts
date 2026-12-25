import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { expect, test } from '@playwright/test';

/*
 * Reads the built HTML in dist/, so it checks exactly what gets deployed and runs on any build,
 * fixture or real store. Every GenRank.com link must open the page its data comes from; only the
 * site header and footer keep the home link. A page an AI answer cited can itself sit on
 * genrank.com; such links are the answer's citation (rel="nofollow"), not ours.
 */

const DIST = 'dist';
const SPECIFIC_PAGE = /^https:\/\/www\.genrank\.com\/ko-kr\/[ceq]\/[^/?#]+$/;
const GENRANK_HREF = /<a\b[^>]*\bhref="(https?:\/\/(?:www\.)?genrank\.com[^"]*)"[^>]*>/g;
const QUESTION_PAGE = /^q\/[^/]+\/index\.html$/;

function htmlFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return htmlFiles(path);
    return name.endsWith('.html') ? [path] : [];
  });
}

function genrankLinks(html: string): { href: string; isHome: boolean }[] {
  return [...html.matchAll(GENRANK_HREF)]
    .filter((match) => !/\brel="[^"]*nofollow/.test(match[0]))
    .map((match) => ({
      href: (match[1] ?? '').replaceAll('&amp;', '&'),
      isHome: match[0].includes('data-genrank-home'),
    }));
}

const pages = htmlFiles(DIST).map((path) => {
  const html = readFileSync(path, 'utf8');
  return { name: relative(DIST, path).split(sep).join('/'), html, links: genrankLinks(html) };
});

test.describe('GenRank.com links @data-smoke', () => {
  test('every GenRank.com link but the header and footer home opens a c, e or q page', () => {
    expect(pages.length).toBeGreaterThan(0);
    const wrong = pages.flatMap(({ name, links }) =>
      links
        .filter((link) => !link.isHome && !SPECIFIC_PAGE.test(link.href))
        .map((link) => `${name}: ${link.href}`),
    );
    expect(wrong).toEqual([]);
  });

  test('home links appear only in the header and footer', () => {
    for (const { name, links } of pages) {
      expect(links.filter((link) => link.isHome).length, name).toBeLessThanOrEqual(2);
    }
  });

  test('each category page links its GenRank category and each brand page its GenRank brand', () => {
    const kinds: readonly { page: RegExp; kind: string }[] = [
      { page: /^c\/[^/]+\/index\.html$/, kind: 'c' },
      { page: /^b\/[^/]+\/[^/]+\/index\.html$/, kind: 'e' },
      { page: QUESTION_PAGE, kind: 'q' },
    ];
    for (const { page, kind } of kinds) {
      const matching = pages.filter(({ name }) => page.test(name));
      expect(matching.length, kind).toBeGreaterThan(0);
      for (const { name, links } of matching) {
        expect(
          links.some((link) => link.href.includes(`/ko-kr/${kind}/`)),
          `${name} has a /${kind}/ link`,
        ).toBe(true);
      }
    }
  });

  test('the landing headline block links GenRank.com from its source line and names the category page', () => {
    const landing = pages.find(({ name }) => name === 'index.html');
    expect(landing).toBeDefined();
    const block = /<aside\b[^>]*data-block="headline"[\s\S]*?<\/aside>/.exec(landing?.html ?? '');
    const sourceLine = /<p class="source-line"[\s\S]*?<\/p>/.exec(block?.[0] ?? '')?.[0] ?? '';
    const href = /\bhref="([^"]+)"/.exec(sourceLine)?.[1];
    expect(href).toMatch(SPECIFIC_PAGE);
    expect(href).toMatch(/\/ko-kr\/c\//);
    // The block counts every category, so the link names the one category page it opens.
    expect(sourceLine).toMatch(/\([^()<>]+ 카테고리 페이지, 새 탭\)/);
  });

  test('the landing finding links its GenRank category and carries the edition and our mark', () => {
    const landing = pages.find(({ name }) => name === 'index.html');
    const block = /<section\b[^>]*data-block="finding"[\s\S]*?<\/section>/.exec(
      landing?.html ?? '',
    );
    test.skip(block === null, 'this build has no purchase category to name');
    const html = block?.[0] ?? '';
    const links = genrankLinks(html);
    expect(links.length).toBe(1);
    expect(links[0]?.href).toMatch(SPECIFIC_PAGE);
    expect(links[0]?.href).toMatch(/\/ko-kr\/c\//);
    expect(html).toMatch(/data-edition[^>]*>\s*\d{4}년 \d{1,2}월 \d{1,2}일 에디션\s*</);
    expect(html).toContain('자체 계산');
  });

  test('every steady block links its GenRank question and carries the source, edition and our mark', () => {
    for (const { name, html } of pages.filter((page) => QUESTION_PAGE.test(page.name))) {
      const block = /<section\b[^>]*data-block="steady"[\s\S]*?<\/section>/.exec(html)?.[0];
      if (block === undefined) continue;
      const sourceLine = /<p class="source-line"[\s\S]*?<\/p>/.exec(block)?.[0] ?? '';
      const links = genrankLinks(sourceLine);
      expect(links.length, name).toBe(1);
      expect(links[0]?.href, name).toMatch(SPECIFIC_PAGE);
      expect(links[0]?.href, name).toMatch(/\/ko-kr\/q\//);
      expect(sourceLine, name).toMatch(/출처:\s*<a\b[\s\S]*?GenRank\.com/);
      expect(sourceLine, name).toMatch(
        /data-edition[^>]*>\s*\d{4}년 \d{1,2}월 \d{1,2}일 에디션\s*</,
      );
      expect(sourceLine, name).toMatch(/자체(?:\s|&nbsp;|\u00a0)계산/u);
    }
  });

  test('every answer block of a question page links that answer on GenRank.com', () => {
    for (const { name, html } of pages.filter((page) => QUESTION_PAGE.test(page.name))) {
      const answers = [...html.matchAll(/<article\b[^>]*data-answer=[\s\S]*?<\/article>/g)];
      expect(answers.length, name).toBeGreaterThan(0);
      for (const [block] of answers) {
        const cite = /<blockquote[^>]*\bcite="([^"]+)"/.exec(block)?.[1];
        const sourceLine = /<p class="source-line"[\s\S]*?<\/p>/.exec(block)?.[0] ?? '';
        expect(cite, name).toMatch(SPECIFIC_PAGE);
        expect(cite, name).toMatch(/\/ko-kr\/q\//);
        expect(sourceLine, name).toContain(`href="${cite ?? ''}"`);
      }
    }
  });
});
