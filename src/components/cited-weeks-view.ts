/*
 * The eight-week citation record of a disclosed page, as the question and category pages write
 * it. Weeks, counts and notes all come from the derived data; the window is the analysis's own
 * kept weeks, so a mark lines up with the week the record was counted in.
 *
 * Honesty rules: the label was read only in audited editions, so every record says when it was
 * read and, when it reaches back further, that earlier weeks show the citation only. Continuity
 * notes cover the whole AI panel in those weeks, never the record's own surface. A record is a
 * row of exact citation counts, never a per-week share.
 */
import type {
  AuditSource,
  CitedWeek,
  ContinuityNote,
  DisclosedPageFootprint,
  WeekStart,
} from '@contracts/types.ts';
import { CHANGE_TEST_WEEKS } from '../analysis/constants.ts';
import { consecutiveWeeks } from '../analysis/raw-view.ts';
import { shortDate } from './label-copy.ts';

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
  /** "8주 중 6주 · 답변 6개". */
  countLine: string;
  /** Text equivalent of the marks for screen readers. */
  marksText: string;
  /** When the label was read, and, if the record reaches back, that earlier weeks show citations. */
  readLine: string;
  notesLine: string | null;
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

function readLine(readWeek: WeekStart, citedWeeks: readonly WeekStart[]): string {
  const read = `${shortDate(readWeek)}에 읽었을 때 표시가 있던 페이지예요.`;
  return citedWeeks.some((week) => week < readWeek)
    ? `${read} 그 전 주에는 인용만 확인했어요.`
    : read;
}

/** The panel-wide changes in the record's weeks, or null when there are none. */
export function notesLine(notes: readonly ContinuityNote[]): string | null {
  if (notes.length === 0) return null;
  return `이 기간에 AI 패널이 바뀐 점이 있어요: ${notes.map((note) => NOTE_KO[note]).join(', ')}.`;
}

function unmeasuredLine(marks: readonly WeekMark[]): string | null {
  const dates = marks.filter((mark) => !mark.isMeasured).map((mark) => mark.date);
  return dates.length === 0 ? null : `${dates.join(', ')}에는 측정 기록이 없어요.`;
}

function marksText(marks: readonly WeekMark[]): string {
  const state = (mark: WeekMark): string => {
    if (mark.isCited) return '인용';
    return mark.isMeasured ? '인용 없음' : '측정 없음';
  };
  return `주별 기록: ${marks.map((mark) => `${mark.date} ${state(mark)}`).join(', ')}`;
}

/** "8주 중 6주 · 답변 6개": exact counts of stored citations, never lower bounds. */
export function weeksCountLine(span: number, weeks: number, answers: number): string {
  return `${String(span)}주 중 ${String(weeks)}주 · 답변 ${String(answers)}개`;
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
  return {
    marks,
    span: marks.length,
    weeksCited,
    answers: input.answers,
    countLine: weeksCountLine(marks.length, weeksCited, input.answers),
    marksText: marksText(marks),
    readLine: readLine(input.readWeek, input.citedWeeks),
    notesLine: notesLine(input.notes),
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

/** "이 분야 질문 5개에서 8주 중 8주, 답변 16개가 인용한 표시 페이지". */
export function footprintSentence(
  footprint: Pick<DisclosedPageFootprint, 'questions'>,
  record: Pick<CitedWeeksRecord, 'span' | 'weeksCited' | 'answers'>,
): string {
  return `이 분야 질문 ${String(footprint.questions)}개에서 ${String(record.span)}주 중 ${String(record.weeksCited)}주, 답변 ${String(record.answers)}개가 인용한 표시 페이지`;
}
