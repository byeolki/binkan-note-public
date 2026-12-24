/*
 * Read-side helpers for the source audit (the 협찬 성분표 pages): where the audit comes from, the
 * routes, and the orderings the pages share. Everything here is pure over the derived site except
 * `getAudit`, which reads the build's site once.
 */
import { NOT_CHECKED_REASONS, SiteAuditSchema } from '@contracts/audit-schemas.ts';
import { SITE_AUDIT_FIXTURE } from '@contracts/fixtures/audit.ts';
import type {
  AnswerView,
  AuditLabelClass,
  AuditSource,
  CategoryAudit,
  NotCheckedReason,
  CopiedPair,
  DerivedSite,
  QuestionLabel,
  SiteAudit,
  Surface,
  SurfaceId,
  Worklist,
} from '@contracts/types.ts';
import { surfaceLabelKo } from '../analysis/data/surface-labels.ts';
import { GENRANK_HOME, isWebUrl } from './copy.ts';
import { getSite, siteSource, type BuildEnv } from './site-data.ts';

export {
  CATEGORY_DIR,
  QUESTION_DIR,
  QUESTION_INDEX_ANCHOR,
  categoryPath,
  questionLabelPath,
} from './routes.ts';

export function brandPath(worklist: Pick<Worklist, 'brand' | 'category'>): string {
  return `/b/${worklist.brand.id}/${worklist.category.key}/`;
}

/**
 * The audit the build renders: the derived site's own, else, in a fixture build only, the typed
 * contract fixture. The fixture stands in until the fixture snapshot carries an audit of its own;
 * a site.json or DATA_DIR build without one renders the "no audit yet" state instead.
 */
export function resolveAudit(site: DerivedSite, env: BuildEnv): SiteAudit | undefined {
  if (site.audit !== undefined) return site.audit;
  if (siteSource(env).kind !== 'fixture') return undefined;
  return SiteAuditSchema.parse(SITE_AUDIT_FIXTURE);
}

let cachedAudit: { value: SiteAudit | undefined } | undefined;

export function getAudit(): SiteAudit | undefined {
  cachedAudit ??= { value: resolveAudit(getSite(), process.env) };
  return cachedAudit.value;
}

/** The surface's Korean name: the derived site's label when it lists the surface, else by vendor. */
export function surfaceLabel(surfaces: readonly Surface[], id: SurfaceId): string {
  return surfaces.find((surface) => surface.id === id)?.name ?? surfaceLabelKo(id, id);
}

/** GenRank.com's page for a category, from the brand audits when they carry it. */
export function genrankCategoryUrl(site: DerivedSite, categoryKey: string): string {
  const known = site.worklists.find((worklist) => worklist.category.key === categoryKey);
  return known?.category.genrankUrl ?? `${GENRANK_HOME}/c/${categoryKey}`;
}

/** The question hides something under the toggle at sentence or answer level. */
export function strikesAnswerText(label: Pick<QuestionLabel, 'toggleEffect'>): boolean {
  return label.toggleEffect.sentences + label.toggleEffect.answers > 0;
}

export function hasToggleEffect(label: Pick<QuestionLabel, 'toggleEffect'>): boolean {
  const { sentences, answers, pages } = label.toggleEffect;
  return sentences + answers + pages > 0;
}

/** Categories in the headline's order (purchase categories first), then any the headline omits. */
export function orderedCategories(audit: SiteAudit): CategoryAudit[] {
  const order = audit.headline.byCategory.map((entry) => entry.categoryKey);
  const rank = (key: string): number => {
    const position = order.indexOf(key);
    return position === -1 ? order.length : position;
  };
  return audit.categories
    .map((category, index) => ({ category, index }))
    .sort(
      (a, b) => rank(a.category.categoryKey) - rank(b.category.categoryKey) || a.index - b.index,
    )
    .map(({ category }) => category);
}

/**
 * A category's questions, those whose answer text the toggle strikes first, so the first row a
 * visitor opens shows the control doing something; otherwise in derive order.
 */
export function questionsOf(audit: SiteAudit, categoryKey: string): QuestionLabel[] {
  const questions = audit.questions.filter((label) => label.categoryKey === categoryKey);
  return [
    ...questions.filter(strikesAnswerText),
    ...questions.filter((label) => !strikesAnswerText(label)),
  ];
}

