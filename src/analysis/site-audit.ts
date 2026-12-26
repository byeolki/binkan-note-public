/**
 * The source audit of one edition: a label per question, page shares per
 * category and the two headline numbers, from the raw answers and the stored page audits. Reads
 * only the audit records (flags, short quotes and paired sentences); page text never exists here.
 */
import {
  AUDIT_LABEL_CLASSES,
  deltaSize,
  isLeadCandidate,
  questionCountsOf,
  questionChanged,
  questionDeltas,
  sourcesByCitedUrl,
  weekAfter,
} from '@contracts/audit-schemas.ts';
import type {
  KeptNamesTotals,
  AnswerView,
  AuditSource,
  BrandSupport,
  CategoryAudit,
  ChangedQuestion,
  CitedWeek,
  ContinuityNote,
  CopiedPair,
  Count,
  CuratedConfig,
  DisclosedPageFootprint,
  DisclosureItem,
  EntityId,
  Headline,
  LeadPair,
  OwnCited,
  OwnCitedTotals,
  PageAudit,
  PageAuditStore,
  QuestionLabel,
  QuestionPrevious,
  SiteAudit,
  StartTotals,
  SteadyAnswer,
  Surface,
  SurfaceId,
  WeekStart,
} from '@contracts/types.ts';
import { agreementQuestionSlug, agreementTotals, questionAgreement } from './agreement.ts';
import { findDisclosureWords } from './answer-disclosure.ts';
import { findPairedSentence, answerSentences } from './answer-sentences.ts';
import {
  answersOver,
  citationIndex,
  citedWeeksOf,
  compareFootprints,
  pageFootprint,
  type CitationIndex,
} from './cited-weeks.ts';
import { continuityNotes } from './continuity.ts';
import { buildBeforePaying, buildBrandSupport, type QuoteNames } from './brand-support.ts';
import { brandStarts, type OwnNames } from './brand-starts.ts';
import { keptNames, otherListIds } from './kept-names.ts';
import { ownNamesLookup } from './own-names.ts';
import { answeredWeeks, companyHostLookup, ownCited, ownCitedCells } from './own-cited.ts';
import { websiteHost } from './audit/seller.ts';
import { PURCHASE_CATEGORY_KEYS } from './data/purchase-categories.ts';
import { genrankUrl } from './genrank-url.ts';
import {
  brandTerms,
  matchBrands,
  normalizeForMatch,
  prepareText,
  type BrandTerms,
} from './mention.ts';
import { scopedAudit, uncountedDisclosureOf } from './audit/disclosure-scope.ts';
import { isVisibleDisclosure } from './audit/disclosures.ts';
import { pageLabel, type PageLabel } from './audit/label-class.ts';
import { pageIdentity, type PageIdentity } from './audit/page-identity.ts';
import { normalizeCitedUrl } from './cited-url.ts';
import { labelRows, wasRead } from './label-class.ts';
import { resolveEntity, type QuestionWeeks, type SurfaceAnswer } from './missing.ts';
import type { CategoryView, RawView } from './raw-view.ts';
import { reAskUrl } from './re-ask.ts';
import {
  citedRowsOf,
  pickSteady,
  steadyAnswerOf,
  steadyTotals,
  type CitedRows,
  type SteadyCase,
} from './steady-answer.ts';

type CategoryConfig = CuratedConfig['categories'][number];
type AnsweredResponse = Extract<SurfaceAnswer, { state: 'answered' }>['response'];

export interface SiteAuditInputs {
  view: RawView;
  categories: readonly CategoryConfig[];
  /** Audits of `view.latestWeek`. */
  current: PageAuditStore;
  /** Audits of the edition before it; null or empty when that edition was not audited. */
  previous: PageAuditStore | null;
  keeperOf: (id: EntityId) => EntityId;
  /** GenRank's API aliases of a brand, for matching brand names inside disclosure quotes. */
  aliasesOf?: (id: EntityId) => readonly string[];
  /**
   * The website GenRank's entity record gives for a brand, or null. Without it no question
   * carries `ownCited`.
   */
  websiteOf?: (id: EntityId) => string | null;
}

export interface SiteAuditOptions {
  /** Called for a stored pair whose answer sentence matches no display sentence of its answer. */
  onUnplacedPair?: (message: string) => void;
}

/** Page types where a disclosure is expected; the category page share counts only these. */
const BLOG_COMMUNITY: readonly PageAudit['pageType'][] = ['blog', 'community'];
const PAIR_ID_PREFIX = 'p';

interface CitingAnswer {
  surfaceId: SurfaceId;
  response: AnsweredResponse;
  entityIds: ReadonlySet<EntityId>;
  /** One page key per cited document (`PageIdentity.keyOf`), in citation order. */
  pages: string[];
  /** The URL this answer cited for each of `pages`: its first cited twin. */
  citedUrls: string[];
}

interface EditionContext {
  week: WeekStart;
  store: PageAuditStore;
  view: RawView;
  surfaces: readonly Surface[];
  keeperOf: (id: EntityId) => EntityId;
  aliasesOf: (id: EntityId) => readonly string[];
  /** The company host of a keeper id for `ownCited`; absent when no websites were given. */
  companyHostOf: ((id: EntityId) => string | null) | null;
  options: SiteAuditOptions;
  /** One key per document, so twin URLs of one page are one cited page. */
  identity: PageIdentity;
  /** Every URL the edition's answers cited, by page key, sorted. */
  citedTwins: ReadonlyMap<string, readonly string[]>;
  /** Citations of every curated question over the kept weeks up to `week`, by slug. */
  citations: ReadonlyMap<string, CitationIndex>;
}

interface QuestionEdition {
  label: QuestionLabel;
  answers: CitingAnswer[];
  /** Label classes by page key. */
  classes: ReadonlyMap<string, PageLabel>;
  /** Whether any page cited in the question has an audit in this edition. */
  audited: boolean;
  /** Every qualifying steady case and the cited rows of every surface, for the headline. */
  steady: { cases: SteadyCase[]; rows: CitedRows };
}

interface CategoryEdition {
  audit: CategoryAudit;
  questions: QuestionEdition[];
}

interface Edition {
  week: WeekStart;
  categories: CategoryEdition[];
  /** Every URL the edition's answers cited. */
  citedUrls: ReadonlySet<string>;
  hasBrandMentions: boolean;
  identity: PageIdentity;
  /** The kept weeks the brand starts were read over and their panel-wide changes. */
  startWindow: { weeks: number; notes: ContinuityNote[] };
  /** The week kept names were read from and the panel-wide changes since; null without one. */
  keptWindow: { previousWeek: WeekStart; notes: ContinuityNote[] } | null;
}

