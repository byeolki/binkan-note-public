import { loadDerivedSite } from '@contracts/load-derived-site.ts';
import type {
  BrandIndexEntry,
  CitedPage,
  DerivedSite,
  GapVerdict,
  SourcePanel,
  Surface,
  SurfaceId,
  Worklist,
} from '@contracts/types.ts';

const DEFAULT_SITE_JSON = 'fixtures/snapshot/site.json';

let cachedSite: DerivedSite | undefined;

/** The derived snapshot the whole build renders; `SITE_JSON` overrides the fixture path. */
export function getSite(): DerivedSite {
  cachedSite ??= loadDerivedSite(process.env['SITE_JSON'] ?? DEFAULT_SITE_JSON);
  return cachedSite;
}

export function auditPath(worklist: Pick<Worklist, 'brand' | 'category'>): string {
  return `/b/${worklist.brand.id}/${worklist.category.key}/`;
}

export function questionPath(
  worklist: Pick<Worklist, 'brand' | 'category'>,
  questionSlug: string,
): string {
  return `${auditPath(worklist)}q/${questionSlug}/`;
}

export function findWorklist(
  site: DerivedSite,
  entityId: string,
  categoryKey: string,
): Worklist | undefined {
  return site.worklists.find((w) => w.brand.id === entityId && w.category.key === categoryKey);
}

export function featuredWorklist(site: DerivedSite): Worklist {
  const worklist = findWorklist(site, site.featured.entityId, site.featured.categoryKey);
  if (worklist === undefined) {
    throw new Error(
      `featured case ${site.featured.entityId}/${site.featured.categoryKey} has no worklist`,
    );
  }
  return worklist;
}

export function surfaceName(surfaces: readonly Surface[], id: SurfaceId): string {
  return surfaces.find((s) => s.id === id)?.name ?? id;
}

/** Brand chips for the landing page: one link per brand, to its first listed category. */
export function exampleBrands(
  site: DerivedSite,
  limit: number,
): { brand: BrandIndexEntry; worklist: Worklist }[] {
  const chips: { brand: BrandIndexEntry; worklist: Worklist }[] = [];
  for (const brand of site.brands) {
    const first = brand.categories[0];
    if (first === undefined) continue;
    const worklist = findWorklist(site, brand.id, first.key);
    if (worklist !== undefined) chips.push({ brand, worklist });
    if (chips.length === limit) break;
  }
  return chips;
}

/** A panel's shown pages as one list, highest evidence count first (ties: URL order). */
export function panelPages(panel: SourcePanel): CitedPage[] {
  return panel.groups.flatMap((group) => group.pages).sort(byEvidence);
}

function byEvidence(a: CitedPage, b: CitedPage): number {
  return b.evidenceCount - a.evidenceCount || a.url.localeCompare(b.url);
}

/**
 * Distinct cited pages across a worklist's gaps, highest evidence count first. A page cited in
 * several gaps counts every citation once, keyed by (question, surface, week), so its count
 * matches the checklist's evidence count for the same page.
 */
export function topCitedPages(worklist: Worklist, limit: number): CitedPage[] {
  const byUrl = new Map<string, { page: CitedPage; keys: Set<string> }>();
  for (const gap of worklist.gaps) {
    for (const page of panelPages(gap.sources)) {
      const entry = byUrl.get(page.url) ?? { page, keys: new Set<string>() };
      for (const citation of page.citedBy) {
        entry.keys.add(`${gap.question.slug}|${citation.surfaceId}|${citation.week}`);
      }
      byUrl.set(page.url, entry);
    }
  }
  return [...byUrl.values()]
    .map(({ page, keys }) => ({ ...page, evidenceCount: keys.size }))
    .sort(byEvidence)
    .slice(0, limit);
}

/** Verdict of the gap on a question, or undefined when the question has no gap. */
export function gapVerdictFor(worklist: Worklist, questionSlug: string): GapVerdict | undefined {
  return worklist.gaps.find((gap) => gap.question.slug === questionSlug)?.verdict;
}
