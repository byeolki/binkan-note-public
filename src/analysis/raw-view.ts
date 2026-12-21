/**
 * Reads what the assembler needs from the raw store: the current surfaces, each curated
 * category's lists, and every question's answers per kept week. Everything is read once and
 * mapped onto current surfaces and keeper entity ids here, so the assembler never touches raw
 * records.
 */
import {
  CategoryGraphResponseSchema,
  CategoryHistoryResponseSchema,
  CategoryQuestionsResponseSchema,
  CategoryRankingsResponseSchema,
  ModelsResponseSchema,
  type CategoryGraphResponse,
  type CategoryHistoryResponse,
  type CategoryQuestionsResponse,
  type CategoryRankingsResponse,
  type QuestionResult,
} from '@contracts/api-schemas.ts';
import {
  findCategoryRecord,
  findGlobalRecord,
  readQuestionResult,
  type CategoryKind,
} from '@contracts/raw-keys.ts';
import type { EntityId, RawStore, Surface, SurfaceId, WeekStart } from '@contracts/types.ts';
import { maskJwtLike, normalizeCitedUrl } from './cited-url.ts';
import { CHANGE_TEST_WEEKS } from './constants.ts';
import { buildSurfaceAliasMap, methodologyEra, type SurfaceAliasMap } from './continuity.ts';
import { surfaceLabelsKo } from './data/surface-labels.ts';
import {
  isCountableRecord,
  resolveEntity,
  weekAnswersFrom,
  type QuestionWeeks,
} from './missing.ts';

/** Thrown when the raw store lacks a record the site cannot be built without. */
export class MissingRawDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MissingRawDataError';
  }
}

export type CategoryQuestion = CategoryQuestionsResponse['questions'][number];
export type RankingRow = CategoryRankingsResponse['rankings'][number];

export interface EntityName {
  slug: string;
  name: string;
}

export interface CategoryView {
  key: string;
  questions: readonly CategoryQuestion[];
  rankings: CategoryRankingsResponse;
  history: CategoryHistoryResponse | null;
  graph: CategoryGraphResponse | null;
  /** One entry per question in `questions`, same order; answers for every kept week. */
  answers: readonly QuestionWeeks[];
  /** Question text from the latest stored result, for questions whose list entry has none. */
  resultTexts: ReadonlyMap<string, string>;
  /** First kept week each question has a countable result in. */
  firstStoredWeeks: ReadonlyMap<string, WeekStart>;
}

export interface RawView {
  latestWeek: WeekStart;
  /**
   * The eight consecutive Sundays ending at `latestWeek`, oldest first: scope and the change test
   * read these. A week the manifest does not list is kept, with every cell `not_measured`.
   */
  keptWeeks: readonly WeekStart[];
  methodologyVersions: Readonly<Record<WeekStart, string>>;
  surfaces: readonly Surface[];
  surfaceMap: SurfaceAliasMap;
  idAlias: Readonly<Record<EntityId, EntityId>>;
  categories: ReadonlyMap<string, CategoryView>;
  /** Slug and name per keeper id, from rankings first, then from the newest answers. */
  entityNames: ReadonlyMap<EntityId, EntityName>;
  /**
   * Cited URLs `new URL` cannot parse, after normalization and with JWT-like strings masked:
   * only JWT-like parameters could be dropped from them, so the derive reports them.
   */
  unparsableUrls: readonly string[];
}

function readCategory<T>(
  raw: RawStore,
  week: WeekStart,
  key: string,
  kind: CategoryKind,
  schema: { parse(x: unknown): T },
): T | null {
  const record = findCategoryRecord(raw.week(week), key, kind);
  if (record === null || !isCountableRecord(record)) return null;
  return raw.read(record, schema);
}

function requireCategory<T>(
  raw: RawStore,
  week: WeekStart,
  key: string,
  kind: CategoryKind,
  schema: { parse(x: unknown): T },
): T {
  const body = readCategory(raw, week, key, kind, schema);
  if (body === null) {
    throw new MissingRawDataError(`week ${week} has no readable ${kind} record for ${key}`);
  }
  return body;
}