function citedUrlsOf(response: AnsweredResponse): string[] {
  const urls = (response.citations ?? []).flatMap((citation) =>
    citation.url === null || citation.url === undefined ? [] : [citation.url],
  );
  return [...new Set(urls)];
}

/** One entry per cited document: its key and the first URL the answer cited for it. */
function citedPagesOf(
  identity: PageIdentity,
  response: AnsweredResponse,
): { pages: string[]; citedUrls: string[] } {
  const byPage = new Map<string, string>();
  for (const url of citedUrlsOf(response)) {
    const page = identity.keyOf(url);
    if (!byPage.has(page)) byPage.set(page, url);
  }
  return { pages: [...byPage.keys()], citedUrls: [...byPage.values()] };
}

function answersOf(
  context: Pick<EditionContext, 'week' | 'surfaces' | 'identity'>,
  question: QuestionWeeks,
): CitingAnswer[] {
  const answers = question.weeks.get(context.week);
  if (answers === null || answers === undefined) return [];
  return context.surfaces.flatMap((surface): CitingAnswer[] => {
    const answer = answers.get(surface.id);
    if (answer?.state !== 'answered') return [];
    return [
      {
        surfaceId: surface.id,
        response: answer.response,
        entityIds: answer.entityIds,
        ...citedPagesOf(context.identity, answer.response),
      },
    ];
  });
}

/** Cited page keys in first-cited order, each with the brands every answer citing it names. */
function namedBrandsByPage(answers: readonly CitingAnswer[]): Map<string, Set<EntityId>> {
  const byPage = new Map<string, Set<EntityId>>();
  for (const answer of answers) {
    for (const page of answer.pages) {
      const named = byPage.get(page) ?? new Set<EntityId>();
      for (const id of answer.entityIds) named.add(id);
      byPage.set(page, named);
    }
  }
  return byPage;
}

/**
 * Each page key of the question's answers with the URL shown for it: the first URL an answer cited
 * for it, in answer order, then citation order.
 */
function shownUrls(answers: readonly CitingAnswer[]): Map<string, string> {
  const shown = new Map<string, string>();
  for (const answer of answers) {
    for (const [i, page] of answer.pages.entries()) {
      const url = answer.citedUrls[i];
      if (url !== undefined && !shown.has(page)) shown.set(page, url);
    }
  }
  return shown;
}

/**
 * The stored record of one URL as cited. Records are stored at
 * `pageAuditPath(week, normalizeCitedUrl(url).url)` and `PageAuditStore.get` hashes the same
 * normalized form.
 */
function recordOf(context: EditionContext, url: string): PageAudit | null {
  return context.store.get(normalizeCitedUrl(url).url);
}

/** A record's label class, read with no brand named, as its index in `AUDIT_LABEL_CLASSES`. */
function disclosureRank(audit: PageAudit): number {
  return AUDIT_LABEL_CLASSES.indexOf(pageLabel(audit, new Set()).labelClass);
}

/**
 * The record a page's label reads, with only the disclosures about the page itself
 * (`scopedAudit`). Twins of one document can hold different records; the page counts as
 * disclosed only when every twin's record does, so merging twins never raises a '최소' count. Of
 * the records without a visible disclosure, the one earliest in label-class order is read, since
 * a read page says more than one that did not open.
 */
function auditOf(context: EditionContext, url: string): PageAudit | null {
  const page = context.identity.keyOf(url);
  const records = context.identity.membersOf(page).flatMap((member) => {
    const record = recordOf(context, member);
    return record === null ? [] : [scopedAudit(record)];
  });
  if (records.length === 0) {
    const own = recordOf(context, page);
    return own === null ? null : scopedAudit(own);
  }
  const undisclosed = records
    .map((audit, index) => ({ audit, index }))
    .filter(({ audit }) => !audit.disclosures.some(isVisibleDisclosure))
    .sort((a, b) => disclosureRank(a.audit) - disclosureRank(b.audit) || a.index - b.index);
  return undisclosed[0]?.audit ?? records[0] ?? null;
}

/** Why a disclosure line on the page's record was not counted, read from the unscoped record. */
function uncountedOf(context: EditionContext, audit: PageAudit | null) {
  if (audit === null) return null;
  const record = recordOf(context, audit.url);
  return record === null ? null : uncountedDisclosureOf(record);
}

/** `pageLabel` compares seller matches with the citing answers' brands after id merges. */
function labelOf(context: EditionContext, url: string, named: ReadonlySet<EntityId>): PageLabel {
  const audit = auditOf(context, url);
  if (audit === null) return pageLabel(null, named);
  const sellerOwned = audit.sellerOwned.map((match) => ({
    ...match,
    entityId: context.keeperOf(match.entityId),
  }));
  return pageLabel({ ...audit, sellerOwned }, named);
}

/** The audit with seller matches and brand mentions merged to keeper ids, as answers name them. */
function keeperAuditOf(context: EditionContext, url: string): PageAudit | null {
  const audit = auditOf(context, url);
  if (audit === null) return null;
  return {
    ...audit,
    sellerOwned: audit.sellerOwned.map((match) => ({
      ...match,
      entityId: context.keeperOf(match.entityId),
    })),
    brandMentions:
      audit.brandMentions === null
        ? null
        : [...new Set(audit.brandMentions.map((id) => context.keeperOf(id)))],
  };
}

function brandRef(context: EditionContext, id: EntityId) {
  const known = context.view.entityNames.get(id);
  return { nameKo: known?.name ?? id, genrankUrl: genrankUrl('e', known?.slug ?? id) };
}

/** The quote matcher over the brands one question's answers name; memoized per quote. */
function quoteNamesFor(context: EditionContext, answers: readonly CitingAnswer[]): QuoteNames {
  const ids = [...new Set(answers.flatMap((answer) => [...answer.entityIds]))];
  const brands = ids.map((id) =>
    brandTerms({
      id,
      name: context.view.entityNames.get(id)?.name ?? id,
      aliases: context.aliasesOf(id),
    }),
  );
  const memo = new Map<string, ReturnType<QuoteNames>>();
  return (quote) => {
    const known = memo.get(quote);
    if (known !== undefined) return known;
    const matches = matchBrands(prepareText(quote), brands);
    const matched = ids.flatMap((id) => {
      const match = matches.get(id);
      return match === undefined || match.matchedChars === 0 ? [] : [{ id, match }];
    });
    const named = {
      sure: new Set(matched.filter(({ match }) => !match.ambiguous).map(({ id }) => id)),
      any: new Set(matched.map(({ id }) => id)),
    };
    memo.set(quote, named);
    return named;
  };
}

