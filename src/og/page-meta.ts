/*
 * Per-page title, description and share-card content, from the derived site only. The pages read
 * their <meta> tags here and the og image endpoint draws its cards from the same values, so a
 * page's preview text and picture always describe the same data. Cards carry counts and question
 * text only, never answer text.
 */
import type {
  CategoryAudit,
  DerivedSite,
  LabelRow,
  QuestionLabel,
  SiteAudit,
  Worklist,
} from '@contracts/types.ts';
import {
  GENRANK_CITED_PATH,
  GENRANK_CITED_TITLE,
  citedCardLeads,
} from '../components/genrank-cited-view.ts';
import {
  STATUS_TITLE,
  editionLabelFor,
  editionResponsesLine,
  kstDateTime,
} from '../components/copy.ts';
import {
  type EditionState,
  editionAgeDays,
  editionNotice,
  editionState,
} from '../components/data-status.ts';
import { FINAL_EDITION_WEEK } from '../config/collection.ts';
import {
  brandPath,
  categoryPath,
  questionLabelPath,
  recommendedQuestions,
} from '../components/audit-data.ts';
import {
  MINIMUM,
  SITE_NAME,
  answersLine,
  brandPageTitle,
  floorCount,
  koreanDate,
  pageShareLine,
  pairsCount,
  questionRowCounts,
} from '../components/label-copy.ts';
import { LANDING_TITLE, landingFinding } from '../components/landing-finding.ts';
import {
  graphemeCount,
  landingAgreement,
  landingChips,
  type LandingChip,
} from '../components/landing-result.ts';
import { LEAD_BRANDS_CAUTION, leadBrands } from '../components/landing-brands.ts';
import { FIND_ACT_LINE, findSources } from '../components/find-view.ts';
import { agreementShortLine, sharedState } from '../components/agreement-view.ts';
import { ONE_LIST_CHECKS } from '../components/one-list-checks.ts';
import {
  ONE_LIST_PATH,
  ONE_LIST_TITLE,
  oneListCardLeads,
  oneListCount,
  oneListLede,
  routeCases,
} from '../components/one-list-view.ts';
import { ZERO_CHECKS, type ZeroCheck } from '../components/shared-zero-checks.ts';
import { silentAllLine } from '../components/answer-words.ts';
import { questionCount } from '../components/landing-view.ts';
import {
  CHANGES_PATH,
  CHANGES_TITLE,
  changesLede,
  changesSummary,
  type ChangesSummary,
} from '../components/changes-view.ts';
import { factsLines, factsNoteLead, type FactsLine } from '../components/label-view.ts';
import {
  COPIED_KICKER,
  COPIED_PATH,
  COPIED_SIMILARITY_NOTE,
  COPIED_TITLE,
  copiedQuestionCount,
  copiedQuestionRows,
  disclosedPairEntries,
  strongestPairCardLine,
  strongestPairCardShort,
  strongestPairLine,
  strongestPairShort,
  type CopiedQuestionRow,
} from '../components/copied-view.ts';
import { ABOUT_PATH, STATUS_PATH } from '../components/site-data.ts';

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;
/** The square card of a question page and /copied/, for feeds that crop wide images. */
export const OG_SQUARE = 1080;
export const OG_DIR = '/og/';
/** The card cuts a longer lead with '…', so card leads are written to stay within it. */
export const LEAD_MAX_CHARS = 80;
/** Search results cut a longer meta description, so every description is written to fit. */
export const DESCRIPTION_MAX_CHARS = 160;
const SQUARE_SUFFIX = '.square';

/** The ingredient label as a card draws it, the same lines the page's label shows. */
export interface OgFacts {
  /** Small line of the band, e.g. "AI 답변 6개". */
  totalNote: string;
  pagesCited: number;
  unitHead: string;
  lines: FactsLine[];
  noteLead: string;
}

/** The /copied/ square card's label: one row per question, counts and similarity only. */
export interface OgPairTable {
  /** Small line of the band, e.g. "거의 같은 문장". */
  totalNote: string;
  total: string;
  rows: { question: string; value: string }[];
  note: string;
}

/** What one share card shows; every field is plain text from the derived site. */
export interface OgCard {
  /** Small line above the title: the page kind and its context. */
  kicker: string;
  title: string;
  /** The page's findings, one sentence each, the largest text on the card. */
  leads: string[];
  /** Whether `leads` hold our own calculation, which the card then labels. */
  isDerived: boolean;
  editionLabel: string;
  /** The ingredient label, drawn beside the findings on question and category cards. */
  facts?: OgFacts;
  /** The pairs label, drawn under the findings on the /copied/ square card. */
  pairTable?: OgPairTable;
}

export interface PageMeta {
  /** Site path of the page, with the trailing slash the build writes. */
  route: string;
  /** The page title before the site name, when the page sets it here rather than in its route. */
  title?: string;
  description: string;
  /** Site path of the page's share card. */
  imagePath: string;
  imageAlt: string;
  card: OgCard;
}

