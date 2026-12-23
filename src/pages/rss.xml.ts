import type { APIRoute } from 'astro';
import { getAudit } from '../components/audit-data.ts';
import { RSS_PATH, rssXml } from '../components/changes-view.ts';

/*
 * The weekly feed. Links are absolute when the build knows the site address (SITE_URL); a build
 * without it keeps them site-relative, as the share tags do.
 */
export const GET: APIRoute = ({ site }) => {
  const absolute = (path: string): string => (site === undefined ? path : new URL(path, site).href);
  return new Response(
    rssXml({
      audit: getAudit(),
      absolute,
      selfUrl: site === undefined ? null : new URL(RSS_PATH, site).href,
    }),
    { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } },
  );
};
