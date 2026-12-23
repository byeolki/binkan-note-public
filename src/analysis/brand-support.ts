/**
 * What each brand an answer names rests on, and the "결제 전에 열어 볼 것" list built from it
 * (prelim-3 plan Decision 2). Brand mentions come from the stored audits (`brandMentions`, the
 * site's alias matcher at fetch time); a null list means the mentions were not captured, which is
 * "not read", never "no mention".
 */
import type {
  AnswerView,
  AuditSource,
  BeforePayingItem,
  BrandSupport,
  BrandSupportClass,
  BrandSupportPages,
  EntityId,
  PageAudit,
  SurfaceId,
} from '@contracts/types.ts';
import { wasRead } from './label-class.ts';

/** Most rival pages one before-paying list carries, so the list stays short. */
export const MAX_RIVAL_PAGES = 3;

export interface BrandAnswer {
  surfaceId: SurfaceId;
  entityIds: ReadonlySet<EntityId>;
  citedUrls: readonly string[];
}

export interface BrandSupportInputs {
  answers: readonly BrandAnswer[];
  /** The question's sources, in display order. */
  sources: readonly AuditSource[];
  /** The audit of a cited URL with seller matches and brand mentions already merged to keeper ids. */
  auditOf: (url: string) => PageAudit | null;
  brandRef: (id: EntityId) => { nameKo: string; genrankUrl: string };
  surfaceName: (id: SurfaceId) => string;
}

/** How one cited page bears on one brand, or null when the page is read and does not name it. */
export function brandPageClass(
  audit: PageAudit | null,
  labelClass: AuditSource['labelClass'],
  entityId: EntityId,
): BrandSupportClass | null {
  if (audit === null) return 'not_read';
  if (audit.sellerOwned.some((match) => match.entityId === entityId)) {
    return labelClass === 'disclosed' ? 'disclosed' : 'brand_side';
  }
  const mentions = audit.brandMentions;
  if (labelClass === 'disclosed') {
    if (mentions === null) return 'not_read';
    return mentions.includes(entityId) ? 'disclosed' : null;
  }
  if (mentions === null || !wasRead(audit)) return 'not_read';
  return mentions.includes(entityId) ? 'no_text_label' : null;
}

const PAGE_FIELD: Readonly<Record<BrandSupportClass, keyof BrandSupportPages>> = {
  disclosed: 'disclosed',
  brand_side: 'brandSide',
  no_text_label: 'noTextLabel',
  not_read: 'notRead',
};

export function restsOnlyOnDisclosedOrBrandSide(pages: BrandSupportPages): boolean {
  return pages.disclosed + pages.brandSide > 0 && pages.noTextLabel === 0 && pages.notRead === 0;
}

function namedBrands(answers: readonly BrandAnswer[]): EntityId[] {
  return [...new Set(answers.flatMap((answer) => [...answer.entityIds]))];
}

/** Every brand the answers name, in first-named order, with the pages behind it by class. */
export function buildBrandSupport(inputs: BrandSupportInputs): BrandSupport[] {
  const classOf = new Map(inputs.sources.map((source) => [source.url, source.labelClass]));
  return namedBrands(inputs.answers).map((entityId): BrandSupport => {
    const naming = inputs.answers.filter((answer) => answer.entityIds.has(entityId));
    const urls = new Set(naming.flatMap((answer) => answer.citedUrls));
    const pages: BrandSupportPages = { disclosed: 0, brandSide: 0, noTextLabel: 0, notRead: 0 };
    for (const url of urls) {
      const labelClass = classOf.get(url);
      if (labelClass === undefined) continue;
      const pageClass = brandPageClass(inputs.auditOf(url), labelClass, entityId);
      if (pageClass !== null) pages[PAGE_FIELD[pageClass]] += 1;
    }
    const ref = inputs.brandRef(entityId);
    return {
      entityId,
      nameKo: ref.nameKo,
      genrankUrl: ref.genrankUrl,
      recommendedBy: naming.map((answer) => answer.surfaceId),
      pages,
      restsOnlyOnDisclosedOrBrandSide: restsOnlyOnDisclosedOrBrandSide(pages),
    };
  });
}

function rivalPages(
  inputs: BrandSupportInputs,
  brands: readonly BrandSupport[],
  resting: ReadonlySet<EntityId>,
): BeforePayingItem[] {
  const rivals = new Set(
    brands.map((brand) => brand.entityId).filter((entityId) => !resting.has(entityId)),
  );
  return inputs.sources
    .filter((source) => source.labelClass === 'no_text_label')
    .flatMap((source): BeforePayingItem[] => {
      const mentioned = (inputs.auditOf(source.url)?.brandMentions ?? []).filter((id) =>
        rivals.has(id),
      );
      if (mentioned.length === 0) return [];
      return [
        {
          kind: 'rival_page',
          label: source.title ?? source.domain,
          url: source.url,
          entityIds: [...new Set(mentioned)],
          surfaceId: null,
        },
      ];
    })
    .slice(0, MAX_RIVAL_PAGES);
}

function reAskItems(inputs: BrandSupportInputs, views: readonly AnswerView[]): BeforePayingItem[] {
  const seen = new Set<string>();
  return views.flatMap((view): BeforePayingItem[] => {
    if (view.reAskUrl === null || seen.has(view.reAskUrl)) return [];
    seen.add(view.reAskUrl);
    return [
      {
        kind: 're_ask',
        label: inputs.surfaceName(view.surfaceId),
        url: view.reAskUrl,
        entityIds: [],
        surfaceId: view.surfaceId,
      },
    ];
  });
}

/**
 * What to open before paying, for the brands resting only on disclosed or brand-side pages:
 * cited pages with no text label found that mention a rival, those brands' GenRank.com pages,
 * then the re-ask links. Empty when no brand rests that way.
 */
export function buildBeforePaying(
  inputs: BrandSupportInputs,
  brands: readonly BrandSupport[],
  views: readonly AnswerView[],
): BeforePayingItem[] {
  const restingBrands = brands.filter((brand) => brand.restsOnlyOnDisclosedOrBrandSide);
  if (restingBrands.length === 0) return [];
  const resting = new Set(restingBrands.map((brand) => brand.entityId));
  const brandPages = restingBrands.map((brand): BeforePayingItem => ({
    kind: 'genrank_brand_page',
    label: brand.nameKo,
    url: brand.genrankUrl,
    entityIds: [brand.entityId],
    surfaceId: null,
  }));
  return [...rivalPages(inputs, brands, resting), ...brandPages, ...reAskItems(inputs, views)];
}
