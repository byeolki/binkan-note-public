/**
 * Every analysis threshold in one place (design 2.3, 2.5, 2.6, 2.7). The values are fixed in
 * advance and are not tuned on real data.
 */

/** Weeks in the gap window and in each half of the change test. */
export const WINDOW_WEEKS = 4;
/** Weeks the change test needs: the current window plus the previous one. */
export const CHANGE_TEST_WEEKS = 2 * WINDOW_WEEKS;

/** Benchmark size: the most-mentioned other brands in a question. */
export const BENCHMARK_SIZE = 5;
/** A surface "names rivals" when one benchmark brand was named there in this many answered weeks. */
export const RIVAL_SURFACE_MIN_WEEKS = 2;
/** The brand "is on" a surface when named there in this many weeks. */
export const BRAND_SURFACE_MIN_WEEKS = 1;
/** `clear` needs rivals on at least this many surfaces ... */
export const CLEAR_MIN_RIVAL_SURFACES = 3;
/** ... and the brand on at most this many. */
export const CLEAR_MAX_BRAND_SURFACES = 1;
/** `possible` needs k_ref / n - k_b / n of at least this much ... */
export const POSSIBLE_MIN_RATE_GAP = 0.25;
/** ... and a benchmark median count of at least this much. */
export const POSSIBLE_MIN_K_REF = 6;

/** Two-sided z for a 95% Wilson interval. */
export const WILSON_Z_95 = 1.959963984540054;
/** `real_change` when the permutation p-value is at or below this. */
export const CHANGE_P_THRESHOLD = 0.05;

/** Aliases with fewer Hangul syllables than this are dropped. */
export const MIN_HANGUL_SYLLABLES = 2;
/** Latin aliases with fewer ASCII letters and digits than this are dropped. */
export const MIN_LATIN_ALNUM_CHARS = 3;

/** Longest quote taken from an answer, in UTF-16 code units (JavaScript string length). */
export const QUOTE_MAX_CHARS = 200;
/**
 * A quote needs at least this many letters besides brand names, markup and links; a list of names,
 * a bold label or "1위 BBQ: 약 2,316개점" falls below it and is used only when nothing else names
 * the brand. A segment with fewer letters besides the quoted brand's own name is never quoted.
 */
export const MIN_QUOTE_CONTENT_LETTERS = 6;
