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
import { STATUS_TITLE, editionLabelFor, kstDateTime, runRequestsLine } from '../components/copy.ts';
import { editionAgeDays, isEditionOverdue } from '../components/data-status.ts';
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
  koreanDate,
  pageShareLine,
  pairsCount,
  questionRowCounts,
} from '../components/label-copy.ts';
import { LANDING_TITLE, landingFinding } from '../components/landing-finding.ts';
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
import { ABOUT_PATH, STATUS_PATH } from '../components/site-data.ts';

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;
/** The square card of a question page, for feeds that crop wide images. */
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
const ABOUT_TITLE = '계산 방법과 데이터 출처';
const NOT_FOUND_ROUTE = '/404/';
const NOT_FOUND_TITLE = '페이지를 찾을 수 없음';
const LANDING_KICKER = 'AI 답변이 인용한 페이지의 협찬·제휴 표시';

const graphemes = new Intl.Segmenter('ko', { granularity: 'grapheme' });

function graphemeCount(text: string): number {
  return Array.from(graphemes.segment(text)).length;
}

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

/** The square card path of a question page: `/q/x/` → `/og/q/x.square.png`. */
export function ogSquarePath(route: string): string {
  return `${OG_DIR}${routeStem(route)}${SQUARE_SUFFIX}.png`;
}

function meta(route: string, description: string, card: OgCard): PageMeta {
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
function landingSecondLead(headline: SiteAudit['headline'], partSentence: string | null): string[] {
  const silent = silentAllLine(headline.answersSilentOnDisclosure);
  if (silent !== null && fitsLead(silent)) return [silent];
  return partSentence === null ? [] : [partSentence];
}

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
  const finding = landingFinding(audit);
  const { headline } = audit;
  const leads =
    finding === undefined
      ? [
          `${answersLine(headline.answersCitingDisclosed)}가 협찬·제휴 표시가 있는 페이지를 인용했어요.`,
          `거의 같은 문장 ${pairsCount(headline.copiedPairs.total)}.`,
        ]
      : [finding.sentence, ...landingSecondLead(audit.headline, finding.partSentence)];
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
  return [
    `「${label.questionText}」에 AI ${String(label.answers.length)}곳이 한 답변과 그 답변이 인용한 페이지의 ${SITE_NAME}: ${fact}. ${DERIVED_SUFFIX}`,
    `「${label.questionText}」의 ${SITE_NAME}: ${fact}. ${DERIVED_SUFFIX}`,
  ];
}

export function questionLabelMeta(
  label: QuestionLabel,
  category: Pick<CategoryAudit, 'nameKo'> | undefined,
): PageMeta {
  const count = questionCount(label);
  const pairedSentences = label.answers
    .flatMap((answer) => answer.sentences)
    .filter((sentence) => sentence.pairIds.length > 0).length;
  return meta(
    questionLabelPath(label.questionSlug),
    fitDescription(questionDescriptionCandidates(label)),
    {
      kicker: `${category === undefined ? '' : `${category.nameKo} 질문 · `}${koreanDate(label.week)} 주`,
      title: label.questionText,
      leads: [
        // The label counts every answer; this denominator counts only answers that cite a page,
        // so it names that subset to keep the two totals from reading as a contradiction.
        `인용이 있는 AI 답변 ${String(count.n)}개 중 ${atLeast(count.k)} 협찬·제휴 표시가 있는 페이지를 인용했어요.`,
        pairedSentences === 0
          ? '인용 페이지 문장과 거의 같은 답변 문장은 찾지 못했어요.'
          : `답변 문장 ${minimumCount(pairedSentences)}가 인용\u00a0페이지 문장과 거의 같아요.`,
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

export function statusMeta(site: DerivedSite): PageMeta {
  const { manifest } = site;
  const madeAt = new Date(manifest.generatedAt);
  const age = editionAgeDays(manifest.latestWeek, madeAt);
  const state =
    manifest.newerRunAtBuild !== null
      ? '더 새로운 에디션 미반영'
      : isEditionOverdue(manifest.latestWeek, madeAt)
        ? `갱신 지연 (${String(age)}일)`
        : '최신';
  const fact = `${state} · 실행 ${manifest.provenance.runId.slice(0, 8)} · ${runRequestsLine(manifest.provenance.requestCount)}`;
  return meta(
    STATUS_PATH,
    `${manifest.editionLabel} 데이터의 상태: ${state}. 수집 시각, API 요청 수, 요청 한도 초과와 서버 오류 기록, 빠진 주, 인용 페이지 확인 여부를 적었어요.`,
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
    `${editionLabel}: ${changesLede(summary)} ${DERIVED_SUFFIX}`,
    `${editionLabel}: ${changed} ${direction} ${DERIVED_SUFFIX}`,
    `${editionLabel}: ${changed} ${DERIVED_SUFFIX}`,
  ]);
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

/** Every page that gets its own share card, in build order. */
export function allPageMeta(site: DerivedSite, audit: SiteAudit | undefined): PageMeta[] {
  return [
    landingMeta(site, audit),
    aboutMeta(site, audit),
    statusMeta(site),
    changesMeta(site, audit),
    notFoundMeta(site, audit),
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

/** The square cards: one per question page, the same card as its wide one. */
export function squareCards(audit: SiteAudit | undefined): { imagePath: string; card: OgCard }[] {
  return (audit?.questions ?? []).map((label) => {
    const { route, card } = questionLabelMeta(
      label,
      audit?.categories.find((item) => item.categoryKey === label.categoryKey),
    );
    return { imagePath: ogSquarePath(route), card };
  });
}
