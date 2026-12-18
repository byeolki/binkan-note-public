import { loadDerivedSite } from '@contracts/load-derived-site.ts';
import type {
  BrandIndexEntry,
  CitedPage,
  DerivedSite,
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

/** Distinct cited pages across a worklist's gaps, highest evidence count first. */
export function topCitedPages(worklist: Worklist, limit: number): CitedPage[] {
  const byUrl = new Map<string, CitedPage>();
  for (const gap of worklist.gaps) {
    for (const group of gap.sources.groups) {
      for (const page of group.pages) {
        const seen = byUrl.get(page.url);
        if (seen === undefined || seen.evidenceCount < page.evidenceCount) {
          byUrl.set(page.url, page);
        }
      }
    }
  }
  return [...byUrl.values()]
    .sort((a, b) => b.evidenceCount - a.evidenceCount || a.url.localeCompare(b.url))
    .slice(0, limit);
}
