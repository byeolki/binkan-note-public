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
/**
 * The number of stored API responses the edition is built from, worded the same on the /status
 * page and its share card. It spans every run that filled the store, not only the latest one.
 */
export function editionResponsesLine(requestCount: number): string {
  return `이번 에디션을 이룬 API 응답 ${requestCount.toLocaleString('en-US')}개`;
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
    case 'ended':
      return `수집 종료: 이 사이트의 주간 수집은 ${editionLabel}이 마지막이에요. 화면의 숫자는 모두 이 에디션에서 나와요.`;
    case 'current':
      return `최신: ${editionLabel}이 사이트 데이터를 만든 시점의 가장 새로운 확정 에디션이에요.`;
  }
}

const HANGUL_START = 0xac00;
const HANGUL_END = 0xd7a3;
const JONGSEONG_COUNT = 28;

/** Whether a word, read aloud in Korean, ends in a consonant (받침); null when it cannot be read. */
type FinalSound = 'consonant' | 'vowel' | null;

/*
 * A name with a gloss in brackets ("부킹닷컴 (Booking.com)") takes its particle after the name,
 * so the bracketed part is dropped before reading the ending.
 */
const TRAILING_GLOSS = /\s*[([（［「『《〈][^()[\]（）［］「」『』《》〈〉]*[)\]）］」』》〉]$/u;

// 영/십/백/천/만 for 0, then 일, 이, 삼, 사, 오, 육, 칠, 팔, 구.
const DIGIT_HAS_CONSONANT = [true, true, false, true, false, false, true, true, true, false];

// Letter names that end in a consonant: 엘, 엠, 엔, 알.
const LETTERS_WITH_CONSONANT = new Set(['L', 'M', 'N', 'R']);
const LATIN_VOWELS = /[aeiou]/u;
/*
 * A unit after a number is read by its Korean name: 센티미터, 밀리미터, 킬로그램, 그램, 밀리리터,
 * 리터. A unit not listed here is read as an English word.
 */
const UNIT_SOUNDS: ReadonlyMap<string, FinalSound> = new Map([
  ['mm', 'vowel'],
  ['cm', 'vowel'],
  ['m', 'vowel'],
  ['km', 'vowel'],
  ['mg', 'consonant'],
  ['g', 'consonant'],
  ['kg', 'consonant'],
  ['ml', 'vowel'],
  ['mL', 'vowel'],
  ['l', 'vowel'],
  ['L', 'vowel'],
]);
// The longest an all-caps run is read letter by letter when it has a vowel ("EBS", but "TVING").
const ACRONYM_MAX_LETTERS = 3;

function hangulSound(code: number): FinalSound {
  return (code - HANGUL_START) % JONGSEONG_COUNT === 0 ? 'vowel' : 'consonant';
}

function letterNameSound(letter: string): FinalSound {
  return LETTERS_WITH_CONSONANT.has(letter) ? 'consonant' : 'vowel';
}

/*
 * The Korean reading of an English word's ending, by the loanword spelling rules: a final m, n,
 * ng or l is a 받침; k, p, t, b or c after a short vowel is one (북, 숍, 마켓, 웹, 클래식) and after
 * a consonant takes 으 (마크, 마트); a final vowel letter, r, s or a silent e reads as a vowel. A
 * doubled final consonant reads as one ("app" 앱). Endings these rules cannot settle ("Apple" 애플
 * but "Google" 구글, "walk" 워크 but "talk" 톡, "hub" 허브 but "club" 클럽) return null.
 */
function englishSound(spelled: string): FinalSound {
  const word = spelled.replace(/ck$/u, 'k').replace(/([bcdgkpt])\1$/u, '$1');
  if (/(?:ng|m|n|l)$/u.test(word)) return 'consonant';
  if (/(?:[ai]le|me|ne)$/u.test(word)) return 'consonant';
  if (/le$|lk$|ub$/u.test(word)) return null;
  if (/e$/u.test(word)) return 'vowel';
  // "sleep" and "deep" are said 슬립 and 딥, but "Jeep" 지프, "sweet" 스위트 and "week" 위크.
  if (/(?:sl|d|k|sh)eep$/u.test(word)) return 'consonant';
  if (/(?:ee|ea)[kpt]$/u.test(word)) return 'vowel';
  if (/oo[kp]$/u.test(word)) return 'consonant';
  if (/(?:oo|ou|ai|oa)[kptbc]$/u.test(word)) return null;
  if (/[kptbc]$/u.test(word)) {
    return LATIN_VOWELS.test(word.at(-2) ?? '') ? 'consonant' : 'vowel';
  }
  if (/[aeiouywrsxzfvhdgjq]$/u.test(word)) return 'vowel';
  return null;
}

