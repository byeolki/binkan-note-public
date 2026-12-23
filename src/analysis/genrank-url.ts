const GENRANK_BASE = 'https://www.genrank.com/ko-kr';

/** Public GenRank page of a category (`c`), question (`q`) or entity (`e`). */
export function genrankUrl(kind: 'c' | 'q' | 'e', slug: string): string {
  return `${GENRANK_BASE}/${kind}/${encodeURIComponent(slug)}`;
}
