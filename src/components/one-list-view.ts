/*
 * 한 글에 다 있는 추천 목록: AI answers whose whole brand list already appears on one page the
 * same answer cites. The brands are GenRank's list for the answer (`brandSupport[].namedBy`); a
 * page holds a brand when the brand's support row counts it as read (any class but `not_read`),
 * which means the site's sure matcher found the name there (or the page is the brand's own). Pages
 * not read are never counted, so every total is a lower bound. Pure over the derived audit, so
 * each figure is reproduced in a unit test. Only that the names appear is counted; nothing is said
 * about how the answer was written.
 */
import { sourcesByCitedUrl } from '@contracts/audit-schemas.ts';
import type {
  AnswerView,
  AuditSource,
  BrandSupport,
  QuestionLabel,
  SurfaceId,
} from '@contracts/types.ts';
import { citedTitle } from './cited-title.ts';
import { withSubject } from './copy.ts';
import { floorCount } from './label-copy.ts';
import { cutAtSpace, graphemeCount, matchesChip } from './landing-result.ts';
import {
  assertWeekChecked,
  isCheckedInMainText,
  isCheckedOutsideMainText,
  type OneListCaseKey,
  type OneListCheck,
} from './one-list-checks.ts';

/**
 * Fewest brands an answer must name to count. Three-name lists in three-player categories (배달
 * 앱) sit on almost any comparison page, so a three-name match says little.
 */
export const MIN_LISTED_BRANDS = 4;

export const ONE_LIST_PATH = '/one-list/';
export const ONE_LIST_TITLE = '한 글에 다 있는 추천 목록';
export const ONE_LIST_LINK = `${ONE_LIST_TITLE} 모아 보기`;
/** The /about section on the rule. */
export const ONE_LIST_ANCHOR = 'one-list';

/** The brands GenRank lists for this answer, in the question's brand order. */
export function listedBrands(
  label: Pick<QuestionLabel, 'brandSupport'>,
  answer: Pick<AnswerView, 'surfaceId'>,
): BrandSupport[] {
  return label.brandSupport.filter((brand) => brand.namedBy.includes(answer.surfaceId));
}

function holdsBrand(brand: BrandSupport, source: AuditSource): boolean {
  return brand.pages.some((page) => page.url === source.url && page.pageClass !== 'not_read');
}

/**
 * The cited pages, in the answer's citation order, that hold every brand the answer names; empty
 * when it names fewer than `MIN_LISTED_BRANDS`. A cited URL the question's sources do not list is
 * skipped, and a page cited under two URLs counts once.
 */
export function holdingPages(
  label: Pick<QuestionLabel, 'brandSupport' | 'sources'>,
  answer: Pick<AnswerView, 'surfaceId' | 'citedUrls'>,
): AuditSource[] {
  const brands = listedBrands(label, answer);
  if (brands.length < MIN_LISTED_BRANDS) return [];
  const sourceByUrl = sourcesByCitedUrl(label.sources);
  const seen = new Set<string>();
  return answer.citedUrls.flatMap((url): AuditSource[] => {
    const source = sourceByUrl.get(url);
    if (source === undefined || seen.has(source.url)) return [];
    seen.add(source.url);
    return brands.every((brand) => holdsBrand(brand, source)) ? [source] : [];
  });
}

/** One answer whose whole brand list appears on a page it cites. */
export interface OneListCase {
  week: string;
  questionSlug: string;
  questionText: string;
  /** GenRank.com's page for the question. */
  genrankUrl: string;
  categoryKey: string;
  surfaceId: SurfaceId;
  /** The brand names, in the question's brand order. */
  names: string[];
  /** Every cited page holding the whole list, in citation order; the first is the one shown. */
  pages: AuditSource[];
  /** Whether the shown page is the answer's first citation. */
  isFirstCitation: boolean;
}

