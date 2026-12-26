/**
 * Zod schemas for the source audit: the stored page audits (`pageaudit/`) and the audit block of
 * the derived site. Strict like the other store schemas, so a stray field (page text above all)
 * fails the read.
 */
import { z } from 'zod';
import {
  COPIED_PAIR_MIN_JACCARD,
  AFFILIATE_PROGRAMME_RULES,
  DISCLOSURE_QUOTE_MAX_CHARS,
  LEAD_PAIR_MIN_ANSWER_CHARS,
  MAX_PAIRS_PER_PAGE_ANSWER,
  PAIR_SENTENCE_MAX_CHARS,
  SCHEMA_VERSION,
  SPONSORSHIP_RULES,
  STEADY_ANSWER_WEEKS,
  STEADY_FOUR_WEEKS,
  STEADY_TWO_WEEKS,
  type AnswerView,
  type AuditLabelClass,
  type AuditSource,
  type AuditPageType,
  type BeforePayingItem,
  type BeforePayingKind,
  type BrandPageClass,
  type BrandSupport,
  type CategoryAudit,
  type ChangedQuestion,
  type CitedWeek,
  type Count,
  type DisclosureClass,
  type LabelRow,
  type NotCheckedReason,
  type UncountedDisclosureReason,
  type PageAudit,
  type PageAuditOutcome,
  type PageAuditReason,
  type PageLanguage,
  type CopiedPair,
  type QuestionCounts,
  type QuestionAgreement,
  type QuestionDeltas,
  type QuestionLabel,
  type SellerSignal,
  type SiteAudit,
  type SteadyAnswer,
  type WeekStart,
} from './types.ts';
import { ContinuityNoteSchema, WeekStartSchema } from './schema-primitives.ts';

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
/** The fixed order of the before-paying list; items appear in this order of kinds. */
export const BEFORE_PAYING_KINDS = [
  'rival_page',
  'toggle',
  'disclosed_pair',
  'most_cited_pages',
  'copy_question',
  're_ask',
  'no_disclosure_sources',
] as const satisfies readonly BeforePayingKind[];
export const BRAND_PAGE_CLASSES = [
  'disclosed',
  'own',
  'other_brand',
  'no_text_label',
  'not_read',
] as const satisfies readonly BrandPageClass[];
/** Most most-cited pages a `most_cited_pages` item lists. */
export const MOST_CITED_PAGES = 2;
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
export const UNCOUNTED_DISCLOSURE_REASONS = [
  'site_footer',
  'unrelated_banner',
] as const satisfies readonly UncountedDisclosureReason[];

/** The disclosure class a detector rule name implies; the stored class must agree with it. */
export function disclosureClassOfRule(rule: string): DisclosureClass {
  if (rule === 'affiliate_link') return 'affiliate_link_only';
  if (rule.startsWith('platform_')) return 'banner';
  return 'label_text';
}

/** Whether a disclosure line names an affiliate programme. */
export function isAffiliateProgrammeRule(rule: string): boolean {
  return AFFILIATE_PROGRAMME_RULES.includes(rule);
}

/** Whether a disclosure line states a sponsorship. */
export function isSponsorshipRule(rule: string): boolean {
  return SPONSORSHIP_RULES.includes(rule) || rule.startsWith('platform_');
}

/** The flag of the brand count line: N >= 2, K >= 1, M = 0 and O = 0. */
export function allNamingPagesDisclosedOrOwn(counts: {
  named: number;
  disclosed: number;
  otherBrand: number;
  noTextLabel: number;
}): boolean {
  return (
    counts.named >= 2 &&
    counts.disclosed >= 1 &&
    counts.noTextLabel === 0 &&
    counts.otherBrand === 0
  );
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

function strictlyAscending(weeks: readonly WeekStart[]): boolean {
  return weeks.every((week, i) => i === 0 || (weeks[i - 1] ?? week) < week);
}

function isUnique(values: readonly string[]): boolean {
  return new Set(values).size === values.length;
}

const CitedWeekSchema = z
  .strictObject({
    week: WeekStartSchema,
    answers: z.number().int().positive(),
    surfaces: z.array(z.string().min(1)).min(1),
  })
  .refine((entry) => isUnique(entry.surfaces) && entry.answers === entry.surfaces.length, {
    error: 'a cited week lists each citing surface once, one answer per surface',
  });

const AuditSourceSchema = z
  .strictObject({
    url: z.string().min(1),
    twinUrls: z.array(z.string().min(1)),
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
    uncountedDisclosure: z.enum(UNCOUNTED_DISCLOSURE_REASONS).nullable(),
    citedWeeks: z.array(CitedWeekSchema).nullable(),
    citedWeeksNotes: z.array(ContinuityNoteSchema).nullable(),
  })
  .refine(
    (source) =>
      (source.citedWeeks === null) === (source.labelClass !== 'disclosed') &&
      (source.citedWeeksNotes === null) === (source.citedWeeks === null),
    { error: 'citedWeeks and citedWeeksNotes are set exactly on disclosed pages' },
  )
  .refine(
    (source) =>
      source.citedWeeks === null ||
      (strictlyAscending(source.citedWeeks.map((entry) => entry.week)) &&
        isUnique(source.citedWeeksNotes ?? [])),
    { error: 'citedWeeks run oldest first, one entry per week, and notes are unique' },
  )
  .refine(
    (source) => (source.notCheckedReason !== null) === (source.labelClass === 'not_checked'),
    {
      error: 'notCheckedReason is set exactly when labelClass is not_checked',
    },
  )
  .refine((source) => source.labelClass !== 'brand_side' || source.brandNames.length > 0, {
    error: 'a brand_side page shows the matched brand name',
  })
  .refine((source) => source.uncountedDisclosure === null || source.labelClass !== 'disclosed', {
    error: 'a page with an uncounted disclosure line is not disclosed for it',
  })
  .refine(
    (source) =>
      isUnique(source.twinUrls) &&
      !source.twinUrls.includes(source.url) &&
      source.twinUrls.every((url, i) => i === 0 || (source.twinUrls[i - 1] ?? url) < url),
    { error: "twinUrls are sorted, unique and never the source's own url" },
  );

/**
 * The question's sources by every URL an answer may cite them under: the source URL and its twin
 * URLs, so an answer that cited a twin finds the page the question lists.
 */
export function sourcesByCitedUrl<S extends Pick<AuditSource, 'url' | 'twinUrls'>>(
  sources: readonly S[],
): Map<string, S> {
  const byUrl = new Map<string, S>();
  for (const source of sources) {
    for (const url of [source.url, ...source.twinUrls]) byUrl.set(url, source);
  }
  return byUrl;
}

/**
 * One key per page across the edition's questions: two questions may show one page under
 * different twin URLs, and the source URL with its twins is the same set in each.
 */
export function pageKeyOf(source: Pick<AuditSource, 'url' | 'twinUrls'>): string {
  return [source.url, ...source.twinUrls].reduce((least, url) => (url < least ? url : least));
}

/** Label classes by every URL an answer may cite a source under (`sourcesByCitedUrl`). */
function classesByCitedUrl(
  sources: readonly Pick<AuditSource, 'url' | 'twinUrls' | 'labelClass'>[],
): Map<string, AuditLabelClass> {
  return new Map([...sourcesByCitedUrl(sources)].map(([url, source]) => [url, source.labelClass]));
}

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
  disclosureWordMentions: z
    .array(
      z.strictObject({
        sentenceIndex: z.number().int().nonnegative(),
        word: z.string().min(1),
        quote: z.string().min(1),
      }),
    )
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
  const classOf = classesByCitedUrl(label.sources);
  return label.answers.every((answer) => {
    const allDisclosed =
      answer.citedUrls.length > 0 &&
      answer.citedUrls.every((url) => classOf.get(url) === 'disclosed');
    if (answer.strike === null) return !allDisclosed;
    return allDisclosed && answer.strike.pages === answer.citedUrls.length;
  });
}

