/*
 * The question page's steady block (#steady): one AI service that named the same brand first in
 * every one of the eight kept weeks, and the pages it cited over those weeks. Two rows of week
 * marks share one window: the brand row (every week filled, by the rule) and the row of the page
 * cited in the most weeks.
 *
 * Count rules: a page cited under several unmerged addresses counts once per address, so the
 * total is "주소 기준" and exact as an address count, while the two-week and four-week counts can
 * only be too low and always carry '최소'. A count of pages cited in one week only could only be
 * too high and is never written. A lower bound of zero is written as "찾지 못했어요". The copy
 * states counts and draws no conclusion from them.
 */
import type {
  AuditLabelClass,
  AuditSource,
  ContinuityNote,
  QuestionSteady,
  SteadyPage,
  WeekStart,
} from '@contracts/types.ts';
import { STEADY_ANSWER_WEEKS } from '@contracts/types.ts';
import { citedTitle } from './cited-title.ts';
import { withObject, withTopic } from './copy.ts';
import { MINIMUM, shortDate } from './label-copy.ts';
import { labelRowName } from './label-view.ts';

export const STEADY_ANCHOR = 'steady';
export const STEADY_ABOUT_PATH = '/about/#steady';
export const STEADY_ANSWER_LINK = '이 AI의 이번 주 답변 보기';
export const STEADY_ABOUT_LINK = '기록 읽는 법';
export const STEADY_BRAND_LABEL = '먼저 말한 브랜드';
export const STEADY_PAGE_LABEL = '가장 여러 주 인용한 페이지';
export const STEADY_KEY =
  '칸 하나가 한 주예요. 채운 칸은 그 주 답변이 이 브랜드를 먼저 말했거나 이 페이지를 인용했다는 뜻이에요.';
export const STEADY_UNCITED_PAGE = '이번 에디션에서는 인용되지 않아 읽지 않았어요';

const SPAN = String(STEADY_ANSWER_WEEKS);

/*
 * The methodology version each panel note starts at, as the continuity table orders them; the
 * note's date is the first week of the window at or after it. Kept here because the site writes
 * the date and the analysis only says that the window holds a change.
 */
export const NOTE_START_VERSION: Readonly<Partial<Record<ContinuityNote, string>>> = {
  panel_change: '7.0',
  entity_merge: '7.1',
};
const PANEL_NOTE_KO: Readonly<Partial<Record<ContinuityNote, string>>> = {
  panel_change: 'AI 서비스 구성',
  entity_merge: '브랜드 이름 묶기',
};
const PANEL_NOTES: readonly ContinuityNote[] = ['panel_change', 'entity_merge'];

export interface SteadyMark {
  week: WeekStart;
  isOn: boolean;
}

export interface SteadyRow {
  marks: SteadyMark[];
  /** Weeks with a filled mark. */
  weeksOn: number;
  /** "8주 중 8주" or "8주 중 4주 인용": exact counts of stored answers. */
  count: string;
  /** The marks as text, for screen readers. */
  spoken: string;
}

export interface SteadyPageView {
  url: string;
  /** The page's title as plain text, or its domain when the citation gives none. */
  title: string;
  /** "{domain} · {class word}", or the domain and why this edition did not read the page. */
  meta: string;
  /**
   * "표시는 {edition}에서 확인" after a class read from the page, "{edition} 기준" after one that
   * was not; null when this edition did not take up the page.
   */
  readNote: string | null;
  isDisclosed: boolean;
}

export interface SteadyView {
  ai: string;
  heading: string;
  /** The heading in three pieces, so the middle "8주 동안의" never breaks. */
  headingParts: readonly [string, string, string];
  sentence: string;
  brand: string;
  brandRow: SteadyRow;
  page: SteadyPageView;
  pageRow: SteadyRow;
  /** "11월 1일" and "12월 20일", the window's ends. */
  firstDate: string;
  lastDate: string;
  /** The panel and model changes in the window, each a sentence; empty when there are none. */
  notes: string[];
  /** The tail of the block's source line. */
  sourceNote: string;
}

function marksOf(weeks: readonly WeekStart[], on: ReadonlySet<WeekStart>): SteadyMark[] {
  return weeks.map((week) => ({ week, isOn: on.has(week) }));
}

function spokenOf(marks: readonly SteadyMark[], onWord: string, offWord: string): string {
  return `주별 기록: ${marks.map((mark) => `${shortDate(mark.week)} ${mark.isOn ? onWord : offWord}`).join(', ')}`;
}

interface SteadyCounts {
  addresses: number;
  inTwoWeeks: number;
  inFourWeeks: number;
}

/**
 * "두 주 이상 인용한 곳은 최소 10곳, 네 주 이상 인용한 곳은 최소 1곳이에요.", with a zero lower bound
 * written as not found.
 */
