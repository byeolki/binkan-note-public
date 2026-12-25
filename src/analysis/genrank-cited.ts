/**
 * GenRank.com pages among an answer's citations. The host rule is exact, so there is no matcher
 * error in which citations count.
 */
import type { GenrankCitation, GenrankPageKind } from '@contracts/types.ts';

const GENRANK_HOST = 'genrank.com';
const LOCALE_SEGMENT = /^[a-z]{2}-[a-z]{2}$/iu;
const RESULT_KINDS: ReadonlySet<GenrankPageKind> = new Set(['q_same', 'q_other', 'c', 'e']);

function parsedUrl(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    // A cited URL `new URL` rejects is not a GenRank page: GenRank links are well formed.
    return null;
  }
}

function decodedSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    // A broken escape (a cut-off link) names no question slug; compare the segment as written.
    return segment;
  }
}

/** Whether the URL's host is genrank.com or one of its subdomains. */
export function isGenrankUrl(url: string): boolean {
  const host = parsedUrl(url)?.hostname.toLowerCase();
  return host !== undefined && (host === GENRANK_HOST || host.endsWith(`.${GENRANK_HOST}`));
}

/**
 * What a GenRank.com URL is, from its path after an optional locale segment (`/ko-kr/e/x`).
 * `questionSlug` is the question the citing answer answers, to tell its own page from others.
 */
export function genrankPageKind(url: string, questionSlug: string): GenrankPageKind {
  const parsed = parsedUrl(url);
  if (parsed === null) return 'other';
  const segments = parsed.pathname.split('/').filter((segment) => segment !== '');
  const rest = LOCALE_SEGMENT.test(segments[0] ?? '') ? segments.slice(1) : segments;
  const [kind, slug] = rest;
  if (kind === 'c' || kind === 'e' || kind === 'newsroom') return kind;
  if (kind !== 'q' || slug === undefined) return 'other';
  return decodedSegment(slug) === questionSlug ? 'q_same' : 'q_other';
}

/** Whether the page kind is one GenRank builds from AI answers (question, category, brand). */
export function isResultPageKind(kind: GenrankPageKind): boolean {
  return RESULT_KINDS.has(kind);
}

/** The GenRank.com entries of a citation list in API order, with their 1-based positions. */
export function genrankCitations(
  citedUrls: readonly string[],
  questionSlug: string,
): GenrankCitation[] {
  return citedUrls.flatMap((url, index) =>
    isGenrankUrl(url)
      ? [{ position: index + 1, url, kind: genrankPageKind(url, questionSlug) }]
      : [],
  );
}
