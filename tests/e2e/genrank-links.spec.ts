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
const GENRANK_HOME_PATH = /^https:\/\/(?:www\.)?genrank\.com\/(?:ko-kr\/?)?$/;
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
  test('every GenRank.com link but the header and footer home opens a specific page', () => {
    expect(pages.length).toBeGreaterThan(0);
    const wrong = pages.flatMap(({ name, links }) =>
      links
        .filter((link) => !link.isHome && GENRANK_HOME_PATH.test(link.href))
        .map((link) => `${name}: ${link.href}`),
    );
    expect(wrong).toEqual([]);
  });

  test('home links appear only in the header and footer', () => {
    for (const { name, links } of pages) {
      expect(links.filter((link) => link.isHome).length, name).toBeLessThanOrEqual(2);
    }
  });

  test('every answer block of a question page links that answer on GenRank.com', () => {
    for (const { name, html } of pages.filter((page) => QUESTION_PAGE.test(page.name))) {
      const answers = [...html.matchAll(/<article\b[^>]*data-answer=[\s\S]*?<\/article>/g)];
      expect(answers.length, name).toBeGreaterThan(0);
      for (const [block] of answers) {
        const cite = /<blockquote[^>]*\bcite="([^"]+)"/.exec(block)?.[1];
        const sourceLine = /<p class="source-line"[\s\S]*?<\/p>/.exec(block)?.[0] ?? '';
        expect(cite, name).toMatch(/genrank\.com/);
        expect(sourceLine, name).toContain(`href="${cite ?? ''}"`);
      }
    }
  });
});