/** The page a case shows. */
export function shownPage(item: Pick<OneListCase, 'pages'>): AuditSource {
  const [first] = item.pages;
  if (first === undefined) throw new Error('one-list case without a holding page');
  return first;
}

/** What identifies a case in the hand-check record. */
export function caseKey(item: OneListCase): OneListCaseKey {
  return {
    week: item.week,
    questionSlug: item.questionSlug,
    surfaceId: item.surfaceId,
    url: shownPage(item).url,
    names: item.names,
  };
}

function casesOf(label: QuestionLabel): OneListCase[] {
  const sourceByUrl = sourcesByCitedUrl(label.sources);
  return label.answers.flatMap((answer): OneListCase[] => {
    const pages = holdingPages(label, answer);
    const [first] = pages;
    if (first === undefined) return [];
    return [
      {
        week: label.week,
        questionSlug: label.questionSlug,
        questionText: label.questionText,
        genrankUrl: label.genrankUrl,
        categoryKey: label.categoryKey,
        surfaceId: answer.surfaceId,
        names: listedBrands(label, answer).map((brand) => brand.nameKo),
        pages,
        isFirstCitation: sourceByUrl.get(answer.citedUrls[0] ?? '')?.url === first.url,
      },
    ];
  });
}

/** Every case of the edition, in question order, then answer order. */
export function oneListCases(questions: readonly QuestionLabel[]): OneListCase[] {
  return questions.flatMap(casesOf);
}

/**
 * The cases the /one-list/ route lists: every case but one whose hand check found a name outside
 * the page's main text.
 */
export function routeCases(
  questions: readonly QuestionLabel[],
  checks: readonly OneListCheck[],
): OneListCase[] {
  return oneListCases(questions).filter((item) => !isCheckedOutsideMainText(checks, caseKey(item)));
}

/** The counts of the route's sentence, for an edition or one category. */
export interface OneListCount {
  /** Answers with a citation that name at least `MIN_LISTED_BRANDS` brands. */
  listing: number;
  /** Of those, the answers with a cited page holding every name (a lower bound). */
  holding: number;
  questions: number;
  /** Questions with at least one such answer. */
  questionsWithCase: number;
}

/** The counts over these questions, `cases` being the ones the route lists for them. */
export function oneListCount(
  questions: readonly QuestionLabel[],
  cases: readonly OneListCase[],
): OneListCount {
  const slugs = new Set(questions.map((label) => label.questionSlug));
  const inScope = cases.filter((item) => slugs.has(item.questionSlug));
  return {
    listing: questions.flatMap((label) =>
      label.answers.filter(
        (answer) =>
          answer.citedUrls.length > 0 && listedBrands(label, answer).length >= MIN_LISTED_BRANDS,
      ),
    ).length,
    holding: inScope.length,
    questions: questions.length,
    questionsWithCase: new Set(inScope.map((item) => item.questionSlug)).size,
  };
}

/** The route's cases grouped by category, in the given category order; empty groups left out. */
export function casesByCategory(
  categories: readonly { categoryKey: string; nameKo: string }[],
  cases: readonly OneListCase[],
): { categoryKey: string; nameKo: string; cases: OneListCase[] }[] {
  return categories
    .map((category) => ({
      categoryKey: category.categoryKey,
      nameKo: category.nameKo,
      cases: cases.filter((item) => item.categoryKey === category.categoryKey),
    }))
    .filter((group) => group.cases.length > 0);
}

/**
 * The case a landing chip shows: among the category's cases with a passing hand check whose
 * question is about the chip's short name (as the chip's own question is), one whose page is the
 * answer's first citation, then the one naming the most brands, then question order.
 */
