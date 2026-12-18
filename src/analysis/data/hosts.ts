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
  'place.map.kakao.com',
  // Short links that open a Naver place page.
  'naver.me',
];

/** A host and path prefix (whole path segments) that marks a single-place page. */
export interface HostPath {
  host: string;
  prefix: string;
}

/** Single-place pages on hosts that also serve other pages. */
export const PLACE_PATHS: readonly HostPath[] = [
  { host: 'google.com', prefix: '/maps' },
  { host: 'catchtable.co.kr', prefix: '/ct/shop' },
  { host: 'catchtable.co.kr', prefix: '/shop' },
];

/** Hosts whose place id sits in the path, so two URL shapes of one store compare equal. */
export const NAVER_PLACE_HOSTS: readonly string[] = ['place.naver.com', 'map.naver.com'];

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
  'spacecloud.kr',
];

export const NEWS_HOSTS: readonly string[] = [
  'news.naver.com',
  'v.daum.net',
  'news.daum.net',
  'news.nate.com',
  'view.nate.com',
];

/** Korean news CMS article paths, served under each outlet's own host. */
export const NEWS_PATHS: readonly string[] = ['/news/articleView.html'];

/** Ranking, price-comparison and watch-guide sites read as comparison pages (rule 7). */
export const COMPARISON_HOSTS: readonly string[] = [
  'rank.intoday.kr',
  'rankify.site',
  'danawa.com',
  'enuri.com',
  'kinolights.com',
  'justwatch.com',
];

export const COMMUNITY_HOSTS: readonly string[] = [
  'blog.naver.com',
  'cafe.naver.com',
  'tistory.com',
  'brunch.co.kr',
  'youtube.com',
  'instagram.com',
  'blogspot.com',
  'note.com',
  'kin.naver.com',
  'cafe.daum.net',
  'pann.nate.com',
  'contents.premium.naver.com',
];

/**
 * Platforms that host many brands' channels. A page here counts as another brand's (rule 2) only
 * through that brand's path prefix, never through a host entry.
 */
export const PLATFORM_HOSTS: readonly string[] = [
  'youtube.com',
  'instagram.com',
  'blog.naver.com',
  'tistory.com',
];
