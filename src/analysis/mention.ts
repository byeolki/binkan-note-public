/**
 * Brand mention matching (design 2.6), shared by quotes and the page check. Deterministic: no
 * guessed transliterations, only the terms a brand's name and API aliases give.
 */
import type { EntityId } from '@contracts/types.ts';
import { MIN_HANGUL_SYLLABLES, MIN_LATIN_ALNUM_CHARS } from './constants.ts';
import { MENTION_STOPLIST } from './data/mention-stoplist.ts';

const PARENTHETICAL = /\s*\([^)]*\)\s*/gu;
// NFKC turns ㈜ into (주), so both spellings meet this pattern after normalization.
const CORPORATE_MARKERS = /주식회사|\(주\)/gu;
const STRIPPED_CHARS = /[\p{P}\p{S}\p{Z}\s]/gu;
const STRIPPED_CHAR = /^[\p{P}\p{S}\p{Z}\s]$/u;
const HANGUL_SYLLABLE = /[가-힣]/gu;
const HANGUL_ANY = /[ᄀ-ᇿ㄰-㆏가-힣]/u;
const LATIN_LETTER = /[a-z]/gu;
const LATIN_ALNUM = /[a-z0-9]/gu;
const ASCII_TERM = /^[a-z0-9\p{P}\p{S}\p{Z}\s]+$/u;
const ASCII_ALNUM_RUN = /[a-z0-9]+/gu;
// Spaces, tabs, punctuation and symbols only: a multi-word name never spans other words or lines.
const SEPARATOR = '[\\p{Zs}\\t\\p{P}\\p{S}]';
const MAX_SEPARATOR_CHARS = 3;
const MIN_OTHER_CHARS = 2;
const STOPLIST = new Set(MENTION_STOPLIST);

function collapseSpaces(text: string): string {
  return text.replace(/\s+/gu, ' ').trim();
}

/**
 * The design 2.6 term list for a brand, before the length and stoplist filters: the name, the
 * name without a parenthetical qualifier, the API aliases, and each of those without
 * 주식회사/㈜/(주). Deduplicated, name first.
 */
export function aliasTerms(entity: { name: string; aliases?: readonly string[] | null }): string[] {
  const bases = [entity.name, entity.name.replace(PARENTHETICAL, ' '), ...(entity.aliases ?? [])];
  const terms: string[] = [];
  for (const base of bases) {
    const plain = collapseSpaces(base);
    const withoutMarker = collapseSpaces(base.normalize('NFKC').replace(CORPORATE_MARKERS, ' '));
    for (const term of [plain, withoutMarker]) {
      if (term !== '' && !terms.includes(term)) terms.push(term);
    }
  }
  return terms;
}

/** Matcher normalization: NFKC, lowercase, whitespace and punctuation removed (7.1 spacing rule). */
export function normalizeForMatch(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(STRIPPED_CHARS, '');
}

export type TermKind = 'hangul' | 'latin' | 'other';

/** A term ready for matching, after the length filter. */
export interface MatchTerm {
  term: string;
  kind: TermKind;
  normalized: string;
  /** On the common-word stoplist: a match on it alone is only "언급 추정". */
  isStoplisted: boolean;
  /** Latin and digit-only terms: matcher on the unstripped text with ASCII word boundaries. */
  pattern: RegExp | null;
}

function countMatches(text: string, pattern: RegExp): number {
  return text.match(pattern)?.length ?? 0;
}

function kindOf(lowered: string): TermKind {
  if (HANGUL_ANY.test(lowered)) return 'hangul';
  if (ASCII_TERM.test(lowered) && countMatches(lowered, LATIN_LETTER) > 0) return 'latin';
  return 'other';
}

function isLongEnough(kind: TermKind, lowered: string, normalized: string): boolean {
  if (kind === 'hangul') return countMatches(normalized, HANGUL_SYLLABLE) >= MIN_HANGUL_SYLLABLES;
  // Digits count towards the Latin length, so GS25 stays while CU is dropped.
  if (kind === 'latin') return countMatches(lowered, LATIN_ALNUM) >= MIN_LATIN_ALNUM_CHARS;
  return normalized.length >= MIN_OTHER_CHARS;
}

function joinerBetween(left: string, right: string): string {
  // An empty joiner between single letters would read "inn" as "In-N".
  const min = left.length === 1 || right.length === 1 ? 1 : 0;
  return `${SEPARATOR}{${String(min)},${String(MAX_SEPARATOR_CHARS)}}`;
}

function asciiPattern(lowered: string): RegExp {
  const runs = lowered.match(ASCII_ALNUM_RUN) ?? [];
  const body = runs
    .map((run, index) => (index === 0 ? run : `${joinerBetween(runs[index - 1] ?? '', run)}${run}`))
    .join('');
  return new RegExp(`(?<![a-z0-9])${body}(?![a-z0-9])`, 'gu');
}

function isComposedOfStoplist(normalized: string): boolean {
  const reachable = new Array<boolean>(normalized.length + 1).fill(false);
  reachable[0] = true;
  for (let end = 1; end <= normalized.length; end += 1) {
    for (let start = 0; start < end && reachable[end] !== true; start += 1) {
      if (reachable[start] === true && STOPLIST.has(normalized.slice(start, end))) {
        reachable[end] = true;
      }
    }
  }
  return reachable[normalized.length] === true;
}

/**
 * Prepares terms for matching: drops aliases shorter than 2 Hangul syllables or 3 Latin letters
 * and digits, and flags terms made only of stoplist entries (one entry, or several run together).
 */