const DERIVED_SUFFIX = '수치는 AI 답변과 인용 페이지로 한 자체 계산이에요.';
const SOURCE_LINE = '출처: GenRank.com';
const ABOUT_TITLE = '계산 방법과 데이터 출처';
const NOT_FOUND_ROUTE = '/404/';
const NOT_FOUND_TITLE = '페이지를 찾을 수 없음';
const LANDING_KICKER = 'AI 답변이 인용한 페이지의 협찬·제휴 표시';

/**
 * The first description that fits a search result, from candidates written longest first; when
 * none fits, the shortest, since a cut description would end mid-sentence.
 */
export function fitDescription(candidates: readonly string[]): string {
  const fitting = candidates.find((text) => graphemeCount(text) <= DESCRIPTION_MAX_CHARS);
  if (fitting !== undefined) return fitting;
  return candidates.reduce((shortest, text) =>
    graphemeCount(text) < graphemeCount(shortest) ? text : shortest,
  );
}

function routeStem(route: string): string {
  const trimmed = route.replace(/^\/+|\/+$/g, '');
  return trimmed === '' ? 'index' : trimmed;
}

/** The share card path for a page route: `/` → `/og/index.png`, `/q/x/` → `/og/q/x.png`. */
export function ogImagePath(route: string): string {
  return `${OG_DIR}${routeStem(route)}.png`;
}

/** The square card path of a page: `/q/x/` → `/og/q/x.square.png`. */
export function ogSquarePath(route: string): string {
  return `${OG_DIR}${routeStem(route)}${SQUARE_SUFFIX}.png`;
}

/**
 * The text with no ASCII quote marks: a quoted span becomes 「…」 and a lone mark its typographic
 * form. A quote mark inside an attribute value ends the value for the many simple readers that
 * match `content="…"` or `content='…'` with a regex, which then see an empty or cut description.
 */
export function withoutAsciiQuotes(text: string): string {
  return text
    .replace(/(?<![\p{L}\p{N}])'([^'\n]*)'/gu, '「$1」')
    .replace(/"([^"\n]*)"/gu, '「$1」')
    .replaceAll("'", '\u2019')
    .replaceAll('"', '\u201d');
}

function plainCard(card: OgCard): OgCard {
  return {
    ...card,
    kicker: withoutAsciiQuotes(card.kicker),
    title: withoutAsciiQuotes(card.title),
    leads: card.leads.map(withoutAsciiQuotes),
  };
}

function meta(route: string, rawDescription: string, rawCard: OgCard): PageMeta {
  const description = withoutAsciiQuotes(rawDescription);
  const card = plainCard(rawCard);
  const rows = card.facts?.lines.map((line) => `${line.name} ${line.count}`).join(', ');
  return {
    route,
    description,
    imagePath: ogImagePath(route),
    imageAlt: `${card.title}: ${card.leads.join(' ')}${rows === undefined ? '' : ` (${rows})`}`,
    card,
  };
}

function cardFacts(input: {
  totalNote: string;
  unitHead: string;
  week: string;
  pagesCited: number;
  rows: readonly LabelRow[];
  copiedPairs: number;
  stalePages?: number;
  sources?: QuestionLabel['sources'];
}): OgFacts {
  return {
    totalNote: input.totalNote,
    unitHead: input.unitHead,
    pagesCited: input.pagesCited,
    lines: factsLines(input),
    noteLead: factsNoteLead(input.pagesCited),
  };
}

function questionFacts(label: QuestionLabel): OgFacts {
  return cardFacts({
    totalNote: `AI 답변 ${String(label.answers.length)}개`,
    unitHead: '질문 하나당',
    week: label.week,
    pagesCited: label.pagesCited,
    rows: label.rows,
    copiedPairs: label.copiedPairs,
    stalePages: label.stalePages,
    sources: label.sources,
  });
}

// Only the "N개 중 적어도 K개" sentence keeps "적어도"; every other lower bound reads "최소".
function atLeast(count: number): string {
  return count === 0 ? '0개가' : `적어도 ${String(count)}개가`;
}

function minimumCount(count: number): string {
  return count === 0 ? '0개' : `${MINIMUM} ${String(count)}개`;
}

function disclosedPages(rows: readonly LabelRow[]): number {
  return rows.find((row) => row.labelClass === 'disclosed')?.pages ?? 0;
}

// The result definition stays in the title: with it the description would run past what a search
// result shows, so the description carries the finding's numbers instead.
function landingDescription(leads: readonly string[]): string {
  const [first = ''] = leads;
  return fitDescription([`${leads.join(' ')} ${DERIVED_SUFFIX}`, `${first} ${DERIVED_SUFFIX}`]);
}

/**
 * The landing card's second fact: the edition-wide count of answers whose text holds no disclosure
 * word, else the finding's category count.
 */
