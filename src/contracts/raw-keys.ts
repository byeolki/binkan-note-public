/**
 * Request keys shared by the pipeline (writer) and the analysis (reader).
 *
 * Key rule: a file's envelope `key` equals the key of every record that points at it. The one
 * exception is the bulk read: its records are keyed `questions/results#{slug}` and share one file
 * whose envelope key is `questions/results`, the record key without the `#{slug}` part.
 */
import { BulkResultsResponseSchema, QuestionResultsResponseSchema } from './api-schemas.ts';
import type { QuestionResult } from './api-schemas.ts';
import type { EntityId, RawRequestRecord, RawStore, RawWeekBundle, WeekStart } from './types.ts';

export const GLOBAL_KINDS = ['runs', 'models'] as const;
export type GlobalKind = (typeof GLOBAL_KINDS)[number];

export const CATEGORY_KINDS = [
  'questions',
  'rankings',
  'matrix',
  'citations',
  'history',
  'graph',
] as const;
export type CategoryKind = (typeof CATEGORY_KINDS)[number];

export const BULK_RESULTS_KEY = 'questions/results';
const BULK_SEPARATOR = '#';
const WEEK_QUESTION_PATTERN = /^questions\/([^/#?]+)\/results\?week=(\d{4}-\d{2}-\d{2})$/;

export function globalKey(kind: GlobalKind): string {
  return kind;
}

export function categoryRequestKey(categoryKey: string, kind: CategoryKind): string {
  return `categories/${categoryKey}/${kind}`;
}

/** Key of one slug's record inside a bulk `/questions/results` read. */
export function bulkQuestionKey(slug: string): string {
  return `${BULK_RESULTS_KEY}${BULK_SEPARATOR}${slug}`;
}

/** Key of a single-week `/questions/{slug}/results?week=` read. */
export function weekQuestionKey(slug: string, week: WeekStart): string {
  return `questions/${slug}/results?week=${week}`;
}

export function entityKey(id: EntityId): string {
  return `entities/${id}`;
}

/** The envelope key of the file a record with `recordKey` points at. */
export function fileKeyOf(recordKey: string): string {
  const separator = recordKey.indexOf(BULK_SEPARATOR);
  return separator === -1 ? recordKey : recordKey.slice(0, separator);
}

export type QuestionKey =
  { kind: 'bulk'; slug: string } | { kind: 'week'; slug: string; week: WeekStart };

/** Parses a question record key; null when the key is not a question key. */
export function parseQuestionKey(key: string): QuestionKey | null {
  const bulkPrefix = `${BULK_RESULTS_KEY}${BULK_SEPARATOR}`;
  if (key.startsWith(bulkPrefix) && key.length > bulkPrefix.length) {
    return { kind: 'bulk', slug: key.slice(bulkPrefix.length) };
  }
  const match = WEEK_QUESTION_PATTERN.exec(key);
  if (match?.[1] === undefined || match[2] === undefined) return null;
  return { kind: 'week', slug: match[1], week: match[2] };
}

export function findGlobalRecord(bundle: RawWeekBundle, kind: GlobalKind): RawRequestRecord | null {
  return bundle.globals.find((record) => record.key === globalKey(kind)) ?? null;
}

export function findCategoryRecord(
  bundle: RawWeekBundle,
  categoryKey: string,
  kind: CategoryKind,
): RawRequestRecord | null {
  const key = categoryRequestKey(categoryKey, kind);
  return bundle.categories[categoryKey]?.find((record) => record.key === key) ?? null;
}

function assertWeek(result: QuestionResult, week: WeekStart, source: string): QuestionResult {
  if (result.week_start !== week) {
    throw new Error(`${source}: result week_start ${result.week_start} is not week ${week}`);
  }
  return result;
}

/**
 * Reads one question's results for `week`, whether the week holds a bulk read or a single-week
 * read for it, picking the matching schema from the record key. A question record always points
 * at a body of its own week, so a result for another week is an error, never a fallback.
 *
 * @returns null when the week has no record for the slug, the record has no body (`missing`,
 *   `failed`, or a stored null body), or the bulk body lists the slug under `missing` or
 *   `unchanged`.
 * @throws Error when the record key does not belong to the slug or week, the result's
 *   `week_start` is not `week`, or a bulk body neither holds nor lists the slug.
 */
export function readQuestionResult(
  store: RawStore,
  week: WeekStart,
  slug: string,
): QuestionResult | null {
  const record = store.week(week).questions[slug];
  if (!record) return null;
  const parsed = parseQuestionKey(record.key);
  if (parsed?.slug !== slug) {
    throw new Error(`week ${week}: record key ${record.key} does not belong to question ${slug}`);
  }
  const source = record.file ?? record.key;
  if (parsed.kind === 'week') {
    if (parsed.week !== week) {
      throw new Error(`week ${week}: record key ${record.key} names another week`);
    }
    const result = store.read(record, QuestionResultsResponseSchema);
    return result === null ? null : assertWeek(result, week, source);
  }
  const bulk = store.read(record, BulkResultsResponseSchema);
  if (bulk === null) return null;
  if (bulk.missing?.includes(slug) || bulk.unchanged?.includes(slug)) return null;
  const result = bulk.results.find((item) => item.question.slug === slug);
  if (!result) {
    throw new Error(`${source}: bulk body has no result for ${slug}`);
  }
  return assertWeek(result, week, source);
}