/*
 * Capitals at the end of a word are read letter by letter ("ChatGPT", "EBS", "KT"); an all-caps
 * word longer than an acronym with a vowel in it is read as a word ("TVING", "KAYAK").
 */
function latinSound(word: string): FinalSound {
  const run = /[A-Za-z]+$/u.exec(word)?.[0] ?? '';
  const capitals = /[A-Z]+$/u.exec(run)?.[0] ?? '';
  const isAllCaps = capitals.length === run.length;
  const readsAsWord =
    isAllCaps && run.length > ACRONYM_MAX_LETTERS && LATIN_VOWELS.test(run.toLowerCase());
  const isLetterRun = (isAllCaps && !readsAsWord) || (!isAllCaps && capitals.length >= 2);
  // A doubled capital after small letters ("HiPP" 힙) is a spelling, not two letter names.
  if (isLetterRun && !isAllCaps && /([A-Z])\1$/u.test(capitals)) return null;
  if (isLetterRun) return letterNameSound(capitals.at(-1) ?? '');
  return englishSound(run.toLowerCase());
}

/** How a word ends when read aloud in Korean, which picks the particle after it. */
function finalSound(word: string): FinalSound {
  const trimmed = word.trim();
  const unglossed = trimmed.replace(TRAILING_GLOSS, '');
  const text = unglossed === '' ? trimmed : unglossed;
  const last = text.at(-1) ?? '';
  // "디즈니+" and "Apple TV+" read 플러스.
  if (last === '+') return 'vowel';
  const code = last.codePointAt(0) ?? 0;
  if (code >= HANGUL_START && code <= HANGUL_END) return hangulSound(code);
  if (/[0-9]/u.test(last)) {
    // A model code ("C3") is as often read in English (씨쓰리) as in Korean (씨삼).
    if (/[A-Za-z][0-9]+$/u.test(text)) return null;
    return DIGIT_HAS_CONSONANT[Number(last)] === true ? 'consonant' : 'vowel';
  }
  const unit = /[0-9]\s?([A-Za-z]+)$/u.exec(text)?.[1];
  if (unit !== undefined && UNIT_SOUNDS.has(unit)) return UNIT_SOUNDS.get(unit) ?? null;
  if (/[A-Za-z]/u.test(last)) return latinSound(text);
  return null;
}

function withParticle(
  word: string,
  particles: { consonant: string; vowel: string; unknown: string },
): string {
  const sound = finalSound(word);
  return `${word}${sound === null ? particles.unknown : particles[sound]}`;
}

/** "구름다방이" / "모퉁이커피가" / "클래스101이"; an ending that cannot be read takes "이(가)". */
export function withSubject(word: string): string {
  return withParticle(word, { consonant: '이', vowel: '가', unknown: '이(가)' });
}

/** "네이버 AI탭은" / "Claude는" / "TVING은"; an ending that cannot be read takes "은(는)". */
export function withTopic(word: string): string {
  return withParticle(word, { consonant: '은', vowel: '는', unknown: '은(는)' });
}

/** "구름다방을" / "모퉁이커피를" / "부킹닷컴 (Booking.com)을"; else "을(를)". */
export function withObject(word: string): string {
  return withParticle(word, { consonant: '을', vowel: '를', unknown: '을(를)' });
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
/** The tag after a count this site computes, in a sentence that names GenRank.com. */
export const DERIVED_TAG_SHORT = '자체 계산';
/** The tail of a block that shows only GenRank's own values. */
export const GENRANK_VALUES = '수치는 GenRank.com 값';
