/*
 * Korean copy of the 협찬 성분표 pages. Wording rules: a page "has a 협찬·제휴 표시" and the quoted
 * line shows it; a page without one is never called clean; an answer's order is never quality;
 * every number we computed is labelled as our calculation from GenRank.com data.
 */
import type { AuditPageType, Count, WeekStart } from '@contracts/types.ts';
import { staleBefore } from '@contracts/audit-schemas.ts';
import { editionLabelFor, withObject } from './copy.ts';

export const SITE_NAME = '협찬 성분표';
export const HEADLINE =
  'AI 추천을 따르기 전에, 그 답변이 인용한 페이지에 협찬·제휴 표시가 있는지 질문마다 매주 보여 주는 협찬 성분표';
/** The landing's lede: what a buyer gets and when. */
export const HEADLINE_LEDE =
  '협찬 성분표는 AI 추천을 따르기 전에, 그 답변이 인용한 페이지에 협찬·제휴 표시가 있는지 질문마다 매주 보여 줘요. 추천된 브랜드 쪽 페이지, 제휴 링크, 오래된 글, 열리지 않는 페이지, 답변 문장과 거의 같은 문장도 함께 적어요.';
export const DERIVED_SOURCE = '자체 계산 · 출처: GenRank.com 답변과 인용 페이지';
// A no-break space keeps "자체 계산" on one line when a source line wraps.
export const AUDIT_DERIVED_NOTE = '수치는 자체\u00a0계산';
export const ANSWER_SOURCE_NOTE = '밑줄과 줄긋기는 자체\u00a0계산';
export const PAIR_SOURCE_NOTE = '비교는 자체\u00a0계산';
export const TOGGLE_LABEL = '협찬 빼고 보기';
export const SELF_MARK = '자체 표시';
export const MINIMUM = '최소';
/** Marks a table column whose counts are lower bounds, in its head and in the note above it. */
export const FLOOR_COLUMN = `(${MINIMUM})`;
/** What the two count columns of a question table hold; every question table carries it. */
export const QUESTION_TABLE_NOTE = `‘답변’은 인용이 있는 답변 가운데 협찬·제휴 표시가 있는 페이지를 인용한 답변의 수${FLOOR_COLUMN}이고, ‘거의 같은 문장’은 쌍의 수${FLOOR_COLUMN}이며 쌍이 없으면 비워 둬요.`;
export const IMAGE_LIMIT = '이미지는 읽지 않아서, 표시 수는 최소예요.';
export const ABOUT_LINK = '계산 방법';
export const INDEX_LINK = '질문 목록';
export const QUESTION_INDEX_TITLE = '질문별 협찬 성분표';
export const NO_AUDIT_TITLE = '이번 에디션의 성분표가 아직 없어요';
export const NO_AUDIT_BODY =
  '인용 페이지를 아직 읽지 않은 에디션이에요. 페이지를 읽고 나면 질문마다 성분표가 생겨요.';
export const PAIR_TITLE = '답변 문장이 인용 페이지 문장과 거의 같음';
export const PAIR_ANSWER_SIDE = 'AI 답변 문장';
export const PAIR_PAGE_SIDE = '인용 페이지 문장';
export const COPY_QUESTION = '질문 복사';
export const COPIED = '복사했어요';
export const REASK_TITLE = '같은 질문 다시 묻기';
export const REASK_NOTE =
  '지금 다시 물으면 위에 적은 답변과 다를 수 있어요. 질문 글자는 GenRank.com 질문 그대로예요.';
export const SOURCES_TITLE = '인용 페이지';
export const ANSWERS_TITLE = 'AI 답변';
export const ANSWERS_ORDER_NOTE =
  '근거 표시가 많은 답변부터 놓았어요. 순서는 답변의 좋고 나쁨과 관계없어요.';

export const FOOTER_NOTE =
  'AI 답변과 인용 목록은 GenRank.com에서 받았고, 페이지 판정과 모든 비율은 자체 계산이에요. 협찬·제휴 표시는 페이지에 적힌 문구를 그대로 옮긴 것이고, 그 페이지나 답변의 품질에 대한 판단이 아니에요.';
export const LIMITS_TITLE = '이 성분표가 알려 주지 못하는 것';
export const LIMITS = [
  '이미지로 넣은 협찬·제휴 표시는 읽지 않아서, 표시가 있는 페이지 수는 최소예요. 리뷰 플랫폼 배너는 그 링크나 캠페인 이미지 주소로 찾아요.',
  '표시를 찾지 못했다고 협찬이 없었다는 뜻은 아니에요.',
  '원 데이터는 답변마다 인용 페이지를 알려 주지만 문장마다 알려 주지는 않아서, 문장의 근거는 거의 같은 문장으로만 보여 줘요.',
  'AI가 답변에 놓은 순서는 품질 순서가 아니에요.',
] as const;

export const PAGE_TYPE_KO: Readonly<Record<AuditPageType, string>> = {
  blog: '블로그',
  community: '커뮤니티',
  video: '영상',
  media: '언론',
  shopping: '쇼핑',
  directory: '목록·지도',
  official: '업체 사이트',
  other: '기타',
};

const STALE_MONTHS = 24;

function dateParts(date: string): { year: number; month: number; day: number } {
  const [year = 0, month = 0, day = 0] = date.split('-').map(Number);
  return { year, month, day };
}

export function koreanDate(date: string): string {
  const { year, month, day } = dateParts(date);
  return `${String(year)}년 ${String(month)}월 ${String(day)}일`;
}

export function shortDate(date: string): string {
  const { month, day } = dateParts(date);
  return `${String(month)}월 ${String(day)}일`;
}

