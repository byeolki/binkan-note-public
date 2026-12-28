/*
 * Some text in the data keeps the HTML entities its source wrote: cited pages' titles and
 * sentences ("&middot;", "&lsquo;") and a few answer texts ("&amp;"). Astro escapes text, so an
 * entity left in place prints literally; site-side text passes through here once before it shows.
 */
// HTML's Greek letter names in code point order. Blog titles use them as separators
// ("앱추천&Iota;만화원서"); U+03A2 has no letter, and final sigma is the only lowercase extra.
const GREEK_CAPITALS =
  'Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Pi Rho - Sigma Tau Upsilon Phi Chi Psi Omega';
const GREEK_CAPITAL_ALPHA = 0x391;
const GREEK_SMALL_ALPHA = 0x3b1;

function greekLetterEntities(): Record<string, string> {
  return Object.fromEntries(
    GREEK_CAPITALS.split(' ').flatMap((name, index) => {
      if (name === '-') return [['sigmaf', String.fromCodePoint(GREEK_SMALL_ALPHA + index)]];
      return [
        [name, String.fromCodePoint(GREEK_CAPITAL_ALPHA + index)],
        [name.toLowerCase(), String.fromCodePoint(GREEK_SMALL_ALPHA + index)],
      ];
    }),
  );
}

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  middot: '·',
  bull: '•',
  hellip: '…',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  laquo: '«',
  raquo: '»',
  rarr: '→',
  larr: '←',
  times: '×',
  copy: '©',
  reg: '®',
  trade: '™',
  ...greekLetterEntities(),
};
// `&amp;` is left for a pass of its own so "&amp;lt;" ends as the text "&lt;", not "<".
const ENTITY_EXCEPT_AMP = /&(?:#(\d{1,7})|#[xX]([\da-fA-F]{1,6})|(?!amp;)([a-zA-Z]+));/gu;
const AMP_ENTITY = /&amp;/gu;
const MAX_CODE_POINT = 0x10ffff;

function decodeEntity(entity: string, decimal?: string, hex?: string, name?: string): string {
  if (name !== undefined) return NAMED_ENTITIES[name] ?? entity;
  const code = decimal !== undefined ? Number(decimal) : parseInt(hex ?? '', 16);
  return code > 0 && code <= MAX_CODE_POINT ? String.fromCodePoint(code) : entity;
}

/**
 * Text with one level of HTML entities decoded: named, decimal and hex entities, `&amp;` last.
 * An unknown entity or a lone `&` stays as written. Decoding is one level only, the level the
 * data carries, so a doubly escaped "&amp;amp;" ends as the text "&amp;".
 */
export function decodeEntities(text: string): string {
  return text
    .replace(ENTITY_EXCEPT_AMP, (entity, decimal?: string, hex?: string, name?: string) =>
      decodeEntity(entity, decimal, hex, name),
    )
    .replace(AMP_ENTITY, '&');
}
