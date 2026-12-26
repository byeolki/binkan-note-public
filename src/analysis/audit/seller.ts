/**
 * Who a cited page belongs to: brand-name matches with the brands the citing answers name
 * (website, host token, blog name, branch title), self-declared business blogs, and the brands
 * the page text mentions. Only brand-name matches make a page brand-side, since a mention alone
 * does not say who owns the page.
 */
import type { BusinessBlog, EntityId, SellerMatch, SellerSignal } from '@contracts/types.ts';
import { htmlToText } from '../../pipeline/pagecheck.ts';
import { brandTerms, matchBrands, prepareText } from '../mention.ts';

export interface BlogIdentity {
  /** Blog-level names: Naver nickname and blog name, or the site name. */
  names: string[];
  postTitle: string | null;
  /** Naver blog id, the first path segment of a blog.naver.com URL. */
  blogId: string | null;
}

/** A brand named in a citing answer, with what GenRank's entity record says about it. */
export interface SellerEntity {
  id: EntityId;
  name: string;
  slug: string;
  aliases: readonly string[];
  website: string | null;
}

/** Hosting platforms put their own name in og:site_name; it says nothing about who runs the blog. */
const PLATFORM_SITE_PREFIX = /^(?:네이버\s*블로그|Naver Blog)\s*\|\s*/i;
const PLATFORM_SITE_NAME = /^(?:네이버\s*블로그|Naver Blog|티스토리|Tistory|브런치스토리|brunch)$/i;
const NAVER_BLOG_HOST = /(^|\.)blog\.naver\.com$/;
const NAVER_BLOG_NAME = /blogName\s*=\s*"([^"]*)"/;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function metaContent(html: string, property: string): string | null {
  const pattern = new RegExp(
    `<meta[^>]+property="${escapeRegExp(property)}"[^>]+content="([^"]*)"`,
    'i',
  );
  const value = pattern.exec(html)?.[1];
  return value === undefined ? null : htmlToText(value).trim();
}

function parseUrl(url: string): URL | null {
  try {
    return new URL(url);
  } catch (error) {
    if (error instanceof TypeError) return null;
    throw error;
  }
}

/** The hostname without a leading `www.`, or '' for a malformed URL. */
export function hostOf(url: string): string {
  return parseUrl(url)?.hostname.replace(/^www\./, '') ?? '';
}

export function blogIdentity(url: string, html: string): BlogIdentity {
  const names: string[] = [];
  for (const value of [
    metaContent(html, 'naverblog:nickname'),
    NAVER_BLOG_NAME.exec(html)?.[1] ?? null,
    metaContent(html, 'og:site_name')?.replace(PLATFORM_SITE_PREFIX, '') ?? null,
  ]) {
    if (value !== null && value !== '' && !PLATFORM_SITE_NAME.test(value)) names.push(value);
  }
  const parsed = parseUrl(url);
  const blogId =
    parsed !== null && NAVER_BLOG_HOST.test(parsed.hostname)
      ? (parsed.pathname.split('/')[1] ?? null)
      : null;
  return { names, postTitle: metaContent(html, 'og:title'), blogId };
}

const PUBLIC_SUFFIX = /\.(co|or|go|ne|ac)\.kr$|\.(com|net|kr|io|co|app|me|shop|store|org)$/g;
const MIN_HOST_LABEL_CHARS = 3;

/** Domain labels without the public suffix, e.g. `kr.tempur.com` -> `kr`, `tempur`. */
function hostLabels(host: string): string[] {
  return host
    .replace(PUBLIC_SUFFIX, '')
    .split('.')
    .filter((label) => label.length >= MIN_HOST_LABEL_CHARS);
}

/** Latin tokens of a brand's name and slug, long enough to compare with a domain label. */
function brandTokens(entity: SellerEntity): string[] {
  const tokens = `${entity.name} ${entity.slug}`.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
  return [...new Set(tokens)].filter((token) => !/^\d+$/.test(token));
}

