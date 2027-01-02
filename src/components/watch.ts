/*
 * Watched questions, kept only in this browser's localStorage: no account and no request. A key
 * carries the question slug and the edition it was watched in, so a mark never attaches to a later
 * edition's counts by mistake. Its value holds the (at most two) brands on screen at the press, so
 * a later edition can say whether each is named again; the plain value '1' of watches stored
 * before brands still reads as a watch without brands. Every storage access is wrapped: a browser
 * that blocks storage leaves the page working, with nothing watched. Browser-safe: no build-time
 * imports.
 */
import { z } from 'zod';

export const WATCH_PREFIX = 'hyeopchan:watch:';
const EDITION_SEPARATOR = '@';
const LEGACY_WATCH_VALUE = '1';
const WATCH_VERSION = 2;
export const MAX_WATCH_BRANDS = 2;
export const MAX_WATCH_NAME_CHARS = 80;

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

export interface WatchBrand {
  entityId: string;
  name: string;
}

export interface Watch {
  slug: string;
  /** The edition week the question was watched in. */
  week: string;
  /** The brands on screen at the press; absent for a watch stored before brands. */
  brands?: WatchBrand[];
}

const WatchValueSchema = z.strictObject({
  v: z.literal(WATCH_VERSION),
  b: z
    .array(z.tuple([z.string().min(1), z.string().min(1).max(MAX_WATCH_NAME_CHARS)]))
    .max(MAX_WATCH_BRANDS),
});

/** The stored value's brands (none for the legacy value), or null when it is no watch value. */
function parseWatchValue(value: string | null): { brands?: WatchBrand[] } | null {
  if (value === LEGACY_WATCH_VALUE) return {};
  if (value === null) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(value);
  } catch {
    return null;
  }
  const parsed = WatchValueSchema.safeParse(raw);
  if (!parsed.success) return null;
  return { brands: parsed.data.b.map(([entityId, name]) => ({ entityId, name })) };
}

/** The brands a watch button carries in its data attribute, as `[entityId, name]` pairs. */
export const WatchBrandsSchema = z
  .array(z.tuple([z.string().min(1), z.string().min(1)]))
  .max(MAX_WATCH_BRANDS)
  .transform((pairs) => pairs.map(([entityId, name]) => ({ entityId, name })));

