/*
 * The visitor's own trips to a cited page to find its disclosure line: the start stored at the
 * tap, the time away read back on return, and per question what they pressed after it. Kept only
 * in this browser's localStorage and never sent anywhere. The start carries its edition, since a
 * line read in one edition says nothing about another; the record keeps the edition of each
 * entry for the same reason. Every access is wrapped, so blocked storage leaves the panel working
 * in memory. Browser-safe: no build-time imports.
 */
import { z } from 'zod';
import { MAX_URL_LENGTH } from './page-seen.ts';
import type { StorageLike } from './watch.ts';

/** Under this, the visitor most likely never looked at the page, so nothing is said. */
export const MIN_AWAY_MS = 3_000;
/** Over this, the time says more about the visitor's evening than about the page. */
export const MAX_AWAY_MS = 10 * 60_000;

export const FIND_START_KEY = 'hyeopchan:findstart';
export const FIND_PREFIX = 'hyeopchan:found:';

const MAX_ENTRIES = 500;
const MAX_STORED_LENGTH = MAX_ENTRIES * (MAX_URL_LENGTH + 48);
const WEEK = /^\d{4}-\d{2}-\d{2}$/u;

const FindStartSchema = z.object({
  slug: z.string().min(1).max(200),
  url: z.string().min(1).max(MAX_URL_LENGTH),
  week: z.string().regex(WEEK),
  startedAt: z.number().int().nonnegative(),
});
export type FindStart = z.infer<typeof FindStartSchema>;

const FindEntrySchema = z.object({
  w: z.string().regex(WEEK),
  f: z.boolean(),
  s: z
    .number()
    .int()
    .nonnegative()
    .max(MAX_AWAY_MS / 1000)
    .nullable(),
});

const StoredFindSchema = z
  .record(z.string().min(1).max(MAX_URL_LENGTH), FindEntrySchema)
  .refine((record) => Object.keys(record).length <= MAX_ENTRIES);

/** What the visitor pressed after one trip: found or not, and the time away when it was measured. */
export interface FindResult {
  found: boolean;
  seconds: number | null;
}
export type FindResults = ReadonlyMap<string, FindResult>;

const NO_RESULTS: FindResults = new Map();

export function findKey(slug: string): string {
  return `${FIND_PREFIX}${slug}`;
}

function readJson(storage: StorageLike | null, key: string, maxLength: number): unknown {
  if (storage === null) return null;
  try {
    const raw = storage.getItem(key);
    if (raw === null || raw.length > maxLength) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Parses a stored start; null for anything this module did not write. */
export function parseFindStart(value: unknown): FindStart | null {
  const result = FindStartSchema.safeParse(value);
  return result.success ? result.data : null;
}

export function readFindStart(storage: StorageLike | null): FindStart | null {
  return parseFindStart(readJson(storage, FIND_START_KEY, MAX_URL_LENGTH + 512));
}

/** Stores the start of a trip; false when storage refuses. */
export function storeFindStart(storage: StorageLike | null, start: FindStart): boolean {
  if (storage === null) return false;
  try {
    storage.setItem(FIND_START_KEY, JSON.stringify(start));
    return true;
  } catch {
    return false;
  }
}

export function clearFindStart(storage: StorageLike | null): void {
  if (storage === null) return;
  try {
    storage.removeItem(FIND_START_KEY);
  } catch {
    // Blocked storage holds no start to clear.
  }
}

/**
 * Parses one question's stored record and keeps the entries of `week` only; an entry of another
 * edition was about a line that may read differently now.
 */
export function parseFindResults(value: unknown, week: string): FindResults {
  const result = StoredFindSchema.safeParse(value);
  if (!result.success) return NO_RESULTS;
  return new Map(
    Object.entries(result.data)
      .filter(([, entry]) => entry.w === week)
      .map(([url, entry]) => [url, { found: entry.f, seconds: entry.s }]),
  );
}

export function readFindResults(
  storage: StorageLike | null,
  slug: string,
  week: string,
): FindResults {
  return parseFindResults(readJson(storage, findKey(slug), MAX_STORED_LENGTH), week);
}

/** Stores the results, or removes the key when there are none; false when storage refuses. */
export function storeFindResults(
  storage: StorageLike | null,
  slug: string,
  week: string,
  results: FindResults,
): boolean {
  if (storage === null) return false;
  const stored = Object.fromEntries(
    [...results].map(([url, entry]) => [url, { w: week, f: entry.found, s: entry.seconds }]),
  );
  try {
    if (results.size === 0) storage.removeItem(findKey(slug));
    else storage.setItem(findKey(slug), JSON.stringify(stored));
    return true;
  } catch {
    return false;
  }
}

export function withResult(results: FindResults, url: string, result: FindResult): FindResults {
  return new Map(results).set(url, result);
}

export function withoutResult(results: FindResults, url: string): FindResults {
  const next = new Map(results);
  next.delete(url);
  return next;
}

function findKeys(storage: StorageLike): string[] {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key?.startsWith(FIND_PREFIX) === true) keys.push(key);
  }
  return keys;
}

/** Every question's results of `week` on this device; none when storage refuses. */
export function readAllFindResults(storage: StorageLike | null, week: string): FindResult[] {
  if (storage === null) return [];
  try {
    return findKeys(storage).flatMap((key) => [
      ...parseFindResults(readJson(storage, key, MAX_STORED_LENGTH), week).values(),
    ]);
  } catch {
    return [];
  }
}

