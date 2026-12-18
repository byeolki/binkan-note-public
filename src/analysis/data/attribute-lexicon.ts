/**
 * Korean keyword lexicon for quote attribute tags (design 2.7), shown as "키워드 일치 (자체 분류)".
 * Tags are keyword hits in the quoted sentence, blind to polarity, not reasons for a
 * recommendation.
 *
 * Keywords match on the quote after NFKC and lowercasing, with spaces kept (a space inside a
 * keyword also matches no space) and brand names masked out. A RegExp keyword is used as written,
 * for words that need context (`맛` alone would hit 맛보기). Bare category nouns (서비스, 앱, 배달,
 * 예약) are left out: they name the category in most questions. Order is display order.
 */
export interface AttributeFamily {
  label: string;
  keywords: readonly (string | RegExp)[];
}

export const ATTRIBUTE_LEXICON: readonly AttributeFamily[] = [
  {
    label: '가격',
    keywords: [
      '가격',
      '저렴',
      '가성비',
      '저가',
      '할인가',
      '비용',
      '요금',
      '구독료',
      '수강료',
      '보험료',
      '최저가',
      /\d\s*[만천]?\s*원대/u,
    ],
  },
  {
    label: '맛',
    keywords: [
      /맛(?:있|이|은|과|의|을|도|으로)/u,
      '감칠맛',
      '풍미',
      '식감',
      '육즙',
      '고소한',
      '담백',
    ],
  },
  { label: '품질', keywords: ['품질', '퀄리티', '신선', '재료', '원두', '내구성'] },
  {
    label: '접근성·매장 수',
    keywords: ['매장 수', '가맹점', '접근성', '어디서나', '전국', '점포', '지점', '역세권'],
  },
  {
    label: '후기·평판',
    keywords: ['후기', '리뷰', '평판', '평점', '입소문', '만족도', '호평', '별점', '평가', '재구매'],
  },
  {
    label: '구성·종류',
    keywords: [
      '메뉴',
      /구성(?!원)/u,
      '종류',
      '라인업',
      '시그니처',
      '신메뉴',
      '옵션',
      '다양한',
      '커리큘럼',
    ],
  },
  { label: '콘텐츠', keywords: ['강사', '교재', '콘텐츠', '오리지널 시리즈'] },
  // 감성적, 이성적: 성적 only as a word of its own.
  { label: '학습 효과', keywords: ['합격', /(?<![가-힣])성적/u] },
  {
    label: '기능',
    // Bare 맞춤 hits "한국인 맞춤형 육수" and bare "ai" hits "AI 서비스에서도 언급": only the
    // feature nouns count.
    keywords: [
      /(?<!안성)맞춤형\s*(?:추천|학습|강의|설계|플랜|코스|요금제|큐레이션|기능)/u,
      /(?<![a-z])ai\s*(?:추천|기능|분석|튜터|비서|큐레이션)/u,
      '화질',
    ],
  },
  { label: '보장·보상', keywords: ['보장', '보상', '특약', '보험금'] },
  { label: '소재·수면', keywords: ['지지력', '메모리폼', '라텍스', '숙면', '체압 분산'] },
  { label: '전통', keywords: ['원조', '역사', '전통'] },
  { label: '전문성', keywords: ['전문성', '전문가', '노하우', '스페셜티', '장인정신', '기술력', '경력'] },
  { label: '신뢰·안전', keywords: ['신뢰', '안전', '위생', /인증(?!샷)/u, '검증'] },
  {
    label: '혜택',
    keywords: [
      '혜택',
      '적립',
      '멤버십',
      '쿠폰',
      '이벤트',
      '프로모션',
      '할인',
      '무료',
      '환급',
      '증정',
      '1+1',
    ],
  },
  {
    label: '분위기·공간',
    keywords: [
      '분위기',
      '인테리어',
      '공간',
      '좌석',
      /(?<!폭)넓은/u,
      '아늑',
      '쾌적',
      '조용',
      '콘센트',
      /(?:오션|시티|리버|한강|파노라마)\s*뷰|뷰가/u,
    ],
  },
  {
    label: '주문 방식',
    keywords: ['사이렌오더', '픽업', '모바일 주문', '배달 주문', '키오스크', '예약 가능'],
  },
  {
    label: '서비스',
    keywords: ['친절', '응대', '고객센터', '상담', 'a/s', '설치', '배송', '환불'],
  },
  {
    label: '인지도·규모',
    keywords: [
      '인지도',
      '대표 브랜드',
      /(?<!\d)1위/u,
      '업계',
      /(?<!소)규모/u,
      '점유율',
      '브랜드 파워',
      '인기',
      '유명',
      '대표적',
      '국내 최대',
      '최대 규모',
    ],
  },
  {
    label: '편의',
    keywords: ['편리', /편의(?!점)/u, '간편', '주차장', '주차 가능', '24시간', '빠른'],
  },
];