export function chipCase(
  cases: readonly OneListCase[],
  categoryKey: string,
  checks: readonly OneListCheck[],
): OneListCase | undefined {
  return cases
    .map((item, index) => ({ item, index }))
    .filter(
      ({ item }) =>
        item.categoryKey === categoryKey &&
        matchesChip(categoryKey, item.questionText) &&
        isCheckedInMainText(checks, caseKey(item)),
    )
    .toSorted(
      (a, b) =>
        Number(b.item.isFirstCitation) - Number(a.item.isFirstCitation) ||
        b.item.names.length - a.item.names.length ||
        a.index - b.index,
    )[0]?.item;
}

function idPart(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-|-$/gu, '');
}

/** The id of a case's row on the route. */
export function caseAnchor(item: Pick<OneListCase, 'questionSlug' | 'surfaceId'>): string {
  return `${item.questionSlug}--${idPart(item.surfaceId)}`;
}

/** The id of a category's group on the route. */
export function categoryAnchor(categoryKey: string): string {
  return `c-${categoryKey}`;
}

export function casePath(item: Pick<OneListCase, 'questionSlug' | 'surfaceId'>): string {
  return `${ONE_LIST_PATH}#${caseAnchor(item)}`;
}

export function categoryListPath(categoryKey: string): string {
  return `${ONE_LIST_PATH}#${categoryAnchor(categoryKey)}`;
}

/** A page's title as plain text, or its host when it has none. */
export function pageName(source: Pick<AuditSource, 'title' | 'domain'>): string {
  return citedTitle(source.title) ?? source.domain;
}

/*
 * Stored titles often run on after the headline ("…분석결과...1위 지누스 매트리스, 2위 …"); the
 * part before such a run is the headline itself.
 */
const TITLE_RUN_ON = /\s*(?:\.{3}|…)/u;

/** A page title cut to its headline and to `maxChars` graphemes, '…' included, at a space. */
export function shortPageName(source: Pick<AuditSource, 'title' | 'domain'>, maxChars: number) {
  const name = pageName(source);
  const headline = name.split(TITLE_RUN_ON)[0]?.trim() ?? '';
  const text = headline === '' ? name : headline;
  return graphemeCount(text) <= maxChars ? text : cutAtSpace(text, maxChars - 1);
}

/** "5곳", the size of the list. */
function namesCount(item: Pick<OneListCase, 'names'>): string {
  return `${String(item.names.length)}곳`;
}

/** The note every line with a case carries: what was counted, and what it does not mean. */
export const ONE_LIST_NOTE =
  '이름이 모두 나온다는 것만 셌어요(자체 계산). 이 글을 그대로 옮겼다는 뜻은 아니에요.';

/**
 * The question page line under an answer: "이 답변이 꼽은 5곳(…)은 이 답변이 인용한 글 한 편에 모두
 * 나와요.", with how many such pages there are when there is more than one.
 */
export function answerOneListLine(item: Pick<OneListCase, 'names' | 'pages'>): string {
  const lead = `이 답변이 꼽은 ${namesCount(item)}(${item.names.join(', ')})은 이 답변이 인용한 글 한 편에 모두 나와요.`;
  return item.pages.length > 1 ? `${lead} ${holdingPagesText(item.pages.length)}.` : lead;
}

/**
 * How many cited pages hold every name, a lower bound: unread pages and spellings the matcher
 * misses can only add pages.
 */
export function holdingPagesText(pages: number): string {
  return `이런 글이 ${floorCount(pages, '곳')} 있어요`;
}

/** The route's lead sentence for an edition. */
export function oneListLede(editionLabel: string, count: OneListCount): string {
  const listing = `${editionLabel}에서 브랜드를 ${String(MIN_LISTED_BRANDS)}곳 이상 꼽은 AI 답변 ${String(count.listing)}개`;
  if (count.holding === 0) {
    return `${listing} 중에서, 꼽은 이름이 인용한 글 한 편에 모두 나오는 답변은 찾지 못했어요(자체 계산).`;
  }
  return `${listing} 중 ${floorCount(count.holding, '개')}는 꼽은 이름이 인용한 글 한 편에 모두 나와요(자체 계산). 질문 ${String(count.questions)}개 중 ${String(count.questionsWithCase)}개에서 이런 답변이 있었어요.`;
}