function readSurfaces(raw: RawStore, week: WeekStart): Surface[] {
  const record = findGlobalRecord(raw.week(week), 'models');
  const models =
    record !== null && isCountableRecord(record) ? raw.read(record, ModelsResponseSchema) : null;
  if (models === null) throw new MissingRawDataError(`week ${week} has no readable models record`);
  const labels = surfaceLabelsKo(
    models.models.map((model) => ({ id: model.model_id, name: model.name ?? model.model_id })),
  );
  return models.models.map((model, index) => ({
    id: model.model_id,
    name: labels[index] ?? model.model_id,
    weight: model.weight ?? 0,
  }));
}

const DAY_MS = 24 * 60 * 60 * 1000;
const DAYS_PER_WEEK = 7;

/** The `count` consecutive week starts (Sundays) ending at `latest`, oldest first. */
export function consecutiveWeeks(latest: WeekStart, count: number): WeekStart[] {
  const end = Date.parse(`${latest}T00:00:00Z`);
  if (Number.isNaN(end)) throw new Error(`not a YYYY-MM-DD week start: ${latest}`);
  return Array.from({ length: count }, (_, index) =>
    new Date(end - (count - 1 - index) * DAYS_PER_WEEK * DAY_MS).toISOString().slice(0, 10),
  );
}

type ResultsByWeek = Map<WeekStart, Map<string, QuestionResult>>;

/** The result with every citation URL normalized; unparsable ones are added, masked, to the set. */
function withNormalizedCitations(result: QuestionResult, unparsable: Set<string>): QuestionResult {
  return {
    ...result,
    responses: result.responses.map((response) => {
      if (!response.citations) return response;
      return {
        ...response,
        citations: response.citations.map((citation) => {
          if (citation.url === null || citation.url === undefined) return citation;
          const normalized = normalizeCitedUrl(citation.url);
          if (!normalized.isParsable) unparsable.add(maskJwtLike(normalized.url));
          return { ...citation, url: normalized.url };
        }),
      };
    }),
  };
}

function readResults(
  raw: RawStore,
  weeks: readonly WeekStart[],
  slugs: readonly string[],
  unparsable: Set<string>,
): ResultsByWeek {
  const byWeek: ResultsByWeek = new Map();
  for (const week of weeks) {
    const results = new Map<string, QuestionResult>();
    for (const slug of slugs) {
      const record = raw.week(week).questions[slug];
      if (record === undefined || !isCountableRecord(record)) continue;
      const result = readQuestionResult(raw, week, slug);
      if (result !== null) results.set(slug, withNormalizedCitations(result, unparsable));
    }
    byWeek.set(week, results);
  }
  return byWeek;
}

/**
 * Model ids per week with at least one stored response. A week without responses is left out:
 * as an empty entry it would look like the week a new model took over, and no alias would form.
 */
function modelsSeen(results: ResultsByWeek): Record<WeekStart, SurfaceId[]> {
  const seen: Record<WeekStart, SurfaceId[]> = {};
  for (const [week, bySlug] of results) {
    const models = new Set<SurfaceId>();
    for (const result of bySlug.values()) {
      for (const response of result.responses) models.add(response.model_id);
    }
    if (models.size > 0) seen[week] = [...models].sort();
  }
  return seen;
}

function collectEntityNames(
  categories: readonly CategoryView[],
  results: ResultsByWeek,
  idAlias: Readonly<Record<EntityId, EntityId>>,
): Map<EntityId, EntityName> {
  const names = new Map<EntityId, EntityName>();
  for (const category of categories) {
    for (const row of category.rankings.rankings) {
      const id = resolveEntity(idAlias, row.id);
      if (!names.has(id)) names.set(id, { slug: row.slug, name: row.name });
    }
  }
  const newestFirst = [...results.keys()].sort().reverse();
  for (const week of newestFirst) {
    for (const result of results.get(week)?.values() ?? []) {
      for (const response of result.responses) {
        for (const entity of response.entities ?? []) {
          const id = resolveEntity(idAlias, entity.id);
          if (!names.has(id)) names.set(id, { slug: entity.slug, name: entity.name });
        }
      }
    }
  }
  return names;
}

