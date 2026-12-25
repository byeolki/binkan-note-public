/**
 * Brand agreement across the answers to one question: the brand most surfaces name, and whether
 * the pages they cite overlap. A page is a source of the question: an answer may cite it under
 * the source's URL or one of its twins (page-identity.ts), so two citations are the same page
 * exactly when they resolve to the same source. The identity rule misses some twins (an unread
 * permalink of a fetched post, an `m.` host), so the shared count is a lower bound, and pairs that
 * look like one page are counted as possible twins.
 */
import { sourcesByCitedUrl } from '@contracts/audit-schemas.ts';
import type {
  AgreementBrand,
  AgreementTotals,
  AuditSource,
  EntityId,
  QuestionAgreement,
  QuestionLabel,
  SurfaceId,
} from '@contracts/types.ts';

/** Agreement needs at least this many surfaces naming one brand. */
export const AGREEMENT_MIN_SURFACES = 2;
/** The entity role GenRank gives brands an answer recommends. */
const ANSWER_ROLE = 'answer';

/** One answering surface, in panel order, with GenRank's entities for its answer. */
export interface AgreementAnswer {
  surfaceId: SurfaceId;
  entities: readonly {
    id: EntityId;
    role?: string | null | undefined;
    /** The brand's position in this answer. */
    rank?: number | null | undefined;
  }[];
  /** One cited URL per page, in first-cited order. */
  citedUrls: readonly string[];
  /** The title this answer's citation gives each of `citedUrls`, or null when it gives none. */
  citationTitles: readonly (string | null)[];
}

