/**
 * The visible text of a built HTML fragment: tags dropped, spaces collapsed and the entities
 * Astro writes for `&`, `<`, `>`, `"` and `'` decoded, so copy with those signs (a brand like
 * "본죽&비빔밥") compares equal to the string the copy builder returns. `&amp;` is decoded last, so
 * an escaped entity in the source text ("&amp;lt;") stays an entity ("&lt;").
 */
export function htmlText(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;|\u00a0/gu, ' ')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#34;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&#x27;', "'")
    .replaceAll('&amp;', '&')
    .replace(/\s+/g, ' ')
    .trim();
}
