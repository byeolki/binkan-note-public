import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';

export const SITEMAP_FILE = 'sitemap.xml';
export const SITEMAP_INDEX_FILE = 'sitemap-index.xml';
const NOT_FOUND_FILE = '404.html';
const INDEX_FILE = 'index.html';

/**
 * The page route a built HTML file under dist/ serves, or null for the not-found page, which is
 * served for unknown addresses and has no address of its own.
 *
 * @param file - Path relative to dist/ with forward slashes, such as `q/some-slug/index.html`.
 */
export function routeOfBuiltPage(file: string): string | null {
  if (file === NOT_FOUND_FILE) return null;
  if (file === INDEX_FILE) return '/';
  if (file.endsWith(`/${INDEX_FILE}`)) return `/${file.slice(0, -INDEX_FILE.length)}`;
  return `/${file}`;
}

/**
 * The absolute address of every built page on `site`, sorted, without the not-found page.
 *
 * @param site - The site origin Astro was configured with (`SITE_URL`).
 * @param files - Built HTML files relative to dist/.
 */
export function sitemapUrls(site: string, files: readonly string[]): string[] {
  return files
    .map(routeOfBuiltPage)
    .filter((route): route is string => route !== null)
    .map((route) => new URL(route, site).href)
    .sort();
}

const XML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

function escapeXml(text: string): string {
  return text.replace(/[&<>"']/gu, (char) => XML_ESCAPES[char] ?? char);
}

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8"?>';
const SITEMAP_NS = 'http://www.sitemaps.org/schemas/sitemap/0.9';

/** A sitemap that lists each address once, in the order given. */
export function sitemapXml(urls: readonly string[]): string {
  const entries = urls.map((url) => `  <url><loc>${escapeXml(url)}</loc></url>`);
  return [XML_HEAD, `<urlset xmlns="${SITEMAP_NS}">`, ...entries, '</urlset>', ''].join('\n');
}

/** A sitemap index that points at the one sitemap of the site. */
export function sitemapIndexXml(sitemapUrl: string): string {
  return [
    XML_HEAD,
    `<sitemapindex xmlns="${SITEMAP_NS}">`,
    `  <sitemap><loc>${escapeXml(sitemapUrl)}</loc></sitemap>`,
    '</sitemapindex>',
    '',
  ].join('\n');
}

function builtHtmlFiles(root: string, dir = ''): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = dir === '' ? entry.name : `${dir}/${entry.name}`;
    if (entry.isDirectory()) return builtHtmlFiles(root, path);
    return entry.name.endsWith('.html') ? [path] : [];
  });
}

/**
 * Writes `sitemap.xml` and `sitemap-index.xml` into dist/ after the build, from the HTML files the
 * build wrote, so the list always matches what is deployed. A build without `site` (no
 * `SITE_URL`) writes neither, since a sitemap needs absolute addresses.
 */
export function sitemap(): AstroIntegration {
  let site: string | undefined;
  return {
    name: 'binkan-sitemap',
    hooks: {
      'astro:config:done': ({ config }) => {
        site = config.site;
      },
      'astro:build:done': ({ dir, logger }) => {
        if (site === undefined) {
          logger.info('no site set (SITE_URL), so no sitemap is written');
          return;
        }
        const root = fileURLToPath(dir);
        const urls = sitemapUrls(site, builtHtmlFiles(root));
        writeFileSync(join(root, SITEMAP_FILE), sitemapXml(urls));
        writeFileSync(
          join(root, SITEMAP_INDEX_FILE),
          sitemapIndexXml(new URL(SITEMAP_FILE, site).href),
        );
        logger.info(`${SITEMAP_FILE}: ${String(urls.length)} pages`);
      },
    },
  };
}
