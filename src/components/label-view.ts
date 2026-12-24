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
import { IMAGE_LIMIT, MINIMUM, staleBeforeDate, staleLine } from './label-copy.ts';

/** Classes whose count pages we could not read (or images) could only raise. */
const FLOOR_CLASSES: ReadonlySet<AuditLabelClass> = new Set([
  'disclosed',
  'brand_side',
  'affiliate_link_only',
]);
const UNREAD_CLASSES: ReadonlySet<AuditLabelClass> = new Set(['unreachable', 'not_checked']);

export const PAIRS_ROW_NAME = '인용 페이지와 거의 같은 문장';

/*
 * Row names that differ from the contract wording. The label keeps one line per row, as the form
 * does; what the contract says in its longer wording (that a text label was not found and images
 * are not read) is in the footnote of every label.
 */
const ROW_NAME: Partial<Record<AuditLabelClass, string>> = {
  affiliate_link_only: '제휴 링크만 있음',
};

export interface FactsLine {
  key: string;
  /** The row name, without the contract wording's parenthesised qualifier. */
  name: string;
  count: string;
  /** Rounded percentage of the pages cited, or null for the pairs line. */
  percent: number | null;
  isZero: boolean;
  isSub: boolean;
}

/** Splits "name (qualifier)" so the row keeps the name and the footnote explains the rest. */
export function splitQualifier(text: string): { name: string; qualifier: string | null } {
  const match = /^(.*?)\s*(\([^()]*\))$/u.exec(text);
  return match === null
    ? { name: text, qualifier: null }
    : { name: match[1] ?? text, qualifier: match[2] ?? null };
}

/** The name a label row shows for a page class, the same on every page and card. */
export function labelRowName(labelClass: AuditLabelClass): string {
  return ROW_NAME[labelClass] ?? splitQualifier(AUDIT_LABEL_TEXT_KO[labelClass]).name;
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
  // A zero reads plain, as in every description and line on the site.
  const isFloor = (pages: number): boolean => pages > 0;
  const lines: FactsLine[] = [];
  for (const row of rows) {
    const floor = FLOOR_CLASSES.has(row.labelClass) && isFloor(row.pages);
    lines.push({
      key: row.labelClass,
      name: labelRowName(row.labelClass),
      count: pageCount(row.pages, floor),
      percent: percentOf(row.pages, pagesCited),
      isZero: row.pages === 0,
      isSub: false,
    });
    if (row.labelClass === 'not_checked' && input.sources !== undefined) {
      for (const { reason, pages } of notCheckedReasons(input.sources)) {
        lines.push({
          key: `not_checked:${reason}`,
          name: splitQualifier(NOT_CHECKED_REASON_TEXT_KO[reason]).name,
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
      name: splitQualifier(staleLine(input.week)).name,
      count: pageCount(input.stalePages, isFloor(input.stalePages)),
      percent: percentOf(input.stalePages, pagesCited),
      isZero: input.stalePages === 0,
      isSub: false,
    });
  }
  lines.push({
    key: 'pairs',
    name: PAIRS_ROW_NAME,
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

const UNREAD_NOTE = "읽지 못한 페이지도 세지 않아서, '최소'가 붙은 수는 실제보다 적을 수 있어요.";

/** The second line inside the label frame, the same on the page and on every share card. */
export const FACTS_FRAME_NOTE = IMAGE_LIMIT;

/** What a row name leaves out of the contract wording, said once in the footnote. */
const ROW_NOTES: readonly { key: string; note: (week: WeekStart) => string }[] = [
  {
    key: 'affiliate_link_only',
    note: () =>
      '‘제휴 링크만 있음’은 글자로 된 표시를 찾지 못했거나, 글이 추천하는 것과 상관없는 광고 배너의 쿠팡 파트너스 문구만 있는 페이지예요.',
  },
  { key: 'brand_side', note: () => '‘추천된 브랜드 쪽 페이지’는 이름이 일치한 곳이에요.' },
  {
    key: 'stale',
    note: (week) => `‘오래된 글’은 ${staleBeforeDate(week)} 이전에 발행된 글이에요.`,
  },
  { key: 'not_checked:robots', note: () => '수집을 막았는지는 robots.txt로 봐요.' },
  { key: 'not_checked:not_korean', note: () => '표시는 한국어로만 찾아요.' },
];

/**
 * What the label leaves to its caption, outside the frame: the unread rule, then the notes of the
 * rows the label shows. Inside the frame only two lines stay, so the label keeps the form's shape.
 */
export function factsCaption(lines: readonly Pick<FactsLine, 'key'>[], week: WeekStart): string {
  const keys = new Set(lines.map((line) => line.key));
  const notes = ROW_NOTES.filter(({ key }) => keys.has(key)).map(({ note }) => note(week));
  return [UNREAD_NOTE, ...notes].join(' ');
}
