/**
 * The count line of each brand an answer names, and the "결제 전에 할 일" list built from the
 * question's result. Counts stay lower bounds and claim only that a cited page names the brand,
 * since citations are per answer and the matcher can miss a spelling; a page's disclosure ties to
 * a brand only when its own sponsorship line names it. Brand mentions come
 * from the stored audits (`brandMentions`, the site's alias matcher at fetch time); a null list
 * means the mentions were not captured, which is "not read", never "no mention".
 */
import {
  MOST_CITED_PAGES,
  NO_DISCLOSURE_FOUND_CLASSES,
  allNamingPagesDisclosedOrOwn,
  compareBrandSupport,
  isAffiliateProgrammeRule,
  isSponsorshipRule,
} from '@contracts/audit-schemas.ts';
import type {
  AnswerView,
  AuditLabelClass,
  AuditSource,
  BeforePayingItem,
  BrandPageClass,
  BrandSupport,
  BrandSupportCounts,
  BrandSupportPage,
  CopiedPair,
  EntityId,
  LabelRow,
  NamedInDisclosure,
  PageAudit,
  SurfaceId,
  ToggleEffect,
} from '@contracts/types.ts';
import { wasRead } from './label-class.ts';

/** Most rival pages one before-paying list carries, so the list stays short. */
export const MAX_RIVAL_PAGES = 3;

export interface BrandAnswer {
  surfaceId: SurfaceId;
  entityIds: ReadonlySet<EntityId>;
  citedUrls: readonly string[];
}

/**
 * Which of the question's brands a stored disclosure quote names, with the site's matcher: `sure`
 * matches only, and `any` match including names that are also common words (쿠팡 is stoplisted).
 */
export type QuoteNames = (quote: string) => {
  sure: ReadonlySet<EntityId>;
  any: ReadonlySet<EntityId>;
};

export interface BrandSupportInputs {
  answers: readonly BrandAnswer[];
  /** The question's sources, in display order. */
  sources: readonly AuditSource[];
  /** The audit of a cited URL with seller matches and brand mentions already merged to keeper ids. */
  auditOf: (url: string) => PageAudit | null;
  brandRef: (id: EntityId) => { nameKo: string; genrankUrl: string };
  quoteNames: QuoteNames;
}

export interface BrandPageReading {
  pageClass: BrandPageClass;
  namedInDisclosure: NamedInDisclosure | null;
}

function sponsorLine(
  audit: PageAudit,
  entityId: EntityId,
  quoteNames: QuoteNames,
): NamedInDisclosure | null {
  const item = audit.disclosures.find(
    (disclosure) =>
      isSponsorshipRule(disclosure.rule) && quoteNames(disclosure.quote).sure.has(entityId),
  );
  return item === undefined ? null : { rule: item.rule, quote: item.quote };
}

function namedOnlyAsProgramme(audit: PageAudit, entityId: EntityId, quoteNames: QuoteNames) {
  return audit.disclosures.some(
    (disclosure) =>
      isAffiliateProgrammeRule(disclosure.rule) && quoteNames(disclosure.quote).any.has(entityId),
  );
}

function reading(
  pageClass: BrandPageClass,
  namedInDisclosure: NamedInDisclosure | null = null,
): BrandPageReading {
  return { pageClass, namedInDisclosure };
}

/**
 * How one cited page bears on one brand, or null when the page is read and does not name it.
 * The brand's own page counts whatever its text says, but only once it was read: N counts read
 * pages, so an unreachable or script-rendered own page is U. A sponsorship line surely naming the brand
 * makes a disclosed page name it; a brand named in an affiliate-programme line at all is the
 * programme, not a brand the page writes about, so a common-word match is enough to drop it.
 */
