import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';

/** Test ids of the notices a build prints when it already knew its edition was behind. */
export const BUILD_BANNER_IDS = ['stale-banner', 'overdue-banner', 'ended-banner'] as const;

export type BuildBannerId = (typeof BUILD_BANNER_IDS)[number];

/** The build-time notice about a late edition the built landing carries, or null for none. */
export function buildEditionBanner(dist = 'dist'): BuildBannerId | null {
  const html = readFileSync(join(dist, 'index.html'), 'utf8');
  return BUILD_BANNER_IDS.find((id) => html.includes(`data-testid="${id}"`)) ?? null;
}

/**
 * Whether the built landing carries a build-time notice about a late edition. Such a build leaves
 * out the browser's edition age band, so a test of the band may skip only when this is true and
 * must otherwise expect the band to be there.
 */
export function buildPrintsEditionBanner(dist = 'dist'): boolean {
  return buildEditionBanner(dist) !== null;
}

const FINAL_WEEK_ATTRIBUTE = /\sdata-final-week="[^"]*"/;

/**
 * Serves every page with the band's final week set to `finalWeek`, or removed for null, so one
 * build can show both the late band and the collection-ended band whatever the shipped setting.
 */
export async function serveWithFinalWeek(page: Page, finalWeek: string | null): Promise<void> {
  // `**/` matches every URL ending in a slash: the page documents, and no script or style.
  await page.route('**/', async (route) => {
    const response = await route.fetch();
    const html = (await response.text()).replace(FINAL_WEEK_ATTRIBUTE, '');
    const body =
      finalWeek === null
        ? html
        : html.replace(/data-edition-age(\s)/, `data-edition-age data-final-week="${finalWeek}"$1`);
    // The body length changes, so the fetched content-length would no longer match it.
    await route.fulfill({
      status: response.status(),
      headers: { ...response.headers(), 'content-length': String(Buffer.byteLength(body)) },
      body,
    });
  });
}