function citesDisclosed(answer: AnswerView, classOf: ReadonlyMap<string, AuditLabelClass>) {
  return answer.citedUrls.some((url) => classOf.get(url) === 'disclosed');
}

function containsWord(quote: string, word: string) {
  return quote.normalize('NFKC').toLowerCase().includes(word.normalize('NFKC').toLowerCase());
}

/**
 * Word mentions are listed exactly on answers citing a disclosed page; each quotes the sentence at
 * its index and that sentence contains the word.
 */
function disclosureWordMentionsHold(label: QuestionLabel) {
  const classOf = classesByCitedUrl(label.sources);
  return label.answers.every((answer) => {
    const mentions = answer.disclosureWordMentions;
    if (mentions === null) return !citesDisclosed(answer, classOf);
    return (
      citesDisclosed(answer, classOf) &&
      mentions.every(
        (mention) =>
          answer.sentences[mention.sentenceIndex]?.text === mention.quote &&
          containsWord(mention.quote, mention.word),
      )
    );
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

function sameMembers(a: readonly string[], b: readonly string[]): boolean {
  const left = new Set(a);
  return left.size === new Set(b).size && b.every((value) => left.has(value));
}

/** A disclosed page's record ends in the label's week, cited by exactly the surfaces citing it. */
function citedWeeksEndThisWeek(label: QuestionLabel) {
  return label.sources.every((source) => {
    if (source.citedWeeks === null) return true;
    const last: CitedWeek | undefined = source.citedWeeks.at(-1);
    return last?.week === label.week && sameMembers(last.surfaces, source.citedBy);
  });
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

const BrandSupportPageSchema = z
  .strictObject({
    url: z.string().min(1),
    pageClass: z.enum(BRAND_PAGE_CLASSES),
    namedInDisclosure: z
      .strictObject({
        rule: z.string().min(1),
        quote: z.string().min(1).max(DISCLOSURE_QUOTE_MAX_CHARS),
      })
      .nullable(),
  })
  .refine(
    (page) =>
      page.namedInDisclosure === null ||
      (page.pageClass === 'disclosed' && isSponsorshipRule(page.namedInDisclosure.rule)),
    { error: 'namedInDisclosure is a sponsorship line on a disclosed page' },
  );

const BRAND_COUNT_FIELD: Readonly<Record<BrandPageClass, keyof BrandSupport['counts']>> = {
  disclosed: 'disclosed',
  own: 'own',
  other_brand: 'otherBrand',
  no_text_label: 'noTextLabel',
  not_read: 'notRead',
};

function brandCountsMatchPages(brand: BrandSupport) {
  const { counts } = brand;
  const byClass = BRAND_PAGE_CLASSES.every(
    (pageClass) =>
      brand.pages.filter((page) => page.pageClass === pageClass).length ===
      counts[BRAND_COUNT_FIELD[pageClass]],
  );
  return (
    byClass &&
    counts.named === counts.disclosed + counts.own + counts.otherBrand + counts.noTextLabel &&
    new Set(brand.pages.map((page) => page.url)).size === brand.pages.length
  );
}

const BrandStartSchema = z
  .strictObject({
    surfaceId: z.string().min(1),
    weeksNamed: z.number().int().positive(),
    weeksAnswered: z.number().int().positive(),
    startWeek: WeekStartSchema.nullable(),
    arrivalUrls: z.array(z.string().min(1)),
  })
  .refine(
    (start) =>
      start.weeksNamed <= start.weeksAnswered &&
      (start.startWeek === null
        ? start.arrivalUrls.length === 0
        : start.weeksNamed < start.weeksAnswered) &&
      new Set(start.arrivalUrls).size === start.arrivalUrls.length,
    {
      error:
        'a start names the brand in at most the answered weeks, never covers them all, and only a start lists arrival pages, each once',
    },
  );

function brandStartsHold(brand: BrandSupport): boolean {
  if (brand.starts === undefined) return true;
  const read = new Set(
    brand.pages.filter((page) => page.pageClass !== 'not_read').map((page) => page.url),
  );
  const order = brand.starts.map((start) => brand.namedBy.indexOf(start.surfaceId));
  return (
    order.every((index, i) => index >= 0 && (i === 0 || index > (order[i - 1] ?? -1))) &&
    brand.starts.every((start) => start.arrivalUrls.every((url) => read.has(url)))
  );
}

const BrandSupportSchema = z
  .strictObject({
    entityId: z.string().min(1),
    nameKo: z.string().min(1),
    genrankUrl: z.string().regex(GENRANK_BRAND_URL_PATTERN, 'genrankUrl must be /ko-kr/e/{slug}'),
    namedBy: z.array(z.string().min(1)).min(1),
    counts: z.strictObject({
      named: NonNegativeInt,
      disclosed: NonNegativeInt,
      own: NonNegativeInt,
      otherBrand: NonNegativeInt,
      noTextLabel: NonNegativeInt,
      notRead: NonNegativeInt,
    }),
    pages: z.array(BrandSupportPageSchema),
    allNamingPagesDisclosedOrOwn: z.boolean(),
    starts: z.array(BrandStartSchema).exactOptional(),
  })
  .refine(brandCountsMatchPages, {
    error: 'brand counts must count its pages by class, with N = K + J + O + M',
  })
  .refine(
    (brand) => brand.allNamingPagesDisclosedOrOwn === allNamingPagesDisclosedOrOwn(brand.counts),
    {
      error: 'allNamingPagesDisclosedOrOwn is true exactly when N >= 2, K >= 1, M = 0 and O = 0',
    },
  )
  .refine(brandStartsHold, {
    error:
      'starts follow namedBy order, each surface once, and arrival pages are read pages of the brand row',
  });

const CountSchema = z
  .strictObject({ k: NonNegativeInt, n: NonNegativeInt })
  .refine((count) => count.k <= count.n, { error: 'k must not exceed n' });

const KeptNamesShape = { previousWeek: WeekStartSchema, count: CountSchema };

const OwnCitedCellsShape = {
  both: NonNegativeInt,
  namedOnly: NonNegativeInt,
  citedOnly: NonNegativeInt,
  neither: NonNegativeInt,
};

const OwnCitedRowSchema = z
  .strictObject({
    entityId: z.string().min(1),
    host: z.string().min(1),
    ...OwnCitedCellsShape,
    bothNow: NonNegativeInt,
    urlsNow: z.array(z.url()),
  })
  .refine((row) => row.both >= 1 && row.bothNow <= row.both, {
    error: 'an own-cited row has both of at least one and bothNow within both',
  })
  .refine((row) => (row.bothNow === 0) === (row.urlsNow.length === 0), {
    error: 'urlsNow lists the edition answers of bothNow',
  });

const OwnCitedSchema = z
  .strictObject({ weeks: NonNegativeInt, rows: z.array(OwnCitedRowSchema) })
  .refine((own) => own.weeks >= 1 || own.rows.length === 0, {
    error: 'a question with no answered week has no own-cited rows',
  })
  .refine(
    (own) =>
      own.rows.every((row, i) => i === 0 || (own.rows[i - 1]?.entityId ?? '') < row.entityId),
    { error: 'own-cited rows are sorted by entity id, each once' },
  );

const OwnCitedTotalsSchema = z.strictObject({
  weeks: z.number().int().positive(),
  ...OwnCitedCellsShape,
});

const ToggleEffectSchema = z.strictObject({
  sentences: NonNegativeInt,
  answers: NonNegativeInt,
  pages: NonNegativeInt,
});

const HttpUrlSchema = z.url({ protocol: /^https?$/ });

const BeforePayingItemSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('rival_page'),
    url: z.string().min(1),
    label: z.string().min(1),
    entityIds: z.array(z.string().min(1)).min(1),
    forEntityIds: z.array(z.string().min(1)).min(1),
  }),
  z.strictObject({ kind: z.literal('toggle'), effect: ToggleEffectSchema }),
  z.strictObject({
    kind: z.literal('disclosed_pair'),
    pairId: z.string().min(1),
    url: z.string().min(1),
  }),
  z.strictObject({
    kind: z.literal('most_cited_pages'),
    urls: z.array(z.string().min(1)).max(MOST_CITED_PAGES),
    notRead: NonNegativeInt,
  }),
  z.strictObject({ kind: z.literal('copy_question'), text: z.string().min(1) }),
  z.strictObject({
    kind: z.literal('re_ask'),
    surfaceId: z.string().min(1),
    label: z.string().min(1),
    url: HttpUrlSchema,
  }),
  z.strictObject({
    kind: z.literal('no_disclosure_sources'),
    urls: z.array(z.string().min(1)).min(1),
  }),
]);

