/**
 * Cited URLs as the site keeps them. Answers cite pages with share tokens, sessions and tracking
 * parameters in the query (a cafe.naver.com `art=` JWT, `utm_source=openai`); those identify a
 * visitor, not a page, and must not reach the derived site. Every cited URL is normalized once,
 * when the raw view is read, so page records, keys, page-check targets and actions all see the
 * same form.
 */

/** A JSON Web Token's header and payload: two base64url parts that each start with `{"`. */
const JWT_LIKE_SOURCE = String.raw`eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}`;
const JWT_LIKE = new RegExp(JWT_LIKE_SOURCE, 'u');
const JWT_LIKES = new RegExp(`${JWT_LIKE_SOURCE}(?:\\.[A-Za-z0-9_-]*)?`, 'gu');
const JWT_MASK = 'eyJ…[masked]';

const SECRET_PARAMS: ReadonlySet<string> = new Set([
  'art',
  'token',
  'access_token',
  'auth',
  'sig',
  'signature',
  'session',
  'sessionid',
  'jsessionid',
  'ticket',
]);
// Cited news and shop pages use these names for article ids and product codes
// (`view.php?key=20251201…`, `?code=12345678`, `?sid=101`); dropping those would send readers to
// a different page and merge distinct articles into one record. They go only when the value
// looks like a secret rather than an id.
const AMBIGUOUS_SECRET_PARAMS: ReadonlySet<string> = new Set(['sid', 'key', 'code']);
const ID_MAX_CHARS = 16;
const DIGITS_ONLY = /^\d+$/u;
const TRACKING_PARAMS: ReadonlySet<string> = new Set(['fbclid', 'gclid']);
const TRACKING_PREFIX = 'utm_';
const PATH_SESSION = /;jsessionid=[^;/?#]*/giu;
// Answers sometimes copy a query from HTML source, so `&amp;` arrives as the separator and the
// next name carries an `amp;` prefix.
const HTML_AMP_PREFIX = /^(?:amp;)+/u;

/** True when the text holds a JWT-like string anywhere. */
export function hasJwtLike(text: string): boolean {
  return JWT_LIKE.test(text);
}

/** The text with every JWT-like string replaced by a fixed mask, safe to print. */
export function maskJwtLike(text: string): string {
  return text.replace(JWT_LIKES, JWT_MASK);
}

function decodedName(raw: string): string {
  try {
    return decodeURIComponent(raw.replace(/\+/gu, ' ')).toLowerCase();
  } catch {
    return raw.toLowerCase();
  }
}

function decodedValue(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function looksLikeSecret(value: string): boolean {
  return value.length > ID_MAX_CHARS && !DIGITS_ONLY.test(value);
}

function isDroppedParam(pair: string, dropNamed: boolean): boolean {
  // Checked on the whole pair, so a bare `?<JWT>` with no `=` goes too.
  if (hasJwtLike(pair) || hasJwtLike(decodedValue(pair))) return true;
  if (!dropNamed) return false;
  const separator = pair.indexOf('=');
  const name = decodedName(separator === -1 ? pair : pair.slice(0, separator)).replace(
    HTML_AMP_PREFIX,
    '',
  );
  const value = separator === -1 ? '' : pair.slice(separator + 1);
  if (AMBIGUOUS_SECRET_PARAMS.has(name)) return looksLikeSecret(decodedValue(value));
  return SECRET_PARAMS.has(name) || TRACKING_PARAMS.has(name) || name.startsWith(TRACKING_PREFIX);
}

function cleanQuery(query: string, dropNamed: boolean): string {
  return query
    .split('&')
    .filter((pair) => pair !== '' && !isDroppedParam(pair, dropNamed))
    .join('&');
}

function isParsable(url: string): boolean {
  try {
    new URL(url);
    return true;
  } catch {
    return false;
  }
}

function cleanFragment(fragment: string, dropNamed: boolean): string {
  // A single-page app route (`#/route?page=2`) keeps its route; only its query is cleaned.
  const queryAt = fragment.indexOf('?');
  if (queryAt === -1) return hasJwtLike(fragment) ? '' : `#${fragment}`;
  const route = fragment.slice(0, queryAt);
  if (hasJwtLike(route)) return '';
  const kept = cleanQuery(fragment.slice(queryAt + 1), dropNamed);
  return `#${route}${kept === '' ? '' : `?${kept}`}`;
}

interface UrlParts {
  base: string;
  query: string | null;
  fragment: string | null;
}

function splitUrl(url: string): UrlParts {
  const hashAt = url.indexOf('#');
  const beforeHash = hashAt === -1 ? url : url.slice(0, hashAt);
  const fragment = hashAt === -1 ? null : url.slice(hashAt + 1);
  const queryAt = beforeHash.indexOf('?');
  return queryAt === -1
    ? { base: beforeHash, query: null, fragment }
    : { base: beforeHash.slice(0, queryAt), query: beforeHash.slice(queryAt + 1), fragment };
}

export interface NormalizedUrl {
  url: string;
  /** False when `new URL` cannot parse the input; only JWT-like parameters were dropped then. */
  isParsable: boolean;
}

/**
 * Drops query parameters that carry sessions, tokens or tracking (and the `;jsessionid=` path
 * form; `sid`, `key` and `code` only with a value longer than 16 characters that is not all
 * digits), plus any parameter holding a JWT-like string whatever its name. A name behind an
 * HTML-escaped `&amp;` separator is matched without its `amp;` prefix. Everything else keeps its
 * order and its exact encoding; an emptied `?` goes. A fragment route with a query (`#/r?a=1`)
 * keeps the route and has its query cleaned the same way; any other fragment holding a JWT-like
 * string is dropped. An unparsable URL loses only JWT-like parameters, since its parts cannot be told
 * apart with confidence.
 */
export function normalizeCitedUrl(url: string): NormalizedUrl {
  const parsable = isParsable(url);
  const { base, query, fragment } = splitUrl(url);
  const path = parsable ? base.replace(PATH_SESSION, '') : base;
  const kept = query === null ? '' : cleanQuery(query, parsable);
  const keptFragment = fragment === null ? '' : cleanFragment(fragment, parsable);
  return {
    url: `${path}${kept === '' ? '' : `?${kept}`}${keptFragment}`,
    isParsable: parsable,
  };
}

// Ends at the first non-ASCII character: answers write Korean right after a URL with no space
// (`…/p?a=1에서`), and that text must not be read, or dropped, as part of the last parameter.
const BARE_URL = /https?:\/\/[^\s<>()[\]"'`*\P{ASCII}]+/gu;
// Same set as the quote cleaner's escapes, minus `*`, which already ends a bare URL.
const MARKDOWN_ESCAPE = /\\([\\`_~#|\-[\]()!.+{}>])/gu;

/**
 * Normalizes every bare http(s) URL inside a Markdown text (`normalizeCitedUrl`). Backslash
 * escapes inside a URL are removed first, so `utm\_source` or a token split by `\_` is seen whole.
 */
export function normalizeUrlsIn(text: string): string {
  return text.replace(BARE_URL, (url) => normalizeCitedUrl(url.replace(MARKDOWN_ESCAPE, '$1')).url);
}

/**
 * JSON paths (`worklists[3].gaps[0].quotes[1].text`) of every string, or object key, holding a
 * JWT-like string. Paths never contain the matched value.
 */
export function jwtLikePaths(value: unknown, path = '$'): string[] {
  if (typeof value === 'string') return hasJwtLike(value) ? [path] : [];
  if (Array.isArray(value)) {
    return value.flatMap((item: unknown, index) => jwtLikePaths(item, `${path}[${String(index)}]`));
  }
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, item]) =>
    hasJwtLike(key) ? [`${path}.<masked key>`] : jwtLikePaths(item, `${path}.${key}`),
  );
}
