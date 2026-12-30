/*
 * The edition age line, worked out in the visitor's browser so a page built long ago still says
 * how old its data is. Browser-safe: no build-time imports.
 */

/**
 * An edition older than this many days means the weekly refresh is late or failed. GenRank.com
 * measures weekly, so this is one missed refresh plus two days of slack. The browser band, the
 * build-time banner and the /status page all read this one number.
 */
export const STALE_AFTER_DAYS = 9;
/** The opening sentence of every notice that the newer edition is late, in the band and the banners. */
export const COLLECTION_LATE = '새 에디션 수집이 늦어지거나 실패했어요.';
const DAY_MS = 86_400_000;
// Edition weeks are Sundays in KST; counting from KST midnight keeps the day count the same for
// visitors in any time zone.
const KST_OFFSET = '+09:00';
const WEEK_DATE = /^\d{4}-(\d{2})-(\d{2})$/;

/** Whole days since the edition week began, or null when the date does not parse. */
export function editionAgeDays(week: string, now: Date): number | null {
  const start = Date.parse(`${week}T00:00:00${KST_OFFSET}`);
  if (Number.isNaN(start)) return null;
  return Math.floor((now.getTime() - start) / DAY_MS);
}

function monthDay(week: string): string {
  const [, month = '', day = ''] = WEEK_DATE.exec(week) ?? [];
  return `${String(Number(month))}월 ${String(Number(day))}일`;
}

/** Whether the edition on screen is the last one the weekly collection made. */
export function isFinalEdition(week: string, finalWeek: string | null): boolean {
  return finalWeek !== null && finalWeek === week;
}

/**
 * The next edition's week for `week`'s pages to name, or null on the final edition: collection
 * stops with it, so no line may promise a later one.
 */
export function nextEditionToName(
  week: string,
  nextEdition: string,
  finalWeek: string | null,
): string | null {
  return isFinalEdition(week, finalWeek) ? null : nextEdition;
}

/** Said in place of the late notice when the edition on screen is the final one. */
export function collectionEndedLine(week: string): string {
  return `이 사이트의 주간 수집은 ${monthDay(week)} 에디션을 끝으로 마쳤어요. 화면의 숫자는 모두 이 에디션에서 나와요.`;
}

/**
 * The line to show, or null while the edition is fresh. Past the threshold it is the late notice,
 * or the collection-ended line when `week` is `finalWeek`.
 */
export function staleEditionLine(
  week: string,
  now: Date,
  finalWeek: string | null = null,
): string | null {
  const days = editionAgeDays(week, now);
  if (days === null || days <= STALE_AFTER_DAYS) return null;
  if (isFinalEdition(week, finalWeek)) return collectionEndedLine(week);
  return `${COLLECTION_LATE} 마지막으로 성공한 ${monthDay(week)} 에디션(${String(days)}일 전)을 보여 주고 있어요.`;
}