/** Read pages with no visible disclosure found: the source list filter of `no_disclosure_sources`. */
export const NO_DISCLOSURE_FOUND_CLASSES: readonly AuditLabelClass[] = [
  'affiliate_link_only',
  'no_text_label',
];

function itemsOf<K extends BeforePayingKind>(
  label: QuestionLabel,
  kind: K,
): Extract<BeforePayingItem, { kind: K }>[] {
  return label.beforePaying.filter(
    (item): item is Extract<BeforePayingItem, { kind: K }> => item.kind === kind,
  );
}

function beforePayingInOrder(label: QuestionLabel) {
  const ranks = label.beforePaying.map((item) => BEFORE_PAYING_KINDS.indexOf(item.kind));
  return ranks.every((rank, i) => i === 0 || (ranks[i - 1] ?? 0) <= rank);
}

function rivalPagesHold(label: QuestionLabel) {
  const flagged = new Set(
    label.brandSupport
      .filter((brand) => brand.allNamingPagesDisclosedOrOwn)
      .map((brand) => brand.entityId),
  );
  const classOf = classesByCitedUrl(label.sources);
  return itemsOf(label, 'rival_page').every(
    (item) =>
      classOf.get(item.url) === 'no_text_label' &&
      item.forEntityIds.every((id) => flagged.has(id)) &&
      item.entityIds.every((id) => !item.forEntityIds.includes(id)),
  );
}

function sameEffect(a: QuestionLabel['toggleEffect'], b: QuestionLabel['toggleEffect']) {
  return a.sentences === b.sentences && a.answers === b.answers && a.pages === b.pages;
}

function conditionalItemsHold(label: QuestionLabel) {
  const effect = label.toggleEffect;
  const toggles = itemsOf(label, 'toggle');
  const hidesSomething = effect.sentences + effect.answers + effect.pages > 0;
  const togglesHold =
    toggles.length === (hidesSomething ? 1 : 0) &&
    toggles.every((item) => sameEffect(item.effect, effect));
  const pairs = new Map(label.pairs.map((pair) => [pair.id, pair]));
  const pairItems = itemsOf(label, 'disclosed_pair');
  const anyDisclosedPair = label.pairs.some((pair) => pair.pageDisclosed);
  const pairsHold =
    pairItems.length === (anyDisclosedPair ? 1 : 0) &&
    pairItems.every((item) => {
      const pair = pairs.get(item.pairId);
      return pair?.pageDisclosed === true && pair.url === item.url;
    });
  const sourceUrls = new Set(label.sources.map((source) => source.url));
  const mostCited = itemsOf(label, 'most_cited_pages');
  const noneDisclosed = rowPages(label.rows, 'disclosed') === 0;
  const notRead = rowPages(label.rows, 'unreachable') + rowPages(label.rows, 'not_checked');
  const mostCitedHold =
    mostCited.length === (noneDisclosed ? 1 : 0) &&
    mostCited.every(
      (item) => item.notRead === notRead && item.urls.every((url) => sourceUrls.has(url)),
    );
  return togglesHold && pairsHold && mostCitedHold;
}

function closingItemsHold(label: QuestionLabel) {
  const copies = itemsOf(label, 'copy_question');
  const reAsks = new Map(
    label.answers.flatMap((answer) =>
      answer.reAskUrl === null ? [] : [[answer.reAskUrl, answer.surfaceId] as const],
    ),
  );
  const reAskItems = itemsOf(label, 're_ask');
  const reAsksHold =
    reAskItems.length === reAsks.size &&
    reAskItems.every((item) => reAsks.get(item.url) === item.surfaceId);
  const unfound = label.sources
    .filter((source) => NO_DISCLOSURE_FOUND_CLASSES.includes(source.labelClass))
    .map((source) => source.url);
  const filters = itemsOf(label, 'no_disclosure_sources');
  const filtersHold =
    filters.length === (unfound.length > 0 ? 1 : 0) &&
    filters.every((item) => item.urls.join('\n') === unfound.join('\n'));
  return copies.length === 1 && copies[0]?.text === label.questionText && reAsksHold && filtersHold;
}

/** Brands named by two or more surfaces first, then by N descending, then by name. */
export function compareBrandSupport(
  a: Pick<BrandSupport, 'namedBy' | 'counts' | 'nameKo' | 'entityId'>,
  b: Pick<BrandSupport, 'namedBy' | 'counts' | 'nameKo' | 'entityId'>,
): number {
  const multi = (brand: typeof a) => (brand.namedBy.length >= 2 ? 0 : 1);
  return (
    multi(a) - multi(b) ||
    b.counts.named - a.counts.named ||
    a.nameKo.localeCompare(b.nameKo, 'ko') ||
    (a.entityId < b.entityId ? -1 : a.entityId > b.entityId ? 1 : 0)
  );
}