/** The method box of the route, one sentence each. */
export const ONE_LIST_METHOD: readonly string[] = [
  `AI 답변 하나가 브랜드를 ${String(MIN_LISTED_BRANDS)}곳 이상 꼽았을 때, 그 답변이 인용한 페이지 가운데 꼽은 이름이 모두 나오는 페이지가 한 곳이라도 있으면 셌어요.`,
  '이름은 GenRank.com이 답변에서 뽑은 브랜드 목록을 썼어요.',
  '읽지 못한 페이지는 세지 않아서 최소예요.',
  '이름은 페이지 전체에서 찾아서 옆 메뉴나 댓글에 나온 이름도 맞을 수 있어요. 첫 화면에 보이는 사례만 본문을 손으로 확인했어요.',
];

/**
 * The category page line, or null when the category has no case: a zero of a lower bound would
 * read as an absence the matcher cannot know.
 */
export function categoryOneListLine(count: OneListCount): string | null {
  if (count.holding === 0) return null;
  return `이 분야에서 브랜드를 ${String(MIN_LISTED_BRANDS)}곳 이상 꼽은 답변 ${String(count.listing)}개 중 ${floorCount(count.holding, '개')}는 꼽은 이름이 인용한 글 한 편에 모두 있어요(자체 계산).`;
}

/** The landing's source of a case: its question, service and list size, without the page. */
export function landingOneListLead(item: OneListCase, surfaceName: string): string {
  return `'${item.questionText}'에 ${withSubject(surfaceName)} 꼽은 브랜드 ${namesCount(item)}은 인용한 글 한 편에 다 나와요`;
}

/** The count of a table or card: "브랜드를 4곳 이상 꼽은 답변 364개 중 최소 53개". */
function editionCountShort(count: OneListCount): string {
  return `브랜드를 ${String(MIN_LISTED_BRANDS)}곳 이상 꼽은 답변 ${String(count.listing)}개 중 ${floorCount(count.holding, '개')}`;
}

/** The case of one answer on its question page, unless a hand check put a name outside the text. */
export function answerCase(
  label: QuestionLabel,
  answer: Pick<AnswerView, 'surfaceId'>,
  checks: readonly OneListCheck[],
): OneListCase | undefined {
  return routeCases([label], checks).find((item) => item.surfaceId === answer.surfaceId);
}

/*
 * The landing line keeps to three lines on 360px and 390px phones (312px and 342px columns): about
 * this many graphemes at the line's 13.33px size, measured with the site's Pretendard on a column
 * 8% narrower than the 360px one, so a browser's own line breaks keep a margin.
 */
export const LANDING_ONE_LIST_MAX_CHARS = 96;
/** A title cut shorter than this says nothing about the page, so the line leaves it out. */
const LANDING_TITLE_MIN_CHARS = 6;
/** The link to the case's row, and the tag after it, as the landing line prints them. */
export const LANDING_ONE_LIST_LINK_TEXT = '보기';
const LANDING_TAIL = ` (${LANDING_ONE_LIST_LINK_TEXT}) 자체 계산`;

/** The landing's one-list line for a chip: its lead, the page title cut to fit, and the row link. */
export interface LandingOneList {
  item: OneListCase;
  /** "'질문'에 구글 AI 개요가 꼽은 브랜드 5곳은 인용한 글 한 편에 다 나와요". */
  lead: string;
  /** The shown page's title, cut to fit the line; null when too little of it would fit. */
  title: string | null;
  href: string;
}

export function landingOneList(item: OneListCase, surfaceName: string): LandingOneList {
  const lead = landingOneListLead(item, surfaceName);
  const room = LANDING_ONE_LIST_MAX_CHARS - graphemeCount(`${lead}: ${LANDING_TAIL}`);
  const title = room >= LANDING_TITLE_MIN_CHARS ? shortPageName(shownPage(item), room) : null;
  return { item, lead, title, href: casePath(item) };
}