function classify(
  context: EditionContext,
  answers: readonly CitingAnswer[],
): Map<string, PageLabel> {
  return new Map(
    [...namedBrandsByPage(answers)].map(([page, named]) => [page, labelOf(context, page, named)]),
  );
}

function domainOf(url: string): string {
  return URL.canParse(url) ? new URL(url).hostname.replace(/^www\./u, '') : '';
}

function citationTitle(answers: readonly CitingAnswer[], url: string): string | null {
  for (const answer of answers) {
    const title = answer.response.citations?.find((citation) => citation.url === url)?.title;
    if (title !== null && title !== undefined && title !== '') return title;
  }
  return null;
}

function notesFor(context: EditionContext, weeks: readonly WeekStart[]): ContinuityNote[] {
  return continuityNotes(weeks, context.view.methodologyVersions, context.view.surfaceMap);
}

function citedWeeksFor(
  context: EditionContext,
  slug: string,
  url: string,
): { citedWeeks: CitedWeek[]; citedWeeksNotes: ContinuityNote[] } {
  const index = context.citations.get(slug) ?? new Map<string, readonly CitedWeek[]>();
  const citedWeeks = citedWeeksOf(index, url);
  return {
    citedWeeks,
    citedWeeksNotes: notesFor(
      context,
      citedWeeks.map((entry) => entry.week),
    ),
  };
}

function auditSource(
  context: EditionContext,
  question: { slug: string; answers: readonly CitingAnswer[] },
  page: { key: string; url: string },
  pageClass: PageLabel,
): AuditSource {
  const { answers } = question;
  const { url } = page;
  const audit = auditOf(context, page.key);
  const disclosed = pageClass.labelClass === 'disclosed';
  const record = disclosed
    ? citedWeeksFor(context, question.slug, page.key)
    : { citedWeeks: null, citedWeeksNotes: null };
  return {
    url,
    twinUrls: (context.citedTwins.get(page.key) ?? []).filter((twin) => twin !== url),
    domain: domainOf(url),
    title: audit?.title ?? citationTitle(answers, url),
    labelClass: pageClass.labelClass,
    notCheckedReason: pageClass.notCheckedReason,
    pageType: audit?.pageType ?? 'other',
    publishDate: audit?.publishDate ?? null,
    stale: audit?.stale ?? false,
    disclosures: audit?.disclosures.map((item) => ({ ...item })) ?? [],
    brandNames: pageClass.brandNames,
    bannerImageCandidate: audit?.bannerImageCandidate ?? false,
    citedBy: answers
      .filter((answer) => answer.pages.includes(page.key))
      .map((answer) => answer.surfaceId),
    uncountedDisclosure: disclosed ? null : uncountedOf(context, audit),
    ...record,
  };
}

/**
 * Display order of the source list, so the pages a buyer should check come first: pages with no
 * text label first, banner-image candidates after them, then the other classes in label order.
 * Ties keep the first-cited order.
 */
function sourceRank(source: AuditSource): number {
  if (source.labelClass === 'no_text_label') return source.bannerImageCandidate ? 1 : 0;
  return 2 + AUDIT_LABEL_CLASSES.indexOf(source.labelClass);
}

/**
 * The stored pairs of one answer: its question and surface, on pages that answer cites. A pair is
 * stored on the record of the URL the answer cited, so twins are read one by one; a pair stored on
 * two twins of one document is kept once, under the page's key.
 */