function landingSecondLead(headline: SiteAudit['headline'], partLead: string | null): string[] {
  const silent = silentAllLine(headline.answersSilentOnDisclosure);
  if (silent !== null && fitsLead(silent)) return [silent];
  return partLead === null ? [] : [partLead];
}

/**
 * The landing's title, description and card. With a chip they state what the first screen leads
 * with, the first chip's question and its count, so a share preview and the screen it opens agree;
 * the title names the act the first screen's h1 asks for.
 */
export function landingMeta(site: DerivedSite, audit: SiteAudit | undefined): PageMeta {
  if (audit === undefined) {
    return meta(
      '/',
      `${SITE_NAME}: AI 답변이 인용한 페이지의 협찬·제휴 표시를 질문마다 보여 줘요.`,
      {
        kicker: LANDING_KICKER,
        title: SITE_NAME,
        leads: ['이번 에디션의 성분표는 아직 없어요.'],
        isDerived: false,
        editionLabel: site.manifest.editionLabel,
      },
    );
  }
  const chip = landingChips(audit)[0];
  return chip === undefined ? landingFindingMeta(audit) : landingChipMeta(audit, chip);
}

/** The first chip's count as its result prints it: "인용 페이지 N곳 중 최소 M곳에 …". */
function chipCountLine(chip: LandingChip): string {
  const { n, k } = chip.question.counts.disclosedPages;
  return `인용 페이지 ${String(n)}곳 중 ${floorCount(k, '곳')}에 협찬·제휴 표시가 있어요.`;
}

/**
 * The two-brand row of the first chip's result as one sentence, in the h1's words, counts only;
 * null when the answers name no brand or every count is 0, since "0곳, 0곳" tells a reader of a
 * share preview nothing the first sentence does not.
 */
export function chipBrandsLine(chip: LandingChip): string | null {
  const brands = leadBrands(chip.question);
  if (brands === null) return null;
  if (brands.brands.every((brand) => brand.noTextLabel === 0)) return null;
  const counts = brands.brands.map((brand) => `${String(brand.noTextLabel)}곳`).join(', ');
  const which = brands.brands.length === 1 ? '브랜드가' : '두 브랜드가';
  return `표시 있는 글과 자기 페이지를 빼면 AI가 가장 많이 말한 ${which} 나오는 인용 페이지는 ${counts}이에요.`;
}

function landingChipMeta(audit: SiteAudit, chip: LandingChip): PageMeta {
  return findSources(chip.question, null).length > 0
    ? landingFindMeta(audit, chip)
    : landingCountMeta(audit, chip);
}

/**
 * The landing when the first chip's result has a page to look for a line on: the act the first
 * screen asks for, then the chip's count, so the preview says what the visitor will do there.
 */
function landingFindMeta(audit: SiteAudit, chip: LandingChip): PageMeta {
  const count = chipCountLine(chip);
  const countLead = `「${chip.question.questionText}」 질문의 ${count}`;
  const asked = `${SITE_NAME}: ${FIND_ACT_LINE} ${countLead}`;
  return {
    ...meta(
      '/',
      fitDescription([
        `${asked} ${DERIVED_SUFFIX} ${SOURCE_LINE}`,
        `${withOwnCalculation(asked)} ${SOURCE_LINE}`,
        `${SITE_NAME}: ${FIND_ACT_LINE} ${withOwnCalculation(count)} ${SOURCE_LINE}`,
      ]),
      {
        kicker: LANDING_KICKER,
        title: SITE_NAME,
        leads: [FIND_ACT_LINE, fitsLead(countLead) ? countLead : count],
        isDerived: true,
        editionLabel: editionLabelFor(audit.week),
      },
    ),
    title: LANDING_TITLE,
  };
}

/** The landing when no chip page has a line to look for: the chip's count and two-brand row. */
function landingCountMeta(audit: SiteAudit, chip: LandingChip): PageMeta {
  const question = chip.question.questionText;
  const count = chipCountLine(chip);
  const brandsLine = chipBrandsLine(chip);
  const countLead = `「${question}」 질문의 ${count}`;
  const brandsLead = brandsLine !== null && fitsLead(brandsLine) ? brandsLine : null;
  const leads = [fitsLead(countLead) ? countLead : count, brandsLead ?? `${LEAD_BRANDS_CAUTION}.`];
  const asked = `${SITE_NAME}: ${countLead}`;
  return {
    ...meta(
      '/',
      fitDescription([
        ...(brandsLine === null
          ? []
          : [
              `${asked} ${brandsLine} ${DERIVED_SUFFIX} ${SOURCE_LINE}`,
              `${asked} ${brandsLine.replace(/\.$/u, '')}(자체 계산). ${SOURCE_LINE}`,
            ]),
        `${asked} ${DERIVED_SUFFIX} ${SOURCE_LINE}`,
        `${asked.replace(/\.$/u, '')}(자체 계산). ${SOURCE_LINE}`,
      ]),
      {
        kicker: LANDING_KICKER,
        title: SITE_NAME,
        leads,
        isDerived: true,
        editionLabel: editionLabelFor(audit.week),
      },
    ),
    title: LANDING_TITLE,
  };
}

