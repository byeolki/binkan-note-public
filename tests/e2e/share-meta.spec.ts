import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { expect, test } from '@playwright/test';
import { resolveAudit } from '../../src/components/audit-data.ts';
import { landingChips } from '../../src/components/landing-result.ts';
import {
  chipOwnCited,
  landingOwnCitedDescriptions,
  landingOwnCitedLine,
  landingOwnCitedTitle,
} from '../../src/components/own-cited-view.ts';
import { questionLabelPath } from '../../src/components/routes.ts';
import { loadSite } from '../../src/components/site-data.ts';
import {
  fitDescription,
  landingMeta,
  oneListMeta,
  questionDescriptionCandidates,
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

  // The landing leads with the first chip's one-list case when it has one, never with the
  // agreement count, and /one-list/ has its own card.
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
  });

  // When the first chip shows the own-site line, the landing title and description say it too.
  test('the landing title and description follow the first chip own-site line', () => {
    const site = loadSite(process.env);
    const audit = resolveAudit(site, process.env);
    const chip = audit === undefined ? undefined : landingChips(audit)[0];
    const line =
      audit === undefined || chip === undefined
        ? null
        : landingOwnCitedLine(chipOwnCited(audit.questions, chip.categoryKey));
    const page = pages.find((entry) => entry.name === 'index.html');
    if (page === undefined) throw new Error('index.html missing');
    const title = decodeEntities(/<title>([^<]*)<\/title>/.exec(page.html)?.[1] ?? '');
    const description = decodeEntities(tagValue(page.html, DESCRIPTION) ?? '');
    if (line === null) {
      expect(title).not.toContain('사이트를 인용했어요');
      return;
    }
    expect(title).toBe(`${landingOwnCitedTitle(line.pick)} | 협찬 성분표`);
    expect(description).toBe(fitDescription(landingOwnCitedDescriptions(line.pick)));
    expect([...graphemes.segment(description)].length).toBeLessThanOrEqual(DESCRIPTION_MAX_CHARS);
    expect(description).toContain('출처: GenRank.com');
  });

  // The PNG itself is checked by 'every og:image exists in dist and is a 1200x630 PNG'.
  test('no two built pages share an og:image', () => {
    const images = pages.map(({ html }) => tagValue(html, OG_IMAGE) ?? '');
    expect(new Set(images).size).toBe(pages.length);
  });
});
