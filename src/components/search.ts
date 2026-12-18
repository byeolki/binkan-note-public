/**
 * Covered-brand search (design 2.8). Pure functions shared by the build, which writes the index,
 * and the browser script on `/` and `/brands`, which reads it. No live lookup.
 */
import { normalizeForMatch } from '../analysis/mention.ts';

export interface SearchCategory {
  key: string;
  nameKo: string;
  rank: number;
  path: string;
}

export interface SearchEntry {
  id: string;
  name: string;
  /** Normalized name, aliases and full website hosts, for exact matches. */
  keys: string[];
  /**
   * Normalized name, aliases and the host labels before the public suffix, for partial matches
   * and the nearest brands, so a query such as "co" or "kr" does not match every host.
   */
  partialKeys: string[];
  /** Website hosts without a leading www., for the same-host rule. */
  hosts: string[];
  categories: SearchCategory[];
}

export interface CoveredCategory {
  key: string;
  nameKo: string;
  brandCount: number;
}

export interface SearchIndex {
  entries: SearchEntry[];
  categories: CoveredCategory[];
  /** The top-N brands per category the site covers, stated in the uncovered message. */
  coveredTopN: number;
}

export type SearchResult =
  | { kind: 'empty' }
  | { kind: 'too_short' }
  /** `categories` holds covered categories whose name also contains the query, often empty. */
  | { kind: 'match'; entries: SearchEntry[]; categories: CoveredCategory[] }
  | { kind: 'category'; categories: CoveredCategory[] }
  | { kind: 'uncovered'; nearest: SearchEntry[] };

const URL_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//u;
const LEADING_WWW = /^www\./u;
const HOST_LIKE = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/u;
const MIN_PARTIAL_CHARS = 2;
const NEAREST_LIMIT = 3;
/**
 * Normalized edit distance above which a covered brand is too far to suggest: about one edit per
 * three characters. Looser values let a shared generic suffix (커피, 베이글) pass for a near miss.
 */
const MAX_NEAREST_DISTANCE = 0.34;
/**
 * Public suffixes stripped from hosts before partial matching, longest first. `example` keeps the
 * sample hosts behaving like real ones.
 */
const PUBLIC_SUFFIXES = [
  'co.kr',
  'or.kr',
  'ne.kr',
  'go.kr',
  'ac.kr',
  're.kr',
  'pe.kr',
  'com',
  'net',
  'org',
  'kr',
  'co',
  'io',
  'me',
  'app',
  'shop',
  'site',
  'info',
  'biz',
  'example',
];

/** A website host without scheme, path or leading www., lowercased. */
export function canonicalHost(text: string): string {
  const withoutScheme = text.trim().toLowerCase().replace(URL_SCHEME, '');
  const host = withoutScheme.split(/[/?#]/u)[0] ?? '';
  return host.replace(LEADING_WWW, '');
}

/** The search normalization: hosts lose scheme, path and www.; then design 2.6 normalization. */
export function normalizeQuery(text: string): string {
  const host = canonicalHost(text);
  return normalizeForMatch(HOST_LIKE.test(host) ? host : text);
}

/** The host labels before its public suffix ("gureum" for "m.gureum.co.kr"); '' when none. */
export function hostLabels(host: string): string {
  const canonical = canonicalHost(host);
  const suffix = PUBLIC_SUFFIXES.find(
    (candidate) => canonical === candidate || canonical.endsWith(`.${candidate}`),
  );
  if (suffix === undefined) return canonical;
  return canonical.slice(0, Math.max(0, canonical.length - suffix.length - 1));
}

interface KeyInput {
  name: string;
  aliases: readonly string[];
  hosts: readonly string[];
}

function distinctKeys(keys: readonly string[]): string[] {
  return [...new Set(keys.filter((key) => key !== ''))];
}

export function searchKeys(input: KeyInput): string[] {
  return distinctKeys(
    [input.name, ...input.aliases]
      .map(normalizeForMatch)
      .concat(input.hosts.map((host) => normalizeForMatch(canonicalHost(host)))),
  );
}

export function partialSearchKeys(input: KeyInput): string[] {
  return distinctKeys(
    [input.name, ...input.aliases]
      .map(normalizeForMatch)
      .concat(input.hosts.map((host) => normalizeForMatch(hostLabels(host)))),
  );
}

/** Levenshtein distance divided by the longer length: 0 is equal, 1 shares nothing. */
export function normalizedEditDistance(a: string, b: string): number {
  const longer = Math.max(a.length, b.length);
  if (longer === 0) return 0;
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const substitution = (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1);
      current.push(Math.min((previous[j] ?? 0) + 1, (current[j - 1] ?? 0) + 1, substitution));
    }
    previous = current;
  }
  return (previous[b.length] ?? longer) / longer;
}

