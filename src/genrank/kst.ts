const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const SUNDAY = 0;

/**
 * Whether `now` falls on a Sunday in Korea (UTC+9, no daylight saving). The prefetch script skips
 * Sundays: the contest key drops to the base limits then, and a new Korean week starts.
 */
export function isKstSunday(now: Date): boolean {
  return new Date(now.getTime() + KST_OFFSET_MS).getUTCDay() === SUNDAY;
}