/** The landing without a chip: the edition's finding, else its two headline counts. */
function landingFindingMeta(audit: SiteAudit): PageMeta {
  const finding = landingFinding(audit);
  const { headline } = audit;
  const leads =
    finding === undefined
      ? [
          `${answersLine(headline.answersCitingDisclosed)}가 협찬·제휴 표시가 있는 페이지를 인용했어요.`,
          `거의 같은 문장 ${pairsCount(headline.copiedPairs.total)}.`,
        ]
      : [finding.sentence, ...landingSecondLead(audit.headline, finding.partLead)];
  return {
    ...meta('/', landingDescription(leads), {
      kicker: LANDING_KICKER,
      title: SITE_NAME,
      leads,
      isDerived: true,
      editionLabel: editionLabelFor(audit.week),
    }),
    title: LANDING_TITLE,
  };
}

/** Fewest services naming the agreed brand for the agreement to lead a question's card. */
const STRONG_AGREEMENT_SERVICES = 4;
/** Most shared pages a lower bound may state and still read as few beside that many services. */
const STRONG_AGREEMENT_MAX_SHARED = 2;
/**
 * Longest word for which a card leads with the agreement rather than the pair line: about what
 * the square card's text column holds at its tightest lead size, so joined brand names
 * ("배달의민족·쿠팡이츠·요기요를") stay whole. Counted in graphemes, as if every one were as wide
 * as a Hangul syllable.
 */
const CARD_WORD_MAX_CHARS = 11;

function longestWord(text: string): number {
  return Math.max(0, ...text.split(/\s+/u).map(graphemeCount));
}

function pairedSentenceCount(label: QuestionLabel): number {
  return label.answers
    .flatMap((answer) => answer.sentences)
    .filter((sentence) => sentence.pairIds.length > 0).length;
}

/**
 * The question card's pair line. A stored pair can match no answer sentence and still count in
 * the label's "최소 N쌍" row, so "none found" waits for `copiedPairs` to be zero, and pairs that
 * no answer sentence carries are stated as the row states them.
 */
export function questionPairLine(label: QuestionLabel): string {
  if (label.copiedPairs === 0) return '인용 페이지 문장과 거의 같은 답변 문장은 찾지 못했어요.';
  const pairedSentences = pairedSentenceCount(label);
  if (pairedSentences === 0) {
    return `인용\u00a0페이지와 거의 같은 문장 ${pairsCount(label.copiedPairs)}을 찾았어요.`;
  }
  return `답변 문장 ${minimumCount(pairedSentences)}가 인용\u00a0페이지 문장과 거의 같아요.`;
}

/**
 * The agreement sentence a question's card and description carry, the one the landing prints for
 * a chip: only for an agreement the landing could show, named by enough services, whose shared
 * count is a hand-checked zero or a small lower bound, and short enough to stay a whole card lead.
 * Tied brands named by different sets of services ("…를 각각 AI 네 곳이") are left out, since no
 * one set of services agreed on them, and so are brand names too long for the square card.
 * A near-copy pair is the product's own finding, so the line takes the pair line's place only
 * when that line would say none were found, or when the shared count is a hand-checked zero.
 * Null otherwise, so the card keeps its pair line rather than state a weak or movable count.
 */
export function questionAgreementLine(
  label: QuestionLabel,
  checks: readonly ZeroCheck[],
): string | null {
  const agreement = landingAgreement(label);
  if (agreement === null || agreement.pages === 0) return null;
  if (agreement.surfaces.length < STRONG_AGREEMENT_SERVICES) return null;
  const servicesKey = agreement.surfaces.join(' ');
  if (agreement.tiedBrands.some((brand) => brand.surfaces.join(' ') !== servicesKey)) return null;
  const state = sharedState({ ...label, agreement }, checks);
  const isFew =
    state.kind === 'checked_zero' ||
    (state.kind === 'some' && state.pages <= STRONG_AGREEMENT_MAX_SHARED);
  if (!isFew) return null;
  if (state.kind !== 'checked_zero' && label.copiedPairs > 0) return null;
  const line = agreementShortLine(agreement, state);
  return fitsLead(line) && longestWord(line) <= CARD_WORD_MAX_CHARS ? line : null;
}

/**
 * A question page's description candidates, longest first. Each holds the whole question text, so
 * a long enough text leaves every one over the search-result length; the page then takes the
 * shortest rather than cut the question.
 */