function watchValue(brands: readonly WatchBrand[] | undefined): string {
  if (brands === undefined) return LEGACY_WATCH_VALUE;
  const b = brands
    .slice(0, MAX_WATCH_BRANDS)
    .map((brand) => [brand.entityId, brand.name.slice(0, MAX_WATCH_NAME_CHARS)]);
  return JSON.stringify({ v: WATCH_VERSION, b });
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
      const parsedKey = parseWatchKey(key);
      const value = parseWatchValue(storage.getItem(key));
      if (parsedKey === null || value === null) continue;
      const watch: Watch = { ...parsedKey, ...value };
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

/**
 * Watches a question from this edition on with the brands on screen, replacing an older mark;
 * false when storage refuses. Brands past the first two and names past 80 characters are cut, so
 * the stored value always reads back.
 */
export function addWatch(storage: StorageLike | null, watch: Watch): boolean {
  if (storage === null) return false;
  try {
    removeKeys(storage, (stored) => stored.slug !== watch.slug);
    storage.setItem(watchKey(watch), watchValue(watch.brands));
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
  /** True on the final edition, where no row may wait for a later edition. */
  isFinal: z.boolean().optional(),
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

/** One question's names in the edition: listed ids with the services listing them, text-only ids. */
export interface QuestionNames {
  /** Id key -> the number of AI services whose edition list names the brand. */
  l: Record<string, number>;
  /** Id keys of brands listed in an earlier kept week that only an edition answer's text holds. */
  t: string[];
}

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
const ID_KEY_CHARS = 8;

/**
 * Eight hex characters standing for an entity id (FNV-1a), so the names of all questions fit in a
 * small script; `watchNames` refuses a question where two of its ids share one.
 */
export function idKey(entityId: string): string {
  let hash = FNV_OFFSET;
  for (const char of entityId) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  return hash.toString(16).padStart(ID_KEY_CHARS, '0');
}

export type BrandState =
  | { name: string; state: 'listed'; services: number }
  | { name: string; state: 'text' }
  | { name: string; state: 'missing' };

/** One watched brand's state in the edition's names. */
export function brandState(
  brand: { entityId: string; name: string },
  names: QuestionNames,
): BrandState {
  const key = idKey(brand.entityId);
  const services = names.l[key];
  if (services !== undefined) return { name: brand.name, state: 'listed', services };
  if (names.t.includes(key)) return { name: brand.name, state: 'text' };
  return { name: brand.name, state: 'missing' };
}

/** The names of every question in the edition, written once at the end of the landing. */
export const WatchNamesSchema = z.record(
  z.string(),
  z.strictObject({
    l: z.record(z.string(), z.number().int().positive()),
    t: z.array(z.string()),
  }),
);
export type WatchNames = z.infer<typeof WatchNamesSchema>;

/**
 * `brands`: watched in an earlier edition with brands the edition's names can be read for.
 * The other three are the question-level texts of watches without brands.
 */
export type WatchStatus = 'brands' | 'changed' | 'same' | 'watching';

export interface WatchRow {
  slug: string;
  text: string;
  path: string;
  status: WatchStatus;
  /** The stored brands, empty for a watch without brands. */
  brands: WatchBrand[];
  /** Each stored brand's state in the edition, in stored order; set only for `brands`. */
  states: BrandState[] | null;
}

const STATUS_ORDER: Readonly<Record<WatchStatus, number>> = {
  brands: 0,
  changed: 1,
  same: 2,
  watching: 3,
};

/**
 * The edition's text-only names come from the kept weeks before it, so a watch older than them
 * holds brands whose text was never searched. Kept in step with CHANGE_TEST_WEEKS in
 * src/analysis/constants.ts, which the browser bundle does not import.
 */
export const NAMES_WINDOW_WEEKS = 8;
const DAY_MS = 86_400_000;

function isWithinNamesWindow(watchWeek: string, editionWeek: string): boolean {
  const days = (Date.parse(editionWeek) - Date.parse(watchWeek)) / DAY_MS;
  return days < NAMES_WINDOW_WEEKS * 7;
}

function earlierStatus(change: string | null): WatchStatus {
  return change === null ? 'same' : 'changed';
}

/**
 * One row per watched question the edition still holds. Watched in this edition: still waiting
 * for the next one. Watched with brands in an earlier edition of the kept weeks, and the edition's
 * names known for the question: each brand's state. Otherwise changed when the question changed from the previous
 * edition, else the same. Rows with brand states come first, then changed, the same and waiting.
 */
export function watchRows(
  watches: readonly Watch[],
  data: WatchData,
  names: WatchNames | null = null,
): WatchRow[] {
  const rows = watches.flatMap((watch): WatchRow[] => {
    const question = data.questions[watch.slug];
    if (question === undefined) return [];
    const brands = watch.brands ?? [];
    const questionNames = names?.[watch.slug];
    const base = { slug: watch.slug, text: question.text, path: question.path, brands };
    if (watch.week >= data.week) return [{ ...base, status: 'watching', states: null }];
    if (
      brands.length === 0 ||
      questionNames === undefined ||
      !isWithinNamesWindow(watch.week, data.week)
    ) {
      return [{ ...base, status: earlierStatus(question.change), states: null }];
    }
    const states = brands.map((brand) => brandState(brand, questionNames));
    return [{ ...base, status: 'brands', states }];
  });
  // The strip shows only the first rows, so a row with news must never sort below the fold.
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
    ? `지켜보는 중이에요. ${next} 에디션에서 바뀌면 성분표 아래에 보여 줘요. 이 기기에만 저장돼요.`
    : `지켜보면 ${next} 에디션에서 바뀔 때 첫 화면에 보여 줘요`;
}
