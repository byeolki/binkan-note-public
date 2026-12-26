import { SiteAuditSchema, compareBrandSupport } from '../../src/contracts/audit-schemas.ts';
import type { BrandSupport, QuestionLabel, SiteAudit } from '../../src/contracts/types.ts';
import { leadBrands } from '../../src/components/landing-brands.ts';

/*
 * The audit with one question's brand pages widened for the check record: one brand with four
 * pages without a text label found (three open, one folded) and one of them listed under a second
 * brand as well. The committed fixture has at most one such page per brand. Only brands without
 * the flagged sentence are widened, and a page without a label never earns it, so the edition's
 * flagged-brand totals hold.
 */

const WIDE_PAGE_COUNT = 4;

export interface SeenVariant {
  audit: SiteAudit;
  slug: string;
  /** The brand with four pages, the other brand that shares one of them, and the shared URL. */
  wide: BrandSupport;
  sharing: BrandSupport;
  sharedUrl: string;
}

function withNoLabelPages(brand: BrandSupport, urls: readonly string[]): BrandSupport {
  const added = urls.map((url) => ({
    url,
    pageClass: 'no_text_label' as const,
    namedInDisclosure: null,
  }));
  const pages = [...added, ...brand.pages.filter((page) => !urls.includes(page.url))];
  const count = (pageClass: BrandSupport['pages'][number]['pageClass']): number =>
    pages.filter((page) => page.pageClass === pageClass).length;
  const counts = {
    disclosed: count('disclosed'),
    own: count('own'),
    otherBrand: count('other_brand'),
    noTextLabel: count('no_text_label'),
    notRead: count('not_read'),
  };
  return {
    ...brand,
    pages,
    counts: {
      ...counts,
      named: counts.disclosed + counts.own + counts.otherBrand + counts.noTextLabel,
    },
  };
}

function widen(label: QuestionLabel): SeenVariant['wide'][] | null {
  const unflagged = label.brandSupport.filter((brand) => !brand.allNamingPagesDisclosedOrOwn);
  const [wide, sharing] = unflagged;
  if (wide === undefined || sharing === undefined) return null;
  const urls = label.sources
    .filter((source) => source.labelClass !== 'disclosed' && source.labelClass !== 'brand_side')
    .map((source) => source.url)
    .slice(0, WIDE_PAGE_COUNT);
  const sharedUrl = urls[0];
  if (urls.length < WIDE_PAGE_COUNT || sharedUrl === undefined) return null;
  return [withNoLabelPages(wide, urls), withNoLabelPages(sharing, [sharedUrl])];
}

/** The first question that has two brands without the flagged sentence and four unlabelled sources, widened. */
export function withSeenVariant(source: SiteAudit): SeenVariant | null {
  for (const label of source.questions) {
    const widened = widen(label);
    if (widened === null) continue;
    const [wide, sharing] = widened;
    const sharedUrl = wide?.pages[0]?.url;
    if (wide === undefined || sharing === undefined || sharedUrl === undefined) continue;
    const byId = new Map(widened.map((brand) => [brand.entityId, brand]));
    const brandSupport = label.brandSupport
      .map((brand) => byId.get(brand.entityId) ?? brand)
      .toSorted(compareBrandSupport);
    const audit = SiteAuditSchema.parse({
      ...source,
      questions: source.questions.map((item) =>
        item === label ? { ...label, brandSupport } : item,
      ),
    });
    return { audit, slug: label.questionSlug, wide, sharing, sharedUrl };
  }
  return null;
}

export interface ChipSeenVariant {
  audit: SiteAudit;
  slug: string;
  /** The widened brand: four pages without a text label found, three open and one folded. */
  wide: BrandSupport;
}

/**
 * The audit with one named question's first unflagged lead-row brand (in the first-screen row's
 * order) widened to four pages, for a landing chip whose question the committed fixture gives one
 * such page at most. Only that question changes; null when it has no unflagged lead brand or fewer
 * than four unlabelled sources.
 */
export function withChipSeenVariant(source: SiteAudit, slug: string): ChipSeenVariant | null {
  const label = source.questions.find((item) => item.questionSlug === slug);
  if (label === undefined) return null;
  const leadIds = leadBrands(label)?.brands.map((item) => item.entityId) ?? [];
  const brand = leadIds
    .map((id) => label.brandSupport.find((item) => item.entityId === id))
    .find((item) => item !== undefined && !item.allNamingPagesDisclosedOrOwn);
  if (brand === undefined) return null;
  const urls = label.sources
    .filter((item) => item.labelClass !== 'disclosed' && item.labelClass !== 'brand_side')
    .map((item) => item.url)
    .slice(0, WIDE_PAGE_COUNT);
  if (urls.length < WIDE_PAGE_COUNT) return null;
  const wide = withNoLabelPages(brand, urls);
  const brandSupport = label.brandSupport
    .map((item) => (item.entityId === wide.entityId ? wide : item))
    .toSorted(compareBrandSupport);
  const audit = SiteAuditSchema.parse({
    ...source,
    questions: source.questions.map((item) => (item === label ? { ...label, brandSupport } : item)),
  });
  return { audit, slug, wide };
}