function brandPagesAreSources(label: QuestionLabel) {
  const sourceUrls = new Set(label.sources.map((source) => source.url));
  return label.brandSupport.every((brand) => brand.pages.every((page) => sourceUrls.has(page.url)));
}

function brandSupportSorted(label: QuestionLabel) {
  return label.brandSupport.every(
    (brand, i) => i === 0 || compareBrandSupport(label.brandSupport[i - 1] ?? brand, brand) <= 0,
  );
}

/** The question's own counts, from its answers, sources, pairs and label rows. */
export function questionCountsOf(
  label: Pick<QuestionLabel, 'answers' | 'sources' | 'pairs' | 'rows' | 'pagesCited'>,
): QuestionCounts {
  const classOf = classesByCitedUrl(label.sources);
  const citing = label.answers.filter((answer) => answer.citedUrls.length > 0);
  return {
    answersCitingDisclosed: {
      k: citing.filter((answer) => answer.citedUrls.some((url) => classOf.get(url) === 'disclosed'))
        .length,
      n: citing.length,
    },
    pairs: { k: label.pairs.filter((pair) => pair.pageDisclosed).length, n: label.pairs.length },
    disclosedPages: { k: rowPages(label.rows, 'disclosed'), n: label.pagesCited },
  };
}

function sameCounts(a: QuestionCounts, b: QuestionCounts) {
  return (['answersCitingDisclosed', 'pairs', 'disclosedPages'] as const).every(
    (key) => a[key].k === b[key].k && a[key].n === b[key].n,
  );
}

const QuestionCountsShape = {
  answersCitingDisclosed: CountSchema,
  pairs: CountSchema,
  disclosedPages: CountSchema,
};

const QuestionPreviousSchema = z
  .strictObject({
    week: WeekStartSchema,
    pagesCited: NonNegativeInt,
    rows: z.array(LabelRowSchema),
    ...QuestionCountsShape,
  })
  .refine((counts) => rowsAreComplete(counts.rows, counts.pagesCited), { error: ROWS_MESSAGE })
  .refine(
    (counts) =>
      counts.disclosedPages.k === rowPages(counts.rows, 'disclosed') &&
      counts.disclosedPages.n === counts.pagesCited,
    { error: 'previous disclosedPages must match its rows' },
  );

const AgreementBrandShape = {
  entityId: z.string().min(1),
  nameKo: z.string().min(1),
  genrankUrl: z.url(),
};

const QuestionAgreementSchema = z.strictObject({
  brand: z.strictObject(AgreementBrandShape),
  surfaces: z.array(z.string().min(1)).min(2),
  tiedBrands: z.array(
    z.strictObject({ ...AgreementBrandShape, surfaces: z.array(z.string().min(1)).min(2) }),
  ),
  rows: z.array(
    z.strictObject({
      surfaceId: z.string().min(1),
      namesBrand: z.boolean(),
      firstBrand: z.strictObject(AgreementBrandShape).nullable(),
      pages: z.array(
        z.strictObject({ url: z.string().min(1), labelClass: z.enum(AUDIT_LABEL_CLASSES) }),
      ),
    }),
  ),
  pages: NonNegativeInt,
  sharedPages: CountSchema,
  possibleTwinPages: NonNegativeInt,
  disclosedPages: CountSchema,
});

/** Pages cited by two or more surfaces; repeated from the analysis so the schema checks alone. */
function sharedSources(sources: readonly Pick<AuditSource, 'citedBy'>[]): number {
  return sources.filter((source) => new Set(source.citedBy).size >= 2).length;
}

/** Whether `subset` lists only items of `order`, each once, in `order`'s order. */
function isOrderedSubset(subset: readonly string[], order: readonly string[]): boolean {
  let from = 0;
  return subset.every((item) => {
    const at = order.indexOf(item, from);
    from = at + 1;
    return at !== -1;
  });
}

/**
 * Tied brands are other brands, each once, named by as many surfaces as the agreed brand, among
 * the rows in panel order. A row naming the agreed brand has a first brand, and a row whose first
 * brand is the agreed brand names it.
 */
function agreementBrandsHold(agreement: QuestionAgreement): boolean {
  const rowSurfaces = agreement.rows.map((row) => row.surfaceId);
  const ids = [agreement.brand.entityId, ...agreement.tiedBrands.map((tied) => tied.entityId)];
  return (
    isUnique(ids) &&
    agreement.tiedBrands.every(
      (tied) =>
        tied.surfaces.length === agreement.surfaces.length &&
        isOrderedSubset(tied.surfaces, rowSurfaces),
    ) &&
    agreement.rows.every(
      (row) =>
        (!row.namesBrand || row.firstBrand !== null) &&
        (row.firstBrand?.entityId !== agreement.brand.entityId || row.namesBrand),
    )
  );
}

/**
 * The agreement's rows are the label's answers, one per surface, each listing that answer's cited
 * pages (by the URL the answer cited, which may be a source's twin) with their sources' classes;
 * the agreeing surfaces are the rows naming the brand; the counts match the label's pages, shared
 * sources and disclosed count.
 */
