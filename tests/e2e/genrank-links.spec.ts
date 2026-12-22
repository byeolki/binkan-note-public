import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { expect, test } from '@playwright/test';

/*
 * Reads the built HTML in dist/, so it checks exactly what gets deployed and runs on any build,
 * fixture or real store. Every GenRank.com link must open the question, brand or category page its
 * data comes from; only the site header and footer keep the home link. A page an AI answer cited
 * can itself sit on genrank.com; such links are the answer's citation (rel="nofollow"), not ours.
 */

const DIST = 'dist';
const SPECIFIC_PAGE = /^https:\/\/www\.genrank\.com\/ko-kr\/[ceq]\/[^/?#]+$/;
const GENRANK_HREF = /<a\b[^>]*\bhref="(https?:\/\/(?:www\.)?genrank\.com[^"]*)"[^>]*>/g;
const AUDIT_PAGE = /^b\/[^/]+\/[^/]+\/index\.html$/;
const QUESTION_PAGE = /^b\/[^/]+\/[^/]+\/q\/[^/]+\/index\.html$/;

function htmlFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return htmlFiles(path);
    return name.endsWith('.html') ? [path] : [];
  });
}

function pageName(path: string): string {
  return relative(DIST, path).split(sep).join('/');
}

function genrankLinks(html: string): { href: string; isHome: boolean }[] {
  return [...html.matchAll(GENRANK_HREF)]
    .filter((match) => !/\brel="[^"]*nofollow/.test(match[0]))
    .map((match) => ({
      href: (match[1] ?? '').replaceAll('&amp;', '&'),
      isHome: match[0].includes('data-genrank-home'),
    }));
}

const pages = htmlFiles(DIST).map((path) => ({
  name: pageName(path),
  links: genrankLinks(readFileSync(path, 'utf8')),
}));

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
      const homes = links.filter((link) => link.isHome);
      expect(homes.length, name).toBeLessThanOrEqual(2);
    }
  });

  test('each audit page links a category, a brand and a question page', () => {
    const audits = pages.filter(({ name }) => AUDIT_PAGE.test(name));
    expect(audits.length).toBeGreaterThan(0);
    for (const { name, links } of audits) {
      for (const kind of ['c', 'e', 'q']) {
        expect(
          links.some((link) => link.href.includes(`/ko-kr/${kind}/`)),
          `${name} has a /${kind}/ link`,
        ).toBe(true);
      }
    }
  });

  test('each question page links its own question in every source line', () => {
    const questions = pages.filter(({ name }) => QUESTION_PAGE.test(name));
    expect(questions.length).toBeGreaterThan(0);
    for (const { name } of questions) {
      const html = readFileSync(join(DIST, name), 'utf8');
      const sourceLinks = [...html.matchAll(/<p class="source-line"[\s\S]*?<\/p>/g)].map(
        (match) => /href="([^"]+)"/.exec(match[0])?.[1],
      );
      expect(sourceLinks.length, name).toBeGreaterThan(0);
      for (const href of sourceLinks) expect(href, name).toMatch(/\/ko-kr\/q\//);
    }
  });
});
