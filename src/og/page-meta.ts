/*
 * Per-page title, description and share-card content, from the derived site only. The pages read
 * their <meta> tags here and the og image endpoint draws its cards from the same values, so a
 * page's preview text and picture always describe the same data. Cards carry counts and question
 * text only, never answer text.
 */
import {
  AUDIT_LABEL_TEXT_KO,
  type CategoryAudit,
  type DerivedSite,
  type LabelRow,
  type QuestionLabel,
  type SiteAudit,
  type Worklist,
} from '@contracts/types.ts';
import { STATUS_TITLE, editionLabelFor, runRequestsLine } from '../components/copy.ts';
import { editionAgeDays, isEditionOverdue } from '../components/data-status.ts';
import {
  brandPath,
  categoryPath,
  questionLabelPath,
  recommendedQuestions,
} from '../components/audit-data.ts';
import {
  SITE_NAME,
  answersLine,
  brandPageTitle,
  pageShareLine,
  pairsCount,
  pagesCitedLine,
  questionRowCounts,
} from '../components/label-copy.ts';
import { ABOUT_PATH, STATUS_PATH } from '../components/site-data.ts';

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;
export const OG_DIR = '/og/';

/** One line of the label drawn on a card. */
export interface OgLabelRow {
  text: string;
  value: string;
}

/** What one share card shows; every field is plain text from the derived site. */
export interface OgCard {
  /** Small line above the title: the page kind and its context. */
  kicker: string;
  title: string;
  /** The page's key fact, one sentence. */
  fact: string;
  /** Whether `fact` holds our own calculation, which the card then labels. */
  isDerived: boolean;
  editionLabel: string;
  /** The ingredient label, drawn as a small table on question and category cards. */
  rows?: OgLabelRow[];
  /** "인용 페이지 N개" under the title of a label card, so n is stated, not left to the row sum. */
  pagesLine?: string;
}

export interface PageMeta {
  /** Site path of the page, with the trailing slash the build writes. */
  route: string;
  description: string;
  /** Site path of the page's share card. */
  imagePath: string;
  imageAlt: string;
  card: OgCard;
}

const DERIVED_SUFFIX = '수치는 GenRank.com 답변과 인용 페이지로 한 자체 계산이에요.';
const ABOUT_TITLE = '계산 방법과 데이터 출처';
const NOT_FOUND_ROUTE = '/404/';
const LANDING_KICKER = 'AI 답변이 인용한 페이지의 협찬·제휴 표시';

/** The share card path for a page route: `/` → `/og/index.png`, `/q/x/` → `/og/q/x.png`. */
export function ogImagePath(route: string): string {
  const trimmed = route.replace(/^\/+|\/+$/g, '');
  return `${OG_DIR}${trimmed === '' ? 'index' : trimmed}.png`;
}

function meta(route: string, description: string, card: OgCard): PageMeta {
  const rows = card.rows?.map((row) => `${row.text} ${row.value}`).join(', ');
  return {
    route,
    description,
    imagePath: ogImagePath(route),
    imageAlt: `${card.title}: ${card.fact}${rows === undefined ? '' : ` (${rows})`}`,
    card,
  };
}

function labelRows(rows: readonly LabelRow[], copiedPairs: number): OgLabelRow[] {
  return [
    ...rows.map((row) => ({
      text: AUDIT_LABEL_TEXT_KO[row.labelClass],
      value: `${String(row.pages)}개`,
    })),
    { text: '답변 문장과 거의 같은 문장', value: pairsCount(copiedPairs) },
  ];
}

function disclosedPages(rows: readonly LabelRow[]): number {
  return rows.find((row) => row.labelClass === 'disclosed')?.pages ?? 0;
}

