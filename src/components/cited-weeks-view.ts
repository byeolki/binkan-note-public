/*
 * The eight-week citation record of a disclosed page, as the question and category pages write
 * it. Weeks, counts and notes all come from the derived data; the window is the analysis's own
 * kept weeks, so a mark lines up with the week the record was counted in.
 *
 * Honesty rules: the label was read only in audited editions, so every record says in which
 * edition the label was seen and that a mark carries the citation of its week only. Continuity
 * notes cover the whole AI panel in those weeks, never the record's own surface, so a list states
 * them once. A record is a row of exact citation counts, never a per-week share.
 */
import type {
  AnswerView,
  AuditSource,
  CitedWeek,
  ContinuityNote,
  DisclosedPageFootprint,
  WeekStart,
} from '@contracts/types.ts';
import { CHANGE_TEST_WEEKS } from '../analysis/constants.ts';
import { consecutiveWeeks } from '../analysis/raw-view.ts';
import { shortDate } from './label-copy.ts';
import { answerElementId, questionLabelPath, sourceRowElementId } from './routes.ts';

/** Where /about explains how to read a record. */
export const CITED_WEEKS_PATH = '/about/#cited-weeks';
export const CITED_WEEKS_LINK = '기록 읽는 법';

export interface WeekMark {
  week: WeekStart;
  /** "11월 1일". */
  date: string;
  isCited: boolean;
  /** False for a kept week the store holds no sealed edition for. */
  isMeasured: boolean;
}

export interface CitedWeeksRecord {
  marks: WeekMark[];
  /** Weeks with a mark, e.g. 8. */
  span: number;
  weeksCited: number;
  answers: number;
  /**
   * True when the page was cited in the edition week alone: the row would hold one mark, the week
   * the label was read in, so the record is written as one line instead.
   */
  isEditionWeekOnly: boolean;
  /** "8주 중 6주 인용 · 답변 6개", or "8주 중 12월 20일 주에만 인용 · 답변 1개". */
  countLine: string;
  /** Text equivalent of the marks for screen readers. */
  marksText: string;
  /** The line under the row: in which edition the label was seen, and what a mark stands for. */
  note: string;
  /** Panel-wide changes in the record's weeks; a list states them once, not per record. */
  continuityNotes: readonly ContinuityNote[];
  /**
   * The kept weeks the store holds no edition for, or null. Shown in its own element so the count
   * and the note each read the same whatever the store holds.
   */
  unmeasuredLine: string | null;
}

const NOTE_KO: Readonly<Record<ContinuityNote, string>> = {
  panel_change: 'AI 서비스 구성',
  entity_merge: '브랜드 이름 묶기',
  surface_model_change: 'AI 서비스 한 곳의 모델',
};

/** The kept weeks ending at `week`, oldest first, as the analysis counts them. */
export function recordWindow(week: WeekStart): WeekStart[] {
  return consecutiveWeeks(week, CHANGE_TEST_WEEKS);
}

/** "표시는 12월 20일 에디션에서 확인 · 칸은 그 주 인용만 표시", short enough for one line. */
export function readNote(readWeek: WeekStart): string {
  return `표시는 ${shortDate(readWeek)} 에디션에서 확인 · 칸은 그 주 인용만 표시`;
}

/** "표시는 12월 20일 에디션에서 확인했어요", for the category page, which draws no marks. */
export function editionReadSentence(readWeek: WeekStart): string {
  return `표시는 ${shortDate(readWeek)} 에디션에서 확인했어요`;
}

const NOTE_ORDER = Object.keys(NOTE_KO) as ContinuityNote[];

function notesSentence(subject: string, notes: Iterable<ContinuityNote>): string | null {
  const present = new Set(notes);
  const ordered = NOTE_ORDER.filter((note) => present.has(note));
  if (ordered.length === 0) return null;
  return `${subject}의 기간에 측정 조건이 바뀐 점이 있어요: ${ordered.map((note) => NOTE_KO[note]).join(', ')}.`;
}

/**
 * The panel-wide changes in the weeks of a list's records, once for the list, or null when none
 * of them has one. The notes of every record are joined, since they all describe the same panel.
 */
