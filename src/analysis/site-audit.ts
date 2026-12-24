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
  weekAfter,
} from '@contracts/audit-schemas.ts';
import type {
  AnswerView,
  AuditSource,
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
  PageAudit,
  PageAuditStore,
  QuestionLabel,
  QuestionPrevious,
  SiteAudit,
  Surface,
  SurfaceId,
  WeekStart,
} from '@contracts/types.ts';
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
import { PURCHASE_CATEGORY_KEYS } from './data/purchase-categories.ts';
import { genrankUrl } from './genrank-url.ts';
import { brandTerms, matchBrands, prepareText } from './mention.ts';
import { scopedAudit } from './audit/disclosure-scope.ts';
import { pageLabel, type PageLabel } from './audit/label-class.ts';
import { pageIdentity, type PageIdentity } from './audit/page-identity.ts';
import { normalizeCitedUrl } from './cited-url.ts';
import { labelRows, wasRead } from './label-class.ts';
import type { QuestionWeeks, SurfaceAnswer } from './missing.ts';
import type { CategoryView, RawView } from './raw-view.ts';
import { reAskUrl } from './re-ask.ts';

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
  /** One URL per cited document (`identityOf`). */
  citedUrls: string[];
}

interface EditionContext {
  week: WeekStart;
  store: PageAuditStore;
  view: RawView;
  surfaces: readonly Surface[];
  keeperOf: (id: EntityId) => EntityId;
  aliasesOf: (id: EntityId) => readonly string[];
  options: SiteAuditOptions;
  /** One URL per document, so twin URLs of one page are one cited page. */
  identityOf: PageIdentity;
  /** Citations of every curated question over the kept weeks up to `week`, by slug. */
  citations: ReadonlyMap<string, CitationIndex>;
}

interface QuestionEdition {
  label: QuestionLabel;
  answers: CitingAnswer[];
  /** Whether any page cited in the question has an audit in this edition. */
  audited: boolean;
}

interface CategoryEdition {
  audit: CategoryAudit;
  questions: QuestionEdition[];
}

interface Edition {
  week: WeekStart;
  categories: CategoryEdition[];
  citedUrls: ReadonlySet<string>;
  hasBrandMentions: boolean;
  identityOf: PageIdentity;
}

function citedUrlsOf(response: AnsweredResponse): string[] {
  const urls = (response.citations ?? []).flatMap((citation) =>
    citation.url === null || citation.url === undefined ? [] : [citation.url],
  );
  return [...new Set(urls)];
}

function answersOf(context: EditionContext, question: QuestionWeeks): CitingAnswer[] {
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
        citedUrls: [...new Set(citedUrlsOf(answer.response).map(context.identityOf))],
      },
    ];
  });
}

/** Cited URLs in first-cited order, each with the brands every answer citing it names. */
function namedBrandsByUrl(answers: readonly CitingAnswer[]): Map<string, Set<EntityId>> {
  const byUrl = new Map<string, Set<EntityId>>();
  for (const answer of answers) {
    for (const url of answer.citedUrls) {
      const named = byUrl.get(url) ?? new Set<EntityId>();
      for (const id of answer.entityIds) named.add(id);
      byUrl.set(url, named);
    }
  }
  return byUrl;
}

/**
 * The audit of a cited URL, with only the disclosures about the page itself (`scopedAudit`).
 * Records are stored at `pageAuditPath(week, normalizeCitedUrl(url).url)` and
 * `PageAuditStore.get` hashes the same normalized form.
 */