export function questionDescriptionCandidates(label: QuestionLabel): string[] {
  const fact = questionRowCounts({
    pagesCited: label.pagesCited,
    disclosed: disclosedPages(label.rows),
    pairs: label.copiedPairs,
  });
  const asked = `${SITE_NAME}: 「${label.questionText}」에 AI ${String(label.answers.length)}곳이 한 답변과 그 답변이 인용한 페이지`;
  const short = `${SITE_NAME}: 「${label.questionText}」`;
  const plain = [`${asked}, ${fact}. ${DERIVED_SUFFIX}`, `${short}, ${fact}. ${DERIVED_SUFFIX}`];
  const agreement = questionAgreementLine(label, ZERO_CHECKS);
  if (agreement === null) return plain;
  return [
    `${asked}, ${fact}. ${agreement} ${DERIVED_SUFFIX}`,
    `${short}, ${fact}. ${agreement} ${DERIVED_SUFFIX}`,
    ...plain,
  ];
}

export function questionLabelMeta(
  label: QuestionLabel,
  category: Pick<CategoryAudit, 'nameKo'> | undefined,
): PageMeta {
  const count = questionCount(label);
  return meta(
    questionLabelPath(label.questionSlug),
    fitDescription(questionDescriptionCandidates(label)),
    {
      kicker: `${category === undefined ? '' : `${category.nameKo} 질문 · `}${koreanDate(label.week).replaceAll(' ', '\u00a0')}\u00a0주`,
      title: label.questionText,
      leads: [
        // The label counts every answer; this denominator counts only answers that cite a page,
        // so it names that subset to keep the two totals from reading as a contradiction.
        `인용이 있는 AI 답변 ${String(count.n)}개 중 ${atLeast(count.k)} 협찬·제휴 표시가 있는 페이지를 인용했어요.`,
        questionAgreementLine(label, ZERO_CHECKS) ?? questionPairLine(label),
      ],
      isDerived: true,
      editionLabel: editionLabelFor(label.week),
      facts: questionFacts(label),
    },
  );
}

export function categoryMeta(category: CategoryAudit): PageMeta {
  const fact = `블로그·커뮤니티 페이지 ${pageShareLine(category.blogCommunityDisclosed)}에 협찬·제휴 표시`;
  return meta(
    categoryPath(category.categoryKey),
    `${category.nameKo} 질문 ${String(category.questions)}개의 ${SITE_NAME}: ${answersLine(category.answersCitingDisclosed)}가 협찬·제휴 표시가 있는 페이지를 인용했어요. ${DERIVED_SUFFIX}`,
    {
      kicker: `${category.purchase ? '구매 분야' : '분야'} · ${editionLabelFor(category.week)}`,
      title: `${category.nameKo} 질문 ${String(category.questions)}개`,
      leads: [
        `${answersLine(category.answersCitingDisclosed)}가 협찬·제휴 표시가 있는 페이지를 인용했어요.`,
        `${fact}.`,
      ],
      isDerived: true,
      editionLabel: editionLabelFor(category.week),
      facts: cardFacts({
        totalNote: `질문 ${String(category.questions)}개`,
        unitHead: '분야 전체',
        week: category.week,
        pagesCited: category.pagesCited,
        rows: category.rows,
        copiedPairs: category.copiedPairs,
      }),
    },
  );
}

export function brandMeta(worklist: Worklist, audit: SiteAudit | undefined): PageMeta {
  const rows = recommendedQuestions(worklist, audit);
  const labelled = rows.filter((row) => row.label !== undefined).length;
  const fact = `이름이 나온 질문 ${String(rows.length)}개, 그중 성분표가 있는 질문 ${String(labelled)}개`;
  const citing = rows.filter(
    (row) => row.label !== undefined && row.label.counts.answersCitingDisclosed.k > 0,
  ).length;
  return meta(
    brandPath(worklist),
    fitDescription([
      `${worklist.category.nameKo} 질문 가운데 AI 답변에 ${worklist.brand.name}의 이름이 나온 질문과 그 인용 페이지의 ${SITE_NAME}. ${DERIVED_SUFFIX}`,
      `${worklist.category.nameKo} 질문 중 AI 답변에 ${worklist.brand.name}의 이름이 나온 질문. ${DERIVED_SUFFIX}`,
      `${worklist.category.nameKo} · ${worklist.brand.name}`,
    ]),
    {
      kicker: `${SITE_NAME} · ${worklist.category.nameKo}`,
      title: brandPageTitle(worklist.brand.name),
      leads: [
        `${fact}.`,
        `협찬·제휴 표시가 있는 페이지를 인용한 답변이 있는 질문 ${minimumCount(citing)}.`,
      ],
      isDerived: true,
      editionLabel: editionLabelFor(worklist.window.toWeek),
    },
  );
}

export function aboutMeta(site: DerivedSite, audit: SiteAudit | undefined): PageMeta {
  const fact = '협찬·제휴 표시 규칙, 거의 같은 문장 찾기, 협찬 빼고 보기의 기준';
  return meta(
    ABOUT_PATH,
    `${SITE_NAME}의 계산 방법: ${fact}, 읽지 못하는 것, 데이터 출처와 이용 범위를 설명해요.`,
    {
      kicker: SITE_NAME,
      title: ABOUT_TITLE,
      leads: [`${fact}.`, '이미지로 된 표시와 열리지 않는 페이지는 읽지 못해, 모든 수는 최소예요.'],
      isDerived: false,
      editionLabel: audit === undefined ? site.manifest.editionLabel : editionLabelFor(audit.week),
    },
  );
}