export function listNotesLine(
  records: readonly Pick<CitedWeeksRecord, 'continuityNotes'>[],
): string | null {
  return notesSentence(
    records.length === 1 ? '이 기록' : '이 기록들',
    records.flatMap((record) => record.continuityNotes),
  );
}

/** The panel-wide changes between the two editions the kept names compare, or null. */
export function keptNotesLine(notes: readonly ContinuityNote[]): string | null {
  return notesSentence('이 비교', notes);
}

/** The panel-wide changes in the weeks of one record standing alone, or null when there are none. */
export function recordNotesLine(record: Pick<CitedWeeksRecord, 'continuityNotes'>): string | null {
  return notesSentence('이 기록', record.continuityNotes);
}

function unmeasuredLine(marks: readonly WeekMark[]): string | null {
  const dates = marks.filter((mark) => !mark.isMeasured).map((mark) => mark.date);
  return dates.length === 0 ? null : `${dates.join(', ')}에는 측정 기록이 없어요`;
}

function marksText(marks: readonly WeekMark[]): string {
  const state = (mark: WeekMark): string => {
    if (mark.isCited) return '인용';
    return mark.isMeasured ? '인용 없음' : '측정 없음';
  };
  return `주별 기록: ${marks.map((mark) => `${mark.date} ${state(mark)}`).join(', ')}`;
}

/** "8주 중 6주 인용 · 답변 6개": exact counts of stored citations, never lower bounds. */
export function weeksCountLine(span: number, weeks: number, answers: number): string {
  return `${String(span)}주 중 ${String(weeks)}주 인용 · 답변 ${String(answers)}개`;
}

/** "8주 중 12월 20일 주에만 인용 · 답변 1개", for a page cited in the edition week alone. */
export function editionWeekOnlyLine(span: number, week: WeekStart, answers: number): string {
  return `${String(span)}주 중 ${shortDate(week)} 주에만 인용 · 답변 ${String(answers)}개`;
}

function isOnlyWeek(citedWeeks: readonly WeekStart[], week: WeekStart): boolean {
  return citedWeeks.length > 0 && citedWeeks.every((cited) => cited === week);
}

function buildRecord(input: {
  readWeek: WeekStart;
  citedWeeks: readonly WeekStart[];
  answers: number;
  notes: readonly ContinuityNote[];
  storedWeeks: readonly WeekStart[];
}): CitedWeeksRecord {
  const cited = new Set(input.citedWeeks);
  const stored = new Set(input.storedWeeks);
  const marks = recordWindow(input.readWeek).map((week) => ({
    week,
    date: shortDate(week),
    isCited: cited.has(week),
    // A cited week and the audited week were measured whatever the store's week list says.
    isMeasured: cited.has(week) || stored.has(week) || week === input.readWeek,
  }));
  const weeksCited = marks.filter((mark) => mark.isCited).length;
  const isEditionWeekOnly = isOnlyWeek(input.citedWeeks, input.readWeek);
  return {
    marks,
    span: marks.length,
    weeksCited,
    answers: input.answers,
    isEditionWeekOnly,
    countLine: isEditionWeekOnly
      ? editionWeekOnlyLine(marks.length, input.readWeek, input.answers)
      : weeksCountLine(marks.length, weeksCited, input.answers),
    marksText: marksText(marks),
    note: readNote(input.readWeek),
    continuityNotes: input.notes,
    unmeasuredLine: unmeasuredLine(marks),
  };
}

function answersOf(weeks: readonly CitedWeek[]): number {
  return weeks.reduce((sum, entry) => sum + entry.answers, 0);
}

/**
 * The record of one disclosed source of a question, or null for a source without one.
 * `storedWeeks` are the sealed weeks of the store (`manifest.weeks`).
 */
export function sourceRecord(
  source: Pick<AuditSource, 'citedWeeks' | 'citedWeeksNotes'>,
  labelWeek: WeekStart,
  storedWeeks: readonly WeekStart[],
): CitedWeeksRecord | null {
  if (source.citedWeeks === null) return null;
  return buildRecord({
    readWeek: labelWeek,
    citedWeeks: source.citedWeeks.map((entry) => entry.week),
    answers: answersOf(source.citedWeeks),
    notes: source.citedWeeksNotes ?? [],
    storedWeeks,
  });
}

