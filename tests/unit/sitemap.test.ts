import { describe, expect, it } from 'vitest';
import {
  routeOfBuiltPage,
  sitemapIndexXml,
  sitemapUrls,
  sitemapXml,
} from '../../src/sitemap/sitemap.ts';

const SITE = 'https://example.test';

describe('routeOfBuiltPage', () => {
  it('maps index files to their directory route and leaves the not-found page out', () => {
    expect(routeOfBuiltPage('index.html')).toBe('/');
    expect(routeOfBuiltPage('q/some-slug/index.html')).toBe('/q/some-slug/');
    expect(routeOfBuiltPage('b/ent-1/cat/index.html')).toBe('/b/ent-1/cat/');
    expect(routeOfBuiltPage('404.html')).toBeNull();
  });
});

describe('sitemapUrls', () => {
  it('builds absolute, sorted addresses on the site without the not-found page', () => {
    const files = ['q/b-slug/index.html', '404.html', 'index.html', 'about/index.html'];
    expect(sitemapUrls(SITE, files)).toEqual([
      'https://example.test/',
      'https://example.test/about/',
      'https://example.test/q/b-slug/',
    ]);
  });

  it('percent-encodes a path that is not plain ASCII', () => {
    expect(sitemapUrls(SITE, ['c/매트리스/index.html'])).toEqual([
      'https://example.test/c/%EB%A7%A4%ED%8A%B8%EB%A6%AC%EC%8A%A4/',
    ]);
  });
});

describe('sitemap XML', () => {
  it('lists each address in a loc and escapes XML characters', () => {
    const xml = sitemapXml(['https://example.test/', 'https://example.test/?a=1&b=2']);
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(xml).toContain('<url><loc>https://example.test/</loc></url>');
    expect(xml).toContain('<loc>https://example.test/?a=1&amp;b=2</loc>');
    expect(xml.match(/<url>/gu)).toHaveLength(2);
  });

  it('points the index at the one sitemap', () => {
    const xml = sitemapIndexXml('https://example.test/sitemap.xml');
    expect(xml).toContain('<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(xml).toContain('<sitemap><loc>https://example.test/sitemap.xml</loc></sitemap>');
  });
});
