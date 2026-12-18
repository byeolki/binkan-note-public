/**
 * The featured-case gate (design 3): the landing page's pre-baked case must show at least three
 * gap questions.
 */
import type { CuratedConfig, DerivedSite, EntityId, Worklist } from '@contracts/types.ts';

/** Gap questions the featured case needs. */
export const FEATURED_MIN_GAPS = 3;

/** Thrown when no shortlist entry passes either tier; the build must fail. */
export class FeaturedGateError extends Error {
  readonly tried: readonly { entityId: EntityId; categoryKey: string }[];
  constructor(tried: readonly { entityId: EntityId; categoryKey: string }[]) {
    super(
      `featured-case gate failed: no shortlist entry has ${String(FEATURED_MIN_GAPS)} clear gaps or ${String(FEATURED_MIN_GAPS)} clear + possible gaps (tried ${String(tried.length)})`,
    );
    this.name = 'FeaturedGateError';
    this.tried = tried;
  }
}

function countClear(worklist: Worklist): number {
  return worklist.gaps.filter((gap) => gap.verdict === 'clear').length;
}

/**
 * Tries the shortlist in order: the first entry with >= 3 `clear` gaps; else the first with >= 3
 * `clear` + `possible` gaps. Entries without a worklist (brand not covered) are skipped.
 *
 * @throws FeaturedGateError when no entry passes.
 */
export function pickFeatured(
  shortlist: CuratedConfig['featuredShortlist'],
  worklists: readonly Worklist[],
): DerivedSite['featured'] {
  const listed = shortlist.flatMap((entry) => {
    const worklist = worklists.find(
      (w) => w.brand.id === entry.entityId && w.category.key === entry.categoryKey,
    );
    return worklist === undefined ? [] : [{ entry, worklist }];
  });
  const clear = listed.find(({ worklist }) => countClear(worklist) >= FEATURED_MIN_GAPS);
  if (clear !== undefined) return { ...clear.entry, gate: 'clear' };
  // `gaps` holds only clear and possible items.
  const possible = listed.find(({ worklist }) => worklist.gaps.length >= FEATURED_MIN_GAPS);
  if (possible !== undefined) return { ...possible.entry, gate: 'possible' };
  throw new FeaturedGateError(shortlist);
}