/** The record of a category's longest-running disclosed page, over all its questions. */
export function footprintRecord(
  footprint: DisclosedPageFootprint,
  categoryWeek: WeekStart,
  storedWeeks: readonly WeekStart[],
): CitedWeeksRecord {
  return buildRecord({
    readWeek: categoryWeek,
    citedWeeks: footprint.weeks,
    answers: footprint.answers,
    notes: footprint.notes,
    storedWeeks,
  });
}

/**
 * "8주 중 8주 동안 질문 5개의 답변 16개에 인용됐어요.": the counts span every question the site
 * collects, not only the category's, so the sentence does not say "이 분야".
 */
export function footprintSentence(
  footprint: Pick<DisclosedPageFootprint, 'questions'>,
  record: Pick<CitedWeeksRecord, 'span' | 'weeksCited' | 'answers' | 'marks' | 'isEditionWeekOnly'>,
): string {
  const counts = `질문 ${String(footprint.questions)}개의 답변 ${String(record.answers)}개에 인용됐어요.`;
  const last = record.marks.at(-1);
  if (record.isEditionWeekOnly && last !== undefined) {
    return `${String(record.span)}주 중 ${last.date} 주에만 ${counts}`;
  }
  return `${String(record.span)}주 중 ${String(record.weeksCited)}주 동안 ${counts}`;
}

/**
 * The note under the category sentence: the edition the label was read in, then any unmeasured
 * kept week and the panel changes, each as its own sentence. No word about marks, since the
 * category page draws none.
 */
export function footprintNote(
  record: Pick<CitedWeeksRecord, 'unmeasuredLine' | 'continuityNotes'>,
  categoryWeek: WeekStart,
): string {
  const sentences = [
    `${editionReadSentence(categoryWeek)}.`,
    record.unmeasuredLine === null ? null : `${record.unmeasuredLine}.`,
    recordNotesLine(record),
  ];
  return sentences.filter((sentence) => sentence !== null).join(' ');
}

/**
 * The text of the category link to the question page. A target without a row of marks gets "이
 * 페이지 보기", so the link does not promise a week record the visitor will not find.
 */
export function footprintLinkText(
  questionText: string | null,
  target: Pick<CitedWeeksRecord, 'isEditionWeekOnly'> | null,
): string {
  const action = target !== null && !target.isEditionWeekOnly ? '주별 기록 보기' : '이 페이지 보기';
  return questionText === null ? action : `‘${questionText}’ 질문에서 ${action}`;
}

const HANGUL_START = 0xac00;
const HANGUL_END = 0xd7a3;
const JONGSEONG_COUNT = 28;

/**
 * The topic particle after a quoted page title, or null when the title does not end in a Hangul
 * syllable: a Latin word, digit or symbol has no reading to pick the particle from, so the caller
 * rephrases instead of guessing.
 */
export function titleTopicParticle(title: string): '은' | '는' | null {
  const code = title.trimEnd().codePointAt(title.trimEnd().length - 1) ?? 0;
  if (code < HANGUL_START || code > HANGUL_END) return null;
  return (code - HANGUL_START) % JONGSEONG_COUNT === 0 ? '는' : '은';
}

/**
 * The question-page path of the first source row that lists `url` or one of its `twinUrls`, in
 * the order the page shows its answers, so the page's hash handler opens that row's fold. Falls
 * back to the page itself.
 */
export function sourceRowPath(
  questionSlug: string,
  orderedAnswers: readonly Pick<AnswerView, 'citedUrls'>[],
  url: string,
  twinUrls: readonly string[] = [],
): string {
  const path = questionLabelPath(questionSlug);
  const urls = new Set([url, ...twinUrls]);
  for (const [index, answer] of orderedAnswers.entries()) {
    const row = answer.citedUrls.findIndex((cited) => urls.has(cited));
    if (row !== -1) return `${path}#${sourceRowElementId(answerElementId(index + 1), row + 1)}`;
  }
  return path;
}