/** The question the landing walks through: the first, in index order, the toggle acts on. */
export function workedExample(audit: SiteAudit): QuestionLabel | undefined {
  return orderedCategories(audit)
    .flatMap((category) => questionsOf(audit, category.categoryKey))
    .find(strikesAnswerText);
}

function classOf(label: QuestionLabel): Map<string, AuditLabelClass> {
  return new Map(label.sources.map((source) => [source.url, source.labelClass]));
}

/** Pages an answer cited, and how many of them carry a visible disclosure. */
export function answerEvidence(
  label: QuestionLabel,
  answer: Pick<AnswerView, 'citedUrls'>,
): { cited: number; disclosed: number } {
  const classes = classOf(label);
  const disclosed = answer.citedUrls.filter((url) => classes.get(url) === 'disclosed').length;
  return { cited: answer.citedUrls.length, disclosed };
}

/** The answers of a question that cite at least one page with a visible disclosure. */
export function answersCitingDisclosed(label: QuestionLabel): AnswerView[] {
  return label.answers.filter((answer) => answerEvidence(label, answer).disclosed > 0);
}

function markCount(answer: AnswerView): number {
  const marked = answer.sentences.filter((sentence) => sentence.pairIds.length > 0).length;
  return marked + (answer.strike === null ? 0 : 1);
}

/** Answers ordered by evidence marks, most first; equal ones keep derive order. Never by surface rank. */
export function answersByEvidence(label: QuestionLabel): AnswerView[] {
  return label.answers
    .map((answer, index) => ({ answer, index }))
    .sort((a, b) => markCount(b.answer) - markCount(a.answer) || a.index - b.index)
    .map(({ answer }) => answer);
}

export interface SourceGroups {
  /** Read in Korean, no text label found; the first group a buyer looks at. */
  noTextLabel: AuditSource[];
  /** The same class, with a banner-shaped image the rules cannot read; listed after them. */
  bannerCandidates: AuditSource[];
  disclosed: AuditSource[];
  rest: {
    labelClass: Exclude<AuditLabelClass, 'disclosed' | 'no_text_label'>;
    sources: AuditSource[];
  }[];
}

const REST_CLASSES = ['brand_side', 'affiliate_link_only', 'unreachable', 'not_checked'] as const;

export function sourceGroups(label: QuestionLabel): SourceGroups {
  const of = (labelClass: AuditLabelClass): AuditSource[] =>
    label.sources.filter((source) => source.labelClass === labelClass);
  const noText = of('no_text_label');
  return {
    noTextLabel: noText.filter((source) => !source.bannerImageCandidate),
    bannerCandidates: noText.filter((source) => source.bannerImageCandidate),
    disclosed: of('disclosed'),
    rest: REST_CLASSES.map((labelClass) => ({ labelClass, sources: of(labelClass) })).filter(
      (group) => group.sources.length > 0,
    ),
  };
}

/** Anchor id of one copied pair on its question page. */
export function pairAnchor(pairId: string): string {
  return `pair-${pairId}`;
}

/** Anchor id of one cited page on its question page. */
export function sourceAnchor(label: QuestionLabel, url: string): string {
  return `source-${String(label.sources.findIndex((source) => source.url === url))}`;
}

/** The most similar copied pair in the edition, for the landing; the first one on a tie. */
export function closestPair(
  audit: SiteAudit,
): { label: QuestionLabel; pair: CopiedPair } | undefined {
  let best: { label: QuestionLabel; pair: CopiedPair } | undefined;
  for (const category of orderedCategories(audit)) {
    for (const label of questionsOf(audit, category.categoryKey)) {
      for (const pair of label.pairs) {
        if (best === undefined || pair.jaccard > best.pair.jaccard) best = { label, pair };
      }
    }
  }
  return best;
}

export interface ReAskLink {
  href: string;
  /** Where the link opens, named by the address rather than by the measured surface. */
  destination: string;
  /** `prefilled` carries the question; `home` opens the service's start page, with a copy button. */
  kind: 'prefilled' | 'home';
}

// A search page is named as a search page: the AI box GenRank measured may not appear on it.
const DESTINATIONS: readonly { host: RegExp; name: string }[] = [
  { host: /(^|\.)chatgpt\.com$/u, name: 'ChatGPT' },
  { host: /(^|\.)claude\.ai$/u, name: 'Claude' },
  { host: /^gemini\.google\.com$/u, name: 'Gemini' },
  { host: /(^|\.)google\.com$/u, name: '구글 검색' },
  { host: /(^|\.)naver\.com$/u, name: '네이버 검색' },
];