function auditOf(context: EditionContext, url: string): PageAudit | null {
  const audit = context.store.get(normalizeCitedUrl(url).url);
  return audit === null ? null : scopedAudit(audit);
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
    [...namedBrandsByUrl(answers)].map(([url, named]) => [url, labelOf(context, url, named)]),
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
  slug: string,
  answers: readonly CitingAnswer[],
  url: string,
  pageClass: PageLabel,
): AuditSource {
  const audit = auditOf(context, url);
  const record =
    pageClass.labelClass === 'disclosed'
      ? citedWeeksFor(context, slug, url)
      : { citedWeeks: null, citedWeeksNotes: null };
  return {
    url,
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
      .filter((answer) => answer.citedUrls.includes(url))
      .map((answer) => answer.surfaceId),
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
 * two twins of one document is kept once.
 */
function storedPairsOf(context: EditionContext, slug: string, answer: CitingAnswer) {
  const surfaces = new Set([answer.surfaceId, answer.response.model_id]);
  const seen = new Set<string>();
  return citedUrlsOf(answer.response).flatMap((cited) => {
    const url = context.identityOf(cited);
    return (auditOf(context, cited)?.pairs ?? [])
      .filter((pair) => pair.questionSlug === slug && surfaces.has(pair.surfaceId))
      .filter((pair) => {
        const key = JSON.stringify([url, pair.answerSentenceIndex, pair.pageSentence]);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((pair) => ({ url, pair }));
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
  const pairs = stored.map(({ url, pair }): CopiedPair => {
    const copied: CopiedPair = {
      id: nextPairId(),
      surfaceId: answer.surfaceId,
      url,
      answerSentence: pair.answerSentence,
      pageSentence: pair.pageSentence,
      jaccard: pair.jaccard,
      pageDisclosed: classes.get(url)?.labelClass === 'disclosed',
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
    answer.citedUrls.length > 0 &&
    answer.citedUrls.every((url) => classes.get(url)?.labelClass === 'disclosed');
  const citesDisclosed = answer.citedUrls.some(
    (url) => classes.get(url)?.labelClass === 'disclosed',
  );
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
      strike: allDisclosed ? { kind: 'all_cited_disclosed', pages: answer.citedUrls.length } : null,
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
  let pairCount = 0;
  const nextPairId = () => `${PAIR_ID_PREFIX}${String((pairCount += 1))}`;
  const marked = answers.map((answer) =>
    markAnswer(context, { slug: question.slug, text }, answer, classes, nextPairId),
  );
  const sources = [...classes]
    .map(([url, pageClass]) => auditSource(context, question.slug, answers, url, pageClass))
    .map((source, index) => ({ source, index }))
    .sort((a, b) => sourceRank(a.source) - sourceRank(b.source) || a.index - b.index)
    .map(({ source }) => source);
  const views = marked.map((answer) => answer.view);
  const pairs = marked.flatMap((answer) => answer.pairs);
  const rows = labelRows([...classes.values()].map((pageClass) => pageClass.labelClass));
  const brandInputs = {
    answers,
    sources,
    auditOf: (url: string) => keeperAuditOf(context, url),
    brandRef: (id: EntityId) => brandRef(context, id),
    quoteNames: quoteNamesFor(context, answers),
  };
  const brandSupport = buildBrandSupport(brandInputs);
  const toggleEffect = {
    sentences: views
      .filter((view) => view.strike === null)
      .reduce((sum, view) => sum + struckSentences(view), 0),
    answers: views.filter((view) => view.strike !== null).length,
    pages: rows.find((row) => row.labelClass === 'disclosed')?.pages ?? 0,
  };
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
  };
  const audited = [...classes.keys()].some((url) => auditOf(context, url) !== null);
  return { label, answers, audited };
}

function answersCitingDisclosed(questions: readonly QuestionEdition[]): Count {
  let k = 0;
  let n = 0;
  for (const { label, answers } of questions) {
    const classOf = new Map(label.sources.map((source) => [source.url, source.labelClass]));
    for (const answer of answers) {
      if (answer.citedUrls.length === 0) continue;
      n += 1;
      if (answer.citedUrls.some((url) => classOf.get(url) === 'disclosed')) k += 1;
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
    const classOf = new Map(label.sources.map((source) => [source.url, source.labelClass]));
    for (const answer of label.answers) {
      if (surfaceId !== undefined && answer.surfaceId !== surfaceId) continue;
      if (!answer.citedUrls.some((url) => classOf.get(url) === 'disclosed')) continue;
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
  for (const [url, pageClass] of classes) {
    const audit = auditOf(context, url);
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
    },
    questions,
  };
}

/** The question listing `url` as disclosed with the longest record, then most answers, slug. */
function recordQuestion(labels: readonly QuestionLabel[], url: string): string | null {
  const candidates = labels.flatMap((label) => {
    const weeks = label.sources.find(
      (source) => source.url === url && source.labelClass === 'disclosed',
    )?.citedWeeks;
    return weeks === null || weeks === undefined
      ? []
      : [{ slug: label.questionSlug, weeks: weeks.length, answers: answersOver(weeks) }];
  });
  candidates.sort(
    (a, b) => b.weeks - a.weeks || b.answers - a.answers || compareText(a.slug, b.slug),
  );
  return candidates[0]?.slug ?? null;
}

function longestRunningDisclosed(
  context: EditionContext,
  labels: readonly QuestionLabel[],
): DisclosedPageFootprint | null {
  const urls = new Set(labels.flatMap((label) => [...disclosedSourceUrls(label)]));
  const surfaceIds = context.surfaces.map((surface) => surface.id);
  const footprints = [...urls]
    .map((url) => pageFootprint(context.citations.values(), url, surfaceIds))
    .sort(compareFootprints);
  const best = footprints[0];
  if (best === undefined) return null;
  const questionSlug = recordQuestion(labels, best.url);
  if (questionSlug === null) return null;
  return { ...best, questionSlug, notes: notesFor(context, best.weeks) };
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
  identityOf: PageIdentity,
): Map<string, CitationIndex> {
  const weeks = inputs.view.keptWeeks.filter((kept) => kept <= week);
  const surfaceIds = inputs.view.surfaces.map((surface) => surface.id);
  const indexes = new Map<string, CitationIndex>();
  for (const config of inputs.categories) {
    for (const question of inputs.view.categories.get(config.key)?.answers ?? []) {
      if (indexes.has(question.slug)) continue;
      indexes.set(question.slug, citationIndex(question, weeks, surfaceIds, identityOf));
    }
  }
  return indexes;
}

function buildEdition(
  inputs: SiteAuditInputs,
  week: WeekStart,
  store: PageAuditStore,
  options: SiteAuditOptions,
): Edition {
  if (store.week !== week) throw new Error(`page audits are for ${store.week}, not ${week}`);
  const identityOf = pageIdentity(store.all());
  const context: EditionContext = {
    week,
    store,
    view: inputs.view,
    surfaces: inputs.view.surfaces,
    keeperOf: inputs.keeperOf,
    aliasesOf: inputs.aliasesOf ?? (() => []),
    options,
    identityOf,
    citations: curatedCitations(inputs, week, identityOf),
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
  const citedUrls = new Set(
    categories.flatMap((category) =>
      category.questions.flatMap((question) => question.answers.flatMap((a) => a.citedUrls)),
    ),
  );
  return { week, categories, citedUrls, hasBrandMentions: hasBrandMentions(store), identityOf };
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

function disclosedUrls(edition: Edition): Set<string> {
  return new Set(
    edition.categories.flatMap((category) =>
      category.questions.flatMap((question) =>
        question.label.sources
          .filter((source) => source.labelClass === 'disclosed')
          .map((source) => source.url),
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
    previous === null ? null : new Set([...previous.citedUrls].map(current.identityOf));
  const newDisclosed =
    previouslyCited === null
      ? null
      : [...disclosedUrls(current)].filter((url) => !previouslyCited.has(url)).length;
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
 * Each question's disclosed pages in an edition, by slug, as `identityOf` names them, so a page
 * whose twin stood for it last week is not counted as new.
 */
function disclosedPagesBySlug(
  edition: Edition | null,
  identityOf: PageIdentity,
): Map<string, Set<string>> {
  return new Map(
    (edition?.categories ?? []).flatMap((category) =>
      category.questions.map(({ label }) => [
        label.questionSlug,
        new Set([...disclosedSourceUrls(label)].map(identityOf)),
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
): ChangedQuestion[] {
  return labels
    .flatMap((label): ChangedQuestion[] => {
      const before = previousDisclosed.get(label.questionSlug) ?? new Set<string>();
      const added = [...disclosedSourceUrls(label)].filter((url) => !before.has(url)).length;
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
        : changedQuestions(questions, disclosedPagesBySlug(previous, current.identityOf)),
  };
}
