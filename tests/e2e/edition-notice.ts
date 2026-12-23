import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Test ids of the notices a build prints when it already knew its edition was behind. */
export const BUILD_BANNER_IDS = ['stale-banner', 'overdue-banner'] as const;

/**
 * Whether the built landing carries a build-time notice about a late edition. Such a build leaves
 * out the browser's edition age band, so a test of the band may skip only when this is true and
 * must otherwise expect the band to be there.
 */
export function buildPrintsEditionBanner(dist = 'dist'): boolean {
  const html = readFileSync(join(dist, 'index.html'), 'utf8');
  return BUILD_BANNER_IDS.some((id) => html.includes(`data-testid="${id}"`));
}
