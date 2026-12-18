/**
 * Korean keyword lexicon for quote attribute tags (design 2.7), shown as "키워드 일치 (자체 분류)".
 * A quote gets a family's label when any keyword occurs in it after the matcher's normalization.
 * Order is display order.
 */
export interface AttributeFamily {
  label: string;
  keywords: readonly string[];
}

export const ATTRIBUTE_LEXICON: readonly AttributeFamily[] = [
  { label: '가격', keywords: ['가격', '저렴', '가성비', '저가', '합리적', '할인가', '비용', '원대'] },
  { label: '맛·품질', keywords: ['맛', '품질', '퀄리티', '신선', '고소', '풍미', '원두', '재료'] },
  {
    label: '접근성·매장 수',
    keywords: ['매장 수', '가맹점', '접근성', '어디서나', '전국', '점포', '지점', '역세권'],
  },
  { label: '후기·평판', keywords: ['후기', '리뷰', '평판', '평점', '입소문', '만족도', '호평'] },
  { label: '메뉴·구성', keywords: ['메뉴', '구성', '종류', '라인업', '시그니처', '신메뉴', '옵션'] },
  { label: '전문성', keywords: ['전문', '노하우', '스페셜티', '장인', '기술력', '경력'] },
  { label: '신뢰·안전', keywords: ['신뢰', '안전', '위생', '인증', '안심', '공정위', '검증'] },
  { label: '혜택', keywords: ['혜택', '적립', '멤버십', '쿠폰', '이벤트', '포인트', '프로모션'] },
  { label: '분위기·공간', keywords: ['분위기', '인테리어', '공간', '좌석', '넓은', '아늑', '전망'] },
  { label: '서비스', keywords: ['서비스', '친절', '응대', '배달', '픽업', '예약', '사이렌오더'] },
  { label: '인지도·규모', keywords: ['인지도', '대표 브랜드', '1위', '업계', '규모', '점유율', '브랜드 파워'] },
  { label: '편의', keywords: ['편리', '편의', '간편', '앱', '주차', '24시간', '빠른'] },
];
