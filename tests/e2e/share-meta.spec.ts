import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { expect, test } from '@playwright/test';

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
});
