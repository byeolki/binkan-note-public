/*
 * How the ingredient label reads: one line per page class in contract order, a sub-line per reason
 * a page was not checked, the stale line and the pairs line. Pure, so the wording rules are tested
 * without a build.
 */
import {
  AUDIT_LABEL_TEXT_KO,
  NOT_CHECKED_REASON_TEXT_KO,
  type AuditLabelClass,
  type AuditSource,
  type LabelRow,
  type NotCheckedReason,
  type WeekStart,
} from '@contracts/types.ts';
import { MINIMUM, staleLine } from './label-copy.ts';

/** Classes whose count pages we could not read (or images) could only raise. */
const FLOOR_CLASSES: ReadonlySet<AuditLabelClass> = new Set([
  'disclosed',
  'brand_side',
  'affiliate_link_only',
]);
const UNREAD_CLASSES: ReadonlySet<AuditLabelClass> = new Set(['unreachable', 'not_checked']);

export const PAIRS_ROW_NAME = '인용 페이지와 거의 같은 문장';

export interface FactsLine {
  key: string;
  /** The bold part of the name. */
  name: string;
  /** A qualifier the contract wording carries in parentheses, shown smaller after the count. */
  qualifier: string | null;
  count: string;
  /** Rounded percentage of the pages cited, or null for the pairs line. */
  percent: number | null;
  isZero: boolean;
  isSub: boolean;
}

/** Splits "name (qualifier)" so the qualifier can sit after the count. */
export function splitQualifier(text: string): { name: string; qualifier: string | null } {
  const match = /^(.*?)\s*(\([^()]*\))$/u.exec(text);
  return match === null
    ? { name: text, qualifier: null }
    : { name: match[1] ?? text, qualifier: match[2] ?? null };
}

/** "최소 N곳" where unread pages or images could raise N, else the exact "N곳". */
export function pageCount(pages: number, isFloor: boolean, unit = '곳'): string {
  return isFloor ? `${MINIMUM} ${String(pages)}${unit}` : `${String(pages)}${unit}`;
}

export function percentOf(part: number, whole: number): number {
  return whole === 0 ? 0 : Math.round((part / whole) * 100);
}

export function unreadPages(rows: readonly LabelRow[]): number {
  return rows
    .filter((row) => UNREAD_CLASSES.has(row.labelClass))
    .reduce((sum, row) => sum + row.pages, 0);
}

/** Pages not checked, by reason, in contract order; only reasons that occur. */
export function notCheckedReasons(
  sources: readonly Pick<AuditSource, 'notCheckedReason'>[],
): { reason: NotCheckedReason; pages: number }[] {
  const counts = new Map<NotCheckedReason, number>();
  for (const source of sources) {
    if (source.notCheckedReason === null) continue;
    counts.set(source.notCheckedReason, (counts.get(source.notCheckedReason) ?? 0) + 1);
  }
  return (Object.keys(NOT_CHECKED_REASON_TEXT_KO) as NotCheckedReason[])
    .filter((reason) => counts.has(reason))
    .map((reason) => ({ reason, pages: counts.get(reason) ?? 0 }));
}

export interface FactsInput {
  week: WeekStart;
  pagesCited: number;
  rows: readonly LabelRow[];
  copiedPairs: number;
  stalePages?: number | undefined;
  /** The question's cited pages, for the not-checked reasons; categories pass none. */
  sources?: readonly Pick<AuditSource, 'notCheckedReason'>[] | undefined;
}

export function factsLines(input: FactsInput): FactsLine[] {
  const { pagesCited, rows } = input;
  const hasUnread = unreadPages(rows) > 0;
  const isFloor = (pages: number): boolean => pages > 0 || hasUnread;
  const lines: FactsLine[] = [];
  for (const row of rows) {
    const floor = FLOOR_CLASSES.has(row.labelClass) && isFloor(row.pages);
    lines.push({
      key: row.labelClass,
      ...splitQualifier(AUDIT_LABEL_TEXT_KO[row.labelClass]),
      count: pageCount(row.pages, floor),
      percent: percentOf(row.pages, pagesCited),
      isZero: row.pages === 0,
      isSub: false,
    });
    if (row.labelClass === 'not_checked' && input.sources !== undefined) {
      for (const { reason, pages } of notCheckedReasons(input.sources)) {
        lines.push({
          key: `not_checked:${reason}`,
          ...splitQualifier(NOT_CHECKED_REASON_TEXT_KO[reason]),
          count: pageCount(pages, false),
          percent: percentOf(pages, pagesCited),
          isZero: false,
          isSub: true,
        });
      }
    }
  }
  if (input.stalePages !== undefined) {
    lines.push({
      key: 'stale',
      ...splitQualifier(staleLine(input.week)),
      count: pageCount(input.stalePages, isFloor(input.stalePages)),
      percent: percentOf(input.stalePages, pagesCited),
      isZero: input.stalePages === 0,
      isSub: false,
    });
  }
  lines.push({
    key: 'pairs',
    name: PAIRS_ROW_NAME,
    qualifier: null,
    count: pageCount(input.copiedPairs, isFloor(input.copiedPairs), '쌍'),
    percent: null,
    isZero: input.copiedPairs === 0,
    isSub: false,
  });
  return lines;
}

/** The label's footnote: the first sentence names n and says the shares are ours. */
export function factsNoteLead(pagesCited: number): string {
  return `비율(%)은 인용 페이지 ${String(pagesCited)}곳에 대한 자체 계산이에요.`;
}

export const FACTS_NOTE_REST =
  "읽지 못한 페이지도 세지 않아서, '최소'가 붙은 수는 실제보다 적을 수 있어요.";