/** How many questions have a stored find record, of any edition; 0 when storage refuses. */
export function countFindQuestions(storage: StorageLike | null): number {
  if (storage === null) return 0;
  try {
    return findKeys(storage).length;
  } catch {
    return 0;
  }
}

/** Removes every find record and a pending start, nothing else; false when storage refuses. */
export function clearFind(storage: StorageLike | null): boolean {
  if (storage === null) return false;
  try {
    for (const key of findKeys(storage)) storage.removeItem(key);
    storage.removeItem(FIND_START_KEY);
    return true;
  } catch {
    return false;
  }
}

export type AwayClass = 'too_soon' | 'timed' | 'too_long';

/** Where a time away falls: too soon to say anything, measured, or too long to state. */
export function awayClass(elapsedMs: number): AwayClass {
  if (elapsedMs < MIN_AWAY_MS) return 'too_soon';
  return elapsedMs <= MAX_AWAY_MS ? 'timed' : 'too_long';
}

/** The time away in whole seconds when it is stated, else null. */
export function awaySeconds(elapsedMs: number): number | null {
  return awayClass(elapsedMs) === 'timed' ? Math.round(elapsedMs / 1000) : null;
}

/** "48초", "1분", "1분 12초": written in words, so a screen reader never reads "1:12" as a ratio. */
export function timeText(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes === 0) return `${String(rest)}초`;
  return rest === 0 ? `${String(minutes)}분` : `${String(minutes)}분 ${String(rest)}초`;
}

/** The find button's description for screen readers. */
export function findDescription(domain: string): string {
  return `새 탭에서 ${domain} 글이 열려요. 돌아오면 다녀오는 데 걸린 시간을 알려 드려요.`;
}

/** "pricepick.shop · 12월 27일 에디션에 읽은 문장". */
export function targetNote(domain: string, shortDate: string): string {
  return `${domain} · ${shortDate} 에디션에 읽은 문장`;
}

/** The panel heading on return. */
export function awayHeading(seconds: number | null): string {
  return seconds === null ? '10분 넘게 다녀오셨어요' : `다녀오는 데 ${timeText(seconds)} 걸렸어요`;
}

export function foundSentence(seconds: number | null): string {
  return seconds === null ? '찾았어요.' : `${timeText(seconds)} 만에 찾았어요.`;
}

export function notFoundSentence(seconds: number | null): string {
  return seconds === null ? '찾지 못했어요.' : `${timeText(seconds)} 동안 찾지 못했어요.`;
}

/** The line after the not-found sentence, which never says the line is on the page now. */
export function notFoundNote(shortDate: string): string {
  return `${shortDate} 에디션에 읽었을 때는 이 문장이 글에 있었어요. 그 뒤에 글이 바뀌었거나 접힌 부분에 있을 수 있어요.`;
}

/** "다음 글 찾아보기 (7곳 중 2번째)", `position` counted from 1. */
export function nextLabel(total: number, position: number): string {
  return `다음 글 찾아보기 (${String(total)}곳 중 ${String(position)}번째)`;
}

export function allDoneLine(total: number): string {
  return `${String(total)}곳을 모두 찾아봤어요`;
}

export interface FindTally {
  found: number;
  notFound: number;
  /** The longest measured time away, or null when none was measured. */
  longest: number | null;
}

export function tallyFind(results: readonly FindResult[]): FindTally {
  const seconds = results.flatMap((result) => (result.seconds === null ? [] : [result.seconds]));
  return {
    found: results.filter((result) => result.found).length,
    notFound: results.filter((result) => !result.found).length,
    longest: seconds.length === 0 ? null : Math.max(...seconds),
  };
}

/** "내 기록 · 찾은 표시 1곳 · 못 찾은 표시 1곳 · 가장 오래 걸린 글 48초", zero parts left out. */
export function tallyLine(tally: FindTally): string {
  return [
    '내 기록',
    ...(tally.found > 0 ? [`찾은 표시 ${String(tally.found)}곳`] : []),
    ...(tally.notFound > 0 ? [`못 찾은 표시 ${String(tally.notFound)}곳`] : []),
    ...(tally.longest === null ? [] : [`가장 오래 걸린 글 ${timeText(tally.longest)}`]),
  ].join(' · ');
}

export const SAVED_NOTE = '이 기기에만 저장돼요';
export const UNSAVED_NOTE = '이 브라우저에서는 기록을 저장할 수 없어, 화면을 닫으면 사라져요.';
export const SHARE_COPIED = '기록을 복사했어요';
export const SHARE_FAILED = '복사하지 못했어요. 주소 창의 주소를 복사해 주세요.';

/** The text a visitor shares after finding a line; the scene address goes with it apart. */
export function sharedText(input: {
  question: string;
  seconds: number | null;
  editionLabel: string;
}): string {
  const act =
    input.seconds === null
      ? '협찬·제휴 표시를 찾았어요.'
      : `협찬·제휴 표시를 찾는 데 ${timeText(input.seconds)} 걸렸어요.`;
  return `「${input.question}」에 AI 답변이 출처로 단 글에서 ${act} 출처: GenRank.com, ${input.editionLabel}`;
}

/**
 * The slugs of the questions whose record holds an entry of `week`, in storage order; none when
 * storage refuses. A record of an earlier edition only is left out, as `readFindResults` leaves it.
 */
export function findSlugs(storage: StorageLike | null, week: string): string[] {
  if (storage === null) return [];
  try {
    return findKeys(storage)
      .filter((key) => parseFindResults(readJson(storage, key, MAX_STORED_LENGTH), week).size > 0)
      .map((key) => key.slice(FIND_PREFIX.length));
  } catch {
    return [];
  }
}