export function landingMeta(site: DerivedSite, audit: SiteAudit | undefined): PageMeta {
  if (audit === undefined) {
    return meta(
      '/',
      `${SITE_NAME}: AI 답변이 인용한 페이지의 협찬·제휴 표시를 질문마다 보여 줘요.`,
      {
        kicker: LANDING_KICKER,
        title: SITE_NAME,
        fact: '이번 에디션의 성분표는 아직 없어요',
        isDerived: false,
        editionLabel: site.manifest.editionLabel,
      },
    );
  }
  const { headline } = audit;
  const fact = `${answersLine(headline.answersCitingDisclosed)}가 협찬·제휴 표시가 있는 페이지를 인용 · 거의 같은 문장 ${pairsCount(headline.copiedPairs.total)}`;
  return meta(
    '/',
    `${SITE_NAME}: ${fact}. 질문마다 AI 답변 문장과 인용 페이지, 협찬 빼고 보기를 보여 줘요. ${DERIVED_SUFFIX}`,
    {
      kicker: LANDING_KICKER,
      title: SITE_NAME,
      fact,
      isDerived: true,
      editionLabel: editionLabelFor(audit.week),
    },
  );
}

export function questionLabelMeta(
  label: QuestionLabel,
  category: Pick<CategoryAudit, 'nameKo'> | undefined,
): PageMeta {
  const fact = questionRowCounts({
    pagesCited: label.pagesCited,
    disclosed: disclosedPages(label.rows),
    pairs: label.copiedPairs,
  });
  return meta(
    questionLabelPath(label.questionSlug),
    `「${label.questionText}」에 AI ${String(label.answers.length)}곳이 한 답변과 그 답변이 인용한 페이지의 ${SITE_NAME}: ${fact}. ${DERIVED_SUFFIX}`,
    {
      kicker: `${SITE_NAME}${category === undefined ? '' : ` · ${category.nameKo}`}`,
      title: label.questionText,
      fact,
      isDerived: true,
      editionLabel: editionLabelFor(label.week),
      rows: labelRows(label.rows, label.copiedPairs),
      pagesLine: pagesCitedLine(label.pagesCited),
    },
  );
}

export function categoryMeta(category: CategoryAudit): PageMeta {
  const fact = `블로그·커뮤니티 페이지 ${pageShareLine(category.blogCommunityDisclosed)}에 협찬·제휴 표시`;
  return meta(
    categoryPath(category.categoryKey),
    `${category.nameKo} 질문 ${String(category.questions)}개의 ${SITE_NAME}: ${answersLine(category.answersCitingDisclosed)}가 협찬·제휴 표시가 있는 페이지를 인용했어요. ${DERIVED_SUFFIX}`,
    {
      kicker: `${SITE_NAME} · 카테고리`,
      title: `${category.nameKo} 질문 ${String(category.questions)}개`,
      fact,
      isDerived: true,
      editionLabel: editionLabelFor(category.week),
      rows: labelRows(category.rows, category.copiedPairs),
      pagesLine: pagesCitedLine(category.pagesCited),
    },
  );
}

export function brandMeta(worklist: Worklist, audit: SiteAudit | undefined): PageMeta {
  const rows = recommendedQuestions(worklist, audit);
  const labelled = rows.filter((row) => row.label !== undefined).length;
  const fact = `이름이 나온 질문 ${String(rows.length)}개, 그중 성분표가 있는 질문 ${String(labelled)}개`;
  return meta(
    brandPath(worklist),
    `${worklist.category.nameKo} 질문 가운데 AI 답변에 ${worklist.brand.name}의 이름이 나온 질문과 그 인용 페이지의 ${SITE_NAME}. ${DERIVED_SUFFIX}`,
    {
      kicker: `${SITE_NAME} · ${worklist.category.nameKo}`,
      title: brandPageTitle(worklist.brand.name),
      fact,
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
      fact,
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
      fact,
      isDerived: false,
      editionLabel: manifest.editionLabel,
    },
  );
}

/** The 404 page shares the landing card: it has no data of its own. */
export function notFoundMeta(site: DerivedSite, audit: SiteAudit | undefined): PageMeta {
  return { ...landingMeta(site, audit), route: NOT_FOUND_ROUTE };
}

/** Every page that gets its own share card, in build order. */
export function allPageMeta(site: DerivedSite, audit: SiteAudit | undefined): PageMeta[] {
  return [
    landingMeta(site, audit),
    aboutMeta(site, audit),
    statusMeta(site),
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
