import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { expect, test } from '@playwright/test';
import { resolveAudit } from '../../src/components/audit-data.ts';
import { editionLabelFor } from '../../src/components/copy.ts';
import { landingChips } from '../../src/components/landing-result.ts';
import { FIND_ACT_LINE, findSources } from '../../src/components/find-view.ts';
import { questionLabelPath } from '../../src/components/routes.ts';
import { loadSite } from '../../src/components/site-data.ts';
import {
  allPageMeta,
  fitDescription,
  landingMeta,
  oneListMeta,
  questionDescriptionCandidates,
  type PageMeta,
} from '../../src/og/page-meta.ts';
import { routeOf } from './lower-bounds.ts';

/*
 * Reads the built HTML and share cards in dist/, so it runs on any build, fixture or real store:
 * every page carries its own title, description and 1200x630 share card.
 */

const DIST = 'dist';
const OG_WIDTH = 1200;
const OG_HEIGHT = 630;
const PNG_SIGNATURE = '89504e470d0a1a0a';
const NOT_FOUND_PAGE = '404.html';
const CANONICAL = 'link[rel="canonical"]';
const DESCRIPTION = 'meta[name="description"]';
const OG_IMAGE = 'meta[property="og:image"]';
const DESCRIPTION_MAX_CHARS = 160;
/** The README line that quotes built descriptions, by the words that open the quotes. */
const README_QUOTES_MARK = '실제 빌드 설명';
const graphemes = new Intl.Segmenter('ko', { granularity: 'grapheme' });
const REQUIRED = [
  'meta[name="description"]',
  'link[rel="canonical"]',
  'meta[property="og:type"]',
  'meta[property="og:site_name"]',
  'meta[property="og:locale"]',
  'meta[property="og:url"]',
  'meta[property="og:title"]',
  'meta[property="og:description"]',
  'meta[property="og:image"]',
  'meta[property="og:image:width"]',
  'meta[property="og:image:height"]',
  'meta[property="og:image:alt"]',
  'meta[name="twitter:card"]',
  'meta[name="twitter:title"]',
  'meta[name="twitter:description"]',
  'meta[name="twitter:image"]',
];

function htmlFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return htmlFiles(path);
    return name.endsWith('.html') ? [path] : [];
  });
}

/** The content (or href) of the first tag matching a simple `tag[attr="value"]` selector. */
function tagValue(html: string, selector: string): string | undefined {
  const match = /^(\w+)\[(\w+)="([^"]+)"\]$/.exec(selector);
  if (match === null) throw new Error(`unsupported selector ${selector}`);
  const [, tag, attr, value] = match;
  const element = new RegExp(`<${tag ?? ''}\\b[^>]*\\b${attr ?? ''}="${value ?? ''}"[^>]*>`).exec(
    html,
  );
  if (element === null) return undefined;
  return /\b(?:content|href)="([^"]*)"/.exec(element[0])?.[1];
}

function decodeEntities(text: string): string {
  return text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&#x27;', "'")
    .replaceAll('&amp;', '&');
}

function graphemeCount(text: string): number {
  return Array.from(graphemes.segment(text)).length;
}

/**
 * Question pages whose description may run past a search result: every candidate holds the whole
 * question text, so a long legitimate question leaves none within the length, and the page takes
 * the shortest rather than cut the question. Keyed by route, valued by that shortest candidate.
 */
function unavoidablyLongDescriptions(): Map<string, string> {
  const audit = resolveAudit(loadSite(process.env), process.env);
  const allowed = new Map<string, string>();
  for (const label of audit?.questions ?? []) {
    const candidates = questionDescriptionCandidates(label);
    if (candidates.every((text) => graphemeCount(text) > DESCRIPTION_MAX_CHARS)) {
      allowed.set(questionLabelPath(label.questionSlug), fitDescription(candidates));
    }
  }
  return allowed;
}

