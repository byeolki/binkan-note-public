/*
 * Watched questions, kept only in this browser's localStorage: no account and no request. A key
 * carries the question slug and the edition it was watched in, so a mark never attaches to a later
 * edition's counts by mistake. Every storage access is wrapped: a browser that blocks storage
 * leaves the page working, with nothing watched. Browser-safe: no build-time imports.
 */
import { z } from 'zod';

export const WATCH_PREFIX = 'hyeopchan:watch:';
const EDITION_SEPARATOR = '@';
const WATCH_VALUE = '1';

const WeekSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u);
const SlugSchema = z.string().regex(/^[a-z0-9][a-z0-9-]*$/u);

/** The part of `Storage` this module uses, so tests pass a plain object. */
export interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface Watch {
  slug: string;
  /** The edition week the question was watched in. */
  week: string;
}

/** The storage, or null when reading it throws (blocked cookies, sandboxed frames). */
export function openStorage(get: () => StorageLike): StorageLike | null {
  try {
    return get();
  } catch {
    return null;
  }
}

export function watchKey(watch: Watch): string {
  return `${WATCH_PREFIX}${watch.slug}${EDITION_SEPARATOR}${watch.week}`;
}

/** Parses a storage key back into a watch; null for any key this module did not write. */
export function parseWatchKey(key: string): Watch | null {
  if (!key.startsWith(WATCH_PREFIX)) return null;
  const [slug, week, ...rest] = key.slice(WATCH_PREFIX.length).split(EDITION_SEPARATOR);
  if (rest.length > 0) return null;
  const parsedSlug = SlugSchema.safeParse(slug);
  const parsedWeek = WeekSchema.safeParse(week);
  return parsedSlug.success && parsedWeek.success
    ? { slug: parsedSlug.data, week: parsedWeek.data }
    : null;
}

function watchKeys(storage: StorageLike): string[] {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key !== null && parseWatchKey(key) !== null) keys.push(key);
  }
  return keys;
}

/** Every watched question, one per slug (its latest edition), in slug order; empty on any failure. */
export function readWatches(storage: StorageLike | null): Watch[] {
  if (storage === null) return [];
  try {
    const latest = new Map<string, Watch>();
    for (const key of watchKeys(storage)) {
      const watch = parseWatchKey(key);
      if (watch === null || storage.getItem(key) !== WATCH_VALUE) continue;
      const known = latest.get(watch.slug);
      if (known === undefined || known.week < watch.week) latest.set(watch.slug, watch);
    }
    return [...latest.values()].sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  } catch {
    return [];
  }
}

export function isWatching(storage: StorageLike | null, slug: string): boolean {
  return readWatches(storage).some((watch) => watch.slug === slug);
}

function removeKeys(storage: StorageLike, keep: (watch: Watch) => boolean): void {
  for (const key of watchKeys(storage)) {
    const watch = parseWatchKey(key);
    if (watch !== null && !keep(watch)) storage.removeItem(key);
  }
}

/** Watches a question from this edition on, replacing an older mark; false when storage refuses. */
export function addWatch(storage: StorageLike | null, watch: Watch): boolean {
  if (storage === null) return false;
  try {
    removeKeys(storage, (stored) => stored.slug !== watch.slug);
    storage.setItem(watchKey(watch), WATCH_VALUE);
    return true;
  } catch {
    return false;
  }
}

export function removeWatch(storage: StorageLike | null, slug: string): boolean {
  if (storage === null) return false;
  try {
    removeKeys(storage, (stored) => stored.slug !== slug);
    return true;
  } catch {
    return false;
  }
}

/** Removes every watch mark this site wrote and nothing else; false when storage refuses. */
export function clearWatches(storage: StorageLike | null): boolean {
  if (storage === null) return false;
  try {
    removeKeys(storage, () => false);
    return true;
  } catch {
    return false;
  }
}

/** What the landing knows about each question, written into its first HTML at build time. */
export const WatchDataSchema = z.strictObject({
  week: WeekSchema,
  nextEdition: WeekSchema,
  questions: z.record(
    z.string(),
    z.strictObject({
      text: z.string(),
      path: z.string().startsWith('/'),
      /** The change from the previous edition by the site's changed-question rule, or null. */
      change: z.string().nullable(),
    }),
  ),
});
export type WatchData = z.infer<typeof WatchDataSchema>;

export type WatchStatus = 'changed' | 'same' | 'watching';

export interface WatchRow {
  slug: string;
  text: string;
  path: string;
  status: WatchStatus;
}

const STATUS_ORDER: Readonly<Record<WatchStatus, number>> = { changed: 0, same: 1, watching: 2 };

/**
 * One row per watched question the edition still holds. Watched in an earlier edition: changed
 * when the question changed from the previous edition, else the same. Watched in this edition:
 * still waiting for the next one. Changed rows come first, then the same, then waiting.
 */
export function watchRows(watches: readonly Watch[], data: WatchData): WatchRow[] {
  const rows = watches.flatMap((watch): WatchRow[] => {
    const question = data.questions[watch.slug];
    if (question === undefined) return [];
    const status: WatchStatus =
      watch.week >= data.week ? 'watching' : question.change === null ? 'same' : 'changed';
    return [{ slug: watch.slug, text: question.text, path: question.path, status }];
  });
  // The strip shows only the first rows, so a changed question must never sort below the fold.
  return rows.toSorted((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
}

function dayOf(week: string): string {
  const [, month = '', day = ''] = week.split('-');
  return `${String(Number(month))}월 ${String(Number(day))}일`;
}

/**
 * The line under the watch button: before a press, what watching does and when, short enough for
 * one line at 390px; after a press, the confirmation in its place, so the button never moves.
 */
export function watchReason(nextEdition: string, isOn: boolean): string {
  const next = dayOf(nextEdition);
  return isOn
    ? `지켜보는 중 · ${next} 에디션에서 바뀌면 첫 화면 맨 위에 알려 줘요 · 이 기기에만 저장`
    : `지켜보면 ${next} 에디션에서 바뀔 때 첫 화면에 알려 줘요`;
}