export function brandPageClass(
  audit: PageAudit | null,
  labelClass: AuditLabelClass,
  entityId: EntityId,
  quoteNames: QuoteNames,
): BrandPageReading | null {
  if (audit === null) return reading('not_read');
  const disclosed = labelClass === 'disclosed';
  const sponsor = disclosed ? sponsorLine(audit, entityId, quoteNames) : null;
  if (audit.sellerOwned.some((match) => match.entityId === entityId)) {
    if (disclosed) return reading('disclosed', sponsor);
    return reading(wasRead(audit) ? 'own' : 'not_read');
  }
  if (sponsor !== null) return reading('disclosed', sponsor);
  const mentions = audit.brandMentions;
  if (mentions === null || (!disclosed && !wasRead(audit))) return reading('not_read');
  if (!mentions.includes(entityId) || namedOnlyAsProgramme(audit, entityId, quoteNames)) {
    return null;
  }
  if (disclosed) return reading('disclosed');
  return reading(labelClass === 'brand_side' ? 'other_brand' : 'no_text_label');
}

function countPages(pages: readonly BrandSupportPage[]): BrandSupportCounts {
  const count = (pageClass: BrandPageClass) =>
    pages.filter((page) => page.pageClass === pageClass).length;
  const disclosed = count('disclosed');
  const own = count('own');
  const otherBrand = count('other_brand');
  const noTextLabel = count('no_text_label');
  return {
    named: disclosed + own + otherBrand + noTextLabel,
    disclosed,
    own,
    otherBrand,
    noTextLabel,
    notRead: count('not_read'),
  };
}

function namedBrands(answers: readonly BrandAnswer[]): EntityId[] {
  return [...new Set(answers.flatMap((answer) => [...answer.entityIds]))];
}

function pagesFor(inputs: BrandSupportInputs, entityId: EntityId): BrandSupportPage[] {
  const cited = new Set(
    inputs.answers
      .filter((answer) => answer.entityIds.has(entityId))
      .flatMap((answer) => answer.citedUrls),
  );
  return inputs.sources.flatMap((source): BrandSupportPage[] => {
    if (!cited.has(source.url)) return [];
    const read = brandPageClass(
      inputs.auditOf(source.url),
      source.labelClass,
      entityId,
      inputs.quoteNames,
    );
    return read === null ? [] : [{ url: source.url, ...read }];
  });
}

/** Every brand the answers name, with its count line, sorted per `compareBrandSupport`. */
export function buildBrandSupport(inputs: BrandSupportInputs): BrandSupport[] {
  return namedBrands(inputs.answers)
    .map((entityId): BrandSupport => {
      const pages = pagesFor(inputs, entityId);
      const counts = countPages(pages);
      const ref = inputs.brandRef(entityId);
      return {
        entityId,
        nameKo: ref.nameKo,
        genrankUrl: ref.genrankUrl,
        namedBy: inputs.answers
          .filter((answer) => answer.entityIds.has(entityId))
          .map((answer) => answer.surfaceId),
        counts,
        pages,
        allNamingPagesDisclosedOrOwn: allNamingPagesDisclosedOrOwn(counts),
      };
    })
    .sort(compareBrandSupport);
}

export interface BeforePayingInputs extends BrandSupportInputs {
  questionText: string;
  rows: readonly LabelRow[];
  toggleEffect: ToggleEffect;
  pairs: readonly CopiedPair[];
  views: readonly AnswerView[];
  surfaceName: (id: SurfaceId) => string;
}

function rowPages(rows: readonly LabelRow[], labelClass: AuditLabelClass): number {
  return rows.find((row) => row.labelClass === labelClass)?.pages ?? 0;
}

/** Brands named next to `entityId` in at least one answer, without it. */
function rivalsOf(answers: readonly BrandAnswer[], entityId: EntityId): Set<EntityId> {
  const rivals = new Set<EntityId>();
  for (const answer of answers) {
    if (!answer.entityIds.has(entityId)) continue;
    for (const id of answer.entityIds) if (id !== entityId) rivals.add(id);
  }
  return rivals;
}