/** The line as one sentence, without the link and the tag: for the polite status and the tests. */
export function landingOneListSentence(line: Pick<LandingOneList, 'lead' | 'title'>): string {
  return line.title === null ? `${line.lead}.` : `${line.lead}: ${line.title}`;
}

/** The line's whole visible text, link and tag included. */
export function landingOneListText(line: Pick<LandingOneList, 'lead' | 'title'>): string {
  return line.title === null
    ? `${line.lead}${LANDING_TAIL}`
    : `${line.lead}: ${line.title}${LANDING_TAIL}`;
}

/**
 * The one-list line each landing chip shows in place of its agreement sentence, in chip order;
 * null for a chip whose category has no hand-checked case.
 *
 * @throws Error when a chip's category has a case but the record has no check for the edition's
 *   week (`assertWeekChecked`).
 */
export function chipOneLists(
  questions: readonly QuestionLabel[],
  chips: readonly { categoryKey: string }[],
  checks: readonly OneListCheck[],
  surfaceName: (id: SurfaceId) => string,
): (LandingOneList | null)[] {
  const cases = routeCases(questions, checks);
  const [first] = questions;
  if (first !== undefined) {
    const chipKeys = new Set(chips.map((chip) => chip.categoryKey));
    if (cases.some((item) => chipKeys.has(item.categoryKey))) assertWeekChecked(checks, first.week);
  }
  return chips.map((chip) => {
    const item = chipCase(cases, chip.categoryKey, checks);
    return item === undefined ? null : landingOneList(item, surfaceName(item.surfaceId));
  });
}

/**
 * The landing title led by the first chip's case, under the chip's short name rather than the
 * question, so the fact stays inside what a search result shows of a title.
 */
export function landingOneListTitle(
  item: OneListCase,
  surfaceName: string,
  chipName: string,
): string {
  return `${chipName} 질문에 ${withSubject(surfaceName)} 꼽은 브랜드 ${namesCount(item)}, 인용한 글 한 편에 다 나와요`;
}

/** How many answers hold their list on one page: "…중 최소 53개가 그래요". */
function editionCountClause(count: OneListCount): string {
  return `${editionCountShort(count)}가 그래요`;
}

/** Landing descriptions, longest first, for `fitDescription`. */
export function landingOneListDescriptions(
  item: OneListCase,
  surfaceName: string,
  count: OneListCount,
): string[] {
  const lead = landingOneListLead(item, surfaceName);
  return [
    `${lead}. ${editionCountClause(count)}(자체 계산). 출처: GenRank.com`,
    `${lead}(자체 계산). 출처: GenRank.com`,
  ];
}

/** The landing card's two lines: counts and the service only, never the page or the brands. */
export function landingOneListCardLeads(
  item: OneListCase,
  surfaceName: string,
  count: OneListCount,
): string[] {
  return [
    `${withSubject(surfaceName)} 꼽은 브랜드 ${namesCount(item)}은 인용한 글 한 편에 다 나와요.`,
    `${editionCountClause(count)}.`,
  ];
}

/** The route card's lines. */
export function oneListCardLeads(count: OneListCount): string[] {
  if (count.holding === 0) {
    return [
      `브랜드를 ${String(MIN_LISTED_BRANDS)}곳 이상 꼽은 AI 답변 ${String(count.listing)}개를 봤어요.`,
      '꼽은 이름이 인용한 글 한 편에 모두 나오는 답변은 찾지 못했어요.',
    ];
  }
  return [
    `${editionCountShort(count)}는 꼽은 이름이 인용한 글 한 편에 모두 나와요.`,
    `질문 ${String(count.questions)}개 중 ${String(count.questionsWithCase)}개에서 이런 답변이 있었어요.`,
  ];
}