function thresholdsSentence({ inTwoWeeks, inFourWeeks }: SteadyCounts): string {
  if (inTwoWeeks === 0) return '두 주 이상 인용한 곳은 찾지 못했어요.';
  const twoWeeks = `두 주 이상 인용한 곳은 ${MINIMUM} ${String(inTwoWeeks)}곳`;
  return inFourWeeks === 0
    ? `${twoWeeks}이고, 네 주 이상 인용한 곳은 찾지 못했어요.`
    : `${twoWeeks}, 네 주 이상 인용한 곳은 ${MINIMUM} ${String(inFourWeeks)}곳이에요.`;
}

/**
 * The block's lead sentence, with the pick rule appended when several services qualify. A service
 * qualifies on the brand and on citing a page every week, so the count names the rule (spelled
 * out at /about#steady) rather than either half of it.
 */
export function steadySentence(
  ai: string,
  brand: string,
  steady: Pick<QuestionSteady, 'qualifying'> & { shown: SteadyCounts },
): string {
  const { shown, qualifying } = steady;
  const lead = `${withTopic(ai)} ${SPAN}주 내내 ${withObject(brand)} 먼저 말했어요. 그 ${SPAN}주 동안 인용한 페이지는 주소 기준 ${String(shown.addresses)}곳이에요. ${thresholdsSentence(shown)}`;
  if (qualifying <= 1) return lead;
  return `${lead} 이 질문에서 이 기준을 채운 AI는 ${String(qualifying)}곳이고, 그중 인용이 가장 많은 한 곳을 보여 줘요.`;
}

/**
 * The page's host line, as the agreement lists write it: the domain, then the class word the
 * source list gives the page. The block follows a class word with `steadyReadNote`, so the word
 * never reads as a fact about the eight weeks the marks cover.
 *
 * A `brand_side` page names the brands it matched ("블루보틀 쪽 페이지"), since the block's brand
 * row sits right above it and the bare "추천된 브랜드" reads as that brand even when the page is
 * another brand's. The block's own brand is named the same way, so a named brand never has to be
 * read against an unnamed one. Without matched names the class word stays as the lists write it.
 */
export function steadyPageMeta(
  domain: string,
  labelClass: AuditLabelClass | null,
  ownerNames: readonly string[],
): string {
  if (labelClass === 'brand_side' && ownerNames.length > 0) {
    return `${domain} · ${ownerNames.join('·')} 쪽 페이지`;
  }
  return `${domain} · ${labelClass === null ? STEADY_UNCITED_PAGE : labelRowName(labelClass)}`;
}

type OwnerSource = Pick<AuditSource, 'url' | 'twinUrls' | 'brandNames'>;

/**
 * The brand names the edition's source list matched for the page, the names the question page's
 * source rows show after "이름 일치"; empty when the list does not hold the page.
 */
export function steadyPageOwners(
  page: Pick<SteadyPage, 'url'>,
  sources: readonly OwnerSource[],
): readonly string[] {
  const source = sources.find((item) => item.url === page.url || item.twinUrls.includes(page.url));
  return source?.brandNames ?? [];
}

/*
 * The classes that come from reading the page's text for a label. `brand_side` is a name match
 * that can come from the address alone, and the unread classes say no label was looked at, so
 * those take only the edition, never "확인".
 */
const READ_LABEL_CLASSES: ReadonlySet<AuditLabelClass> = new Set([
  'disclosed',
  'affiliate_link_only',
  'no_text_label',
]);

/**
 * "표시는 12월 20일 에디션에서 확인" after a class read from the page, as the record rows say under
 * their marks, or "12월 20일 에디션 기준" after any other class.
 */
export function steadyReadNote(labelClass: AuditLabelClass, readWeek: WeekStart): string {
  const edition = `${shortDate(readWeek)} 에디션`;
  return READ_LABEL_CLASSES.has(labelClass) ? `표시는 ${edition}에서 확인` : `${edition} 기준`;
}

// The block shows the title as its one bold link, so it also drops the leading pictographs.
const LEADING_PICTOGRAPHS = /^[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{FE0F}\u{200D}\s]+/u;

/** A cited page's title as plain text: entities decoded, leading pictographs dropped. */
export function plainTitle(title: string): string {
  const decoded = citedTitle(title);
  const trimmed = decoded.replace(LEADING_PICTOGRAPHS, '');
  return trimmed === '' ? decoded.trim() : trimmed;
}

function versionAtLeast(version: string, start: string): boolean {
  const [major = 0, minor = 0] = version.split('.').map(Number);
  const [startMajor = 0, startMinor = 0] = start.split('.').map(Number);
  return major > startMajor || (major === startMajor && minor >= startMinor);
}