export function percent(count: Count): string | null {
  if (count.n === 0) return null;
  return `${String(Math.round((count.k / count.n) * 1000) / 10)}%`;
}

/** "인용이 있는 답변 N개 중 적어도 K개 (P%)": the headline's denominator comes first. */
export function answersLine(count: Count): string {
  const share = percent(count);
  return `인용이 있는 AI 답변 ${String(count.n)}개 중 적어도 ${String(count.k)}개${share === null ? '' : ` (${share})`}`;
}

export function headlineFact(count: Count): string {
  return `${answersLine(count)}가 협찬·제휴 표시가 있는 페이지를 인용했어요.`;
}

export function pairsFact(total: number): string {
  return `답변 문장이 그 답변이 인용한 페이지의 문장과 거의 같은 경우는 ${String(total)}쌍이에요.`;
}

/** Pair counts are lower bounds: unread pages and images can hide more pairs. */
export function pairsCount(pairs: number): string {
  return pairs === 0 ? '0쌍' : `${MINIMUM} ${String(pairs)}쌍`;
}

export function previousHeadlineLine(input: {
  week: WeekStart;
  count: Count;
  pairs: number;
  newDisclosedPages: number;
}): string {
  return `지난 에디션(${shortDate(input.week)})에는 답변 ${String(input.count.n)}개 중 ${String(input.count.k)}개, 거의 같은 문장 ${String(input.pairs)}쌍이었어요. 이번에 새로 인용된 협찬·제휴 표시 페이지는 ${String(input.newDisclosedPages)}곳이에요.`;
}

export function nextEditionLine(week: WeekStart): string {
  return `다음 에디션: ${koreanDate(week)} 주`;
}

/** "최소 k곳" reads as a lower bound; for k = 0 nothing was found, so the bound adds nothing. */
function atLeastCount(count: number): string {
  return count === 0 ? '0곳' : `${MINIMUM} ${String(count)}곳`;
}

/** Share of category pages with a disclosure, with n and "최소", since unread pages could raise it. */
export function pageShareLine(count: Count): string {
  return `${String(count.n)}곳 중 ${atLeastCount(count.k)}`;
}

export function pagesCitedLine(pages: number): string {
  return `인용 페이지 ${String(pages)}곳`;
}

export function staleLine(week: WeekStart): string {
  return `오래된 글 (발행 ${String(STALE_MONTHS)}개월 넘음, ${staleBeforeDate(week)} 이전)`;
}

/** The publish date before which a page counts as stale in this edition, e.g. "2024년 12월 20일". */
export function staleBeforeDate(week: WeekStart): string {
  return koreanDate(staleBefore(week));
}

export function publishedLine(date: string): string {
  return `${koreanDate(date)} 발행`;
}

/**
 * The evidence line under each answer: what the toggle would leave of its cited pages. It names
 * the pages where a label was found, since the remainder may still hold labels nobody could read.
 */
export function answerEvidenceLine(input: { cited: number; disclosed: number }): string {
  return `인용 페이지 ${String(input.cited)}곳 중 협찬·제휴 표시를 찾은 ${String(input.disclosed)}곳을 빼면 ${String(input.cited - input.disclosed)}곳`;
}

/** What the toggle hides on this question, stated before it is used. */
export function toggleEffectLine(effect: {
  sentences: number;
  answers: number;
  pages: number;
}): string {
  return `이 질문에서 가려지는 것: 문장 ${String(effect.sentences)}개, 답변 ${String(effect.answers)}개, 인용 페이지 ${String(effect.pages)}곳`;
}

export const NO_SCRIPT_TOGGLE_LINE =
  "'협찬 빼고 보기'는 자바스크립트가 켜져 있어야 쓸 수 있어요. 지금은 모든 문장과 인용 페이지를 그대로 보여 줘요.";

export const NO_TOGGLE_LINE =
  "이 질문의 인용 페이지에서는 글자로 된 협찬·제휴 표시를 찾지 못해 '협찬 빼고 보기'로 가릴 것이 없어요. 이미지는 읽지 않았어요.";

export const SENTENCE_STRIKE_REASON = '협찬·제휴 표시가 있는 인용 페이지의 문장과 거의 같음';

export function answerStrikeLine(pages: number): string {
  return `이 답변이 인용한 페이지 ${String(pages)}곳 모두 협찬·제휴 표시가 있음`;
}

export function foldedPagesLine(pages: number): string {
  return `협찬·제휴 표시를 찾은 페이지 ${String(pages)}곳을 접었어요.`;
}

export function similarityLine(jaccard: number): string {
  return `유사도 ${jaccard.toFixed(2)}`;
}

export function pairMarkLabel(count: number): string {
  return count === 1 ? '거의 같은 문장' : `거의 같은 문장 ${String(count)}곳`;
}

export function reAskText(destination: string): string {
  return `${destination}에서 다시 묻기`;
}

export function reAskHomeText(destination: string): string {
  return `${destination} 열기`;
}

export function questionRowCounts(input: {
  pagesCited: number;
  disclosed: number;
  pairs: number;
}): string {
  return `인용 페이지 ${String(input.pagesCited)}곳 · 협찬·제휴 표시 ${atLeastCount(input.disclosed)} · 거의 같은 문장 ${pairsCount(input.pairs)}`;
}

export function editionOf(week: WeekStart): string {
  return editionLabelFor(week);
}

export const PREVIOUS_COLUMN = '지난 에디션';
export const THIS_COLUMN = '이번 에디션';

export function brandPageTitle(brand: string): string {
  return `AI가 ${withObject(brand)} 추천한 질문`;
}