function buildCategory(
  raw: RawStore,
  key: string,
  questions: readonly CategoryQuestion[],
  weeks: { latest: WeekStart; kept: readonly WeekStart[] },
  results: ResultsByWeek,
  map: { surfaceMap: SurfaceAliasMap; idAlias: Readonly<Record<EntityId, EntityId>> },
): CategoryView {
  const latestWeek = weeks.latest;
  const resultTexts = new Map<string, string>();
  const firstStoredWeeks = new Map<string, WeekStart>();
  const answers = questions.map((question): QuestionWeeks => {
    const byWeek = new Map<WeekStart, ReturnType<typeof weekAnswersFrom> | null>();
    for (const week of weeks.kept) {
      const result = results.get(week)?.get(question.slug);
      byWeek.set(
        week,
        result === undefined ? null : weekAnswersFrom(result, map.surfaceMap, map.idAlias),
      );
      if (result === undefined) continue;
      if (!firstStoredWeeks.has(question.slug)) firstStoredWeeks.set(question.slug, week);
      if (result.question.text) resultTexts.set(question.slug, result.question.text);
    }
    return { slug: question.slug, weeks: byWeek };
  });
  return {
    key,
    questions,
    rankings: requireCategory(raw, latestWeek, key, 'rankings', CategoryRankingsResponseSchema),
    history: readCategory(raw, latestWeek, key, 'history', CategoryHistoryResponseSchema),
    graph: readCategory(raw, latestWeek, key, 'graph', CategoryGraphResponseSchema),
    answers,
    resultTexts,
    firstStoredWeeks,
  };
}

/**
 * Reads the raw store for the given categories.
 *
 * @throws UnknownMethodologyError when a kept week's methodology_version is not in the
 *   continuity table.
 * @throws MissingRawDataError when a category is not in the store, or the latest week lacks the
 *   models, questions or rankings record.
 */
export function readRawView(raw: RawStore, categoryKeys: readonly string[]): RawView {
  const manifest = raw.manifest();
  const keptWeeks = consecutiveWeeks(manifest.latestWeek, CHANGE_TEST_WEEKS);
  const listed = new Set(manifest.weeks);
  const storedWeeks = keptWeeks.filter((week) => listed.has(week));
  for (const week of storedWeeks) methodologyEra(manifest.methodologyVersions[week] ?? 'missing');
  const unknown = categoryKeys.filter((key) => !manifest.categories.includes(key));
  if (unknown.length > 0) {
    throw new MissingRawDataError(`categories not in the raw store: ${unknown.join(', ')}`);
  }
  const latestWeek = manifest.latestWeek;
  const idAlias = raw.idAlias();
  const questionsByCategory = new Map(
    categoryKeys.map((key) => [
      key,
      requireCategory(raw, latestWeek, key, 'questions', CategoryQuestionsResponseSchema).questions,
    ]),
  );
  const allSlugs = [...new Set([...questionsByCategory.values()].flat().map((q) => q.slug))];
  const unparsableUrls = new Set<string>();
  const results = readResults(raw, storedWeeks, allSlugs, unparsableUrls);
  const surfaces = readSurfaces(raw, latestWeek);
  const surfaceMap = buildSurfaceAliasMap(
    surfaces.map((surface) => surface.id),
    modelsSeen(results),
  );
  const categories = [...questionsByCategory].map(([key, questions]) =>
    buildCategory(raw, key, questions, { latest: latestWeek, kept: keptWeeks }, results, {
      surfaceMap,
      idAlias,
    }),
  );
  return {
    latestWeek,
    keptWeeks,
    methodologyVersions: manifest.methodologyVersions,
    surfaces,
    surfaceMap,
    idAlias,
    categories: new Map(categories.map((category) => [category.key, category])),
    entityNames: collectEntityNames(categories, results, idAlias),
    unparsableUrls: [...unparsableUrls].sort(),
  };
}