export function prepareTerms(terms: readonly string[]): MatchTerm[] {
  const prepared: MatchTerm[] = [];
  for (const term of terms) {
    const lowered = term.normalize('NFKC').toLowerCase();
    const normalized = normalizeForMatch(term);
    const kind = kindOf(lowered);
    if (normalized === '' || !isLongEnough(kind, lowered, normalized)) continue;
    if (prepared.some((other) => other.normalized === normalized && other.kind === kind)) continue;
    const isAscii = kind === 'latin' || (kind === 'other' && ASCII_TERM.test(lowered));
    prepared.push({
      term,
      kind,
      normalized,
      isStoplisted: isComposedOfStoplist(normalized),
      pattern: isAscii ? asciiPattern(lowered) : null,
    });
  }
  return prepared;
}

/** One brand with its prepared terms. */
export interface BrandTerms {
  id: EntityId;
  terms: readonly MatchTerm[];
}

/** Prepares a brand from its entity record (name and API aliases). */
export function brandTerms(entity: {
  id: EntityId;
  name: string;
  aliases?: readonly string[] | null;
}): BrandTerms {
  return { id: entity.id, terms: prepareTerms(aliasTerms(entity)) };
}

/**
 * False when every alias fell to the length filter (`합`, `뮬(MULE)`): such a brand can never be
 * found, so a check on it must report "not run" rather than "not mentioned".
 */
export function hasUsableTerms(brand: BrandTerms): boolean {
  return brand.terms.length > 0;
}

/** A text normalized once and shared by every brand matched against it. */
export interface PreparedText {
  /** NFKC, lowercase; all spans index into this string. */
  normalized: string;
  stripped: string;
  /** For each stripped code unit, its index in `normalized`. */
  strippedOrigin: readonly number[];
  /** Per `normalized` code unit: false for spaces, punctuation and symbols. */
  isSignificant: readonly boolean[];
}

export function prepareText(text: string): PreparedText {
  const normalized = text.normalize('NFKC').toLowerCase();
  let stripped = '';
  const strippedOrigin: number[] = [];
  const isSignificant: boolean[] = [];
  let index = 0;
  for (const char of normalized) {
    const significant = !STRIPPED_CHAR.test(char);
    for (let unit = 0; unit < char.length; unit += 1) {
      isSignificant.push(significant);
      if (significant) strippedOrigin.push(index + unit);
    }
    if (significant) stripped += char;
    index += char.length;
  }
  return { normalized, stripped, strippedOrigin, isSignificant };
}

/** A half-open range of `PreparedText.normalized`. */
export interface CharSpan {
  start: number;
  end: number;
}

export interface MentionMatch {
  /** Letters and digits covered by the counted spans (each counted once); 0 means no match. */
  matchedChars: number;
  /** True when only stoplisted terms matched. */
  ambiguous: boolean;
  /** The counted spans, in `PreparedText.normalized` coordinates. */
  spans: readonly CharSpan[];
}

interface RawMatch extends CharSpan {
  brandIndex: number;
  isStoplisted: boolean;
}

function termSpans(prepared: PreparedText, term: MatchTerm): CharSpan[] {
  if (term.pattern !== null) {
    return [...prepared.normalized.matchAll(term.pattern)].map((match) => ({
      start: match.index,
      end: match.index + match[0].length,
    }));
  }
  const spans: CharSpan[] = [];
  const length = term.normalized.length;
  let from = prepared.stripped.indexOf(term.normalized);
  while (from !== -1) {
    const start = prepared.strippedOrigin[from] ?? 0;
    const end = (prepared.strippedOrigin[from + length - 1] ?? start) + 1;
    spans.push({ start, end });
    from = prepared.stripped.indexOf(term.normalized, from + 1);
  }
  return spans;
}

function isInsideLonger(inner: RawMatch, outer: RawMatch): boolean {
  return (
    outer.brandIndex !== inner.brandIndex &&
    outer.start <= inner.start &&
    outer.end >= inner.end &&
    outer.end - outer.start > inner.end - inner.start
  );
}

function significantCount(prepared: PreparedText, spans: readonly CharSpan[]): number {
  const covered = new Set<number>();
  for (const span of spans) {
    for (let index = span.start; index < span.end; index += 1) {
      if (prepared.isSignificant[index] === true) covered.add(index);
    }
  }
  return covered.size;
}

function toMention(prepared: PreparedText, matches: readonly RawMatch[]): MentionMatch {
  const sure = matches.filter((match) => !match.isStoplisted);
  const counted = sure.length > 0 ? sure : matches;
  const spans = counted.map(({ start, end }) => ({ start, end }));
  const matchedChars = significantCount(prepared, spans);
  return { matchedChars, ambiguous: sure.length === 0 && matchedChars > 0, spans };
}

/**
 * Matches every brand at once against one prepared text. Hangul (and other non-Latin) terms
 * match as substrings of the stripped text; Latin and digit-only terms need ASCII word
 * boundaries on the unstripped text. A match lying entirely inside a longer match of another
 * brand is dropped (라공방 inside 마라공방). Stoplisted terms count only when nothing else of the
 * brand matched.
 *
 * @returns one entry per brand id, in input order; `matchedChars` is 0 for a brand not found.
 */
export function matchBrands(
  prepared: PreparedText,
  brands: readonly BrandTerms[],
): ReadonlyMap<EntityId, MentionMatch> {
  const all: RawMatch[] = brands.flatMap((brand, brandIndex) =>
    brand.terms.flatMap((term) =>
      termSpans(prepared, term).map((span) => ({
        ...span,
        brandIndex,
        isStoplisted: term.isStoplisted,
      })),
    ),
  );
  const kept = all.filter((match) => !all.some((other) => isInsideLonger(match, other)));
  return new Map(
    brands.map((brand, brandIndex) => [
      brand.id,
      toMention(
        prepared,
        kept.filter((match) => match.brandIndex === brandIndex),
      ),
    ]),
  );
}