function statusStateLabel(state: Exclude<EditionState, 'sample'>, ageDays: number): string {
  switch (state) {
    case 'ended':
      return '수집 종료';
    case 'stale':
      return '더 새로운 에디션 미반영';
    case 'overdue':
      return `갱신 지연 (${String(ageDays)}일)`;
    case 'current':
      return '최신';
  }
}

export function statusMeta(
  site: DerivedSite,
  finalWeek: string | null = FINAL_EDITION_WEEK,
): PageMeta {
  const { manifest } = site;
  const age = editionAgeDays(manifest.latestWeek, new Date(manifest.generatedAt));
  const pageState = editionState(manifest, finalWeek);
  // Sample dates are not a real collection, so the final-week setting does not apply to them and
  // the card keeps the late or current label their dates give.
  const notice = pageState === 'sample' ? editionNotice(manifest, null) : pageState;
  const state = statusStateLabel(notice === 'band' ? 'current' : notice, age);
  const fact = `${state} · 실행 ${manifest.provenance.runId.slice(0, 8)} · ${editionResponsesLine(manifest.provenance.requestCount)}.`;
  return meta(
    STATUS_PATH,
    `${SITE_NAME}의 ${manifest.editionLabel} 데이터 상태: ${state}. 수집 시각, API 요청 수, 요청 한도 초과와 서버 오류 기록, 빠진 주, 인용 페이지 확인 여부를 적었어요.`,
    {
      kicker: SITE_NAME,
      title: STATUS_TITLE,
      leads: [fact, `수집 시각 ${kstDateTime(manifest.provenance.fetchedAt)}.`],
      isDerived: false,
      editionLabel: manifest.editionLabel,
    },
  );
}

export function changesMeta(site: DerivedSite, audit: SiteAudit | undefined): PageMeta {
  const editionLabel =
    audit === undefined ? site.manifest.editionLabel : editionLabelFor(audit.week);
  if (audit === undefined) {
    return meta(CHANGES_PATH, `${SITE_NAME}: 지난 에디션과 비교해 바뀐 질문 목록이에요.`, {
      kicker: SITE_NAME,
      title: CHANGES_TITLE,
      leads: ['아직 비교할 에디션이 없어요.'],
      isDerived: false,
      editionLabel,
    });
  }
  const summary = changesSummary(audit);
  return meta(CHANGES_PATH, changesDescription(editionLabel, summary), {
    kicker: `${SITE_NAME} · ${editionLabel}`,
    title: CHANGES_TITLE,
    leads: changesCardLeads(summary, audit.headline),
    isDerived: true,
    editionLabel,
  });
}

/** The /changes/ description: the edition it compares, then as much of the page's lede as fits. */
function changesDescription(editionLabel: string, summary: ChangesSummary): string {
  const changed = `질문 ${String(summary.questions)}개 중 ${String(summary.changed)}개에서 협찬·제휴 표시가 있는 인용 페이지나 답변이 바뀌었어요.`;
  const direction = `찾은 표시 페이지가 늘어난 질문 ${String(summary.more)}개, 줄어든 질문 ${String(summary.fewer)}개예요.`;
  return fitDescription([
    `${SITE_NAME} ${editionLabel}: ${changesLede(summary)} ${DERIVED_SUFFIX}`,
    `${SITE_NAME} ${editionLabel}: ${changed} ${direction} ${DERIVED_SUFFIX}`,
    `${SITE_NAME} ${editionLabel}: ${changed} ${DERIVED_SUFFIX}`,
  ]);
}

/**
 * The /copied/ page's title, description and card: the count of pairs on disclosed pages, then
 * the strongest pair by its question and similarity. The card keeps to counts and question text,
 * as every card does; the sentences themselves are on the page.
 */
