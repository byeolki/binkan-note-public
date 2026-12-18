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
  /** Normalized name, aliases and website hosts. */
  keys: string[];
  /** Website hosts without a leading www., for the same-host rule. */
  hosts: string[];
  categories: SearchCategory[];
}

export interface CoveredCategory {
  key: string;
  nameKo: string;
}

export interface SearchIndex {
  entries: SearchEntry[];
  categories: CoveredCategory[];
}

export type SearchResult =
  | { kind: 'empty' }
  | { kind: 'match'; entries: SearchEntry[] }
  | { kind: 'uncovered'; nearest: SearchEntry[] };

const URL_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//u;
const LEADING_WWW = /^www\./u;
const HOST_LIKE = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/u;
const MIN_PARTIAL_CHARS = 2;
const NEAREST_LIMIT = 3;
/** Normalized edit distance above which a covered brand is too far to suggest. */
const MAX_NEAREST_DISTANCE = 0.6;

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

export function searchKeys(input: {
  name: string;
  aliases: readonly string[];
  hosts: readonly string[];
}): string[] {
  const keys = [input.name, ...input.aliases]
    .map(normalizeForMatch)
    .concat(input.hosts.map((host) => normalizeForMatch(canonicalHost(host))));
  return [...new Set(keys.filter((key) => key !== ''))];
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

function sharesHost(entry: SearchEntry, queryHost: string): boolean {
  if (!HOST_LIKE.test(queryHost)) return false;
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
      distance: Math.min(...entry.keys.map((key) => normalizedEditDistance(query, key))),
    }))
    .filter((item) => item.distance <= MAX_NEAREST_DISTANCE)
    .sort((a, b) => a.distance - b.distance || a.entry.name.localeCompare(b.entry.name, 'ko'))
    .map((item) => item.entry);
  return [...sameHost, ...byDistance].slice(0, NEAREST_LIMIT);
}

/**
 * Exact key matches win; otherwise keys that contain the query (two characters or more). No match
 * gives the uncovered state with the nearest covered brands, same host first.
 */
export function searchBrands(index: SearchIndex, rawQuery: string): SearchResult {
  const query = normalizeQuery(rawQuery);
  if (query === '') return { kind: 'empty' };
  const exact = index.entries.filter((entry) => entry.keys.includes(query));
  if (exact.length > 0) return { kind: 'match', entries: exact };
  if (query.length >= MIN_PARTIAL_CHARS) {
    const partial = index.entries.filter((entry) => entry.keys.some((key) => key.includes(query)));
    if (partial.length > 0) return { kind: 'match', entries: partial };
  }
  return { kind: 'uncovered', nearest: nearestEntries(index, query, canonicalHost(rawQuery)) };
}

/** The one audit page a result leads to, or null when the visitor has to pick. */
export function singleDestination(result: SearchResult): string | null {
  if (result.kind !== 'match' || result.entries.length !== 1) return null;
  const categories = result.entries[0]?.categories ?? [];
  return categories.length === 1 ? (categories[0]?.path ?? null) : null;
}
