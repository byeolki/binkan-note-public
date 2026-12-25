/*
 * The visitor's own check record on "결제 전에 할 일": for each page listed under a brand as having
 * no text label found, whether they saw a sponsorship label after opening it. Kept only in this
 * browser's localStorage, one key per question holding a JSON object of page URL to mark; URLs are
 * too long for key names. The key carries no edition, since a mark is about the page and still
 * holds when a later edition lists it again. Every access is wrapped, so blocked storage leaves the
 * marks working in memory. Browser-safe: no build-time imports.
 */
import { z } from 'zod';
import type { StorageLike } from './watch.ts';

export const SEEN_PREFIX = 'hyeopchan:seen:';

export const SEEN_MARKS = ['saw', 'none'] as const;
export type SeenMark = (typeof SEEN_MARKS)[number];
export type SeenMarks = ReadonlyMap<string, SeenMark>;

export const SEEN_LABELS: Readonly<Record<SeenMark, string>> = {
  saw: '표시 봤어요',
  none: '표시 못 봤어요',
};

/** Added to step 1 after its fixed text, shown only where the buttons work. */
export const SEEN_STEP_SENTENCE =
  "열어 보고 돌아와서 그 제목 아래의 '표시 봤어요'나 '표시 못 봤어요'를 눌러 두세요.";

// The longest cited URL in a real edition is 622 characters; a record past these bounds is not ours.
export const MAX_URL_LENGTH = 2048;
const MAX_ENTRIES = 500;
const MAX_STORED_LENGTH = MAX_ENTRIES * (MAX_URL_LENGTH + 16);

const StoredSeenSchema = z
  .record(z.string().min(1).max(MAX_URL_LENGTH), z.enum(SEEN_MARKS))
  .refine((record) => Object.keys(record).length <= MAX_ENTRIES);

const NO_MARKS: SeenMarks = new Map();

export function seenKey(slug: string): string {
  return `${SEEN_PREFIX}${slug}`;
}

/** The marks stored for one question; none when there are none, storage refuses or the value is not ours. */
export function readSeen(storage: StorageLike | null, slug: string): SeenMarks {
  if (storage === null) return NO_MARKS;
  let raw: string | null;
  try {
    raw = storage.getItem(seenKey(slug));
  } catch {
    return NO_MARKS;
  }
  if (raw === null || raw.length > MAX_STORED_LENGTH) return NO_MARKS;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return NO_MARKS;
  }
  const result = StoredSeenSchema.safeParse(parsed);
  return result.success ? new Map(Object.entries(result.data)) : NO_MARKS;
}

/**
 * The marks to act on now: the stored ones while storage takes writes, since another tab or the
 * clear on /about may have changed them; the in-memory ones once a write was refused, since the
 * store does not hold them.
 */
export function currentSeen(
  storage: StorageLike | null,
  slug: string,
  inMemory: SeenMarks,
  isSaved: boolean,
): SeenMarks {
  return isSaved ? readSeen(storage, slug) : inMemory;
}

/** Whether a `storage` event touches this question's record; a null key is a full clear. */
export function isSeenChange(eventKey: string | null, slug: string): boolean {
  return eventKey === null || eventKey === seenKey(slug);
}

/** Stores the marks, or removes the key when there are none; false when storage refuses. */
export function storeSeen(storage: StorageLike | null, slug: string, marks: SeenMarks): boolean {
  if (storage === null) return false;
  try {
    if (marks.size === 0) storage.removeItem(seenKey(slug));
    else storage.setItem(seenKey(slug), JSON.stringify(Object.fromEntries(marks)));
    return true;
  } catch {
    return false;
  }
}

/** Pressing a page's pressed mark takes it back; pressing the other mark replaces it. */
export function toggleSeen(marks: SeenMarks, url: string, mark: SeenMark): SeenMarks {
  const next = new Map(marks);
  if (marks.get(url) === mark) next.delete(url);
  else next.set(url, mark);
  return next;
}