export interface AgreementInputs {
  /** Every answering surface of the question, in panel order. */
  answers: readonly AgreementAnswer[];
  sources: readonly Pick<AuditSource, 'url' | 'twinUrls' | 'title' | 'labelClass' | 'citedBy'>[];
  keeperOf: (id: EntityId) => EntityId;
  /** GenRank's rank of the brand in the question's category, or null when it is not ranked. */
  rankOf: (id: EntityId) => number | null;
  brandRef: (id: EntityId) => { nameKo: string; genrankUrl: string };
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * Brand ids of one answer with role `answer`, merged to keepers, each once, by position: lowest
 * per-answer rank first (unranked last), then GenRank's list order. The first is the answer's
 * first brand, for agreement rows and steady answers alike.
 */
function answerBrands(
  entities: AgreementAnswer['entities'],
  keeperOf: (id: EntityId) => EntityId,
): Set<EntityId> {
  const position = (rank: number | null | undefined) => rank ?? Number.POSITIVE_INFINITY;
  const ordered = entities
    .map((entity, index) => ({ entity, index }))
    .filter(({ entity }) => entity.role === ANSWER_ROLE)
    .sort((a, b) => position(a.entity.rank) - position(b.entity.rank) || a.index - b.index)
    .map(({ entity }) => keeperOf(entity.id));
  return new Set(ordered);
}

interface Candidate {
  id: EntityId;
  surfaces: SurfaceId[];
  rank: number | null;
  name: string;
}

/** The answer's first brand by `answerBrands` order, or null when it lists none. */
export function firstBrandOf(
  entities: AgreementAnswer['entities'],
  keeperOf: (id: EntityId) => EntityId,
): EntityId | null {
  const [first] = answerBrands(entities, keeperOf);
  return first ?? null;
}

/** Most surfaces, then better GenRank rank (ranked before unranked), then name, then id. */
function compareCandidates(a: Candidate, b: Candidate): number {
  const rank = (candidate: Candidate) => candidate.rank ?? Number.POSITIVE_INFINITY;
  return (
    b.surfaces.length - a.surfaces.length ||
    rank(a) - rank(b) ||
    compareText(a.name, b.name) ||
    compareText(a.id, b.id)
  );
}

/** Brands named by the most surfaces (at least the minimum), in tie order; empty when none. */
function topBrands(
  inputs: AgreementInputs,
  brandsBySurface: ReadonlyMap<SurfaceId, Set<EntityId>>,
): Candidate[] {
  const surfacesById = new Map<EntityId, SurfaceId[]>();
  for (const [surfaceId, brands] of brandsBySurface) {
    for (const id of brands) surfacesById.set(id, [...(surfacesById.get(id) ?? []), surfaceId]);
  }
  const candidates = [...surfacesById]
    .filter(([, surfaces]) => surfaces.length >= AGREEMENT_MIN_SURFACES)
    .map(([id, surfaces]) => ({
      id,
      surfaces,
      rank: inputs.rankOf(id),
      name: inputs.brandRef(id).nameKo,
    }));
  const ordered = candidates.sort(compareCandidates);
  const top = ordered[0]?.surfaces.length;
  return ordered.filter((candidate) => candidate.surfaces.length === top);
}

/** Second-level labels under a country code that are not a registrant's name (`co.kr`, `or.jp`). */
const SHARED_SECOND_LEVELS: ReadonlySet<string> = new Set([
  'ac',
  'co',
  'com',
  'edu',
  'go',
  'gov',
  'ne',
  'net',
  'or',
  'org',
  'pe',
  're',
]);
const COUNTRY_CODE = /^[a-z]{2}$/u;

/**
 * The host's registrable part: its last two labels, or three under a country code's shared
 * second level, so `m.luxninemall.com` and `www.luxninemall.com` are one site. Approximate
 * without the public suffix list, which is enough to pair pages for a manual check.
 */
export function registrableHost(url: string): string {
  if (!URL.canParse(url)) return '';
  const labels = new URL(url).hostname.split('.');
  const last = labels.at(-1) ?? '';
  const second = labels.at(-2) ?? '';
  const size = COUNTRY_CODE.test(last) && SHARED_SECOND_LEVELS.has(second) ? 3 : 2;
  return labels.slice(-size).join('.');
}

/**
 * The title with spaces normalized, or null when it names no page: empty, or only the host, which
 * some surfaces give as the title of every page they cite from a site.
 */
function pageTitle(title: string | null, url: string): string | null {
  const text = title?.replace(/\s+/gu, ' ').trim() ?? '';
  if (text === '') return null;
  const host = URL.canParse(url) ? new URL(url).hostname : '';
  const bare = text.toLowerCase().replace(/^www\./u, '');
  return bare === host.replace(/^www\./u, '') || bare === registrableHost(url) ? null : text;
}

interface CitedPage {
  url: string;
  site: string;
  surfaces: Set<SurfaceId>;
  titles: Set<string>;
}

function citedPage(source: Pick<AuditSource, 'url' | 'title'>): CitedPage {
  const title = pageTitle(source.title, source.url);
  return {
    url: source.url,
    site: registrableHost(source.url),
    surfaces: new Set(),
    titles: new Set(title === null ? [] : [title]),
  };
}

function citedByAnother(a: CitedPage, b: CitedPage): boolean {
  return [...a.surfaces].some((surface) => [...b.surfaces].some((other) => other !== surface));
}

/**
 * Pairs of distinct pages on one registrable host with an equal title (spaces normalized; a
 * citation's title or the source's, which is the stored page title for a page that was read),
 * cited by different surfaces. The source title counts because a surface may cite a page under
 * a title that only names the site. Such a pair may be one page the identity rule keeps
 * apart, so the question's shared count may be low by up to this many.
 */
function possibleTwinPairs(pages: readonly CitedPage[]): number {
  let pairs = 0;
  for (const [i, a] of pages.entries()) {
    for (const b of pages.slice(i + 1)) {
      const sameTitle = [...a.titles].some((title) => b.titles.has(title));
      if (a.site !== '' && a.site === b.site && sameTitle && citedByAnother(a, b)) pairs += 1;
    }
  }
  return pairs;
}

function brandOf(inputs: AgreementInputs, id: EntityId): AgreementBrand {
  return { entityId: id, ...inputs.brandRef(id) };
}

/**
 * The question's agreement (see `QuestionAgreement`), or null when no brand is named by
 * `AGREEMENT_MIN_SURFACES` surfaces.
 *
 * @throws Error when an answer cites a URL that is not among `sources`.
 */
export function questionAgreement(inputs: AgreementInputs): QuestionAgreement | null {
  const brandsBySurface = new Map(
    inputs.answers.map((answer) => [
      answer.surfaceId,
      answerBrands(answer.entities, inputs.keeperOf),
    ]),
  );
  const [brand, ...tied] = topBrands(inputs, brandsBySurface);
  if (brand === undefined) return null;
  const sourceOf = sourcesByCitedUrl(inputs.sources);
  const pagesByUrl = new Map<string, CitedPage>();
  const rows = inputs.answers.map((answer) => {
    const brands = brandsBySurface.get(answer.surfaceId) ?? new Set<EntityId>();
    const [first] = brands;
    return {
      surfaceId: answer.surfaceId,
      namesBrand: brands.has(brand.id),
      firstBrand: first === undefined ? null : brandOf(inputs, first),
      pages: answer.citedUrls.map((url, i) => {
        const source = sourceOf.get(url);
        if (source === undefined) throw new Error(`cited URL ${url} has no source`);
        const page = pagesByUrl.get(source.url) ?? citedPage(source);
        page.surfaces.add(answer.surfaceId);
        const title = pageTitle(answer.citationTitles[i] ?? null, url);
        if (title !== null) page.titles.add(title);
        pagesByUrl.set(source.url, page);
        return { url, labelClass: source.labelClass };
      }),
    };
  });
  const pages = [...pagesByUrl.values()];
  const disclosed = pages.filter((page) => sourceOf.get(page.url)?.labelClass === 'disclosed');
  const shared = pages.filter((page) => page.surfaces.size >= 2);
  return {
    brand: brandOf(inputs, brand.id),
    surfaces: brand.surfaces,
    tiedBrands: tied.map((candidate) => ({
      ...brandOf(inputs, candidate.id),
      surfaces: candidate.surfaces,
    })),
    rows,
    pages: pages.length,
    sharedPages: { k: shared.length, n: pages.length },
    possibleTwinPages: possibleTwinPairs(pages),
    disclosedPages: { k: disclosed.length, n: pages.length },
  };
}

/** Pages cited by two or more surfaces of one question, from its source list. */
export function sharedPagesOf(sources: readonly Pick<AuditSource, 'citedBy'>[]): number {
  return sources.filter((source) => new Set(source.citedBy).size >= 2).length;
}

/** Cited and shared pages summed over every question, agreeing on a brand or not. */
export function agreementTotals(
  labels: readonly { pagesCited: number; sources: readonly Pick<AuditSource, 'citedBy'>[] }[],
): AgreementTotals {
  return labels.reduce(
    (sum, label) => ({
      pages: sum.pages + label.pagesCited,
      sharedPages: {
        k: sum.sharedPages.k + sharedPagesOf(label.sources),
        n: sum.sharedPages.n + label.pagesCited,
      },
    }),
    { pages: 0, sharedPages: { k: 0, n: 0 } },
  );
}

type FeaturedFields = Pick<QuestionLabel, 'questionSlug' | 'agreement' | 'pairs' | 'counts'>;

function bestDisclosedJaccard(label: FeaturedFields): number {
  const scores = label.pairs.filter((pair) => pair.pageDisclosed).map((pair) => pair.jaccard);
  return scores.length === 0 ? -1 : Math.max(...scores);
}

/**
 * Order of questions for a category's agreement chip: most agreeing surfaces, then fewest shared
 * pages, then the landing's default question order (the most similar pair on a `disclosed` page,
 * then most `disclosed` pages), then slug. Only for labels whose `agreement` is set.
 */
export function compareAgreementQuestions(a: FeaturedFields, b: FeaturedFields): number {
  const surfaces = (label: FeaturedFields) => label.agreement?.surfaces.length ?? 0;
  const shared = (label: FeaturedFields) => label.agreement?.sharedPages.k ?? 0;
  return (
    surfaces(b) - surfaces(a) ||
    shared(a) - shared(b) ||
    bestDisclosedJaccard(b) - bestDisclosedJaccard(a) ||
    b.counts.disclosedPages.k - a.counts.disclosedPages.k ||
    compareText(a.questionSlug, b.questionSlug)
  );
}

/**
 * The slug of the first question by `compareAgreementQuestions` among those eligible for the chip,
 * or null when none is. A question with possible twin pages is not eligible: its shared count may
 * be low, and the chip prefers few shared pages, so it would favour exactly the counts least
 * likely to hold.
 */
export function agreementQuestionSlug(labels: readonly FeaturedFields[]): string | null {
  const agreeing = labels.filter(
    (label) => label.agreement !== null && label.agreement.possibleTwinPages === 0,
  );
  return agreeing.sort(compareAgreementQuestions)[0]?.questionSlug ?? null;
}