function agreementHolds(label: QuestionLabel) {
  const { agreement } = label;
  if (agreement === null) return true;
  const answerOf = new Map(label.answers.map((answer) => [answer.surfaceId, answer]));
  const classOf = classesByCitedUrl(label.sources);
  const rowSurfaces = agreement.rows.map((row) => row.surfaceId);
  const rowsAreAnswers =
    isUnique(rowSurfaces) &&
    rowSurfaces.length === label.answers.length &&
    agreement.rows.every((row) => {
      const cited = answerOf.get(row.surfaceId)?.citedUrls;
      return (
        cited !== undefined &&
        row.pages.length === cited.length &&
        row.pages.every(
          (page, i) => page.url === cited[i] && page.labelClass === classOf.get(page.url),
        )
      );
    });
  const naming = agreement.rows.filter((row) => row.namesBrand).map((row) => row.surfaceId);
  return (
    rowsAreAnswers &&
    agreementBrandsHold(agreement) &&
    naming.length === agreement.surfaces.length &&
    naming.every((surfaceId, i) => surfaceId === agreement.surfaces[i]) &&
    agreement.pages === label.pagesCited &&
    sameCount(agreement.sharedPages, { k: sharedSources(label.sources), n: label.pagesCited }) &&
    sameCount(agreement.disclosedPages, label.counts.disclosedPages)
  );
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Each week is the previous one plus seven days. */
function isWeekByWeek(weeks: readonly WeekStart[]): boolean {
  return weeks.every(
    (week, i) => i === 0 || Date.parse(week) - Date.parse(weeks[i - 1] ?? week) === WEEK_MS,
  );
}

/**
 * The bounds `citations` takes from its meaning: one surface cites a page at most once a week, so
 * `citations` sums each page's weeks. A page in one week adds 1, in two or three at least 2 and at
 * most min(L, 3), in four or more at least 4 and at most L, with L the longest page's weeks.
 */
function citationsInBounds(steady: SteadyAnswer): boolean {
  const longest = steady.longestPage.weeks.length;
  const oneWeek = steady.addresses - steady.inTwoWeeks;
  const twoOrThree = steady.inTwoWeeks - steady.inFourWeeks;
  const low = oneWeek + twoOrThree * STEADY_TWO_WEEKS + steady.inFourWeeks * STEADY_FOUR_WEEKS;
  const high =
    oneWeek + twoOrThree * Math.min(longest, STEADY_FOUR_WEEKS - 1) + steady.inFourWeeks * longest;
  return steady.citations >= low && steady.citations <= high;
}

/**
 * A steady answer spans consecutive weeks oldest first; its counts nest (pages in four weeks among
 * those in two, among the addresses) and bound its citations; its longest page's weeks lie among
 * them and agree with the two week counts; a model change week follows an older week.
 */
function steadyAnswerHolds(steady: SteadyAnswer): boolean {
  const { weeks, longestPage } = steady;
  const longest = longestPage.weeks.length;
  return (
    isWeekByWeek(weeks) &&
    citationsInBounds(steady) &&
    steady.citations >= weeks.length &&
    steady.inFourWeeks <= steady.inTwoWeeks &&
    steady.inTwoWeeks <= steady.addresses &&
    strictlyAscending(longestPage.weeks) &&
    isOrderedSubset(longestPage.weeks, weeks) &&
    steady.inTwoWeeks > 0 === longest >= STEADY_TWO_WEEKS &&
    steady.inFourWeeks > 0 === longest >= STEADY_FOUR_WEEKS &&
    isUnique(steady.notes) &&
    (steady.modelChangeWeek === null || weeks.slice(1).includes(steady.modelChangeWeek))
  );
}

const SteadyAnswerSchema = z
  .strictObject({
    surfaceId: z.string().min(1),
    brand: z.strictObject(AgreementBrandShape),
    weeks: z.array(WeekStartSchema).length(STEADY_ANSWER_WEEKS),
    citations: z.number().int().positive(),
    addresses: z.number().int().positive(),
    inTwoWeeks: NonNegativeInt,
    inFourWeeks: NonNegativeInt,
    longestPage: z.strictObject({
      url: z.string().min(1),
      title: z.string().nullable(),
      domain: z.string(),
      weeks: z.array(WeekStartSchema).min(1),
      labelClass: z.enum(AUDIT_LABEL_CLASSES).nullable(),
    }),
    notes: z.array(ContinuityNoteSchema),
    modelChangeWeek: WeekStartSchema.nullable(),
  })
  .refine(steadyAnswerHolds, {
    error:
      'a steady answer lists consecutive weeks oldest first, nested page counts that bound its citations, and a longest page inside its weeks that matches the week counts',
  });

/**
 * The shown steady answer ends in the label's week on a surface that answered it with a citation;
 * its longest page carries the class the label's sources give that URL (null when no source has
 * it) and, on a page with a weekly record, exactly the record's weeks of its surface; its brand is
 * the agreement row's first brand; no more surfaces qualify than answered.
 */
function steadyHolds(label: QuestionLabel) {
  const { steady } = label;
  if (steady === null) return true;
  const { shown } = steady;
  const page = shown.longestPage;
  const answer = label.answers.find((view) => view.surfaceId === shown.surfaceId);
  const source = sourcesByCitedUrl(label.sources).get(page.url);
  const recordWeeks = source?.citedWeeks
    ?.filter((entry) => entry.surfaces.includes(shown.surfaceId))
    .map((entry) => entry.week);
  const row = label.agreement?.rows.find((item) => item.surfaceId === shown.surfaceId);
  return (
    steady.qualifying <= label.answers.length &&
    shown.weeks.at(-1) === label.week &&
    answer !== undefined &&
    answer.citedUrls.length > 0 &&
    page.labelClass === (source?.labelClass ?? null) &&
    (recordWeeks === undefined ||
      (recordWeeks.length === page.weeks.length &&
        recordWeeks.every((week, i) => week === page.weeks[i]))) &&
    (row === undefined || row.firstBrand?.entityId === shown.brand.entityId)
  );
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
    toggleEffect: ToggleEffectSchema,
    counts: z.strictObject(QuestionCountsShape),
    previous: QuestionPreviousSchema.nullable(),
    answers: z.array(AnswerViewSchema),
    sources: z.array(AuditSourceSchema),
    pairs: z.array(CopiedPairSchema),
    brandSupport: z.array(BrandSupportSchema),
    beforePaying: z.array(BeforePayingItemSchema),
    agreement: QuestionAgreementSchema.nullable(),
    steady: z
      .strictObject({ shown: SteadyAnswerSchema, qualifying: z.number().int().positive() })
      .nullable(),
    keptNames: z.strictObject(KeptNamesShape).nullable().exactOptional(),
    namesInTextOnly: z.array(z.string().min(1)).exactOptional(),
    otherListIds: z.record(z.string().min(1), z.array(z.string().min(1)).min(1)).exactOptional(),
    ownCited: OwnCitedSchema.exactOptional(),
  })
  .refine(
    (label) =>
      label.keptNames === undefined ||
      label.keptNames === null ||
      label.keptNames.previousWeek < label.week,
    { error: 'keptNames reads a week before the label' },
  )
  .refine(
    (label) =>
      (label.namesInTextOnly ?? []).every(
        (id) => !label.brandSupport.some((brand) => brand.entityId === id),
      ),
    { error: 'namesInTextOnly holds no brand the edition lists' },
  )
  .refine(
    (label) => {
      const listed = new Set(label.brandSupport.map((brand) => brand.entityId));
      return Object.entries(label.otherListIds ?? {}).every(
        ([id, others]) => listed.has(id) && others.every((other) => !listed.has(other)),
      );
    },
    { error: 'otherListIds keys listed brands only, and no other id is listed itself' },
  )
  .refine((label) => rowsAreComplete(label.rows, label.pagesCited), { error: ROWS_MESSAGE })
  .refine(sourcesMatchRows, {
    error: 'sources must list every cited page once, matching the label rows',
  })
  .refine(citedWeeksEndThisWeek, {
    error: "a disclosed page's citedWeeks end in the label's week, with the surfaces citing it",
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
  .refine(disclosureWordMentionsHold, {
    error:
      'disclosureWordMentions is set exactly on answers citing a disclosed page, and each mention quotes its own sentence holding the word',
  })
  .refine(answerStrikesHold, {
    error: 'an answer is struck exactly when every page it cited is disclosed',
  })
  .refine(toggleEffectMatches, {
    error:
      'toggleEffect must count struck answers, struck sentences outside them, and disclosed pages',
  })
  .refine((label) => sameCounts(label.counts, questionCountsOf(label)), {
    error: 'counts must match the answers, pairs and label rows',
  })
  .refine(
    (label) =>
      new Set(label.brandSupport.map((brand) => brand.entityId)).size === label.brandSupport.length,
    { error: 'brandSupport lists each brand once' },
  )
  .refine(brandPagesAreSources, { error: 'brand pages must be sources of the question' })
  .refine(brandSupportSorted, {
    error: 'brandSupport lists brands named by two or more surfaces first, then by N, then by name',
  })
  .refine(beforePayingInOrder, { error: 'beforePaying items must follow BEFORE_PAYING_KINDS' })
  .refine(rivalPagesHold, {
    error: 'rival pages are no_text_label sources picked for flagged brands, naming other brands',
  })
  .refine(conditionalItemsHold, {
    error:
      'toggle, disclosed_pair and most_cited_pages items appear exactly when the result calls for them',
  })
  .refine(closingItemsHold, {
    error:
      'beforePaying ends with copy_question, one re_ask per re-ask link and the no-disclosure filter',
  })
  .refine(agreementHolds, {
    error:
      "agreement rows are the label's answers with their cited pages and classes, its surfaces are the rows naming the brand, and its counts match the label",
  })
  .refine(steadyHolds, {
    error:
      "a steady answer ends in the label's week on an answering surface, its longest page matches the label's sources and records, and its brand is that row's first brand",
  });

const DisclosedPageFootprintSchema = z
  .strictObject({
    url: z.string().min(1),
    questionSlug: z.string().min(1),
    weeks: z.array(WeekStartSchema).min(1),
    questions: z.number().int().positive(),
    answers: z.number().int().positive(),
    surfaces: z.array(z.string().min(1)).min(1),
    notes: z.array(ContinuityNoteSchema),
  })
  .refine(
    (footprint) =>
      strictlyAscending(footprint.weeks) &&
      footprint.answers >= footprint.weeks.length &&
      isUnique(footprint.surfaces) &&
      isUnique(footprint.notes),
    {
      error:
        'a footprint lists weeks oldest first, at least one answer per week, unique surfaces and notes',
    },
  );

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
    answersSilentOnDisclosure: CountSchema,
    blogCommunityDisclosed: CountSchema,
    copiedPairs: NonNegativeInt,
    brandsAllNamingPagesDisclosed: CountSchema,
    longestRunningDisclosed: DisclosedPageFootprintSchema.nullable(),
    agreementQuestionSlug: z.string().min(1).nullable(),
  })
  .refine((category) => rowsAreComplete(category.rows, category.pagesCited), {
    error: ROWS_MESSAGE,
  })
  .refine(
    (category) => category.answersSilentOnDisclosure.n === category.answersCitingDisclosed.k,
    {
      error: 'answersSilentOnDisclosure.n must equal answersCitingDisclosed.k',
    },
  );