function rivalPages(
  inputs: BeforePayingInputs,
  brands: readonly BrandSupport[],
): BeforePayingItem[] {
  const flagged = brands.filter((brand) => brand.allNamingPagesDisclosedOrOwn);
  if (flagged.length === 0) return [];
  const rivals = new Map(
    flagged.map((brand) => [brand.entityId, rivalsOf(inputs.answers, brand.entityId)]),
  );
  return inputs.sources
    .filter((source) => source.labelClass === 'no_text_label')
    .flatMap((source): BeforePayingItem[] => {
      const audit = inputs.auditOf(source.url);
      const names = (id: EntityId) =>
        brandPageClass(audit, source.labelClass, id, inputs.quoteNames)?.pageClass ===
        'no_text_label';
      const picks = flagged.flatMap((brand) => {
        const named = [...(rivals.get(brand.entityId) ?? [])].filter(names);
        return named.length === 0 ? [] : [{ forId: brand.entityId, named }];
      });
      if (picks.length === 0) return [];
      const forEntityIds = picks.map((pick) => pick.forId);
      const entityIds = [...new Set(picks.flatMap((pick) => pick.named))].filter(
        (id) => !forEntityIds.includes(id),
      );
      if (entityIds.length === 0) return [];
      return [
        {
          kind: 'rival_page',
          url: source.url,
          label: source.title ?? source.domain,
          entityIds,
          forEntityIds,
        },
      ];
    })
    .slice(0, MAX_RIVAL_PAGES);
}

function toggleItem(effect: ToggleEffect): BeforePayingItem[] {
  return effect.sentences + effect.answers + effect.pages > 0
    ? [{ kind: 'toggle', effect: { ...effect } }]
    : [];
}

/** The closest pair on a disclosed page; ties keep the first pair. */
function disclosedPairItem(pairs: readonly CopiedPair[]): BeforePayingItem[] {
  const best = pairs
    .filter((pair) => pair.pageDisclosed)
    .reduce<CopiedPair | null>(
      (top, pair) => (top === null || pair.jaccard > top.jaccard ? pair : top),
      null,
    );
  return best === null ? [] : [{ kind: 'disclosed_pair', pairId: best.id, url: best.url }];
}

const NOT_READ_CLASSES: readonly AuditLabelClass[] = ['unreachable', 'not_checked'];

/** When no cited page carries a visible disclosure: the most cited read pages, ties by display order. */
function mostCitedItem(inputs: BeforePayingInputs): BeforePayingItem[] {
  if (rowPages(inputs.rows, 'disclosed') > 0) return [];
  const urls = inputs.sources
    .map((source, index) => ({ source, index }))
    .filter(({ source }) => !NOT_READ_CLASSES.includes(source.labelClass))
    .sort((a, b) => b.source.citedBy.length - a.source.citedBy.length || a.index - b.index)
    .slice(0, MOST_CITED_PAGES)
    .map(({ source }) => source.url);
  const notRead = NOT_READ_CLASSES.reduce(
    (sum, labelClass) => sum + rowPages(inputs.rows, labelClass),
    0,
  );
  return [{ kind: 'most_cited_pages', urls, notRead }];
}

function reAskItems(inputs: BeforePayingInputs): BeforePayingItem[] {
  const seen = new Set<string>();
  return inputs.views.flatMap((view): BeforePayingItem[] => {
    if (view.reAskUrl === null || seen.has(view.reAskUrl)) return [];
    seen.add(view.reAskUrl);
    return [
      {
        kind: 're_ask',
        surfaceId: view.surfaceId,
        label: inputs.surfaceName(view.surfaceId),
        url: view.reAskUrl,
      },
    ];
  });
}

function noDisclosureItem(sources: readonly AuditSource[]): BeforePayingItem[] {
  const urls = sources
    .filter((source) => NO_DISCLOSURE_FOUND_CLASSES.includes(source.labelClass))
    .map((source) => source.url);
  return urls.length === 0 ? [] : [{ kind: 'no_disclosure_sources', urls }];
}

/**
 * "결제 전에 할 일" for one question, in the fixed order of `BEFORE_PAYING_KINDS`; never empty,
 * since `copy_question` is always there. No item carries text written to an AI service: the
 * copied and re-asked text is the GenRank question as it is.
 */
export function buildBeforePaying(
  inputs: BeforePayingInputs,
  brands: readonly BrandSupport[],
): BeforePayingItem[] {
  return [
    ...rivalPages(inputs, brands),
    ...toggleItem(inputs.toggleEffect),
    ...disclosedPairItem(inputs.pairs),
    ...mostCitedItem(inputs),
    { kind: 'copy_question', text: inputs.questionText },
    ...reAskItems(inputs),
    ...noDisclosureItem(inputs.sources),
  ];
}
