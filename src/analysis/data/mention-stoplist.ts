/**
 * Brand names and aliases that are also ordinary words, group names shared by rivals, or platform
 * names found in page chrome. A term made only of these entries is "언급 추정" (`ambiguous`) unless
 * another of the brand's terms also matches. Entries are compared after the matcher's
 * normalization (NFKC, lowercase, no spaces or punctuation).
 *
 * Seed list from a Korean read-through of the covered categories; it is rebuilt from the full
 * alias list of the covered brands once entity details are stored.
 */
export const MENTION_STOPLIST: readonly string[] = [
  // Cafés and restaurants
  '달콤',
  '밀도',
  '공차',
  '커피빈',
  '커피나무',
  '이삭',
  '한솥',
  '놀부',
  '교촌',
  'bbq',
  '벤티',
  // Education
  '눈높이',
  '재능',
  '대교',
  '교원',
  '천재',
  '비상',
  '홈런',
  '밀크티',
  '디딤돌',
  '빨간펜',
  '아이스크림',
  '튜터링',
  // Mattresses and rentals
  '에이스',
  '슬로우',
  '삼분의일',
  '장수',
  '웰스',
  '캐리어',
  '묘미',
  // Workspaces
  '작심',
  '집무실',
  '가라지',
  '시작',
  '마루',
  // Streaming
  '웨이브',
  '시즌',
  '아프리카',
  '플렉스',
  'max',
  // Food delivery
  '컬리',
  '오아시스',
  '땡겨요',
  '그리팅',
  // Travel
  '여기어때',
  '참좋은여행',
  '여행이지',
  '트리플',
  '카약',
  // Insurance and language apps
  '토스',
  '하나',
  '케이크',
  '산타',
  '버블',
  'speak',
  'cake',
  'drops',
  // Group names shared by rivals
  '삼성',
  '현대',
  '롯데',
  '한화',
  '신한',
  '교보',
  '메가',
  // Platforms named in page chrome
  '네이버',
  '카카오',
  '유튜브',
  '구글',
  '애플',
  '쿠팡',
  '인스타그램',
  'naver',
  'kakao',
  'youtube',
  'google',
  'apple',
  'coupang',
  'instagram',
];