const HeadlineSchema = z
  .strictObject({
    week: WeekStartSchema,
    answersCitingDisclosed: CountSchema,
    answersSilentOnDisclosure: CountSchema,
    answersSilentOnDisclosureBySurface: z.array(
      z.strictObject({ surfaceId: z.string().min(1), count: CountSchema }),
    ),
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
        brandsAllNamingPagesDisclosed: CountSchema.nullable(),
        pairsOnDisclosedPages: CountSchema,
      })
      .refine((previous) => previous.pairsOnDisclosedPages.n === previous.copiedPairs, {
        error: 'previous pairsOnDisclosedPages.n must equal previous copiedPairs',
      })
      .nullable(),
    newDisclosedPages: NonNegativeInt.nullable(),
    brandsAllNamingPagesDisclosed: CountSchema,
    pairsOnDisclosedPages: CountSchema,
    nextEditionDate: DateSchema,
    leadPair: z
      .strictObject({
        questionSlug: z.string().min(1),
        questionText: z.string().min(1),
        categoryKey: z.string().min(1),
        purchase: z.boolean(),
        onDisclosedPage: z.boolean(),
        pair: CopiedPairSchema,
        disclosures: z.array(DisclosureItemSchema),
      })
      .refine(
        (lead) =>
          lead.onDisclosedPage === lead.pair.pageDisclosed &&
          (lead.onDisclosedPage || lead.disclosures.length === 0) &&
          lead.disclosures.every((item) => item.class !== 'affiliate_link_only') &&
          isLeadCandidate(lead.pair),
        {
          error:
            'leadPair is a pair with a long enough answer sentence, flagged by its page, with visible disclosure lines only',
        },
      )
      .nullable(),
    agreement: z
      .strictObject({ pages: NonNegativeInt, sharedPages: CountSchema })
      .refine((totals) => totals.sharedPages.n === totals.pages, {
        error: 'agreement sharedPages counts out of the cited pages',
      }),
    steady: z
      .strictObject({
        pairs: NonNegativeInt,
        questions: NonNegativeInt,
        addresses: NonNegativeInt,
        inFourWeeks: NonNegativeInt,
        rows: NonNegativeInt,
        rowsInFourWeeks: NonNegativeInt,
      })
      .refine(
        (totals) =>
          totals.questions <= totals.pairs &&
          totals.inFourWeeks <= totals.addresses &&
          totals.addresses <= totals.rows &&
          totals.inFourWeeks <= totals.rowsInFourWeeks &&
          totals.rowsInFourWeeks <= totals.rows,
        {
          error:
            'steady totals nest: questions within pairs, pages in four weeks within addresses, and the pairs within every row',
        },
      ),
    starts: z
      .strictObject({
        slots: NonNegativeInt,
        whole: NonNegativeInt,
        started: NonNegativeInt,
        arrived: NonNegativeInt,
        weeks: NonNegativeInt,
        notes: z.array(ContinuityNoteSchema),
      })
      .refine(
        (totals) =>
          totals.whole + totals.started <= totals.slots && totals.arrived <= totals.started,
        { error: 'start totals nest: whole and started within slots, arrived within started' },
      )
      .exactOptional(),
    keptNames: z
      .strictObject({ ...KeptNamesShape, notes: z.array(ContinuityNoteSchema) })
      .nullable()
      .exactOptional(),
    ownCited: OwnCitedTotalsSchema.exactOptional(),
  })
  .refine(
    (headline) =>
      headline.answersSilentOnDisclosure.n === headline.answersCitingDisclosed.k &&
      sameCount(
        sumCounts(headline.answersSilentOnDisclosureBySurface.map((surface) => surface.count)),
        headline.answersSilentOnDisclosure,
      ),
    {
      error:
        'answersSilentOnDisclosure.n must equal answersCitingDisclosed.k, and the per-surface counts must sum to it',
    },
  )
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

/** Whether a pair may lead the landing: its answer sentence is long enough to read on its own. */
export function isLeadCandidate(pair: Pick<CopiedPair, 'answerSentence'>): boolean {
  return pair.answerSentence.trim().length >= LEAD_PAIR_MIN_ANSWER_CHARS;
}

function leadPairHolds(audit: SiteAudit) {
  const lead = audit.headline.leadPair;
  const candidates = audit.questions.flatMap((question) => question.pairs.filter(isLeadCandidate));
  if (lead === null) return candidates.length === 0;
  const question = audit.questions.find((label) => label.questionSlug === lead.questionSlug);
  const pair = question?.pairs.find((item) => item.id === lead.pair.id);
  if (question === undefined || pair === undefined) return false;
  const disclosedExists = candidates.some((item) => item.pageDisclosed);
  return (
    (Object.keys(pair) as (keyof CopiedPair)[]).every((key) => pair[key] === lead.pair[key]) &&
    question.questionText === lead.questionText &&
    question.categoryKey === lead.categoryKey &&
    lead.onDisclosedPage === disclosedExists
  );
}

