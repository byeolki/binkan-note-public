/**
 * Brand mention matching (design 2.6), shared by quotes and the page check. Deterministic: no
 * guessed transliterations, only the terms a brand's name and API aliases give.
 */
import { MIN_HANGUL_SYLLABLES, MIN_LATIN_LETTERS } from './constants.ts';
import { MENTION_STOPLIST } from './data/mention-stoplist.ts';

const PARENTHETICAL = /\s*\([^)]*\)\s*/gu;
// NFKC turns ㈜ into (주), so both spellings meet this pattern after normalization.
const CORPORATE_MARKERS = /주식회사|\(주\)/gu;
const STRIPPED_CHARS = /[\p{P}\p{S}\p{Z}\s]/gu;
const HANGUL_SYLLABLE = /[가-힣]/gu;
const HANGUL_ANY = /[ᄀ-ᇿ㄰-㆏가-힣]/u;
const LATIN_LETTER = /[a-z]/gu;
const LATIN_ALNUM = /[a-z0-9]/gu;
const LATIN_TERM = /^[a-z0-9\p{P}\p{S}\p{Z}\s]+$/u;
const ASCII_ALNUM_RUN = /[a-z0-9]+/gu;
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
  /** Latin terms only: matcher on the unstripped text with ASCII word boundaries. */
  pattern: RegExp | null;
}

function countMatches(text: string, pattern: RegExp): number {
  return text.match(pattern)?.length ?? 0;
}

function kindOf(lowered: string): TermKind {
  if (HANGUL_ANY.test(lowered)) return 'hangul';
  if (LATIN_TERM.test(lowered) && countMatches(lowered, LATIN_LETTER) > 0) return 'latin';
  return 'other';
}

function isLongEnough(kind: TermKind, lowered: string, normalized: string): boolean {
  if (kind === 'hangul') return countMatches(normalized, HANGUL_SYLLABLE) >= MIN_HANGUL_SYLLABLES;
  // Digits count towards the Latin length, so GS25 stays while CU is dropped.
  if (kind === 'latin') return countMatches(lowered, LATIN_ALNUM) >= MIN_LATIN_LETTERS;
  return normalized.length >= MIN_OTHER_CHARS;
}

function latinPattern(lowered: string): RegExp {
  const runs = lowered.match(ASCII_ALNUM_RUN) ?? [];
  // Runs may be joined by any separator or none, so "paris baguette" also finds "parisbaguette".
  return new RegExp(`(?<![a-z0-9])${runs.join('[^a-z0-9]*')}(?![a-z0-9])`, 'gu');
}

/**
 * Prepares terms for matching: drops aliases shorter than 2 Hangul syllables or 3 Latin letters
 * and digits,
 * and flags stoplisted ones.
 */
export function prepareTerms(terms: readonly string[]): MatchTerm[] {
  const prepared: MatchTerm[] = [];
  for (const term of terms) {
    const lowered = term.normalize('NFKC').toLowerCase();
    const normalized = normalizeForMatch(term);
    const kind = kindOf(lowered);
    if (normalized === '' || !isLongEnough(kind, lowered, normalized)) continue;
    if (prepared.some((other) => other.normalized === normalized && other.kind === kind)) continue;
    prepared.push({
      term,
      kind,
      normalized,
      isStoplisted: STOPLIST.has(normalized),
      pattern: kind === 'latin' ? latinPattern(lowered) : null,
    });
  }
  return prepared;
}

export interface MentionMatch {
  /** Characters covered by matches (each character counted once); 0 means no match. */
  matchedChars: number;
  /** True when only stoplisted terms matched. */
  ambiguous: boolean;
}

function markCovered(covered: boolean[], start: number, length: number): void {
  for (let index = start; index < start + length; index += 1) covered[index] = true;
}

function coverage(stripped: string, unstripped: string, terms: readonly MatchTerm[]): number {
  const strippedCovered = new Array<boolean>(stripped.length).fill(false);
  const unstrippedCovered = new Array<boolean>(unstripped.length).fill(false);
  for (const term of terms) {
    if (term.pattern !== null) {
      for (const match of unstripped.matchAll(term.pattern)) {
        markCovered(unstrippedCovered, match.index, match[0].length);
      }
      continue;
    }
    let from = stripped.indexOf(term.normalized);
    while (from !== -1) {
      markCovered(strippedCovered, from, term.normalized.length);
      from = stripped.indexOf(term.normalized, from + 1);
    }
  }
  return [...strippedCovered, ...unstrippedCovered].filter(Boolean).length;
}

/**
 * Matches a brand's prepared terms in a text. Hangul (and other non-Latin) terms match as
 * substrings of the normalized text; Latin terms need ASCII word boundaries on the text before
 * spaces and punctuation are stripped. Stoplisted terms count only when nothing else matched.
 */
export function matchMention(text: string, terms: readonly MatchTerm[]): MentionMatch {
  const stripped = normalizeForMatch(text);
  const unstripped = text.normalize('NFKC').toLowerCase();
  const sure = coverage(
    stripped,
    unstripped,
    terms.filter((term) => !term.isStoplisted),
  );
  if (sure > 0) return { matchedChars: sure, ambiguous: false };
  const loose = coverage(
    stripped,
    unstripped,
    terms.filter((term) => term.isStoplisted),
  );
  return { matchedChars: loose, ambiguous: loose > 0 };
}

/** Whether any of the brand's terms (stoplisted ones included) occurs in the text. */
export function mentions(text: string, terms: readonly MatchTerm[]): boolean {
  return matchMention(text, terms).matchedChars > 0;
}
