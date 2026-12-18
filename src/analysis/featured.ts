/**
 * The featured-case gate (design 3): the landing page's pre-baked case must show at least three
 * gap questions, a quote and a checklist worth reading.
 */
import type { CuratedConfig, DerivedSite, EntityId, GapItem, Worklist } from '@contracts/types.ts';

/** Gap questions the featured case needs. */
export const FEATURED_MIN_GAPS = 3;
/** Quotes the featured case needs across its counted gaps. */
export const FEATURED_MIN_QUOTES = 1;
/** Checklist items the featured case needs. */
export const FEATURED_MIN_ACTIONS = 2;

type ShortlistEntry = CuratedConfig['featuredShortlist'][number];

/** Why a shortlist entry passes neither tier. */
export type FeaturedSkipReason = 'not_covered' | 'too_few_gaps' | 'no_quote' | 'too_few_actions';

export type FeaturedSkipLog = (entry: ShortlistEntry, reason: FeaturedSkipReason) => void;

/** Thrown when no shortlist entry passes either tier; the build must fail. */
export class FeaturedGateError extends Error {
  readonly tried: readonly { entityId: EntityId; categoryKey: string }[];
  constructor(tried: readonly { entityId: EntityId; categoryKey: string }[]) {
    super(
      `featured-case gate failed: no shortlist entry has ${String(FEATURED_MIN_GAPS)} clear gaps or ${String(FEATURED_MIN_GAPS)} clear + possible gaps with a quote and ${String(FEATURED_MIN_ACTIONS)} checklist items (tried ${String(tried.length)})`,
    );
    this.name = 'FeaturedGateError';
    this.tried = tried;
  }
}

type Tier = DerivedSite['featured']['gate'];

/** A retired question is no longer asked, so it cannot carry the landing case. */
function countedGaps(worklist: Worklist): GapItem[] {
  return worklist.gaps.filter((gap) => gap.question.state !== 'retired');
}

/** The best tier the worklist passes, or why it passes none. */
function assess(worklist: Worklist): { tier: Tier } | { reason: FeaturedSkipReason } {
  const gaps = countedGaps(worklist);
  // `gaps` holds only clear and possible items.
  if (gaps.length < FEATURED_MIN_GAPS) return { reason: 'too_few_gaps' };
  const quotes = gaps.reduce((total, gap) => total + gap.quotes.length, 0);
  if (quotes < FEATURED_MIN_QUOTES) return { reason: 'no_quote' };
  if (worklist.actions.length < FEATURED_MIN_ACTIONS) return { reason: 'too_few_actions' };
  const clear = gaps.filter((gap) => gap.verdict === 'clear').length;
  return { tier: clear >= FEATURED_MIN_GAPS ? 'clear' : 'possible' };
}

/**
 * Tries the shortlist in order: the first entry with >= 3 `clear` gaps; else the first with >= 3
 * `clear` + `possible` gaps. Either tier also needs at least one quote and two checklist items.
 * Gaps of retired questions are not counted. Entries without a worklist (brand not covered) and
 * entries that pass neither tier are reported through `onSkip`.
 *
 * @throws FeaturedGateError when no entry passes.
 */
export function pickFeatured(
  shortlist: CuratedConfig['featuredShortlist'],
  worklists: readonly Worklist[],
  onSkip: FeaturedSkipLog = () => undefined,
): DerivedSite['featured'] {
  const passing: { entry: ShortlistEntry; tier: Tier }[] = [];
  for (const entry of shortlist) {
    const worklist = worklists.find(
      (w) => w.brand.id === entry.entityId && w.category.key === entry.categoryKey,
    );
    if (worklist === undefined) {
      onSkip(entry, 'not_covered');
      continue;
    }
    const result = assess(worklist);
    if ('reason' in result) onSkip(entry, result.reason);
    else passing.push({ entry, tier: result.tier });
  }
  const pick = passing.find(({ tier }) => tier === 'clear') ?? passing[0];
  if (pick === undefined) throw new FeaturedGateError(shortlist);
  return { ...pick.entry, gate: pick.tier };
}