export interface SeenTally {
  /** Listed pages with a mark. */
  marked: number;
  saw: number;
  none: number;
}

/** Counts the marks of the listed pages only, each page once. */
export function tallySeen(urls: readonly string[], marks: SeenMarks): SeenTally {
  const tally = { marked: 0, saw: 0, none: 0 };
  for (const url of new Set(urls)) {
    const mark = marks.get(url);
    if (mark === undefined) continue;
    tally.marked += 1;
    tally[mark] += 1;
  }
  return tally;
}

function places(count: number): string {
  return `${String(count)}곳`;
}

export interface BrandSeenPages {
  /** The brand's pages shown open, which the finish is measured against. */
  open: readonly string[];
  /** The brand's pages behind its fold, counted apart. */
  folded: readonly string[];
}

export interface BrandSeenLine {
  text: string;
  isDone: boolean;
}

/** The brand's line under its pages: the open pages checked first, then the folded ones apart. */
export function brandSeenLine(pages: BrandSeenPages, marks: SeenMarks): BrandSeenLine {
  const openUrls = [...new Set(pages.open)];
  const open = tallySeen(openUrls, marks);
  const folded = tallySeen(
    pages.folded.filter((url) => !openUrls.includes(url)),
    marks,
  );
  const total = places(openUrls.length);
  if (open.marked === 0 && folded.marked === 0)
    return { text: `내 확인 · 먼저 볼 ${total} 중 0곳 확인`, isDone: false };
  const isDone = openUrls.length > 0 && open.marked === openUrls.length;
  const parts = [
    '내 확인',
    isDone ? `먼저 볼 ${total} 확인 끝` : `먼저 볼 ${total} 중 ${places(open.marked)} 확인`,
    ...(folded.marked > 0 ? [`나머지 목록에서 ${places(folded.marked)} 더`] : []),
    `표시 본 곳 ${places(open.saw + folded.saw)}`,
    `못 본 곳 ${places(open.none + folded.none)}`,
  ];
  return { text: parts.join(' · '), isDone };
}

const UNSAVED_NOTE = '이 브라우저는 저장이 막혀 있어 화면을 닫으면 사라져요';

export const SEEN_INVITATION = '내 확인 기록 · 아직 누른 곳이 없어요 · 이 기기에만 저장';

/** The zero-mark line where storage refuses, so it does not promise a save. */
export const SEEN_INVITATION_UNSAVED = `내 확인 기록 · 아직 누른 곳이 없어요 · ${UNSAVED_NOTE}`;

/** The question's line under "이 질문의 결과로 만든 목록이에요", over every listed page. */
export function questionSeenLine(
  urls: readonly string[],
  marks: SeenMarks,
  isSaved: boolean,
): string {
  const tally = tallySeen(urls, marks);
  if (tally.marked === 0) return isSaved ? SEEN_INVITATION : SEEN_INVITATION_UNSAVED;
  return [
    '내 확인 기록',
    `이 질문에서 열어 본 페이지 ${places(tally.marked)}`,
    `표시 본 곳 ${places(tally.saw)}`,
    `못 본 곳 ${places(tally.none)}`,
    '내가 누른 것만 센 수',
    isSaved ? '이 기기에만 저장' : UNSAVED_NOTE,
  ].join(' · ');
}

function seenKeys(storage: StorageLike): string[] {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key?.startsWith(SEEN_PREFIX) === true) keys.push(key);
  }
  return keys;
}

/** How many questions have a stored check record; 0 when storage refuses. */
export function countSeenQuestions(storage: StorageLike | null): number {
  if (storage === null) return 0;
  try {
    return seenKeys(storage).length;
  } catch {
    return 0;
  }
}

/** Removes every check record this site wrote and nothing else; false when storage refuses. */
export function clearSeen(storage: StorageLike | null): boolean {
  if (storage === null) return false;
  try {
    for (const key of seenKeys(storage)) storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