export function copiedMeta(site: DerivedSite, audit: SiteAudit | undefined): PageMeta {
  const editionLabel =
    audit === undefined ? site.manifest.editionLabel : editionLabelFor(audit.week);
  const kicker = COPIED_KICKER;
  const page = (description: string, leads: string[], isDerived: boolean): PageMeta => ({
    ...meta(COPIED_PATH, description, {
      kicker,
      title: COPIED_TITLE,
      leads,
      isDerived,
      editionLabel,
    }),
    title: COPIED_TITLE,
  });
  if (audit === undefined) {
    return page(
      `${SITE_NAME}: 협찬·제휴 표시가 있는 인용 페이지의 문장과 거의 같은 AI 답변 문장을 모아 보여 줘요.`,
      ['이번 에디션의 성분표는 아직 없어요.'],
      false,
    );
  }
  const entries = disclosedPairEntries(audit);
  const [strongest] = entries;
  if (strongest === undefined) {
    const none = `${editionLabel}에는 협찬·제휴 표시가 있는 인용 페이지 문장과 거의 같은 AI 답변 문장을 찾지 못했어요.`;
    return page(
      `${SITE_NAME}: ${none} 답변 문장과 그 답변이 인용한 페이지의 문장을 글자 3개 단위로 견줬어요. ${DERIVED_SUFFIX}`,
      [none, '답변 문장과 인용 페이지 문장을 글자 3개 단위로 견줬어요.'],
      true,
    );
  }
  const count = `질문 ${String(copiedQuestionCount(entries))}개에서 ${pairsCount(entries.length)}을 찾았어요.`;
  const strongLine = strongestPairLine(strongest);
  const cardLine = strongestPairCardLine(strongest);
  const strongLead = fitsLead(cardLine) ? cardLine : strongestPairCardShort(strongest);
  const found = `${SITE_NAME}: ${editionLabel} AI 답변에서 협찬·제휴 표시가 있는 인용 페이지 문장과 거의 같은 답변 문장 ${pairsCount(entries.length)}을 찾았어요.`;
  return page(
    fitDescription([
      `${found} ${strongLine} ${DERIVED_SUFFIX}`,
      `${withOwnCalculation(found)} ${strongLine}`,
      `${found} ${strongestPairShort(strongest)} ${DERIVED_SUFFIX}`,
      `${found} ${DERIVED_SUFFIX}`,
    ]),
    [count, strongLead],
    true,
  );
}

/** A sentence ending in "요." labelled in place as our calculation: "…찾았어요(자체 계산).". */
function withOwnCalculation(sentence: string): string {
  return sentence.replace(/요\.$/u, '요(자체 계산).');
}

/** Whether the card draws `text` as a lead without cutting it, counted as the card counts. */
export function fitsLead(text: string): boolean {
  return graphemeCount(text) <= LEAD_MAX_CHARS;
}

/**
 * The /changes/ card's leads: the page's lede and edition line are too long for a card lead, and
 * a cut one ends mid-sentence, so the card gets shorter whole sentences. The previous edition's
 * count is dropped when the sentence would not fit with it.
 */
export function changesCardLeads(
  summary: ChangesSummary,
  headline: SiteAudit['headline'],
): string[] {
  const changed = `질문 ${String(summary.questions)}개 중 ${String(summary.changed)}개에서 협찬·제휴 표시가 있는 인용 페이지나 답변이 바뀌었어요.`;
  const { n, k } = headline.answersCitingDisclosed;
  // "최소", as the page's own edition line writes these counts.
  const now = `인용이 있는 AI 답변 ${String(n)}개 중 ${minimumCount(k)}가 협찬·제휴 표시가 있는 페이지를 인용했어요.`;
  const before = headline.previous?.answersCitingDisclosed;
  const withBefore =
    before === undefined
      ? now
      : `${now} 지난 에디션에는 ${String(before.n)}개 중 ${minimumCount(before.k)}였어요.`;
  return [changed, fitsLead(withBefore) ? withBefore : now];
}

/** The 404 page has no data of its own, so its card says what it is and where the labels are. */
export function notFoundMeta(site: DerivedSite, audit: SiteAudit | undefined): PageMeta {
  const editionLabel =
    audit === undefined ? site.manifest.editionLabel : editionLabelFor(audit.week);
  const questions = audit?.questions.length ?? 0;
  const whereLead =
    questions === 0
      ? '이번 에디션의 성분표는 아직 없어요.'
      : `질문 ${String(questions)}개의 성분표는 처음 화면에서 이름으로 찾을 수 있어요.`;
  return {
    ...meta(
      NOT_FOUND_ROUTE,
      `없는 주소예요. ${SITE_NAME}에서 질문이나 카테고리 이름으로 찾아보세요.`,
      {
        kicker: SITE_NAME,
        title: NOT_FOUND_TITLE,
        leads: ['주소가 바뀌었거나 없는 페이지예요.', whereLead],
        isDerived: questions > 0,
        editionLabel,
      },
    ),
    title: NOT_FOUND_TITLE,
  };
}

/**
 * The /genrank-cited/ page: the focus surface's count in the latest edition and in the first stored
 * one, or a plain description when the site has no such block.
 */
export function genrankCitedMeta(site: DerivedSite): PageMeta {
  const cited = site.genrankCited;
  const editionLabel =
    cited === undefined ? site.manifest.editionLabel : editionLabelFor(cited.week);
  const leads = cited === undefined ? [] : citedCardLeads(cited, site.surfaces);
  const about = 'AI 답변이 GenRank.com 페이지를 인용한 횟수를 에디션마다 셌어요.';
  if (leads.length === 0) {
    return meta(GENRANK_CITED_PATH, `${SITE_NAME}: ${about}`, {
      kicker: SITE_NAME,
      title: GENRANK_CITED_TITLE,
      leads: [about],
      isDerived: false,
      editionLabel,
    });
  }
  return meta(
    GENRANK_CITED_PATH,
    fitDescription([
      `${SITE_NAME} ${editionLabel}: ${leads.join(' ')} ${about} ${DERIVED_SUFFIX}`,
      `${SITE_NAME} ${editionLabel}: ${leads.join(' ')} ${DERIVED_SUFFIX}`,
      `${SITE_NAME} ${editionLabel}: ${withOwnCalculation(leads[0] ?? about)}`,
    ]),
    {
      kicker: `${SITE_NAME} · ${editionLabel}`,
      title: GENRANK_CITED_TITLE,
      leads,
      isDerived: true,
      editionLabel,
    },
  );
}

