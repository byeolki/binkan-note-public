/*
 * Per-page title, description and share-card content, from the derived site only. The pages read
 * their <meta> tags here and the og image endpoint draws its cards from the same values, so a
 * page's preview text and picture always describe the same data.
 */
import type { DerivedSite, MentionGridRow, Worklist } from '@contracts/types.ts';
import { blankQuestions } from '../components/chips.ts';
import {
  BRANDS_TITLE,
  CHECKLIST_TITLE,
  GAP_VERDICT,
  STATUS_TITLE,
  HEADLINE,
  SITE_TAGLINE,
  bigNumberLine,
  checklistFindingLine,
  editionLabelFor,
  rankLine,
  runRequestsLine,
  subHeadline,
} from '../components/copy.ts';
import { editionAgeDays, isEditionOverdue } from '../components/data-status.ts';
import {
  ABOUT_PATH,
  BRANDS_PATH,
  STATUS_PATH,
  actionsPath,
  auditPath,
  coveredByCategory,
  featuredWorklist,
  questionPath,
} from '../components/site-data.ts';

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;
export const OG_DIR = '/og/';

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

const DERIVED_SUFFIX = '수치는 GenRank.com 데이터로 한 자체 계산이에요.';
const ABOUT_TITLE = '계산 방법과 데이터 출처';
const NOT_FOUND_ROUTE = '/404/';

/** The share card path for a page route: `/` → `/og/index.png`, `/b/x/y/` → `/og/b/x/y.png`. */
export function ogImagePath(route: string): string {
  const trimmed = route.replace(/^\/+|\/+$/g, '');
  return `${OG_DIR}${trimmed === '' ? 'index' : trimmed}.png`;
}

function meta(route: string, description: string, card: OgCard): PageMeta {
  return {
    route,
    description,
    imagePath: ogImagePath(route),
    imageAlt: `${card.title}: ${card.fact}`,
    card,
  };
}

export function landingMeta(site: DerivedSite): PageMeta {
  const featured = featuredWorklist(site);
  const categories = coveredByCategory(site).length;
  const tally = blankQuestions(featured, featured.window.toWeek);
  const brand = featured.brand.name;
  const fact = `${brand} 사례: ${bigNumberLine({ blank: tally.blank, total: tally.total, brand })}`;
  return meta('/', subHeadline(site.surfaces.length), {
    kicker: `${SITE_TAGLINE} · ${String(categories)}카테고리 ${String(site.brands.length)}브랜드`,
    title: HEADLINE,
    fact,
    isDerived: true,
    editionLabel: site.manifest.editionLabel,
  });
}

export function auditMeta(site: DerivedSite, worklist: Worklist): PageMeta {
  const { brand, category } = worklist;
  const tally = blankQuestions(worklist, worklist.window.toWeek);
  const fact = bigNumberLine({ blank: tally.blank, total: tally.total, brand: brand.name });
  const rank = rankLine(category.rank, category.totalRanked).rank;
  return meta(
    auditPath(worklist),
    `${brand.name}, ${category.nameKo}: ${fact}. AI ${String(site.surfaces.length)}곳의 답변과 인용 페이지, 할 수 있는 일을 정리했어요. ${DERIVED_SUFFIX}`,
    {
      kicker: `${category.nameKo} · GenRank 순위 ${rank}`,
      title: `${brand.name} 감사`,
      fact,
      isDerived: true,
      editionLabel: editionLabelFor(worklist.window.toWeek),
    },
  );
}

function questionFact(worklist: Worklist, row: MentionGridRow): string {
  const brand = worklist.brand.name;
  const gap = worklist.gaps.find((item) => item.question.slug === row.questionSlug);
  if (gap === undefined) return `${brand}: 이 질문에서는 경쟁사와 견줘 격차로 볼 차이가 없어요`;
  const { brandRate, benchmark } = gap;
  return `${GAP_VERDICT[gap.verdict]}: ${brand} 답변 ${String(brandRate.n)}개 중 ${String(brandRate.k)}개, 비교 브랜드 ${String(benchmark.rate.n)}개 중 ${String(benchmark.rate.k)}개`;
}

export function questionMeta(site: DerivedSite, worklist: Worklist, row: MentionGridRow): PageMeta {
  const fact = questionFact(worklist, row);
  return meta(
    questionPath(worklist, row.questionSlug),
    `「${row.questionText}」에 AI ${String(site.surfaces.length)}곳이 4주 동안 한 답변: ${fact}. ${DERIVED_SUFFIX}`,
    {
      kicker: `${worklist.brand.name} 질문 감사 · ${worklist.category.nameKo}`,
      title: row.questionText,
      fact,
      isDerived: true,
      editionLabel: editionLabelFor(worklist.window.toWeek),
    },
  );
}

export function actionsMeta(worklist: Worklist): PageMeta {
  const fact = checklistFindingLine(worklist);
  return meta(
    actionsPath(worklist),
    `${worklist.brand.name}, ${worklist.category.nameKo} ${CHECKLIST_TITLE}: ${fact}`,
    {
      kicker: `${worklist.brand.name}, ${worklist.category.nameKo}`,
      title: `${CHECKLIST_TITLE} 체크리스트`,
      fact,
      isDerived: true,
      editionLabel: editionLabelFor(worklist.window.toWeek),
    },
  );
}

export function brandsMeta(site: DerivedSite): PageMeta {
  const groups = coveredByCategory(site);
  const fact = `${String(groups.length)}개 카테고리, ${String(site.brands.length)}개 브랜드의 감사 화면`;
  return meta(
    BRANDS_PATH,
    `${fact}. 카테고리마다 GenRank.com 상위 브랜드를 다뤄요: ${groups.map((group) => group.nameKo).join(', ')}.`,
    {
      kicker: SITE_TAGLINE,
      title: BRANDS_TITLE,
      fact,
      isDerived: false,
      editionLabel: site.manifest.editionLabel,
    },
  );
}

export function aboutMeta(site: DerivedSite): PageMeta {
  const fact = `AI ${String(site.surfaces.length)}곳의 답변, 기록된 주 ${String(site.manifest.weeks.length)}개로 계산하는 방법`;
  return meta(
    ABOUT_PATH,
    `${fact}. 언급 비율과 참고 구간, 격차 판정, 인용 페이지 분류, 데이터 출처와 이용 범위를 설명해요.`,
    {
      kicker: SITE_TAGLINE,
      title: ABOUT_TITLE,
      fact,
      isDerived: false,
      editionLabel: site.manifest.editionLabel,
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
    `${manifest.editionLabel} 데이터의 상태: ${state}. 수집 시각, API 요청 수, 요청 한도 초과와 서버 오류 기록, 빠진 주, 인용 페이지 확인 여부와 그것이 화면의 숫자에 주는 영향을 적었어요.`,
    {
      kicker: SITE_TAGLINE,
      title: STATUS_TITLE,
      fact,
      isDerived: false,
      editionLabel: manifest.editionLabel,
    },
  );
}

/** The 404 page shares the landing card: it has no data of its own. */
export function notFoundMeta(site: DerivedSite): PageMeta {
  return { ...landingMeta(site), route: NOT_FOUND_ROUTE };
}

/** Every page that gets its own share card, in build order. */
export function allPageMeta(site: DerivedSite): PageMeta[] {
  return [
    landingMeta(site),
    brandsMeta(site),
    aboutMeta(site),
    statusMeta(site),
    ...site.worklists.flatMap((worklist) => [
      auditMeta(site, worklist),
      actionsMeta(worklist),
      ...worklist.grid.map((row) => questionMeta(site, worklist, row)),
    ]),
  ];
}
