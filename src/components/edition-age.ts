/*
 * The edition age line, worked out in the visitor's browser so a page built long ago still says
 * how old its data is. Browser-safe: no build-time imports.
 */

/** An edition older than this many days means the weekly refresh is late. */
export const STALE_AFTER_DAYS = 9;
const DAY_MS = 86_400_000;
// Edition weeks are Sundays in KST; counting from KST midnight keeps the day count the same for
// visitors in any time zone.
const KST_OFFSET = '+09:00';

/** Whole days since the edition week began, or null when the date does not parse. */
export function editionAgeDays(week: string, now: Date): number | null {
  const start = Date.parse(`${week}T00:00:00${KST_OFFSET}`);
  if (Number.isNaN(start)) return null;
  return Math.floor((now.getTime() - start) / DAY_MS);
}

/** The line to show, or null while the edition is fresh. */
export function staleEditionLine(week: string, now: Date): string | null {
  const days = editionAgeDays(week, now);
  if (days === null || days <= STALE_AFTER_DAYS) return null;
  return `이 에디션은 ${String(days)}일 전 것이에요. 새 에디션 수집이 늦어지고 있어요.`;
}
