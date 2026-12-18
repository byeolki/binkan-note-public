/**
 * Host lists for the actionability rules (design 2.4). A listed host matches itself and its
 * subdomains (`tistory.com` matches `alltact.tistory.com`, `blog.naver.com` matches
 * `m.blog.naver.com`).
 */

export const GENRANK_HOSTS: readonly string[] = ['genrank.com'];

/** Place and map pages; another store's place page is out of reach (rule 3). */
export const PLACE_HOSTS: readonly string[] = [
  'place.naver.com',
  'map.naver.com',
  'maps.google.com',
];

export const REVIEW_PLATFORM_HOSTS: readonly string[] = [
  'hwahae.co.kr',
  'glowpick.com',
  'apps.apple.com',
  'play.google.com',
  'tripadvisor.co.kr',
  'tripadvisor.com',
  'mangoplate.com',
  'diningcode.com',
];

/** Listing and booking platforms; the brand's own place page also lands here (rule 5). */
export const LISTING_HOSTS: readonly string[] = [
  ...PLACE_HOSTS,
  'map.kakao.com',
  'catchtable.co.kr',
  'yanolja.com',
  'goodchoice.kr',
  'yeogi.com',
];

export const NEWS_HOSTS: readonly string[] = [
  'news.naver.com',
  'v.daum.net',
  'news.daum.net',
  'news.nate.com',
];

export const COMMUNITY_HOSTS: readonly string[] = [
  'blog.naver.com',
  'cafe.naver.com',
  'tistory.com',
  'brunch.co.kr',
  'youtube.com',
  'instagram.com',
];
