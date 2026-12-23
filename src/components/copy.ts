import type { WeekStart } from '@contracts/types.ts';
import type { EditionState } from './data-status.ts';
import { COLLECTION_LATE } from './edition-age.ts';

export const GENRANK_HOME = 'https://www.genrank.com/ko-kr';
export const SAMPLE_BANNER = '샘플 데이터 (실제 최신 데이터 아님)';
/*
 * Control, format (bidi overrides, zero-width) and line or paragraph separator characters. Decoded,
 * they would make the shown address read differently from the link it points to.
 */
const INVISIBLE_CHARACTERS = /[\p{Cc}\p{Cf}\u2028\u2029]/gu;

/**
 * A cited page's address for reading: percent-encoded text (Korean paths, for example) is decoded,
 * reserved characters and invisible characters stay encoded. A malformed encoding is shown as stored,
 * with invisible characters encoded, rather than failing the build. Links keep the stored address in their href.
 */
export function readableUrl(url: string): string {
  let decoded: string;
  try {
    decoded = decodeURI(url);
  } catch {
    // decodeURI throws URIError on a malformed escape; the stored address is still a correct label,
    // but it may carry raw invisible characters of its own.
    return encodeInvisible(url);
  }
  return encodeInvisible(decoded);
}

function encodeInvisible(text: string): string {
  return text.replace(INVISIBLE_CHARACTERS, (character) => encodeURIComponent(character));
}

const WEB_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:']);

/**
 * Whether a cited address may become a link. Cited addresses come from third-party answers, so any
 * other scheme (`javascript:`, `data:`) or an address without a scheme is shown as text only.
 */
export function isWebUrl(url: string): boolean {
  if (!URL.canParse(url)) return false;
  return WEB_PROTOCOLS.has(new URL(url).protocol);
}

const WEEK_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function weekParts(week: WeekStart): { year: number; month: number; day: number } {
  const match = WEEK_PATTERN.exec(week);
  if (match === null) throw new Error(`not a week start: ${week}`);
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

/** "2026년 12월 13일 에디션", for blocks whose week differs from the manifest edition. */
export function editionLabelFor(week: WeekStart): string {
  const { year, month, day } = weekParts(week);
  return `${String(year)}년 ${String(month)}월 ${String(day)}일 에디션`;
}

/**
 * Shown when the edition was already overdue when the site data was made. The day count is fixed
 * at that moment, so it says so instead of counting from the visitor's clock.
 */
export function overdueBanner(editionLabel: string, ageDays: number): string {
  return `${COLLECTION_LATE} 마지막으로 성공한 ${editionLabel}을 보여 주고 있어요. 사이트 데이터를 만든 시점에 이미 ${String(ageDays)}일 지난 에디션이에요.`;
}

export const STATUS_TITLE = '데이터 상태';
/** The latest run's request count, worded the same on the /status page and its share card. */
export function runRequestsLine(requestCount: number): string {
  return `이번 실행 API 요청 ${String(requestCount)}회`;
}
export const STATUS_LINK = '데이터 상태 보기';

/**
 * Shown when GenRank.com had a newer run at build time that the collection did not finish, for
 * example after a 429 or 503 part way through the week's requests.
 */
export function staleBanner(editionLabel: string): string {
  return `${COLLECTION_LATE} GenRank.com에는 더 새로운 에디션이 있지만, 마지막으로 성공한 ${editionLabel}을 보여 주고 있어요.`;
}

/**
 * The /status edition state line. The late states sit a few lines under the page's own banner, so
 * they say what the state means for the numbers instead of repeating the banner.
 */
export function editionStateLine(
  state: EditionState,
  editionLabel: string,
  ageDays: number,
): string {
  switch (state) {
    case 'sample':
      return '샘플 데이터: 실제 최신 데이터가 아닌 시험용 데이터로 만든 화면이에요.';
    case 'stale':
      return `수집 지연: 빌드 때 GenRank.com에는 더 새로운 에디션이 있었지만 다 받지 못해, 이 사이트의 숫자는 모두 ${editionLabel}에서 나와요.`;
    case 'overdue':
      return `수집 지연: 이 사이트의 숫자는 모두 사이트 데이터를 만들 때 이미 ${String(ageDays)}일 지난 ${editionLabel}에서 나와요.`;
    case 'current':
      return `최신: ${editionLabel}이 사이트 데이터를 만든 시점의 가장 새로운 확정 에디션이에요.`;
  }
}

const HANGUL_START = 0xac00;
const HANGUL_END = 0xd7a3;
const JONGSEONG_COUNT = 28;

/** Whether the last syllable of a Korean word ends in a consonant (받침), which picks the particle. */
function endsWithConsonant(word: string): boolean {
  const code = word.trim().codePointAt(word.trim().length - 1) ?? 0;
  if (code < HANGUL_START || code > HANGUL_END) return false;
  return (code - HANGUL_START) % JONGSEONG_COUNT !== 0;
}

/** "구름다방이" / "모퉁이커피가". */
export function withSubject(word: string): string {
  return `${word}${endsWithConsonant(word) ? '이' : '가'}`;
}

/** "'협찬'이라는" / "'광고'라는": the word in quotes with the quotative particle it takes. */
export function quotedWord(word: string): string {
  return `'${word}'${endsWithConsonant(word) ? '이라는' : '라는'}`;
}

/** "구름다방을" / "모퉁이커피를". */
export function withObject(word: string): string {
  return `${word}${endsWithConsonant(word) ? '을' : '를'}`;
}

const KST_FORMAT = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function kstDateTime(iso: string): string {
  return `${KST_FORMAT.format(new Date(iso))} (한국 시간)`;
}

/** The tail every data block's source line carries after the edition. */
export const SOURCE_DERIVED = '수치는 자체 계산';
/** The tail of a block that shows only GenRank's own values. */
export const GENRANK_VALUES = '수치는 GenRank.com 값';
