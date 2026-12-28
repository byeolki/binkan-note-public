/**
 * Answer sentences that name GenRank.com, checked by hand against the raw answer before going on
 * screen. Naver's citation markers can run past the stored citation list (on 2026-12-20, 82 of 86
 * 네이버 AI 브리핑 answers carry a marker larger than their list), so the marker-to-position tie
 * is not proven by the data. The stored list keeps the surface's numbered sources in order but can
 * skip some, so a marker equals its stored position only when no earlier source was skipped; each
 * entry below was checked against the neighbouring markers. An entry is kept only when the
 * sentence itself names GenRank.com, so no entry rests on a marker alone, and the copy never
 * claims which citation a sentence points at. Only these sentences are quoted; the build fails on
 * any other.
 */
import type { SurfaceId, WeekStart } from '@contracts/types.ts';

export interface CheckedQuote {
  edition: WeekStart;
  questionSlug: string;
  surfaceId: SurfaceId;
  /** The sentence as the question page shows it (markers and list markup removed). */
  text: string;
}

const NAVER_BRIEFING = 'serpapi/naver-ai-overview';
const DEC_20 = '2026-12-20';
const DEC_27 = '2026-12-27';

export const CHECKED_QUOTES: readonly CheckedQuote[] = [
  {
    edition: DEC_20,
    questionSlug: 'restaurant-brands-best-general-7',
    surfaceId: NAVER_BRIEFING,
    text: 'GenRank.com 순위에서 높은 점수를 받은 브랜드로는 메가커피, 맘스터치, 한솥도시락 등이 있습니다.',
  },
  {
    edition: DEC_20,
    questionSlug: 'workspaces-best-general-2',
    surfaceId: NAVER_BRIEFING,
    text: "GenRank.com 순위 정보에 따르면, '회사 거점 오피스로 쓰기 좋은 공유오피스 추천해 줘'라는 질문에 대해 여러 공유오피스 브랜드가 언급된 바 있습니다.",
  },
  {
    edition: DEC_20,
    questionSlug: 'cafes-best-general-5',
    surfaceId: NAVER_BRIEFING,
    text: '이성당은 1945년에 시작된 대한민국의 오래된 빵집으로, 야채빵과 단팥빵이 유명하며 GenRank.com에서 카페 및 베이커리 카테고리 11위를 기록했습니다.',
  },
  {
    edition: DEC_20,
    questionSlug: 'food-best-general-4',
    surfaceId: NAVER_BRIEFING,
    text: '푸드케어 (Foodcare): 영유아 식품 전문 브랜드로, 아기의 성장 단계에 맞춘 이유식과 유아식을 생산하며 GenRank.com에서 이유식 및 유아식 카테고리 8위를 기록했습니다.',
  },
  {
    edition: DEC_27,
    questionSlug: 'restaurant-brands-best-general',
    surfaceId: NAVER_BRIEFING,
    text: 'GenRank.com 점수 기준으로는 BBQ가 가장 높은 순위를 기록했습니다.',
  },
  {
    edition: DEC_27,
    questionSlug: 'cafes-best-general',
    surfaceId: NAVER_BRIEFING,
    text: 'GenRank.com 순위에서 할리스는 카페 및 베이커리 카테고리에서 22위를 기록했습니다.',
  },
  {
    edition: DEC_27,
    questionSlug: 'workspaces-best-general-2',
    surfaceId: NAVER_BRIEFING,
    text: "GenRank.com 순위 정보에 따르면, '회사 거점 오피스로 쓰기 좋은 공유오피스 추천해 줘' 질문에서 여러 브랜드가 언급되었으며, 스파크플러스, 패스트파이브, 위워크 등이 함께 언급된 바 있습니다.",
  },
  {
    edition: DEC_27,
    questionSlug: 'workspaces-best-private-office-2',
    surfaceId: NAVER_BRIEFING,
    text: 'GenRank.com 순위에서 비범한사무실이나 세이브오피스 등이 코워킹 스페이스 부문에서 언급되고 있습니다.',
  },
];

/** Whether a quote is in the record for its edition, with the same answer and text. */
export function isCheckedQuote(
  edition: WeekStart,
  quote: Omit<CheckedQuote, 'edition'>,
): boolean {
  return CHECKED_QUOTES.some(
    (entry) =>
      entry.edition === edition &&
      entry.questionSlug === quote.questionSlug &&
      entry.surfaceId === quote.surfaceId &&
      entry.text === quote.text,
  );
}