function pngSize(path: string): { width: number; height: number } {
  const bytes = readFileSync(path);
  expect(bytes.subarray(0, 8).toString('hex'), path).toBe(PNG_SIGNATURE);
  // IHDR is the first chunk: width and height are big-endian at bytes 16 and 20.
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

const pages = htmlFiles(DIST).map((path) => ({
  name: relative(DIST, path).split(sep).join('/'),
  html: readFileSync(path, 'utf8'),
}));

test.describe('share previews @data-smoke', () => {
  test('every page has its title, description, canonical, og and twitter tags', () => {
    expect(pages.length).toBeGreaterThan(0);
    for (const { name, html } of pages) {
      for (const selector of REQUIRED) {
        if (name === NOT_FOUND_PAGE && selector === CANONICAL) continue;
        expect(tagValue(html, selector), `${name} ${selector}`).toBeTruthy();
      }
      expect(tagValue(html, 'meta[property="og:locale"]'), name).toBe('ko_KR');
      expect(tagValue(html, 'meta[property="og:site_name"]'), name).toBe('협찬 성분표');
      expect(tagValue(html, 'meta[name="twitter:card"]'), name).toBe('summary_large_image');
      expect(tagValue(html, 'meta[property="og:image:width"]'), name).toBe(String(OG_WIDTH));
      expect(tagValue(html, 'meta[property="og:image:height"]'), name).toBe(String(OG_HEIGHT));
    }
  });

  test('404 has no canonical and shares the site root', () => {
    const notFound = pages.find(({ name }) => name === NOT_FOUND_PAGE);
    const landing = pages.find(({ name }) => name === 'index.html');
    if (notFound === undefined || landing === undefined) throw new Error('404 or landing missing');
    expect(tagValue(notFound.html, CANONICAL)).toBeUndefined();
    expect(tagValue(notFound.html, 'meta[property="og:url"]')).toBe(
      tagValue(landing.html, 'meta[property="og:url"]'),
    );
  });

  test('every page title is unique', () => {
    const titles = pages
      .filter(({ name }) => name !== NOT_FOUND_PAGE)
      .map(({ html }) => /<title>([^<]*)<\/title>/.exec(html)?.[1]);
    expect(new Set(titles).size).toBe(titles.length);
  });

  test('every og:image exists in dist and is a 1200x630 PNG', () => {
    const images = new Set(
      pages.map(({ html }) => tagValue(html, 'meta[property="og:image"]') ?? ''),
    );
    for (const image of images) {
      const path = new URL(image, 'http://site.invalid').pathname;
      expect(pngSize(join(DIST, path)), image).toEqual({ width: OG_WIDTH, height: OG_HEIGHT });
    }
  });

  test('question, category and brand pages each get their own card and description', () => {
    const dataPages = pages.filter(({ name }) => /^[qcb]\//.test(name));
    expect(dataPages.length).toBeGreaterThan(0);
    const images = dataPages.map(({ html }) => tagValue(html, 'meta[property="og:image"]'));
    const descriptions = dataPages.map(({ html }) => tagValue(html, 'meta[name="description"]'));
    expect(new Set(images).size).toBe(dataPages.length);
    expect(new Set(descriptions).size).toBe(dataPages.length);
  });

  test('no two built pages share a description, and each fits a search result', () => {
    const descriptions = pages.map(({ name, html }) => ({
      name,
      text: decodeEntities(tagValue(html, DESCRIPTION) ?? ''),
    }));
    const allowedLong = unavoidablyLongDescriptions();
    const seen = new Map<string, string>();
    for (const { name, text } of descriptions) {
      expect(text, name).not.toBe('');
      const shortestLong = allowedLong.get(routeOf(name));
      if (shortestLong === undefined) {
        expect(graphemeCount(text), name).toBeLessThanOrEqual(DESCRIPTION_MAX_CHARS);
      } else {
        expect(text, `${name} takes the shortest description`).toBe(shortestLong);
      }
      expect(seen.get(text), `${name} repeats a description`).toBeUndefined();
      seen.set(text, name);
    }
  });

  // The landing leads with the first chip's question and count, the first thing its screen shows,
  // never with the agreement count, and /one-list/ has its own card.
  test('the landing and /one-list/ carry the title, description and card the meta module builds', () => {
    const site = loadSite(process.env);
    const audit = resolveAudit(site, process.env);
    for (const [name, meta] of [
      ['index.html', landingMeta(site, audit)],
      ['one-list/index.html', oneListMeta(site, audit)],
    ] as const) {
      const page = pages.find((entry) => entry.name === name);
      if (page === undefined) throw new Error(`${name} missing`);
      const title = decodeEntities(/<title>([^<]*)<\/title>/.exec(page.html)?.[1] ?? '');
      expect(title, name).toBe(`${meta.title ?? ''} | 협찬 성분표`);
      expect(decodeEntities(tagValue(page.html, DESCRIPTION) ?? ''), name).toBe(meta.description);
      expect(tagValue(page.html, OG_IMAGE), name).toMatch(
        new RegExp(`${meta.imagePath.replaceAll('.', '\\.')}$`, 'u'),
      );
    }
    const landing = landingMeta(site, audit);
    expect(landing.title ?? '').not.toContain('함께 인용');
    expect(landing.description).not.toContain('함께 인용');
    const chip = audit === undefined ? undefined : landingChips(audit)[0];
    if (chip !== undefined) {
      expect(landing.description).toContain(`「${chip.question.questionText}」 질문의 인용 페이지`);
      expect(landing.imageAlt).toContain(`「${chip.question.questionText}」 질문의 인용 페이지`);
      // With a line to find, the preview leads with the act the first screen asks for.
      if (findSources(chip.question, null).length > 0) {
        expect(landing.description).toMatch(new RegExp(`^협찬 성분표: ${FIND_ACT_LINE}`, 'u'));
        expect(landing.imageAlt).toContain(FIND_ACT_LINE);
      }
    }
  });

  /*
   * A quick reader of the first HTML often takes an attribute with this one regex, which stops at
   * the first quote mark of either kind. Every description, share image and title must come out
   * whole through it, not empty or cut.
   */
  test('a naive regex reads the whole description, og:image and title of the main pages', () => {
    const site = loadSite(process.env);
    const audit = resolveAudit(site, process.env);
    const metas = allPageMeta(site, audit);
    const firstQuestion = audit?.questions[0];
    const routes = [
      '/',
      '/one-list/',
      '/about/',
      ...(firstQuestion === undefined ? [] : [questionLabelPath(firstQuestion.questionSlug)]),
    ];
    const naiveContent = /content=["']([^"']*)["']/u;
    const tagOf = (html: string, attr: string): string => {
      const tag = new RegExp(`<meta\\b[^>]*\\b${attr}[^>]*>`, 'u').exec(html)?.[0];
      if (tag === undefined) throw new Error(`no tag with ${attr}`);
      return tag;
    };
    for (const route of routes) {
      const meta: PageMeta | undefined = metas.find((item) => item.route === route);
      if (meta === undefined) throw new Error(`no meta for ${route}`);
      const page = pages.find((entry) => routeOf(entry.name) === route);
      if (page === undefined) throw new Error(`${route} missing from dist`);
      const description = naiveContent.exec(tagOf(page.html, 'name="description"'))?.[1] ?? '';
      expect(description, route).not.toBe('');
      expect(decodeEntities(description), route).toBe(meta.description);
      for (const attr of ['property="og:description"', 'name="twitter:description"']) {
        const value = naiveContent.exec(tagOf(page.html, attr))?.[1] ?? '';
        expect(decodeEntities(value), `${route} ${attr}`).toBe(meta.description);
      }
      for (const attr of ['property="og:image:alt"', 'name="twitter:image:alt"']) {
        const value = naiveContent.exec(tagOf(page.html, attr))?.[1] ?? '';
        expect(decodeEntities(value), `${route} ${attr}`).toBe(meta.imageAlt);
      }
      const image = naiveContent.exec(tagOf(page.html, 'property="og:image"'))?.[1] ?? '';
      expect(image, route).toMatch(new RegExp(`${meta.imagePath.replaceAll('.', '\\.')}$`, 'u'));
      const title = decodeEntities(/<title>([^<]*)<\/title>/u.exec(page.html)?.[1] ?? '');
      expect(title, route).toBe(`${meta.title ?? meta.card.title} | 협찬 성분표`);
    }
  });

  /*
   * The README quotes the built description of a few pages from a real build. The quotes must be
   * what this build writes, word for word; a build of an edition the README does not name, or the
   * fixture build, skips.
   */
  test('the README quotes the descriptions this build writes', () => {
    const site = loadSite(process.env);
    test.skip(site.manifest.dataMode === 'sample', 'the README quotes a real-data build');
    const audit = resolveAudit(site, process.env);
    if (audit === undefined) throw new Error('a real-data build carries an audit');
    const readme = readFileSync('README.md', 'utf8');
    const row = readme.split('\n').find((line) => line.includes(README_QUOTES_MARK));
    if (row === undefined) throw new Error(`README.md has no "${README_QUOTES_MARK}" line`);
    test.skip(!row.includes(editionLabelFor(audit.week)), 'the README quotes another edition');
    const quotes = [...row.matchAll(/`(\/[^`]*)` "([^"]+)"/gu)].map((match) => ({
      route: match[1] ?? '',
      text: match[2] ?? '',
    }));
    // The README quotes the landing and one question page; which question page is its choice.
    expect(quotes.map((quote) => quote.route)).toContain('/');
    expect(quotes.some((quote) => quote.route.startsWith('/q/'))).toBe(true);
    for (const { route, text } of quotes) {
      const page = pages.find((entry) => routeOf(entry.name) === route);
      if (page === undefined) throw new Error(`${route} missing from dist`);
      expect(decodeEntities(tagValue(page.html, DESCRIPTION) ?? ''), route).toBe(text);
    }
  });

  // The PNG itself is checked by 'every og:image exists in dist and is a 1200x630 PNG'.
  test('no two built pages share an og:image', () => {
    const images = pages.map(({ html }) => tagValue(html, OG_IMAGE) ?? '');
    expect(new Set(images).size).toBe(pages.length);
  });
});