/** Lowercase letters and digits only, so "웅진 씽크빅" and "웅진씽크빅" compare equal. */
function squash(value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function hangulCount(value: string): number {
  return value.match(/[가-힣]/g)?.length ?? 0;
}

const MIN_HANGUL_ALIAS = 2;
const MIN_LATIN_ALIAS = 4;

/**
 * Names a brand goes by: the entity name with and without its parenthetical, the parenthetical,
 * the first word (the brand in "풀무원 디자인밀"), and GenRank aliases. Short names are dropped
 * because they match inside unrelated words.
 */
function sellerAliases(entity: SellerEntity): string[] {
  const parenthetical = /\(([^)]*)\)/.exec(entity.name)?.[1] ?? '';
  const bare = entity.name.replace(/\([^)]*\)/g, ' ').trim();
  const candidates = [
    entity.name,
    bare,
    ...parenthetical.split(/[,/]/),
    bare.split(/\s+/)[0] ?? '',
    ...entity.aliases,
  ];
  const aliases = candidates.map(squash).filter((alias) => {
    const hangul = hangulCount(alias);
    return hangul >= MIN_HANGUL_ALIAS || (hangul === 0 && alias.length >= MIN_LATIN_ALIAS);
  });
  return [...new Set(aliases)];
}

/** The host of the brand's GenRank website without `www.`, or null when the record gives none. */
export function websiteHost(entity: Pick<SellerEntity, 'website'>): string | null {
  if (entity.website === null || entity.website === '') return null;
  return (
    entity.website
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .split('/')[0] ?? null
  );
}

/** A branch or office named right after the brand at the start of a post title: "웅진씽크빅 부산북부지국]". */
const BRANCH_TITLE = /^.{0,12}(?:지국|지점|대리점|본사|본점|직영점|공식)/;
/** Two-syllable Korean names are common words too ("지식"), so they must open the blog name. */
const SHORT_HANGUL_ALIAS = 2;

/** Whether a blog or site name carries the brand alias, at word level for Latin names. */
function nameCarries(name: string, alias: string): boolean {
  const hangul = hangulCount(alias);
  if (hangul === 0) {
    return (
      name
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .includes(alias) || squash(name) === alias
    );
  }
  if (hangul <= SHORT_HANGUL_ALIAS) return squash(name).startsWith(alias);
  return squash(name).includes(alias);
}

/**
 * Public programmes and portals that answers list next to brands; a page carrying their name is
 * not a seller's own page.
 */
const NON_BRAND_ENTITIES: ReadonlySet<string> = new Set([
  '내일배움카드',
  '고용24',
  '국가평생학습포털 늘배움',
  '서울시 평생학습포털',
]);

/** Which brand-name signal ties the page to the brand, or null. */
export function sellerSignal(
  page: { host: string; identity: BlogIdentity | null },
  entity: SellerEntity,
): SellerSignal | null {
  if (NON_BRAND_ENTITIES.has(entity.name)) return null;
  const website = websiteHost(entity);
  if (website !== null && (page.host === website || page.host.endsWith(`.${website}`))) {
    return 'website';
  }
  const labels = hostLabels(page.host);
  if (brandTokens(entity).some((token) => labels.includes(token))) return 'host_token';
  if (page.identity === null) return null;
  const aliases = sellerAliases(entity);
  const names = page.identity.names;
  if (aliases.some((alias) => names.some((name) => nameCarries(name, alias)))) return 'blog_name';
  const title = squash(page.identity.postTitle ?? '');
  for (const alias of aliases) {
    if (title.startsWith(alias) && BRANCH_TITLE.test(title.slice(alias.length))) {
      return 'branch_title';
    }
  }
  return null;
}

/**
 * The brands named in the citing answers whose own page this is, once each. `identity` is null
 * for a page that was not fetched, which leaves only the website and host-token signals.
 */
