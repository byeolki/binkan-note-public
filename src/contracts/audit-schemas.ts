/**
 * Zod schemas for the source audit: the stored page audits (`pageaudit/`) and the audit block of
 * the derived site. Strict like the other store schemas, so a stray field (page text above all)
 * fails the read.
 */
import { z } from 'zod';
import {
  COPIED_PAIR_MIN_JACCARD,
  DISCLOSURE_QUOTE_MAX_CHARS,
  MAX_PAIRS_PER_PAGE_ANSWER,
  PAIR_SENTENCE_MAX_CHARS,
  SCHEMA_VERSION,
  type AuditLabelClass,
  type AuditPageType,
  type BeforePayingKind,
  type DisclosureClass,
  type LabelCounts,
  type LabelRow,
  type NotCheckedReason,
  type PageAudit,
  type PageAuditOutcome,
  type PageAuditReason,
  type PageLanguage,
  type QuestionLabel,
  type SellerSignal,
  type SiteAudit,
  type WeekStart,
} from './types.ts';
import { WeekStartSchema } from './schema-primitives.ts';

export const AUDIT_PAGE_TYPES = [
  'blog',
  'community',
  'video',
  'media',
  'shopping',
  'directory',
  'official',
  'other',
] as const satisfies readonly AuditPageType[];
export const DISCLOSURE_CLASSES = [
  'label_text',
  'banner',
  'affiliate_link_only',
] as const satisfies readonly DisclosureClass[];
export const PAGE_AUDIT_OUTCOMES = [
  'fetched',
  'unreachable',
  'not_checked',
] as const satisfies readonly PageAuditOutcome[];
export const PAGE_AUDIT_REASONS = [
  'http_error',
  'timeout',
  'network_error',
  'robots',
  'policy',
  'not_html',
  'too_large',
] as const satisfies readonly PageAuditReason[];
export const PAGE_LANGUAGES = ['ko', 'other'] as const satisfies readonly PageLanguage[];
export const SELLER_SIGNALS = [
  'website',
  'host_token',
  'blog_name',
  'branch_title',
] as const satisfies readonly SellerSignal[];
/** Display order of the label rows, which is also the first-match-wins order of the classes. */
export const AUDIT_LABEL_CLASSES = [
  'disclosed',
  'brand_side',
  'affiliate_link_only',
  'no_text_label',
  'unreachable',
  'not_checked',
] as const satisfies readonly AuditLabelClass[];
export const BEFORE_PAYING_KINDS = [
  'rival_page',
  'genrank_brand_page',
  're_ask',
] as const satisfies readonly BeforePayingKind[];
/** The brand page form GenRank.com uses; `genrankUrl` and the brand items link only this form. */
export const GENRANK_BRAND_URL_PATTERN = /^https:\/\/www\.genrank\.com\/ko-kr\/e\/[^/?#]+$/;
export const NOT_CHECKED_REASONS = [
  'robots',
  'policy',
  'not_html',
  'too_large',
  'script_rendered',
  'not_korean',
  'no_audit',
] as const satisfies readonly NotCheckedReason[];

/** The disclosure class a detector rule name implies; the stored class must agree with it. */
export function disclosureClassOfRule(rule: string): DisclosureClass {
  if (rule === 'affiliate_link') return 'affiliate_link_only';
  if (rule.startsWith('platform_')) return 'banner';
  return 'label_text';
}

const EMAIL_SOURCE = String.raw`[\w.+-]+@[\w-]+(?:\.[\w-]+)+`;
/** Korean phone numbers: mobile and area codes with or without +82, and 15xx-style numbers. */
const PHONE_SOURCE = String.raw`(?:\+82[\s.-]?|\b)0\d{1,2}[\s.)-]?\d{3,4}[\s.-]?\d{4}\b|\b1[5-9]\d{2}-\d{4}\b`;
const CONTACT_MASK = '***';

/** Replaces e-mail addresses and phone numbers, which a quoted footer line often carries. */
export function maskContactDetails(text: string): string {
  return text
    .replace(new RegExp(EMAIL_SOURCE, 'g'), CONTACT_MASK)
    .replace(new RegExp(PHONE_SOURCE, 'g'), CONTACT_MASK);
}

function hasContactDetails(text: string): boolean {
  return new RegExp(EMAIL_SOURCE).test(text) || new RegExp(PHONE_SOURCE).test(text);
}

const UNREACHABLE_AUDIT_REASONS: readonly PageAuditReason[] = [
  'http_error',
  'timeout',
  'network_error',
];
const NOT_CHECKED_AUDIT_REASONS: readonly PageAuditReason[] = [
  'robots',
  'policy',
  'not_html',
  'too_large',
];

function auditReasonPairs(audit: { outcome: PageAuditOutcome; reason?: PageAuditReason }) {
  if (audit.outcome === 'fetched') return audit.reason === undefined;
  const allowed =
    audit.outcome === 'unreachable' ? UNREACHABLE_AUDIT_REASONS : NOT_CHECKED_AUDIT_REASONS;
  return audit.reason !== undefined && allowed.includes(audit.reason);
}

/** Text-derived evidence needs page text, which only a fetched page has. */
function evidenceNeedsFetch(audit: PageAudit) {
  if (audit.outcome === 'fetched') return true;
  return (
    audit.disclosures.length === 0 &&
    audit.pairs.length === 0 &&
    (audit.brandMentions === null || audit.brandMentions.length === 0) &&
    audit.businessBlog === null &&
    !audit.bannerImageCandidate &&
    !audit.scriptRendered &&
    audit.textChars === null &&
    audit.contentHash === null &&
    audit.language === null &&
    audit.sellerOwned.every((match) => match.signal === 'website' || match.signal === 'host_token')
  );
}

function pairsPerAnswerCapped(audit: PageAudit) {
  const perAnswer = new Map<string, number>();
  for (const pair of audit.pairs) {
    const key = JSON.stringify([pair.questionSlug, pair.surfaceId]);
    perAnswer.set(key, (perAnswer.get(key) ?? 0) + 1);
  }
  return [...perAnswer.values()].every((count) => count <= MAX_PAIRS_PER_PAGE_ANSWER);
}

const STALE_YEARS = 2;

/** The day `STALE_YEARS` years before `week`; a page published before it is stale. */
export function staleBefore(week: WeekStart): string {
  const year = Number(week.slice(0, 4)) - STALE_YEARS;
  return `${String(year).padStart(4, '0')}${week.slice(4)}`;
}

const DAYS_PER_WEEK = 7;

/** The Sunday after the week that starts on `week`: when the next edition's week starts. */
export function weekAfter(week: WeekStart): string {
  const next = new Date(`${week}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + DAYS_PER_WEEK);
  return next.toISOString().slice(0, 10);
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SHA1_PATTERN = /^[0-9a-f]{40}$/;
const SchemaVersionSchema = z.literal(SCHEMA_VERSION);
const IsoTimeSchema = z.iso.datetime({ offset: true });
const NonNegativeInt = z.number().int().nonnegative();
const DateSchema = z.string().regex(DATE_PATTERN, 'date must be YYYY-MM-DD');
const PairSentenceSchema = z.string().min(1).max(PAIR_SENTENCE_MAX_CHARS);
const PairJaccardSchema = z.number().min(COPIED_PAIR_MIN_JACCARD).max(1);

const DisclosureItemSchema = z
  .strictObject({
    rule: z.string().min(1),
    class: z.enum(DISCLOSURE_CLASSES),
    quote: z
      .string()
      .min(1)
      .max(DISCLOSURE_QUOTE_MAX_CHARS)
      .refine((quote) => !hasContactDetails(quote), {
        error: 'quote must have phone numbers and e-mail addresses masked',
      }),
  })
  .refine((item) => item.class === disclosureClassOfRule(item.rule), {
    error: 'class must match the rule: affiliate_link -> affiliate_link_only, platform_* -> banner',
  });

const StoredCopiedPairSchema = z.strictObject({
  questionSlug: z.string().min(1),
  surfaceId: z.string().min(1),
  answerSentenceIndex: NonNegativeInt,
  answerSentence: PairSentenceSchema,
  pageSentence: PairSentenceSchema,
  jaccard: PairJaccardSchema,
});

export const PageAuditSchema = z
  .strictObject({
    schemaVersion: SchemaVersionSchema,
    url: z.string().min(1),
    week: WeekStartSchema,
    fetchedAt: IsoTimeSchema.nullable(),
    outcome: z.enum(PAGE_AUDIT_OUTCOMES),
    reason: z.enum(PAGE_AUDIT_REASONS).exactOptional(),
    httpStatus: z.number().int().min(100).max(599).nullable(),
    pageType: z.enum(AUDIT_PAGE_TYPES),
    textChars: NonNegativeInt.nullable(),
    scriptRendered: z.boolean(),
    title: z.string().nullable(),
    contentHash: z.string().regex(SHA1_PATTERN, 'contentHash must be a sha1 hex').nullable(),
    language: z.enum(PAGE_LANGUAGES).nullable(),
    publishDate: DateSchema.nullable(),
    stale: z.boolean(),
    disclosures: z.array(DisclosureItemSchema),
    sellerOwned: z.array(
      z.strictObject({
        entityId: z.string().min(1),
        name: z.string().min(1),
        signal: z.enum(SELLER_SIGNALS),
      }),
    ),
    businessBlog: z.strictObject({ name: z.string().min(1), inCategory: z.boolean() }).nullable(),
    brandMentions: z.array(z.string().min(1)).nullable(),
    bannerImageCandidate: z.boolean(),
    pairs: z.array(StoredCopiedPairSchema),
  })
  .refine(auditReasonPairs, {
    error:
      'reason pairs: unreachable + http_error/timeout/network_error; not_checked + robots/policy/not_html/too_large; fetched has none',
  })
  .refine(evidenceNeedsFetch, {
    error: 'only a fetched page carries text evidence and text measurements',
  })
  .refine(pairsPerAnswerCapped, {
    error: `at most ${String(MAX_PAIRS_PER_PAGE_ANSWER)} pairs per page per answer`,
  })
  .refine(
    (audit) =>
      audit.stale === (audit.publishDate !== null && audit.publishDate < staleBefore(audit.week)),
    { error: 'stale must be true exactly when publishDate is more than two years before week' },
  );

const CountSchema = z
  .strictObject({ k: NonNegativeInt, n: NonNegativeInt })
  .refine((count) => count.k <= count.n, { error: 'k must not exceed n' });

const LabelRowSchema = z.strictObject({
  labelClass: z.enum(AUDIT_LABEL_CLASSES),
  pages: NonNegativeInt,
});

/** All six classes, once each, in display order, summing to `total`. */
function rowsAreComplete(rows: readonly LabelRow[], total: number) {
  return (
    rows.length === AUDIT_LABEL_CLASSES.length &&
    rows.every((row, i) => row.labelClass === AUDIT_LABEL_CLASSES[i]) &&
    rows.reduce((sum, row) => sum + row.pages, 0) === total
  );
}
const ROWS_MESSAGE = 'rows must list all six classes in display order and sum to pagesCited';

function rowPages(rows: readonly LabelRow[], labelClass: AuditLabelClass): number {
  return rows.find((row) => row.labelClass === labelClass)?.pages ?? 0;
}

const LabelCountsSchema = z
  .strictObject({
    week: WeekStartSchema,
    pagesCited: NonNegativeInt,
    rows: z.array(LabelRowSchema),
  })
  .refine((counts: LabelCounts) => rowsAreComplete(counts.rows, counts.pagesCited), {
    error: ROWS_MESSAGE,
  });

const AuditSourceSchema = z
  .strictObject({
    url: z.string().min(1),
    domain: z.string(),
    title: z.string().nullable(),
    labelClass: z.enum(AUDIT_LABEL_CLASSES),
    notCheckedReason: z.enum(NOT_CHECKED_REASONS).nullable(),
    pageType: z.enum(AUDIT_PAGE_TYPES),
    publishDate: DateSchema.nullable(),
    stale: z.boolean(),
    disclosures: z.array(DisclosureItemSchema),
    brandNames: z.array(z.string().min(1)),
    bannerImageCandidate: z.boolean(),
    citedBy: z.array(z.string().min(1)),
  })
  .refine(
    (source) => (source.notCheckedReason !== null) === (source.labelClass === 'not_checked'),
    {
      error: 'notCheckedReason is set exactly when labelClass is not_checked',
    },
  )
  .refine((source) => source.labelClass !== 'brand_side' || source.brandNames.length > 0, {
    error: 'a brand_side page shows the matched brand name',
  });

const CopiedPairSchema = z.strictObject({
  id: z.string().min(1),
  surfaceId: z.string().min(1),
  url: z.string().min(1),
  answerSentence: z.string().min(1),
  pageSentence: PairSentenceSchema,
  jaccard: PairJaccardSchema,
  pageDisclosed: z.boolean(),
});

const AnswerViewSchema = z.strictObject({
  surfaceId: z.string().min(1),
  genrankUrl: z.url(),
  reAskUrl: z.url().nullable(),
  sentences: z.array(
    z.strictObject({
      text: z.string().min(1),
      pairIds: z.array(z.string().min(1)),
      strike: z.literal('paired_with_disclosed_page').nullable(),
    }),
  ),
  citedUrls: z.array(z.string().min(1)),
  strike: z
    .strictObject({ kind: z.literal('all_cited_disclosed'), pages: z.number().int().positive() })
    .nullable(),
});

/** Every pair id a sentence marks exists, and a struck sentence marks a pair on a disclosed page. */
function sentenceMarksResolve(label: QuestionLabel) {
  const pairs = new Map(label.pairs.map((pair) => [pair.id, pair]));
  if (pairs.size !== label.pairs.length) return false;
  return label.answers.every((answer) =>
    answer.sentences.every(
      (sentence) =>
        sentence.pairIds.every((id) => pairs.get(id)?.surfaceId === answer.surfaceId) &&
        (sentence.strike === null ||
          sentence.pairIds.some((id) => pairs.get(id)?.pageDisclosed === true)),
    ),
  );
}

/** An answer strike means every page that answer cited is a `disclosed` source. */
function answerStrikesHold(label: QuestionLabel) {
  const classOf = new Map(label.sources.map((source) => [source.url, source.labelClass]));
  return label.answers.every((answer) => {
    const allDisclosed =
      answer.citedUrls.length > 0 &&
      answer.citedUrls.every((url) => classOf.get(url) === 'disclosed');
    if (answer.strike === null) return !allDisclosed;
    return allDisclosed && answer.strike.pages === answer.citedUrls.length;
  });
}

/** The toggle effect counts what the marks and the label rows already say. */
function toggleEffectMatches(label: QuestionLabel) {
  const struckAnswers = label.answers.filter((answer) => answer.strike !== null);
  const struckSentences = label.answers
    .filter((answer) => answer.strike === null)
    .flatMap((answer) => answer.sentences)
    .filter((sentence) => sentence.strike !== null);
  const effect = label.toggleEffect;
  return (
    effect.answers === struckAnswers.length &&
    effect.sentences === struckSentences.length &&
    effect.pages === rowPages(label.rows, 'disclosed')
  );
}

function sourcesMatchRows(label: QuestionLabel) {
  if (new Set(label.sources.map((source) => source.url)).size !== label.sources.length) {
    return false;
  }
  return AUDIT_LABEL_CLASSES.every(
    (labelClass) =>
      label.sources.filter((source) => source.labelClass === labelClass).length ===
      rowPages(label.rows, labelClass),
  );
}

const BrandSupportSchema = z
  .strictObject({
    entityId: z.string().min(1),
    nameKo: z.string().min(1),
    genrankUrl: z.string().regex(GENRANK_BRAND_URL_PATTERN, 'genrankUrl must be /ko-kr/e/{slug}'),
    recommendedBy: z.array(z.string().min(1)).min(1),
    pages: z.strictObject({
      disclosed: NonNegativeInt,
      brandSide: NonNegativeInt,
      noTextLabel: NonNegativeInt,
      notRead: NonNegativeInt,
    }),
    restsOnlyOnDisclosedOrBrandSide: z.boolean(),
  })
  .refine(
    ({ pages, restsOnlyOnDisclosedOrBrandSide }) =>
      restsOnlyOnDisclosedOrBrandSide ===
      (pages.disclosed + pages.brandSide > 0 && pages.noTextLabel === 0 && pages.notRead === 0),
    {
      error:
        'restsOnlyOnDisclosedOrBrandSide is true exactly when only disclosed or brand-side pages support the brand',
    },
  );

const BeforePayingItemSchema = z
  .strictObject({
    kind: z.enum(BEFORE_PAYING_KINDS),
    label: z.string().min(1),
    url: z.url({ protocol: /^https?$/ }),
    entityIds: z.array(z.string().min(1)),
    surfaceId: z.string().min(1).nullable(),
  })
  .refine((item) => (item.surfaceId !== null) === (item.kind === 're_ask'), {
    error: 'surfaceId is set exactly for re_ask items',
  })
  .refine((item) => (item.kind === 're_ask') === (item.entityIds.length === 0), {
    error: 'brand and rival items name their brands; re_ask items name none',
  })
  .refine(
    (item) => item.kind !== 'genrank_brand_page' || GENRANK_BRAND_URL_PATTERN.test(item.url),
    {
      error: 'a GenRank brand item links /ko-kr/e/{slug}',
    },
  );

/**
 * The before-paying list exists exactly when a brand rests only on disclosed or brand-side pages;
 * its rival pages are `no_text_label` sources and its brand pages belong to such brands.
 */
function beforePayingHolds(label: QuestionLabel) {
  const resting = new Set(
    label.brandSupport
      .filter((brand) => brand.restsOnlyOnDisclosedOrBrandSide)
      .map((brand) => brand.entityId),
  );
  if ((resting.size === 0) !== (label.beforePaying.length === 0)) return false;
  const classOf = new Map(label.sources.map((source) => [source.url, source.labelClass]));
  return label.beforePaying.every((item) => {
    if (item.kind === 'rival_page') return classOf.get(item.url) === 'no_text_label';
    if (item.kind === 'genrank_brand_page') return item.entityIds.every((id) => resting.has(id));
    return true;
  });
}

const QuestionLabelSchema = z
  .strictObject({
    questionSlug: z.string().min(1),
    questionText: z.string().min(1),
    genrankUrl: z.url(),
    categoryKey: z.string().min(1),
    week: WeekStartSchema,
    pagesCited: NonNegativeInt,
    rows: z.array(LabelRowSchema),
    stalePages: NonNegativeInt,
    copiedPairs: NonNegativeInt,
    toggleEffect: z.strictObject({
      sentences: NonNegativeInt,
      answers: NonNegativeInt,
      pages: NonNegativeInt,
    }),
    previous: LabelCountsSchema.nullable(),
    answers: z.array(AnswerViewSchema),
    sources: z.array(AuditSourceSchema),
    pairs: z.array(CopiedPairSchema),
    brandSupport: z.array(BrandSupportSchema),
    beforePaying: z.array(BeforePayingItemSchema),
  })
  .refine((label) => rowsAreComplete(label.rows, label.pagesCited), { error: ROWS_MESSAGE })
  .refine(sourcesMatchRows, {
    error: 'sources must list every cited page once, matching the label rows',
  })
  .refine((label) => label.stalePages === label.sources.filter((source) => source.stale).length, {
    error: 'stalePages must count the stale sources',
  })
  .refine((label) => label.copiedPairs === label.pairs.length, {
    error: 'copiedPairs must equal pairs.length',
  })
  .refine((label) => label.previous === null || label.previous.week < label.week, {
    error: 'previous must be an earlier edition',
  })
  .refine(sentenceMarksResolve, {
    error:
      "pair ids must be unique and resolve to the answer's surface; a struck sentence needs a pair on a disclosed page",
  })
  .refine(answerStrikesHold, {
    error: 'an answer is struck exactly when every page it cited is disclosed',
  })
  .refine(toggleEffectMatches, {
    error:
      'toggleEffect must count struck answers, struck sentences outside them, and disclosed pages',
  })
  .refine(
    (label) =>
      new Set(label.brandSupport.map((brand) => brand.entityId)).size === label.brandSupport.length,
    { error: 'brandSupport lists each brand once' },
  )
  .refine(beforePayingHolds, {
    error:
      'beforePaying is set exactly when a brand rests only on disclosed or brand-side pages, with no_text_label rival pages',
  });

const CategoryAuditSchema = z
  .strictObject({
    categoryKey: z.string().min(1),
    nameKo: z.string().min(1),
    week: WeekStartSchema,
    purchase: z.boolean(),
    questions: NonNegativeInt,
    pagesCited: NonNegativeInt,
    rows: z.array(LabelRowSchema),
    answersCitingDisclosed: CountSchema,
    blogCommunityDisclosed: CountSchema,
    copiedPairs: NonNegativeInt,
    brandsRestingOnly: CountSchema,
  })
  .refine((category) => rowsAreComplete(category.rows, category.pagesCited), {
    error: ROWS_MESSAGE,
  });

const HeadlineSchema = z
  .strictObject({
    week: WeekStartSchema,
    answersCitingDisclosed: CountSchema,
    byCategory: z.array(
      z.strictObject({
        categoryKey: z.string().min(1),
        nameKo: z.string().min(1),
        purchase: z.boolean(),
        count: CountSchema,
      }),
    ),
    copiedPairs: z.strictObject({
      total: NonNegativeInt,
      bySurface: z.array(z.strictObject({ surfaceId: z.string().min(1), pairs: NonNegativeInt })),
    }),
    previous: z
      .strictObject({
        week: WeekStartSchema,
        answersCitingDisclosed: CountSchema,
        copiedPairs: NonNegativeInt,
        brandsRestingOnly: CountSchema.nullable(),
        pairsOnDisclosedPages: CountSchema,
      })
      .refine((previous) => previous.pairsOnDisclosedPages.n === previous.copiedPairs, {
        error: 'previous pairsOnDisclosedPages.n must equal previous copiedPairs',
      })
      .nullable(),
    newDisclosedPages: NonNegativeInt.nullable(),
    brandsRestingOnly: CountSchema,
    pairsOnDisclosedPages: CountSchema,
    nextEditionDate: DateSchema,
  })
  .refine((headline) => headline.pairsOnDisclosedPages.n === headline.copiedPairs.total, {
    error: 'pairsOnDisclosedPages.n must equal copiedPairs.total',
  })
  .refine((headline) => headline.nextEditionDate === weekAfter(headline.week), {
    error: 'nextEditionDate is the Sunday after the edition week',
  })
  .refine(
    (headline) => {
      const firstOther = headline.byCategory.findIndex((category) => !category.purchase);
      return firstOther < 0 || headline.byCategory.slice(firstOther).every((c) => !c.purchase);
    },
    { error: 'byCategory lists purchase categories first' },
  )
  .refine(
    (headline) =>
      headline.copiedPairs.bySurface.reduce((sum, surface) => sum + surface.pairs, 0) ===
      headline.copiedPairs.total,
    { error: 'copiedPairs.bySurface must sum to copiedPairs.total' },
  )
  .refine(
    (headline) =>
      (headline.previous === null) === (headline.newDisclosedPages === null) &&
      (headline.previous === null || headline.previous.week < headline.week),
    { error: 'previous is an earlier edition, and newDisclosedPages is set exactly with it' },
  );

export const SiteAuditSchema = z
  .strictObject({
    week: WeekStartSchema,
    headline: HeadlineSchema,
    categories: z.array(CategoryAuditSchema),
    questions: z.array(QuestionLabelSchema),
  })
  .refine(
    (audit) =>
      audit.headline.week === audit.week &&
      audit.categories.every((category) => category.week === audit.week) &&
      audit.questions.every((question) => question.week === audit.week),
    { error: 'every part of the audit must carry the audit week' },
  )
  .refine(
    (audit) => {
      const entries = audit.questions.flatMap((question) => question.brandSupport);
      const k = entries.filter((brand) => brand.restsOnlyOnDisclosedOrBrandSide).length;
      const byCategory = audit.categories.reduce(
        (sum, category) => ({
          k: sum.k + category.brandsRestingOnly.k,
          n: sum.n + category.brandsRestingOnly.n,
        }),
        { k: 0, n: 0 },
      );
      const { brandsRestingOnly } = audit.headline;
      return (
        brandsRestingOnly.k === k &&
        brandsRestingOnly.n === entries.length &&
        byCategory.k === k &&
        byCategory.n === entries.length
      );
    },
    { error: 'brandsRestingOnly must count the brandSupport entries, overall and per category' },
  )
  .refine(
    (audit) =>
      audit.headline.pairsOnDisclosedPages.k ===
      audit.questions.flatMap((question) => question.pairs).filter((pair) => pair.pageDisclosed)
        .length,
    { error: 'pairsOnDisclosedPages.k must count the pairs on disclosed pages' },
  );

type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type AssertTrue<T extends true> = T;
export type AuditSchemaMatchesContract = [
  AssertTrue<Exact<z.infer<typeof PageAuditSchema>, PageAudit>>,
  AssertTrue<Exact<z.infer<typeof SiteAuditSchema>, SiteAudit>>,
];