/** The /one-list/ page: the edition count of answers whose whole list sits on one cited page. */
export function oneListMeta(site: DerivedSite, audit: SiteAudit | undefined): PageMeta {
  const editionLabel =
    audit === undefined ? site.manifest.editionLabel : editionLabelFor(audit.week);
  const page = (description: string, leads: string[], isDerived: boolean): PageMeta => ({
    ...meta(ONE_LIST_PATH, description, {
      kicker: `${SITE_NAME} · ${editionLabel}`,
      title: ONE_LIST_TITLE,
      leads,
      isDerived,
      editionLabel,
    }),
    title: ONE_LIST_TITLE,
  });
  if (audit === undefined) {
    return page(
      `${SITE_NAME}: AI 답변이 꼽은 브랜드가 그 답변이 인용한 글 한 편에 모두 나오는 경우를 모아 보여 줘요.`,
      ['이번 에디션의 성분표는 아직 없어요.'],
      false,
    );
  }
  const count = oneListCount(audit.questions, routeCases(audit.questions, ONE_LIST_CHECKS));
  const lede = oneListLede(editionLabel, count);
  return page(
    fitDescription([`${SITE_NAME}: ${lede} 출처: GenRank.com`, `${SITE_NAME}: ${lede}`, lede]),
    oneListCardLeads(count),
    true,
  );
}

/** Every page that gets its own share card, in build order. */
export function allPageMeta(site: DerivedSite, audit: SiteAudit | undefined): PageMeta[] {
  return [
    landingMeta(site, audit),
    aboutMeta(site, audit),
    statusMeta(site),
    changesMeta(site, audit),
    copiedMeta(site, audit),
    notFoundMeta(site, audit),
    genrankCitedMeta(site),
    oneListMeta(site, audit),
    ...(audit?.categories ?? []).map(categoryMeta),
    ...(audit?.questions ?? []).map((label) =>
      questionLabelMeta(
        label,
        audit?.categories.find((item) => item.categoryKey === label.categoryKey),
      ),
    ),
    ...site.worklists.map((worklist) => brandMeta(worklist, audit)),
  ];
}

/** More questions than this and the last row of the /copied/ square sums the rest. */
export const COPIED_CARD_MAX_ROWS = 5;

function pairRowValue(pairs: number, topSimilarity: string): string {
  return `${pairsCount(pairs)} · ${topSimilarity}`;
}

/**
 * The /copied/ square card's label, or undefined when there is no pair to list. Past the row cap
 * the remaining questions share one row, so the rows still add up to the total.
 */
export function copiedPairTable(audit: SiteAudit | undefined): OgPairTable | undefined {
  if (audit === undefined) return undefined;
  const entries = disclosedPairEntries(audit);
  if (entries.length === 0) return undefined;
  const all = copiedQuestionRows(entries);
  const shown: CopiedQuestionRow[] =
    all.length <= COPIED_CARD_MAX_ROWS ? all : all.slice(0, COPIED_CARD_MAX_ROWS - 1);
  const rest = all.slice(shown.length);
  const rows = shown.map((row) => ({
    question: row.questionText,
    value: pairRowValue(row.pairs, row.topSimilarity),
  }));
  const [restTop] = rest;
  if (restTop !== undefined) {
    rows.push({
      question: `다른 질문 ${String(rest.length)}개`,
      value: pairRowValue(
        rest.reduce((sum, row) => sum + row.pairs, 0),
        restTop.topSimilarity,
      ),
    });
  }
  return {
    totalNote: '거의 같은 문장',
    total: pairsCount(entries.length),
    rows,
    note: COPIED_SIMILARITY_NOTE,
  };
}

/** The square cards: one per question page and one for /copied/, the same cards as the wide ones. */
export function squareCards(
  site: DerivedSite,
  audit: SiteAudit | undefined,
): { imagePath: string; card: OgCard }[] {
  const questions = (audit?.questions ?? []).map((label) => {
    const { route, card } = questionLabelMeta(
      label,
      audit?.categories.find((item) => item.categoryKey === label.categoryKey),
    );
    return { imagePath: ogSquarePath(route), card };
  });
  const copied = copiedMeta(site, audit);
  const pairTable = copiedPairTable(audit);
  const copiedCard = pairTable === undefined ? copied.card : { ...copied.card, pairTable };
  return [...questions, { imagePath: ogSquarePath(copied.route), card: copiedCard }];
}