export function sellerMatches(
  page: { host: string; identity: BlogIdentity | null },
  entities: readonly SellerEntity[],
): SellerMatch[] {
  const matches: SellerMatch[] = [];
  for (const entity of entities) {
    if (matches.some((match) => match.entityId === entity.id)) continue;
    const signal = sellerSignal(page, entity);
    if (signal !== null) matches.push({ entityId: entity.id, name: entity.name, signal });
  }
  return matches;
}

/**
 * Businesses run Naver blogs under their own name; on other hosts a travel or brand word in the
 * site name is usually just a blog's theme, so only an explicit "official" counts there.
 * Travel words count only as a name ending ("펀트래블", "대구유성관광").
 */
const BUSINESS_BLOG =
  /공식|official|여행사|지국|지점|대리점|본사|컴퍼니|주식회사|\(주\)|(?:관광|트래블|투어)$/i;
const OFFICIAL_SITE = /공식|official/i;
const OFFICIAL_BLOG_ID_SUFFIX = '_official';

/** Words in a business blog's name that tie it to what a category sells. */
const CATEGORY_WORDS: Readonly<Record<string, RegExp>> = {
  'products-home-mattresses': /침대|매트리스|토퍼|가구|퍼니|furni|슬립|sleep|수면/i,
  'services-education-home-learning': /학습|씽크빅|교육|에듀|edu|스터디|study|학원|공부/i,
  'services-education-online':
    /인강|교육|에듀|edu|스쿨|school|해커스|학원|공무원|토익|어학|일본어|영어/i,
  'software-education-languages': /영어|일본어|중국어|어학|회화|language|english|스픽|speak/i,
  'services-food': /식품|푸드|food|밀키트|반찬|도시락|식단|키친|kitchen|배달/i,
  'services-restaurant-brands': /외식|프랜차이즈|치킨|피자|버거|보쌈|족발|분식|떡볶이/i,
  'services-travel-booking': /여행|관광|트래블|travel|투어|tour|허니문|항공|호텔/i,
  'services-rental': /렌탈|rental|대여/i,
  'services-financial-insurance': /보험|생명|화재|손해|지점장|설계사|금융|insurance/i,
  'places-workspaces': /오피스|office|공유|공간|스페이스|space|사무실|코워킹|워크/i,
  'places-cafes': /카페|cafe|커피|coffee|베이커리|bakery|디저트/i,
  'software-entertainment-videostreaming': /ott|스트리밍|티빙|웨이브|왓챠|플레이|play|tv/i,
};

function businessBlogName(identity: BlogIdentity): string | null {
  const marker = identity.blogId === null ? OFFICIAL_SITE : BUSINESS_BLOG;
  const named = identity.names.find((name) => marker.test(name.trim()));
  if (named !== undefined) return named;
  return identity.blogId?.endsWith(OFFICIAL_BLOG_ID_SUFFIX) === true ? identity.blogId : null;
}

/**
 * A blog that names itself a business, and whether its name says it sells what one of the
 * categories it is cited in sells. Stored only: it never makes a page brand-side.
 */
export function businessBlog(
  identity: BlogIdentity | null,
  categories: readonly string[],
): BusinessBlog | null {
  if (identity === null) return null;
  const name = businessBlogName(identity);
  if (name === null) return null;
  const names = [...identity.names, identity.blogId ?? ''].join(' ');
  const inCategory = categories.some((category) => CATEGORY_WORDS[category]?.test(names) === true);
  return { name, inCategory };
}

/**
 * Brands named in the citing answers that the page text names too, with the site's brand matcher
 * (`src/analysis/mention.ts`): a sure match only, not one resting on a stoplisted common word.
 */
export function brandMentions(
  text: string,
  entities: readonly { id: EntityId; name: string; aliases: readonly string[] }[],
): EntityId[] {
  const brands = entities.map((entity) => brandTerms(entity));
  const matches = matchBrands(prepareText(text), brands);
  return [...new Set(brands.map((brand) => brand.id))].filter((id) => {
    const match = matches.get(id);
    return match !== undefined && match.matchedChars > 0 && !match.ambiguous;
  });
}