/** The first week of `weeks` at or after the note's methodology version, or null. */
function noteStartWeek(
  note: ContinuityNote,
  weeks: readonly WeekStart[],
  versions: Readonly<Record<WeekStart, string>>,
): WeekStart | null {
  const start = NOTE_START_VERSION[note];
  if (start === undefined) return null;
  return weeks.find((week) => versionAtLeast(versions[week] ?? '', start)) ?? null;
}

/**
 * "이 8주 사이에 GenRank의 AI 패널이 바뀌었어요(12월 6일 에디션부터 AI 서비스 구성, 12월 13일
 * 에디션부터 브랜드 이름 묶기). 이름이 묶인 브랜드는 같은 브랜드로 셌어요.", or null when the
 * window holds no panel change. A change without a known first week is named without a date.
 */
export function steadyPanelNote(
  notes: readonly ContinuityNote[],
  weeks: readonly WeekStart[],
  versions: Readonly<Record<WeekStart, string>>,
): string | null {
  const present = PANEL_NOTES.filter((note) => notes.includes(note));
  if (present.length === 0) return null;
  const parts = present.map((note) => {
    const start = noteStartWeek(note, weeks, versions);
    const what = PANEL_NOTE_KO[note] ?? note;
    return start === null ? what : `${shortDate(start)} 에디션부터 ${what}`;
  });
  const merged = present.includes('entity_merge')
    ? ' 이름이 묶인 브랜드는 같은 브랜드로 셌어요.'
    : '';
  return `이 ${SPAN}주 사이에 GenRank의 AI 패널이 바뀌었어요(${parts.join(', ')}).${merged}`;
}

/**
 * "Gemini는 11월 15일 에디션부터 모델 이름이 바뀌었고, 지금 이름으로 묶어 셌어요.", for the shown
 * service only: it keys off that service's own change week, never the panel-wide note.
 */
export function steadyModelNote(ai: string, modelChangeWeek: WeekStart | null): string | null {
  if (modelChangeWeek === null) return null;
  return `${withTopic(ai)} ${shortDate(modelChangeWeek)} 에디션부터 모델 이름이 바뀌었고, 지금 이름으로 묶어 셌어요.`;
}

/** "최근 8주(11월 1일~12월 20일) 답변을 센 자체 계산". */
export function steadySourceNote(first: WeekStart, last: WeekStart): string {
  return `최근 ${SPAN}주(${shortDate(first)}~${shortDate(last)}) 답변을 센 자체\u00a0계산`;
}

/** Everything the block writes for one question's shown steady answer. */
export function steadyView(
  steady: QuestionSteady,
  ai: string,
  versions: Readonly<Record<WeekStart, string>>,
  sources: readonly OwnerSource[],
): SteadyView {
  const { shown } = steady;
  const first = shown.weeks.at(0);
  const last = shown.weeks.at(-1);
  if (first === undefined || last === undefined) throw new Error('a steady answer has no weeks');
  const brand = shown.brand.nameKo;
  const brandMarks = marksOf(shown.weeks, new Set(shown.weeks));
  const pageMarks = marksOf(shown.weeks, new Set(shown.longestPage.weeks));
  const pageWeeks = pageMarks.filter((mark) => mark.isOn).length;
  const page = shown.longestPage;
  const headingParts = ['같은 질문,', `${SPAN}주 동안의`, ai] as const;
  return {
    ai,
    heading: headingParts.join(' '),
    headingParts,
    sentence: steadySentence(ai, brand, steady),
    brand,
    brandRow: {
      marks: brandMarks,
      weeksOn: brandMarks.length,
      count: `${SPAN}주 중 ${String(brandMarks.length)}주`,
      spoken: spokenOf(brandMarks, '먼저 말함', '먼저 말하지 않음'),
    },
    page: {
      url: page.url,
      title: page.title === null ? page.domain : plainTitle(page.title),
      meta: steadyPageMeta(page.domain, page.labelClass, steadyPageOwners(page, sources)),
      readNote: page.labelClass === null ? null : steadyReadNote(page.labelClass, last),
      isDisclosed: page.labelClass === 'disclosed',
    },
    pageRow: {
      marks: pageMarks,
      weeksOn: pageWeeks,
      count: `${SPAN}주 중 ${String(pageWeeks)}주 인용`,
      spoken: spokenOf(pageMarks, '인용', '인용 없음'),
    },
    firstDate: shortDate(first),
    lastDate: shortDate(last),
    notes: [
      steadyPanelNote(shown.notes, shown.weeks, versions),
      steadyModelNote(ai, shown.modelChangeWeek),
    ].filter((note) => note !== null),
    sourceNote: steadySourceNote(first, last),
  };
}
