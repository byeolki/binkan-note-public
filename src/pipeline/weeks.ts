import type { WeekStart } from '../contracts/index.ts';

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const SUNDAY = 0;
const DAYS_PER_WEEK = 7;

function kstDate(now: Date): Date {
  return new Date(now.getTime() + KST_OFFSET_MS);
}

/**
 * True on a KST Sunday. Contest keys fall back to the base limits on Sundays (API changelog
 * 2.11.1), so scheduled reads never run then.
 */
export function isKstSunday(now: Date): boolean {
  return kstDate(now).getUTCDay() === SUNDAY;
}

/** The KST Sunday on or before `now`, as YYYY-MM-DD: the newest week a run may have finished. */
export function kstSundayOnOrBefore(now: Date): WeekStart {
  const kst = kstDate(now);
  const sunday = new Date(kst.getTime() - kst.getUTCDay() * DAY_MS);
  return sunday.toISOString().slice(0, 10);
}

export function addWeeks(week: WeekStart, weeks: number): WeekStart {
  const date = new Date(`${week}T00:00:00Z`);
  return new Date(date.getTime() + weeks * DAYS_PER_WEEK * DAY_MS).toISOString().slice(0, 10);
}

/** "2026년 12월 13일 에디션" */
export function editionLabelOf(week: WeekStart): string {
  const [year, month, day] = week.split('-').map(Number);
  return `${String(year)}년 ${String(month)}월 ${String(day)}일 에디션`;
}