/** The net part of `QuestionDeltas`, which the label's own counts determine. */
export type NetQuestionDeltas = Omit<QuestionDeltas, 'newDisclosedPages'>;

/** Current k minus previous k per count; null when the question has no previous counts. */
export function netQuestionDeltas(label: QuestionLabel): NetQuestionDeltas | null {
  if (label.previous === null) return null;
  const { counts, previous } = label;
  return {
    answersCitingDisclosed: counts.answersCitingDisclosed.k - previous.answersCitingDisclosed.k,
    pairs: counts.pairs.k - previous.pairs.k,
    disclosedPages: counts.disclosedPages.k - previous.disclosedPages.k,
  };
}

/**
 * The question's deltas, given how many of its disclosed pages are new (see `QuestionDeltas`);
 * null when the question has no previous counts.
 */
export function questionDeltas(
  label: QuestionLabel,
  newDisclosedPages: number,
): QuestionDeltas | null {
  const net = netQuestionDeltas(label);
  if (net === null) return null;
  return { ...net, newDisclosedPages: { k: newDisclosedPages, n: label.counts.disclosedPages.k } };
}

/** The summed absolute net change that orders `changedQuestions`. */
export function deltaSize(deltas: NetQuestionDeltas): number {
  return (
    Math.abs(deltas.answersCitingDisclosed) +
    Math.abs(deltas.pairs) +
    Math.abs(deltas.disclosedPages)
  );
}

/**
 * Whether a question changed: a net count moved, or a disclosed page is new. A page that lost its
 * disclosure without a new one moves the net `disclosedPages`, so it needs no separate test.
 */
export function questionChanged(deltas: QuestionDeltas): boolean {
  return deltaSize(deltas) > 0 || deltas.newDisclosedPages.k > 0;
}

function compareChanged(a: ChangedQuestion, b: ChangedQuestion): number {
  return (
    deltaSize(b.deltas) - deltaSize(a.deltas) ||
    (a.questionSlug < b.questionSlug ? -1 : a.questionSlug > b.questionSlug ? 1 : 0)
  );
}

/**
 * The page sets behind `newDisclosedPages` are not in the contract, so the schema checks what the
 * counts allow: net deltas equal the label's, n is the current disclosed pages, and the implied
 * lost pages fit the previous disclosed pages.
 */
function changedEntryHolds(entry: ChangedQuestion, label: QuestionLabel | undefined) {
  if (label === undefined || label.categoryKey !== entry.categoryKey) return false;
  const net = netQuestionDeltas(label);
  if (net === null || label.previous === null) return false;
  const { deltas } = entry;
  const lost = deltas.newDisclosedPages.k - deltas.disclosedPages;
  return (
    deltas.answersCitingDisclosed === net.answersCitingDisclosed &&
    deltas.pairs === net.pairs &&
    deltas.disclosedPages === net.disclosedPages &&
    deltas.newDisclosedPages.n === label.counts.disclosedPages.k &&
    lost >= 0 &&
    lost <= label.previous.disclosedPages.k &&
    questionChanged(deltas)
  );
}

function sumCounts(counts: readonly Count[]): Count {
  return counts.reduce((sum, count) => ({ k: sum.k + count.k, n: sum.n + count.n }), {
    k: 0,
    n: 0,
  });
}

/**
 * The silent count over some answers of the audit's questions: k with no word mention, n citing a
 * disclosed page. It repeats the count in site-audit on purpose, so the schema checks derive's
 * output on its own.
 */
function silentCount(labels: readonly QuestionLabel[], surfaceId?: string): Count {
  let k = 0;
  let n = 0;
  for (const label of labels) {
    const classOf = classesByCitedUrl(label.sources);
    for (const answer of label.answers) {
      if (surfaceId !== undefined && answer.surfaceId !== surfaceId) continue;
      if (!citesDisclosed(answer, classOf)) continue;
      n += 1;
      if (answer.disclosureWordMentions?.length === 0) k += 1;
    }
  }
  return { k, n };
}

function sameCount(a: Count, b: Count) {
  return a.k === b.k && a.n === b.n;
}

/** Silent counts per category, overall and per surface all count the questions' answers. */
function silentCountsHold(audit: SiteAudit) {
  const { headline } = audit;
  const surfaces = headline.answersSilentOnDisclosureBySurface;
  return (
    audit.categories.every((category) =>
      sameCount(
        category.answersSilentOnDisclosure,
        silentCount(audit.questions.filter((q) => q.categoryKey === category.categoryKey)),
      ),
    ) &&
    sameCount(headline.answersSilentOnDisclosure, silentCount(audit.questions)) &&
    new Set(surfaces.map((surface) => surface.surfaceId)).size === surfaces.length &&
    surfaces.every((surface) =>
      sameCount(surface.count, silentCount(audit.questions, surface.surfaceId)),
    )
  );
}

function answersOver(weeks: readonly CitedWeek[]): number {
  return weeks.reduce((sum, entry) => sum + entry.answers, 0);
}

/**
 * The pointer names a disclosed page of its own question in the category, covers that question's
 * record, and is at least as long as every disclosed page's record in the category.
 */
function footprintHolds(audit: SiteAudit, category: CategoryAudit) {
  const labels = audit.questions.filter((label) => label.categoryKey === category.categoryKey);
  const records = labels.flatMap((label) =>
    label.sources.flatMap((source) => (source.citedWeeks === null ? [] : [source.citedWeeks])),
  );
  const footprint = category.longestRunningDisclosed;
  if (footprint === null) return records.length === 0;
  const own = labels
    .find((label) => label.questionSlug === footprint.questionSlug)
    ?.sources.find((source) => source.url === footprint.url)?.citedWeeks;
  if (own === null || own === undefined) return false;
  const weeks = new Set(footprint.weeks);
  return (
    weeks.has(audit.week) &&
    own.every((entry) => weeks.has(entry.week)) &&
    answersOver(own) <= footprint.answers &&
    records.every((record) => record.length <= footprint.weeks.length)
  );
}

/**
 * Only the shown answer of each question is stored, so the summed counts are checked as at least
 * the shown answers' sums; the pair and question counts are exact.
 */
function steadyTotalsHold(audit: SiteAudit) {
  const { steady } = audit.headline;
  const shown = audit.questions.flatMap((label) => (label.steady === null ? [] : [label.steady]));
  const sum = (count: (entry: (typeof shown)[number]) => number) =>
    shown.reduce((total, entry) => total + count(entry), 0);
  return (
    steady.pairs === sum((entry) => entry.qualifying) &&
    steady.questions === shown.length &&
    steady.addresses >= sum((entry) => entry.shown.addresses) &&
    steady.inFourWeeks >= sum((entry) => entry.shown.inFourWeeks)
  );
}