function storedPairsOf(context: EditionContext, slug: string, answer: CitingAnswer) {
  const surfaces = new Set([answer.surfaceId, answer.response.model_id]);
  const seen = new Set<string>();
  return citedUrlsOf(answer.response).flatMap((cited) => {
    const page = context.identity.keyOf(cited);
    return (recordOf(context, cited)?.pairs ?? [])
      .filter((pair) => pair.questionSlug === slug && surfaces.has(pair.surfaceId))
      .filter((pair) => {
        const key = JSON.stringify([page, pair.answerSentenceIndex, pair.pageSentence]);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((pair) => ({ page, pair }));
  });
}

interface MarkedAnswer {
  view: AnswerView;
  pairs: CopiedPair[];
}

function markAnswer(
  context: EditionContext,
  question: { slug: string; text: string },
  answer: CitingAnswer,
  classes: ReadonlyMap<string, PageLabel>,
  nextPairId: () => string,
): MarkedAnswer {
  const texts = answerSentences(answer.response.response_text ?? '');
  const marks = texts.map(() => ({ pairIds: [] as string[], disclosed: false }));
  const stored = storedPairsOf(context, question.slug, answer).sort(
    (a, b) => a.pair.answerSentenceIndex - b.pair.answerSentenceIndex,
  );
  const pairs = stored.map(({ page, pair }): CopiedPair => {
    const copied: CopiedPair = {
      id: nextPairId(),
      surfaceId: answer.surfaceId,
      // The pair's own answer cited this URL; a twin another answer cited is the same document but
      // not the address this answer gave.
      url: answer.citedUrls[answer.pages.indexOf(page)] ?? page,
      answerSentence: pair.answerSentence,
      pageSentence: pair.pageSentence,
      jaccard: pair.jaccard,
      pageDisclosed: classes.get(page)?.labelClass === 'disclosed',
    };
    const index = findPairedSentence(texts, pair.answerSentence);
    const mark = index === null ? undefined : marks[index];
    if (mark === undefined) {
      context.options.onUnplacedPair?.(
        `pair ${copied.id} of ${question.slug} on ${answer.surfaceId} matches no answer sentence`,
      );
    } else {
      mark.pairIds.push(copied.id);
      mark.disclosed ||= copied.pageDisclosed;
    }
    return copied;
  });
  const allDisclosed =
    answer.pages.length > 0 &&
    answer.pages.every((page) => classes.get(page)?.labelClass === 'disclosed');
  const citesDisclosed = answer.pages.some((page) => classes.get(page)?.labelClass === 'disclosed');
  return {
    view: {
      surfaceId: answer.surfaceId,
      genrankUrl: genrankUrl('q', question.slug),
      reAskUrl: reAskUrl(answer.surfaceId, question.text),
      sentences: texts.map((text, index) => ({
        text,
        pairIds: marks[index]?.pairIds ?? [],
        strike: marks[index]?.disclosed === true ? 'paired_with_disclosed_page' : null,
      })),
      citedUrls: [...answer.citedUrls],
      strike: allDisclosed ? { kind: 'all_cited_disclosed', pages: answer.pages.length } : null,
      disclosureWordMentions: citesDisclosed ? findDisclosureWords(texts) : null,
    },
    pairs,
  };
}

function struckSentences(view: AnswerView): number {
  return view.sentences.filter((sentence) => sentence.strike !== null).length;
}

/** Answers with evidence marks first (struck answer, struck sentences, other pairs); stable. */
function byEvidence(a: AnswerView, b: AnswerView): number {
  const score = (view: AnswerView) => [
    view.strike === null ? 0 : 1,
    struckSentences(view),
    view.sentences.filter((sentence) => sentence.pairIds.length > 0).length,
  ];
  const left = score(a);
  const right = score(b);
  for (const [i, value] of left.entries()) {
    const diff = (right[i] ?? 0) - value;
    if (diff !== 0) return diff;
  }
  return 0;
}

/** GenRank's best rank per keeper id in the category's rankings. */
function categoryRanks(context: EditionContext, view: CategoryView): Map<EntityId, number> {
  const ranks = new Map<EntityId, number>();
  for (const row of view.rankings.rankings) {
    const id = context.keeperOf(row.id);
    ranks.set(id, Math.min(row.rank, ranks.get(id) ?? Number.POSITIVE_INFINITY));
  }
  return ranks;
}

function questionText(category: CategoryView, slug: string): string {
  const listed = category.questions.find((question) => question.slug === slug)?.text;
  return listed ?? category.resultTexts.get(slug) ?? slug;
}

function buildQuestion(
  context: EditionContext,
  category: { config: CategoryConfig; view: CategoryView },
  question: QuestionWeeks,
): QuestionEdition | null {
  const answers = answersOf(context, question);
  if (answers.length === 0) return null;
  const text = questionText(category.view, question.slug);
  const classes = classify(context, answers);
  const shown = shownUrls(answers);
  let pairCount = 0;
  const nextPairId = () => `${PAIR_ID_PREFIX}${String((pairCount += 1))}`;
  const marked = answers.map((answer) =>
    markAnswer(context, { slug: question.slug, text }, answer, classes, nextPairId),
  );
  const sources = [...classes]
    .map(([key, pageClass]) =>
      auditSource(
        context,
        { slug: question.slug, answers },
        { key, url: shown.get(key) ?? key },
        pageClass,
      ),
    )
    .map((source, index) => ({ source, index }))
    .sort((a, b) => sourceRank(a.source) - sourceRank(b.source) || a.index - b.index)
    .map(({ source }) => source);
  const views = marked.map((answer) => answer.view);
  const pairs = marked.flatMap((answer) => answer.pairs);
  const rows = labelRows([...classes.values()].map((pageClass) => pageClass.labelClass));
  const brandInputs = {
    answers: answers.map((answer) => ({
      ...answer,
      citedUrls: answer.pages.map((page) => shown.get(page) ?? page),
    })),
    sources,
    auditOf: (url: string) => keeperAuditOf(context, url),
    brandRef: (id: EntityId) => brandRef(context, id),
    quoteNames: quoteNamesFor(context, answers),
  };
  const brandSupport = withStarts(context, category.view, question, buildBrandSupport(brandInputs));
  const toggleEffect = {
    sentences: views
      .filter((view) => view.strike === null)
      .reduce((sum, view) => sum + struckSentences(view), 0),
    answers: views.filter((view) => view.strike !== null).length,
    pages: rows.find((row) => row.labelClass === 'disclosed')?.pages ?? 0,
  };
  const kept = keptNamesOf(context, category.view, question);
  const steady = steadyCasesOf(context, question);
  const shownCase = pickSteady(
    steady.cases,
    context.surfaces.map((surface) => surface.id),
  );
  const label: QuestionLabel = {
    questionSlug: question.slug,
    questionText: text,
    genrankUrl: genrankUrl('q', question.slug),
    categoryKey: category.config.key,
    week: context.week,
    pagesCited: classes.size,
    rows,
    stalePages: sources.filter((source) => source.stale).length,
    copiedPairs: pairs.length,
    toggleEffect,
    counts: questionCountsOf({ answers: views, sources, pairs, rows, pagesCited: classes.size }),
    previous: null,
    answers: [...views].sort(byEvidence),
    sources,
    pairs,
    brandSupport,
    beforePaying: buildBeforePaying(
      {
        ...brandInputs,
        questionText: text,
        rows,
        toggleEffect,
        pairs,
        views,
        surfaceName: (id: SurfaceId) =>
          context.surfaces.find((surface) => surface.id === id)?.name ?? id,
      },
      brandSupport,
    ),
    agreement: agreementOf(context, category.view, answers, sources),
    steady:
      shownCase === null
        ? null
        : {
            shown: steadyAnswer(context, shownCase, { classes, shown, sources }),
            qualifying: steady.cases.length,
          },
    keptNames: kept === null ? null : { previousWeek: kept.previousWeek, count: kept.kept },
    namesInTextOnly: kept?.namesInTextOnly ?? [],
    otherListIds: otherListIds(
      brandSupport.map((brand) => brand.entityId),
      ownNamesOfCategory(context, category.view),
      mergedIntoOf(context.view),
    ),
    ...ownCitedOf(context, category.view, question),
  };
  const audited = [...classes.keys()].some((page) => auditOf(context, page) !== null);
  return { label, answers, classes, audited, steady };
}

const categoryTerms = new WeakMap<CategoryView, BrandTerms[]>();

/** Every brand any kept week's answers of the category name, for matching names in answer text. */
function termsOfCategory(context: EditionContext, view: CategoryView): BrandTerms[] {
  const known = categoryTerms.get(view);
  if (known !== undefined) return known;
  const ids = new Set<EntityId>();
  for (const question of view.answers) {
    for (const week of question.weeks.values()) {
      for (const answer of week?.values() ?? []) {
        if (answer.state === 'answered') for (const id of answer.entityIds) ids.add(id);
      }
    }
  }
  const terms = [...ids].sort(compareText).map((id) =>
    brandTerms({
      id,
      name: context.view.entityNames.get(id)?.name ?? id,
      aliases: context.aliasesOf(id),
    }),
  );
  categoryTerms.set(view, terms);
  return terms;
}

const categoryOwnNames = new WeakMap<CategoryView, (id: EntityId) => OwnNames>();

function ownNamesOfCategory(context: EditionContext, view: CategoryView) {
  const known = categoryOwnNames.get(view);
  if (known !== undefined) return known;
  const lookup = ownNamesLookup({
    questions: view.answers,
    keeperOf: context.keeperOf,
    nameOf: (id) => context.view.entityNames.get(id)?.name ?? id,
    aliasesOf: context.aliasesOf,
  });
  categoryOwnNames.set(view, lookup);
  return lookup;
}

function withStarts(
  context: EditionContext,
  view: CategoryView,
  question: QuestionWeeks,
  brands: BrandSupport[],
): BrandSupport[] {
  const startContext = {
    question,
    weeks: editionWeeks(context),
    citations: context.citations.get(question.slug) ?? new Map<string, readonly CitedWeek[]>(),
    pageKeyOf: context.identity.keyOf,
    brands: termsOfCategory(context, view),
    ownNamesOf: ownNamesOfCategory(context, view),
  };
  return brands.map((brand) => ({ ...brand, starts: brandStarts(startContext, brand) }));
}

const mergedIds = new WeakMap<RawView, (keeper: EntityId) => readonly EntityId[]>();

/** The ids GenRank merged into each keeper, so a watch stored under an old id still finds it. */
function mergedIntoOf(view: RawView): (keeper: EntityId) => readonly EntityId[] {
  const known = mergedIds.get(view);
  if (known !== undefined) return known;
  const byKeeper = new Map<EntityId, EntityId[]>();
  for (const id of Object.keys(view.idAlias)) {
    const keeper = resolveEntity(view.idAlias, id);
    byKeeper.set(keeper, [...(byKeeper.get(keeper) ?? []), id]);
  }
  const lookup = (keeper: EntityId): readonly EntityId[] => byKeeper.get(keeper) ?? [];
  mergedIds.set(view, lookup);
  return lookup;
}

/** The kept week before the edition, when its edition is stored; null otherwise. */
function keptPreviousWeek(context: Pick<EditionContext, 'view' | 'week'>): WeekStart | null {
  const previous = editionWeeks(context).at(-2);
  return previous !== undefined && Object.hasOwn(context.view.methodologyVersions, previous)
    ? previous
    : null;
}

const companyHostMemo = new WeakMap<SiteAuditInputs, (id: EntityId) => string | null>();

function companyHostsOf(inputs: SiteAuditInputs): ((id: EntityId) => string | null) | null {
  const websiteOf = inputs.websiteOf;
  if (websiteOf === undefined) return null;
  const known = companyHostMemo.get(inputs);
  if (known !== undefined) return known;
  const lookup = companyHostLookup(
    [...inputs.view.entityNames.keys()].sort(compareText),
    (id) => websiteHost({ website: websiteOf(id) }),
    (id) => normalizeForMatch(inputs.view.entityNames.get(id)?.name ?? id),
  );
  companyHostMemo.set(inputs, lookup);
  return lookup;
}

function ownCitedOf(
  context: EditionContext,
  view: CategoryView,
  question: QuestionWeeks,
): { ownCited?: OwnCited } {
  if (context.companyHostOf === null) return {};
  const weeks = editionWeeks(context);
  const panel = new Set(context.surfaces.map((surface) => surface.id));
  return {
    ownCited: {
      weeks: answeredWeeks(question, weeks, panel),
      rows: ownCited(
        question,
        weeks,
        panel,
        ownNamesOfCategory(context, view),
        context.companyHostOf,
      ),
    },
  };
}

function keptNamesOf(context: EditionContext, view: CategoryView, question: QuestionWeeks) {
  const previous = keptPreviousWeek(context);
  if (previous === null) return null;
  // Every kept week, not just the previous one: a watch from any of them reads its brands here.
  return keptNames(question, editionWeeks(context), ownNamesOfCategory(context, view));
}

/** The kept weeks up to the edition, as the citation indexes read them. */
function editionWeeks(context: Pick<EditionContext, 'view' | 'week'>): WeekStart[] {
  return context.view.keptWeeks.filter((kept) => kept <= context.week);
}

function steadyCasesOf(
  context: EditionContext,
  question: QuestionWeeks,
): { cases: SteadyCase[]; rows: CitedRows } {
  const inputs = {
    weeks: editionWeeks(context),
    keyOf: context.identity.keyOf,
    keeperOf: context.keeperOf,
  };
  const surfaceIds = context.surfaces.map((surface) => surface.id);
  return {
    cases: surfaceIds.flatMap((surfaceId) => steadyAnswerOf(question, surfaceId, inputs) ?? []),
    rows: citedRowsOf(question, surfaceIds, inputs),
  };
}

/**
 * The shown steady answer with the edition's names: a longest page this edition's answers cited
 * shows as the question's source (its URL, title and class); any other shows under the URL and
 * citation title of the surface's last citation of it, with no class.
 */
function steadyAnswer(
  context: EditionContext,
  steady: SteadyCase,
  question: {
    classes: ReadonlyMap<string, PageLabel>;
    shown: ReadonlyMap<string, string>;
    sources: readonly AuditSource[];
  },
): SteadyAnswer {
  const { key } = steady.longestPage;
  const pageClass = question.classes.get(key);
  const url =
    pageClass === undefined ? steady.longestPage.citedUrl : (question.shown.get(key) ?? key);
  const source = question.sources.find((item) => item.url === url);
  const title =
    source === undefined
      ? (auditOf(context, key)?.title ?? steady.longestPage.citationTitle)
      : source.title;
  return {
    surfaceId: steady.surfaceId,
    brand: { entityId: steady.brandId, ...brandRef(context, steady.brandId) },
    weeks: [...steady.weeks],
    citations: steady.citations,
    addresses: steady.addresses,
    inTwoWeeks: steady.inTwoWeeks,
    inFourWeeks: steady.inFourWeeks,
    longestPage: {
      url,
      title,
      domain: domainOf(url),
      weeks: [...steady.longestPage.weeks],
      labelClass: pageClass?.labelClass ?? null,
    },
    notes: notesFor(context, steady.weeks),
    modelChangeWeek: steady.modelChangeWeek,
  };
}

function agreementOf(
  context: EditionContext,
  view: CategoryView,
  answers: readonly CitingAnswer[],
  sources: readonly AuditSource[],
) {
  const ranks = categoryRanks(context, view);
  return questionAgreement({
    answers: answers.map((answer) => ({
      surfaceId: answer.surfaceId,
      entities: answer.response.entities ?? [],
      citedUrls: answer.citedUrls,
      citationTitles: answer.citedUrls.map(
        (url) => answer.response.citations?.find((citation) => citation.url === url)?.title ?? null,
      ),
    })),
    sources,
    keeperOf: context.keeperOf,
    rankOf: (id) => ranks.get(id) ?? null,
    brandRef: (id) => brandRef(context, id),
  });
}

function answersCitingDisclosed(questions: readonly QuestionEdition[]): Count {
  let k = 0;
  let n = 0;
  for (const { answers, classes } of questions) {
    for (const answer of answers) {
      if (answer.pages.length === 0) continue;
      n += 1;
      if (answer.pages.some((page) => classes.get(page)?.labelClass === 'disclosed')) k += 1;
    }
  }
  return { k, n };
}

/**
 * k = answers citing a `disclosed` page whose text uses no listed disclosure word, n = answers
 * citing a `disclosed` page; optionally for one surface.
 */
function answersSilentOnDisclosure(labels: readonly QuestionLabel[], surfaceId?: SurfaceId): Count {
  let k = 0;
  let n = 0;
  for (const label of labels) {
    const sourceOf = sourcesByCitedUrl(label.sources);
    for (const answer of label.answers) {
      if (surfaceId !== undefined && answer.surfaceId !== surfaceId) continue;
      if (!answer.citedUrls.some((url) => sourceOf.get(url)?.labelClass === 'disclosed')) continue;
      n += 1;
      if (answer.disclosureWordMentions?.length === 0) k += 1;
    }
  }
  return { k, n };
}

function blogCommunityDisclosed(
  context: EditionContext,
  classes: ReadonlyMap<string, PageLabel>,
): Count {
  let k = 0;
  let n = 0;
  for (const [page, pageClass] of classes) {
    const audit = auditOf(context, page);
    if (audit === null || !wasRead(audit) || !BLOG_COMMUNITY.includes(audit.pageType)) continue;
    n += 1;
    if (pageClass.labelClass === 'disclosed') k += 1;
  }
  return { k, n };
}

function buildCategory(
  context: EditionContext,
  config: CategoryConfig,
  view: CategoryView,
  claimed: Set<string>,
): CategoryEdition {
  const questions: QuestionEdition[] = [];
  for (const question of view.answers) {
    // A question listed in two curated categories gets one label, under the first.
    if (claimed.has(question.slug)) continue;
    const built = buildQuestion(context, { config, view }, question);
    if (built === null) continue;
    claimed.add(question.slug);
    questions.push(built);
  }
  // Pooled over the category, a page is brand_side when any citing answer names the brand.
  const classes = classify(
    context,
    questions.flatMap((question) => question.answers),
  );
  return {
    audit: {
      categoryKey: config.key,
      nameKo: config.nameKo,
      week: context.week,
      purchase: PURCHASE_CATEGORY_KEYS.has(config.key),
      questions: questions.length,
      pagesCited: classes.size,
      rows: labelRows([...classes.values()].map((pageClass) => pageClass.labelClass)),
      answersCitingDisclosed: answersCitingDisclosed(questions),
      answersSilentOnDisclosure: answersSilentOnDisclosure(
        questions.map((question) => question.label),
      ),
      blogCommunityDisclosed: blogCommunityDisclosed(context, classes),
      copiedPairs: questions.reduce((sum, question) => sum + question.label.copiedPairs, 0),
      brandsAllNamingPagesDisclosed: brandsAllNamingPagesDisclosed(
        questions.map((question) => question.label),
      ),
      longestRunningDisclosed: longestRunningDisclosed(
        context,
        questions.map((question) => question.label),
      ),
      agreementQuestionSlug: agreementQuestionSlug(questions.map((question) => question.label)),
    },
    questions,
  };
}

/**
 * The question listing page `key` as disclosed with the longest record, then most answers, slug,
 * with the URL that question shows for it.
 */
function recordQuestion(
  labels: readonly QuestionLabel[],
  key: string,
  keyOf: PageIdentity['keyOf'],
): { slug: string; url: string } | null {
  const candidates = labels.flatMap((label) => {
    const source = label.sources.find(
      (item) => keyOf(item.url) === key && item.labelClass === 'disclosed',
    );
    const weeks = source?.citedWeeks;
    return source === undefined || weeks === null || weeks === undefined
      ? []
      : [
          {
            slug: label.questionSlug,
            url: source.url,
            weeks: weeks.length,
            answers: answersOver(weeks),
          },
        ];
  });
  candidates.sort(
    (a, b) => b.weeks - a.weeks || b.answers - a.answers || compareText(a.slug, b.slug),
  );
  const best = candidates[0];
  return best === undefined ? null : { slug: best.slug, url: best.url };
}

function longestRunningDisclosed(
  context: EditionContext,
  labels: readonly QuestionLabel[],
): DisclosedPageFootprint | null {
  const { keyOf } = context.identity;
  const pages = new Set(labels.flatMap((label) => [...disclosedSourceUrls(label)].map(keyOf)));
  const surfaceIds = context.surfaces.map((surface) => surface.id);
  const footprints = [...pages]
    .map((page) => pageFootprint(context.citations.values(), page, surfaceIds))
    .sort(compareFootprints);
  const best = footprints[0];
  if (best === undefined) return null;
  const shown = recordQuestion(labels, best.url, keyOf);
  if (shown === null) return null;
  return {
    ...best,
    url: shown.url,
    questionSlug: shown.slug,
    notes: notesFor(context, best.weeks),
  };
}

function brandsAllNamingPagesDisclosed(labels: readonly QuestionLabel[]): Count {
  const entries = labels.flatMap((label) => label.brandSupport);
  return {
    k: entries.filter((brand) => brand.allNamingPagesDisclosedOrOwn).length,
    n: entries.length,
  };
}

function editionLabels(edition: Edition): QuestionLabel[] {
  return edition.categories.flatMap((category) =>
    category.questions.map((question) => question.label),
  );
}

function pairsOnDisclosedPages(edition: Edition): Count {
  const pairs = editionLabels(edition).flatMap((label) => label.pairs);
  return { k: pairs.filter((pair) => pair.pageDisclosed).length, n: pairs.length };
}

/**
 * Whether any audit of the store captured brand mentions; records converted from the first page
 * audit did not.
 */
function hasBrandMentions(store: PageAuditStore): boolean {
  return store.all().some((audit) => audit.brandMentions !== null);
}

function share(count: Count): number {
  return count.n === 0 ? -1 : count.k / count.n;
}

/** Purchase categories first, then by the answer share, highest first. */
function headlineOrder(a: CategoryAudit, b: CategoryAudit): number {
  if (a.purchase !== b.purchase) return a.purchase ? -1 : 1;
  return share(b.answersCitingDisclosed) - share(a.answersCitingDisclosed);
}

/** Each curated question once, indexed over the kept weeks up to `week`, one URL per document. */
function curatedCitations(
  inputs: SiteAuditInputs,
  week: WeekStart,
  identity: PageIdentity,
): Map<string, CitationIndex> {
  const weeks = editionWeeks({ view: inputs.view, week });
  const surfaceIds = inputs.view.surfaces.map((surface) => surface.id);
  const indexes = new Map<string, CitationIndex>();
  for (const config of inputs.categories) {
    for (const question of inputs.view.categories.get(config.key)?.answers ?? []) {
      if (indexes.has(question.slug)) continue;
      indexes.set(question.slug, citationIndex(question, weeks, surfaceIds, identity.keyOf));
    }
  }
  return indexes;
}

/** Every URL the curated questions' answers cite in the edition, by page key, sorted. */
function citedTwinsOf(
  inputs: SiteAuditInputs,
  edition: Pick<EditionContext, 'week' | 'surfaces' | 'identity'>,
): Map<string, string[]> {
  const byPage = new Map<string, Set<string>>();
  for (const config of inputs.categories) {
    for (const question of inputs.view.categories.get(config.key)?.answers ?? []) {
      for (const answer of answersOf(edition, question)) {
        for (const url of citedUrlsOf(answer.response)) {
          const page = edition.identity.keyOf(url);
          byPage.set(page, (byPage.get(page) ?? new Set<string>()).add(url));
        }
      }
    }
  }
  return new Map([...byPage].map(([page, urls]) => [page, [...urls].sort(compareText)]));
}

function buildEdition(
  inputs: SiteAuditInputs,
  week: WeekStart,
  store: PageAuditStore,
  options: SiteAuditOptions,
): Edition {
  if (store.week !== week) throw new Error(`page audits are for ${store.week}, not ${week}`);
  const identity = pageIdentity(store.all());
  const surfaces = inputs.view.surfaces;
  const context: EditionContext = {
    week,
    store,
    view: inputs.view,
    surfaces,
    keeperOf: inputs.keeperOf,
    aliasesOf: inputs.aliasesOf ?? (() => []),
    companyHostOf: companyHostsOf(inputs),
    options,
    identity,
    citedTwins: citedTwinsOf(inputs, { week, surfaces, identity }),
    citations: curatedCitations(inputs, week, identity),
  };
  const claimed = new Set<string>();
  const categories = inputs.categories
    .map((config) => {
      const view = inputs.view.categories.get(config.key);
      if (view === undefined) throw new Error(`category ${config.key} was not read`);
      return buildCategory(context, config, view, claimed);
    })
    .map((category, index) => ({ category, index }))
    .sort((a, b) => headlineOrder(a.category.audit, b.category.audit) || a.index - b.index)
    .map(({ category }) => category);
  const citedUrls = new Set([...context.citedTwins.values()].flat());
  const weeks = editionWeeks(context);
  const keptPrevious = keptPreviousWeek(context);
  return {
    week,
    categories,
    citedUrls,
    hasBrandMentions: hasBrandMentions(store),
    identity,
    // A kept week with no stored edition has no methodology to compare, and no start spans it.
    startWindow: {
      weeks: weeks.length,
      notes: notesFor(
        context,
        weeks.filter((kept) => Object.hasOwn(context.view.methodologyVersions, kept)),
      ),
    },
    keptWindow:
      keptPrevious === null
        ? null
        : { previousWeek: keptPrevious, notes: notesFor(context, [keptPrevious, week]) },
  };
}

function sumCounts(counts: readonly Count[]): Count {
  return counts.reduce((sum, count) => ({ k: sum.k + count.k, n: sum.n + count.n }), {
    k: 0,
    n: 0,
  });
}

function totalPairs(edition: Edition): number {
  return edition.categories.reduce((sum, category) => sum + category.audit.copiedPairs, 0);
}

/** The edition's disclosed pages, by page key. */
function disclosedPages(edition: Edition): Set<string> {
  return new Set(
    edition.categories.flatMap((category) =>
      category.questions.flatMap((question) =>
        [...question.classes]
          .filter(([, pageClass]) => pageClass.labelClass === 'disclosed')
          .map(([page]) => page),
      ),
    ),
  );
}

function buildHeadline(
  current: Edition,
  previous: Edition | null,
  surfaces: readonly Surface[],
): Headline {
  const audits = current.categories.map((category) => category.audit);
  const pairs = current.categories.flatMap((category) =>
    category.questions.flatMap((question) => question.label.pairs),
  );
  const previouslyCited =
    previous === null ? null : new Set([...previous.citedUrls].map(current.identity.keyOf));
  const newDisclosed =
    previouslyCited === null
      ? null
      : [...disclosedPages(current)].filter((page) => !previouslyCited.has(page)).length;
  return {
    week: current.week,
    answersCitingDisclosed: sumCounts(audits.map((audit) => audit.answersCitingDisclosed)),
    answersSilentOnDisclosure: sumCounts(audits.map((audit) => audit.answersSilentOnDisclosure)),
    answersSilentOnDisclosureBySurface: surfaces.map((surface) => ({
      surfaceId: surface.id,
      count: answersSilentOnDisclosure(editionLabels(current), surface.id),
    })),
    byCategory: audits.map((audit) => ({
      categoryKey: audit.categoryKey,
      nameKo: audit.nameKo,
      purchase: audit.purchase,
      count: { ...audit.answersCitingDisclosed },
    })),
    copiedPairs: {
      total: pairs.length,
      bySurface: surfaces.map((surface) => ({
        surfaceId: surface.id,
        pairs: pairs.filter((pair) => pair.surfaceId === surface.id).length,
      })),
    },
    previous:
      previous === null
        ? null
        : {
            week: previous.week,
            answersCitingDisclosed: sumCounts(
              previous.categories.map((category) => category.audit.answersCitingDisclosed),
            ),
            copiedPairs: totalPairs(previous),
            brandsAllNamingPagesDisclosed: previous.hasBrandMentions
              ? brandsAllNamingPagesDisclosed(editionLabels(previous))
              : null,
            pairsOnDisclosedPages: pairsOnDisclosedPages(previous),
          },
    newDisclosedPages: newDisclosed,
    brandsAllNamingPagesDisclosed: brandsAllNamingPagesDisclosed(editionLabels(current)),
    pairsOnDisclosedPages: pairsOnDisclosedPages(current),
    nextEditionDate: weekAfter(current.week),
    leadPair: leadPair(current),
    agreement: agreementTotals(editionLabels(current)),
    steady: steadyTotals(
      current.categories.flatMap((category) => category.questions.map(({ steady }) => steady)),
    ),
    starts: startTotals(current),
    keptNames: keptTotals(current),
    ...ownCitedTotalsOf(current),
  };
}

function ownCitedTotalsOf(edition: Edition): { ownCited?: OwnCitedTotals } {
  const owned = editionLabels(edition).flatMap((label) =>
    label.ownCited === undefined ? [] : [label.ownCited],
  );
  const weeks = Math.max(0, ...owned.map((own) => own.weeks));
  if (weeks === 0) return {};
  return {
    ownCited: {
      weeks,
      ...ownCitedCells(owned.flatMap((own) => own.rows)),
    },
  };
}

function keptTotals(edition: Edition): KeptNamesTotals | null {
  if (edition.keptWindow === null) return null;
  const counts = editionLabels(edition).flatMap((label) =>
    label.keptNames === undefined || label.keptNames === null ? [] : [label.keptNames.count],
  );
  return {
    previousWeek: edition.keptWindow.previousWeek,
    count: sumCounts(counts),
    notes: [...edition.keptWindow.notes],
  };
}

function startTotals(edition: Edition): StartTotals {
  const starts = editionLabels(edition).flatMap((label) =>
    label.brandSupport.flatMap((brand) => brand.starts ?? []),
  );
  const started = starts.filter((start) => start.startWeek !== null);
  return {
    slots: starts.length,
    whole: starts.filter((start) => start.weeksNamed === start.weeksAnswered).length,
    started: started.length,
    arrived: started.filter((start) => start.arrivalUrls.length > 0).length,
    weeks: edition.startWindow.weeks,
    notes: [...edition.startWindow.notes],
  };
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** Visible disclosure lines, each quote once: two rules often match the same sentence. */
function visibleLines(items: readonly DisclosureItem[]): DisclosureItem[] {
  const seen = new Set<string>();
  return items.flatMap((item) => {
    if (item.class === 'affiliate_link_only' || seen.has(item.quote)) return [];
    seen.add(item.quote);
    return [{ ...item }];
  });
}

/**
 * The landing's lead pair: candidates have an answer sentence of at least
 * `LEAD_PAIR_MIN_ANSWER_CHARS`; pairs on disclosed pages first, then purchase categories, highest
 * similarity, question slug, pair order.
 */
function leadPair(edition: Edition): LeadPair | null {
  const candidates = edition.categories.flatMap(({ audit, questions }) =>
    questions.flatMap(({ label }) =>
      label.pairs
        .map((pair, index) => ({ pair, index, label, purchase: audit.purchase }))
        .filter(({ pair }) => isLeadCandidate(pair)),
    ),
  );
  const rank = (flag: boolean) => (flag ? 0 : 1);
  candidates.sort(
    (a, b) =>
      rank(a.pair.pageDisclosed) - rank(b.pair.pageDisclosed) ||
      rank(a.purchase) - rank(b.purchase) ||
      b.pair.jaccard - a.pair.jaccard ||
      compareText(a.label.questionSlug, b.label.questionSlug) ||
      a.index - b.index,
  );
  const best = candidates[0];
  if (best === undefined) return null;
  const page = best.label.sources.find((source) => source.url === best.pair.url);
  return {
    questionSlug: best.label.questionSlug,
    questionText: best.label.questionText,
    categoryKey: best.label.categoryKey,
    purchase: best.purchase,
    onDisclosedPage: best.pair.pageDisclosed,
    pair: { ...best.pair },
    disclosures: best.pair.pageDisclosed ? visibleLines(page?.disclosures ?? []) : [],
  };
}

function previousCounts(edition: Edition | null): Map<string, QuestionPrevious> {
  const counts = new Map<string, QuestionPrevious>();
  for (const category of edition?.categories ?? []) {
    for (const { label, audited } of category.questions) {
      if (!audited) continue;
      counts.set(label.questionSlug, {
        week: label.week,
        pagesCited: label.pagesCited,
        rows: label.rows.map((row) => ({ ...row })),
        answersCitingDisclosed: { ...label.counts.answersCitingDisclosed },
        pairs: { ...label.counts.pairs },
        disclosedPages: { ...label.counts.disclosedPages },
      });
    }
  }
  return counts;
}

function disclosedSourceUrls(label: QuestionLabel): Set<string> {
  return new Set(
    label.sources.filter((source) => source.labelClass === 'disclosed').map((source) => source.url),
  );
}

/**
 * Each question's disclosed pages in an edition, by slug, as `keyOf` keys them, so a page whose
 * twin was cited for it last week is not counted as new.
 */
function disclosedPagesBySlug(
  edition: Edition | null,
  keyOf: PageIdentity['keyOf'],
): Map<string, Set<string>> {
  return new Map(
    (edition?.categories ?? []).flatMap((category) =>
      category.questions.map(({ label }) => [
        label.questionSlug,
        new Set([...disclosedSourceUrls(label)].map(keyOf)),
      ]),
    ),
  );
}

/**
 * Questions whose net counts changed or that gained a disclosed page, largest summed absolute net
 * change first, ties by slug.
 */
function changedQuestions(
  labels: readonly QuestionLabel[],
  previousDisclosed: ReadonlyMap<string, ReadonlySet<string>>,
  keyOf: PageIdentity['keyOf'],
): ChangedQuestion[] {
  return labels
    .flatMap((label): ChangedQuestion[] => {
      const before = previousDisclosed.get(label.questionSlug) ?? new Set<string>();
      const added = [...disclosedSourceUrls(label)]
        .map(keyOf)
        .filter((page) => !before.has(page)).length;
      const deltas = questionDeltas(label, added);
      if (deltas === null || !questionChanged(deltas)) return [];
      return [{ questionSlug: label.questionSlug, categoryKey: label.categoryKey, deltas }];
    })
    .sort(
      (a, b) =>
        deltaSize(b.deltas) - deltaSize(a.deltas) || compareText(a.questionSlug, b.questionSlug),
    );
}

/**
 * Builds the source audit of `view.latestWeek`.
 *
 * The previous edition is the week before the latest; its headline numbers and each question's
 * previous label counts come from `previous` and the stored answers of that week. A question's
 * `previous` is null when none of the pages its answers cited that week has an audit.
 *
 * @throws Error when a store's week does not match the edition it is used for.
 */
export function buildSiteAudit(inputs: SiteAuditInputs, options: SiteAuditOptions = {}): SiteAudit {
  const latest = inputs.view.latestWeek;
  const current = buildEdition(inputs, latest, inputs.current, options);
  const previousWeek = inputs.view.keptWeeks.at(-2);
  const previousStore = inputs.previous;
  const previous =
    previousWeek === undefined || previousStore === null || previousStore.all().length === 0
      ? null
      : buildEdition(inputs, previousWeek, previousStore, {});
  const before = previousCounts(previous);
  const questions = current.categories.flatMap((category) =>
    category.questions.map(({ label }) => ({
      ...label,
      previous: before.get(label.questionSlug) ?? null,
    })),
  );
  return {
    week: latest,
    headline: buildHeadline(current, previous, inputs.view.surfaces),
    categories: current.categories.map((category) => category.audit),
    questions,
    changedQuestions:
      previous === null
        ? []
        : changedQuestions(
            questions,
            disclosedPagesBySlug(previous, current.identity.keyOf),
            current.identity.keyOf,
          ),
  };
}