/** A query host counts only with a label beyond a known suffix, so "co.kr" shares no host. */
function sharesHost(entry: SearchEntry, queryHost: string): boolean {
  if (!HOST_LIKE.test(queryHost) || hostLabels(queryHost) === '') return false;
  return entry.hosts.some(
    (host) =>
      host === queryHost || queryHost.endsWith(`.${host}`) || host.endsWith(`.${queryHost}`),
  );
}

function nearestEntries(index: SearchIndex, query: string, queryHost: string): SearchEntry[] {
  const sameHost = index.entries.filter((entry) => sharesHost(entry, queryHost));
  const byDistance = index.entries
    .filter((entry) => !sameHost.includes(entry))
    .map((entry) => ({
      entry,
      distance: Math.min(...entry.partialKeys.map((key) => normalizedEditDistance(query, key))),
    }))
    .filter((item) => item.distance <= MAX_NEAREST_DISTANCE)
    .sort((a, b) => a.distance - b.distance || a.entry.name.localeCompare(b.entry.name, 'ko'))
    .map((item) => item.entry);
  return [...sameHost, ...byDistance].slice(0, NEAREST_LIMIT);
}

/**
 * The query for partial matching. Partial keys hold host labels without their public suffix, so a
 * host-like query ("gureum.co") is cut the same way; a bare suffix ("co.kr") leaves nothing.
 */
function partialQueryOf(rawQuery: string, query: string): string {
  const host = canonicalHost(rawQuery);
  return HOST_LIKE.test(host) ? normalizeForMatch(hostLabels(host)) : query;
}

/** Covered categories whose name contains the query, so "카페" leads to its brands. */
function matchingCategories(index: SearchIndex, query: string): CoveredCategory[] {
  return index.categories.filter((category) => normalizeForMatch(category.nameKo).includes(query));
}

/**
 * Exact key matches win; otherwise partial keys that contain the query. A match also carries the
 * covered categories the query names. A query under two characters asks for more; a miss that
 * names a covered category gives that category; any other miss gives the uncovered state with the
 * nearest covered brands, same host first.
 */
export function searchBrands(index: SearchIndex, rawQuery: string): SearchResult {
  const query = normalizeQuery(rawQuery);
  if (query === '') return { kind: 'empty' };
  const categories = matchingCategories(index, query);
  const exact = index.entries.filter((entry) => entry.keys.includes(query));
  if (exact.length > 0) return { kind: 'match', entries: exact, categories };
  if (query.length < MIN_PARTIAL_CHARS) return { kind: 'too_short' };
  const partialQuery = partialQueryOf(rawQuery, query);
  const partial =
    partialQuery === ''
      ? []
      : index.entries.filter((entry) =>
          entry.partialKeys.some((key) => key.includes(partialQuery)),
        );
  if (partial.length > 0) return { kind: 'match', entries: partial, categories };
  if (categories.length > 0) return { kind: 'category', categories };
  return { kind: 'uncovered', nearest: nearestEntries(index, query, canonicalHost(rawQuery)) };
}

/**
 * The one audit page a result leads to, or null when the visitor has to pick. A query that also
 * names a category may be asking for the category, so it never jumps straight to a brand.
 */
export function singleDestination(result: SearchResult): string | null {
  if (result.kind !== 'match' || result.entries.length !== 1 || result.categories.length > 0)
    return null;
  const categories = result.entries[0]?.categories ?? [];
  return categories.length === 1 ? (categories[0]?.path ?? null) : null;
}