/** The headline's start totals, when present, sum every question's brand starts. */
function startTotalsHold(audit: SiteAudit) {
  const totals = audit.headline.starts;
  if (totals === undefined) return true;
  const starts = audit.questions.flatMap((label) =>
    label.brandSupport.flatMap((brand) => brand.starts ?? []),
  );
  return (
    totals.slots === starts.length &&
    totals.whole === starts.filter((start) => start.weeksNamed === start.weeksAnswered).length &&
    totals.started === starts.filter((start) => start.startWeek !== null).length &&
    totals.arrived ===
      starts.filter((start) => start.startWeek !== null && start.arrivalUrls.length > 0).length &&
    starts.every((start) => start.weeksAnswered === totals.weeks)
  );
}

/**
 * The headline's own-cited totals, when present, sum every question's rows; its weeks are the most
 * any question was answered in.
 */
function ownCitedTotalsHold(audit: SiteAudit) {
  const totals = audit.headline.ownCited;
  if (totals === undefined) return true;
  const owned = audit.questions.flatMap((label) =>
    label.ownCited === undefined ? [] : [label.ownCited],
  );
  const rows = owned.flatMap((own) => own.rows);
  const sum = (cell: 'both' | 'namedOnly' | 'citedOnly' | 'neither') =>
    rows.reduce((total, row) => total + row[cell], 0);
  return (
    owned.every((own) => own.weeks <= totals.weeks) &&
    owned.some((own) => own.weeks === totals.weeks) &&
    totals.both === sum('both') &&
    totals.namedOnly === sum('namedOnly') &&
    totals.citedOnly === sum('citedOnly') &&
    totals.neither === sum('neither')
  );
}

/** The headline's kept-name totals, when present, sum the questions read from the same week. */
function keptTotalsHold(audit: SiteAudit) {
  const totals = audit.headline.keptNames;
  if (totals === undefined) return true;
  const kept = audit.questions.flatMap((label) =>
    label.keptNames === undefined || label.keptNames === null ? [] : [label.keptNames],
  );
  if (totals === null) return kept.length === 0;
  return (
    kept.every((entry) => entry.previousWeek === totals.previousWeek) &&
    totals.count.n === kept.reduce((sum, entry) => sum + entry.count.n, 0) &&
    totals.count.k === kept.reduce((sum, entry) => sum + entry.count.k, 0)
  );
}

function agreementTotalsHold(audit: SiteAudit) {
  const { agreement } = audit.headline;
  return (
    agreement.pages === audit.questions.reduce((sum, label) => sum + label.pagesCited, 0) &&
    agreement.sharedPages.k ===
      audit.questions.reduce((sum, label) => sum + sharedSources(label.sources), 0)
  );
}

/**
 * The chip question is an agreeing question of its category without possible twin pages, with the
 * most agreeing surfaces and, among those, the fewest shared pages; null exactly when no question
 * of the category is eligible.
 */
function agreementQuestionHolds(audit: SiteAudit, category: CategoryAudit) {
  const agreeing = audit.questions.flatMap((label) =>
    label.categoryKey === category.categoryKey &&
    label.agreement !== null &&
    label.agreement.possibleTwinPages === 0
      ? [{ slug: label.questionSlug, agreement: label.agreement }]
      : [],
  );
  if (category.agreementQuestionSlug === null) return agreeing.length === 0;
  const chosen = agreeing.find((entry) => entry.slug === category.agreementQuestionSlug);
  if (chosen === undefined) return false;
  const surfaces = chosen.agreement.surfaces.length;
  return agreeing.every(
    ({ agreement }) =>
      agreement.surfaces.length < surfaces ||
      (agreement.surfaces.length === surfaces &&
        agreement.sharedPages.k >= chosen.agreement.sharedPages.k),
  );
}

function changedQuestionsHold(audit: SiteAudit) {
  const changed = audit.changedQuestions;
  if (audit.headline.previous === null) return changed.length === 0;
  const labels = new Map(audit.questions.map((label) => [label.questionSlug, label]));
  const listed = new Set(changed.map((entry) => entry.questionSlug));
  const netChangedListed = audit.questions.every((label) => {
    const net = netQuestionDeltas(label);
    return net === null || deltaSize(net) === 0 || listed.has(label.questionSlug);
  });
  return (
    listed.size === changed.length &&
    netChangedListed &&
    changed.every((entry) => changedEntryHolds(entry, labels.get(entry.questionSlug))) &&
    changed.every((entry, i) => i === 0 || compareChanged(changed[i - 1] ?? entry, entry) <= 0)
  );
}

export const SiteAuditSchema = z
  .strictObject({
    week: WeekStartSchema,
    headline: HeadlineSchema,
    categories: z.array(CategoryAuditSchema),
    questions: z.array(QuestionLabelSchema),
    changedQuestions: z.array(
      z.strictObject({
        questionSlug: z.string().min(1),
        categoryKey: z.string().min(1),
        deltas: z.strictObject({
          answersCitingDisclosed: z.number().int(),
          pairs: z.number().int(),
          disclosedPages: z.number().int(),
          newDisclosedPages: CountSchema,
        }),
      }),
    ),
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
      const k = entries.filter((brand) => brand.allNamingPagesDisclosedOrOwn).length;
      const byCategory = audit.categories.reduce(
        (sum, category) => ({
          k: sum.k + category.brandsAllNamingPagesDisclosed.k,
          n: sum.n + category.brandsAllNamingPagesDisclosed.n,
        }),
        { k: 0, n: 0 },
      );
      const { brandsAllNamingPagesDisclosed: overall } = audit.headline;
      return (
        overall.k === k &&
        overall.n === entries.length &&
        byCategory.k === k &&
        byCategory.n === entries.length
      );
    },
    {
      error:
        'brandsAllNamingPagesDisclosed must count the brandSupport entries, overall and per category',
    },
  )
  .refine(leadPairHolds, {
    error:
      'leadPair is a pair of its question, on a disclosed page whenever a candidate there exists',
  })
  .refine(silentCountsHold, {
    error:
      'answersSilentOnDisclosure must count the answers with no word mention among those citing a disclosed page, per category, overall and per surface',
  })
  .refine((audit) => audit.categories.every((category) => footprintHolds(audit, category)), {
    error:
      "longestRunningDisclosed names a disclosed page of the category's question, covers its record and is the longest record there",
  })
  .refine(steadyTotalsHold, {
    error:
      "headline steady counts every question's qualifying surfaces and the questions with one, at least the shown answers' counts",
  })
  .refine(startTotalsHold, {
    error:
      "headline starts sum every question's brand starts, each over the same number of kept weeks",
  })
  .refine(keptTotalsHold, {
    error: "headline keptNames sums every question's kept names, all read from the same week",
  })
  .refine(ownCitedTotalsHold, {
    error: "headline ownCited sums every question's own-cited rows over the most weeks any spans",
  })
  .refine(agreementTotalsHold, {
    error: "headline agreement sums every question's cited pages and pages cited by 2+ surfaces",
  })
  .refine(
    (audit) => audit.categories.every((category) => agreementQuestionHolds(audit, category)),
    {
      error:
        'agreementQuestionSlug names the agreeing question of its category with the most surfaces, then fewest shared pages',
    },
  )
  .refine(changedQuestionsHold, {
    error:
      'changedQuestions lists every question whose counts or disclosed pages changed, largest change first, and is empty without a previous edition',
  })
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
