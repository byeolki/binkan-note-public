/**
 * Actionability labels for cited pages (design 2.4).
 *
 * The rules form one table. Host conditions run before GenRank's `citations[].type` (design 0.1:
 * blog.naver.com and tistory are typed `portal`, genrank.com `other`): the first rule whose host
 * condition matches wins; only when no host condition matches does the first rule whose type
 * condition matches win. Every page records the id of the rule that labelled it.
 */
import type { ActionabilityClass, BrandHostMap, Count, EntityId } from '@contracts/types.ts';
import {
  COMMUNITY_HOSTS,
  GENRANK_HOSTS,
  LISTING_HOSTS,
  NEWS_HOSTS,
  PLACE_HOSTS,
  REVIEW_PLATFORM_HOSTS,
} from './data/hosts.ts';

/** What the rules read from a cited page. */
export interface PageInput {
  url: string;
  title: string | null | undefined;
  genrankType: string | null | undefined;
}

export interface PageClassification {
  ruleId: number;
  label: ActionabilityClass;
}

interface RuleContext {
  host: string;
  path: string;
  title: string;
  type: string | null;
  isOwnedByBrand: boolean;
  isOwnedByBrandPath: boolean;
  isOwnedByOtherBrand: boolean;
}

interface ActionabilityRule {
  id: number;
  label: ActionabilityClass;
  host?: (page: RuleContext) => boolean;
  type?: (page: RuleContext) => boolean;
}

const RANKING_WORDS = /순위|비교|추천|(?<![a-z])(?:top|ranking)(?![a-z])/iu;
const UNCLASSIFIED_RULE_ID = 11;
const LEADING_SUBDOMAIN = /^(?:www|m)\./u;

function isHostIn(host: string, list: readonly string[]): boolean {
  return list.some((entry) => host === entry || host.endsWith(`.${entry}`));
}

function hasType(...types: string[]): (page: RuleContext) => boolean {
  return (page) => page.type !== null && types.includes(page.type);
}

export const ACTIONABILITY_RULES: readonly ActionabilityRule[] = [
  {
    id: 1,
    label: 'own_site',
    host: (page) => page.isOwnedByBrand && !isHostIn(page.host, PLACE_HOSTS),
  },
  {
    id: 2,
    label: 'out_of_reach',
    host: (page) =>
      isHostIn(page.host, GENRANK_HOSTS) ||
      (page.isOwnedByOtherBrand && !isHostIn(page.host, PLACE_HOSTS)),
  },
  {
    id: 3,
    label: 'out_of_reach',
    host: (page) => isHostIn(page.host, PLACE_HOSTS) && !page.isOwnedByBrandPath,
  },
  { id: 4, label: 'review_platform', host: (page) => isHostIn(page.host, REVIEW_PLATFORM_HOSTS) },
  {
    id: 5,
    label: 'directory_listing',
    host: (page) => isHostIn(page.host, LISTING_HOSTS),
    type: hasType('directory'),
  },
  {
    id: 6,
    label: 'media',
    host: (page) => isHostIn(page.host, NEWS_HOSTS),
    type: hasType('media'),
  },
  {
    id: 7,
    label: 'comparison_site',
    type: (page) =>
      hasType('other', 'shopping')(page) &&
      (RANKING_WORDS.test(page.title) || RANKING_WORDS.test(page.path)),
  },
  {
    id: 8,
    label: 'community',
    host: (page) => isHostIn(page.host, COMMUNITY_HOSTS),
    type: hasType('community', 'social'),
  },
  { id: 9, label: 'out_of_reach', type: hasType('portal') },
  { id: 10, label: 'out_of_reach', type: hasType('reference', 'public') },
];

function parseUrl(url: string): { host: string; path: string } {
  try {
    const parsed = new URL(url);
    let path = parsed.pathname;
    try {
      path = decodeURIComponent(path);
    } catch {
      // A malformed percent escape leaves the raw path, which the keyword rule can still read.
    }
    return { host: parsed.hostname.toLowerCase(), path };
  } catch {
    return { host: '', path: '' };
  }
}

function canonicalHost(host: string): string {
  return host.toLowerCase().replace(LEADING_SUBDOMAIN, '');
}

function isPathUnder(path: string, prefix: string): boolean {
  const base = prefix.endsWith('/') ? prefix.slice(0, -1) : prefix;
  return path === base || path.startsWith(`${base}/`);
}

type BrandHosts = BrandHostMap['brands'][EntityId];

function ownsByHost(entry: BrandHosts, host: string): boolean {
  return entry.hosts.some((owned) => isHostIn(canonicalHost(host), [canonicalHost(owned)]));
}

function ownsByPath(entry: BrandHosts, host: string, path: string): boolean {
  return entry.pathPrefixes.some(
    (owned) => canonicalHost(owned.host) === canonicalHost(host) && isPathUnder(path, owned.prefix),
  );
}

function buildContext(page: PageInput, brandId: EntityId, brandHosts: BrandHostMap): RuleContext {
  const { host, path } = parseUrl(page.url);
  const own = brandHosts.brands[brandId];
  const isOwnedByBrandPath = own !== undefined && ownsByPath(own, host, path);
  const isOwnedByBrand = own !== undefined && (ownsByHost(own, host) || isOwnedByBrandPath);
  const isOwnedByOtherBrand = Object.entries(brandHosts.brands).some(
    ([id, entry]) => id !== brandId && (ownsByHost(entry, host) || ownsByPath(entry, host, path)),
  );
  return {
    host,
    path,
    title: page.title ?? '',
    type: page.genrankType ?? null,
    isOwnedByBrand,
    isOwnedByBrandPath,
    isOwnedByOtherBrand,
  };
}

/**
 * Labels one cited page for one brand. A brand without a `brandHosts` entry never matches rule 1.
 * A page no rule matches is `unclassified` (rule 11), counted apart and never as out of reach.
 */
export function classifyPage(
  page: PageInput,
  brandId: EntityId,
  brandHosts: BrandHostMap,
): PageClassification {
  const context = buildContext(page, brandId, brandHosts);
  const rule =
    ACTIONABILITY_RULES.find((candidate) => candidate.host?.(context) === true) ??
    ACTIONABILITY_RULES.find((candidate) => candidate.type?.(context) === true);
  if (rule === undefined) return { ruleId: UNCLASSIFIED_RULE_ID, label: 'unclassified' };
  return { ruleId: rule.id, label: rule.label };
}

const ACTIONABLE: ReadonlySet<ActionabilityClass> = new Set([
  'own_site',
  'review_platform',
  'directory_listing',
  'media',
  'comparison_site',
  'community',
]);

export function isActionable(label: ActionabilityClass): boolean {
  return ACTIONABLE.has(label);
}

/** Actionable share: k = actionable pages, n = all pages minus unclassified ones. */
export function actionableShare(labels: readonly ActionabilityClass[]): Count {
  const classified = labels.filter((label) => label !== 'unclassified');
  return { k: classified.filter(isActionable).length, n: classified.length };
}