const SURFACE_HOMES: readonly { prefix: string; href: string }[] = [
  { prefix: 'openai/', href: 'https://chatgpt.com/' },
  { prefix: 'anthropic/', href: 'https://claude.ai/' },
  { prefix: 'google/', href: 'https://gemini.google.com/' },
  { prefix: 'serpapi/google-', href: 'https://www.google.com/' },
  { prefix: 'serpapi/naver-', href: 'https://www.naver.com/' },
];

function destinationOf(href: string): string | undefined {
  const host = new URL(href).hostname;
  return DESTINATIONS.find((entry) => entry.host.test(host))?.name;
}

/**
 * The "다시 묻기" link for one answer: derive's prefilled URL when it is a web address on a known
 * service, else the service's home page (the visitor pastes the copied question), else none.
 */
export function reAskLink(answer: Pick<AnswerView, 'surfaceId' | 'reAskUrl'>): ReAskLink | null {
  const prefilled = answer.reAskUrl;
  if (prefilled !== null && isWebUrl(prefilled)) {
    const destination = destinationOf(prefilled);
    if (destination !== undefined) return { href: prefilled, destination, kind: 'prefilled' };
  }
  const home = SURFACE_HOMES.find((entry) => answer.surfaceId.startsWith(entry.prefix))?.href;
  if (home === undefined) return null;
  const destination = destinationOf(home);
  return destination === undefined ? null : { href: home, destination, kind: 'home' };
}

export interface RecommendedQuestion {
  slug: string;
  text: string;
  genrankUrl: string;
  /** Surfaces whose answer named the brand in the worklist's latest week. */
  surfaces: SurfaceId[];
  label: QuestionLabel | undefined;
}

/**
 * The questions whose answers named the brand in the worklist's latest week, in GenRank question
 * order, each with its label when the audit has one.
 */
export function recommendedQuestions(
  worklist: Worklist,
  audit: SiteAudit | undefined,
): RecommendedQuestion[] {
  const week = worklist.window.toWeek;
  return worklist.grid.flatMap((row) => {
    const surfaces = row.bySurface
      .filter((cells) =>
        cells.weeks.some((cell) => cell.week === week && cell.state === 'mentioned'),
      )
      .map((cells) => cells.surfaceId);
    if (surfaces.length === 0) return [];
    return [
      {
        slug: row.questionSlug,
        text: row.questionText,
        genrankUrl: row.genrankUrl,
        surfaces,
        label: audit?.questions.find((label) => label.questionSlug === row.questionSlug),
      },
    ];
  });
}

/** The same edition a week later, when GenRank's next sealed week is due. */
export function nextEditionWeek(week: string): string {
  const next = new Date(`${week}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 7);
  return next.toISOString().slice(0, 10);
}

/** How the edition's cited pages went when this site read them, each distinct page once. */
export interface PageReads {
  cited: number;
  /** Opened and read: every class but unreachable and not checked. */
  read: number;
  unreachable: number;
  notChecked: number;
  /** Not-checked pages per reason, in contract order, reasons with no page left out. */
  notCheckedReasons: { reason: NotCheckedReason; pages: number }[];
}

export function pageReads(audit: Pick<SiteAudit, 'questions'>): PageReads {
  const byUrl = new Map<string, Pick<AuditSource, 'labelClass' | 'notCheckedReason'>>();
  for (const label of audit.questions) {
    for (const source of label.sources) byUrl.set(source.url, source);
  }
  const pages = [...byUrl.values()];
  const unreachable = pages.filter((page) => page.labelClass === 'unreachable').length;
  const notCheckedPages = pages.filter((page) => page.labelClass === 'not_checked');
  return {
    cited: pages.length,
    read: pages.length - unreachable - notCheckedPages.length,
    unreachable,
    notChecked: notCheckedPages.length,
    notCheckedReasons: NOT_CHECKED_REASONS.map((reason) => ({
      reason,
      pages: notCheckedPages.filter((page) => page.notCheckedReason === reason).length,
    })).filter((entry) => entry.pages > 0),
  };
}
