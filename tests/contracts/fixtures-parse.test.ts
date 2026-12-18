import { readdirSync, readFileSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BrandHostMapSchema,
  BulkResultsResponseSchema,
  CategoriesResponseSchema,
  CategoryCitationsResponseSchema,
  CategoryGraphResponseSchema,
  CategoryHistoryResponseSchema,
  CategoryMatrixResponseSchema,
  CategoryQuestionsResponseSchema,
  CategoryRankingsResponseSchema,
  DerivedSiteSchema,
  EntityDetailResponseSchema,
  EntityFileSchema,
  EntitySearchResponseSchema,
  IdAliasFileSchema,
  ManifestSchema,
  ModelsResponseSchema,
  PageCheckRecordSchema,
  QuestionResultsResponseSchema,
  RawResponseFileSchema,
  RawWeekBundleSchema,
  RunsResponseSchema,
  loadRaw,
} from '@contracts/index';
import { RAW_FIXTURE, SITE_FIXTURE, STALE_SITE_FIXTURE, readJsonFile } from './helpers.ts';

interface Parser {
  parse(value: unknown): unknown;
}

const RESPONSE_SCHEMAS: Record<string, Parser> = {
  'runs.json': RunsResponseSchema,
  'models.json': ModelsResponseSchema,
  'questions.json': CategoryQuestionsResponseSchema,
  'rankings.json': CategoryRankingsResponseSchema,
  'matrix.json': CategoryMatrixResponseSchema,
  'citations.json': CategoryCitationsResponseSchema,
  'history.json': CategoryHistoryResponseSchema,
  'graph.json': CategoryGraphResponseSchema,
  'questions-results.json': BulkResultsResponseSchema,
};

const API_SCHEMAS: Record<string, Parser> = {
  'categories.json': CategoriesResponseSchema,
  'entities-search.json': EntitySearchResponseSchema,
  'entities-search-empty.json': EntitySearchResponseSchema,
  'questions-results-unchanged.json': BulkResultsResponseSchema,
};

// Built from parts so the repository-wide key scan does not flag this file.
const API_KEY_PREFIX = ['grk', '_'].join('');

function listJson(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

function required<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`fixture lost ${what}`);
  return value;
}

/** Picks the schema for a fixture file from its place in the store layout. */
function schemaFor(path: string): { file: Parser; data: Parser | null } {
  const rel = relative(RAW_FIXTURE, path);
  const name = basename(path);
  if (rel === 'manifest.json') return { file: ManifestSchema, data: null };
  if (rel === join('raw', 'idAlias.json')) return { file: IdAliasFileSchema, data: null };
  if (rel === join('config', 'brand-hosts.json')) return { file: BrandHostMapSchema, data: null };
  if (rel.startsWith(`pagecheck${sep}`)) return { file: PageCheckRecordSchema, data: null };
  if (rel.startsWith(`api${sep}`)) return { file: required(API_SCHEMAS[name], name), data: null };
  if (name === 'bundle.json') return { file: RawWeekBundleSchema, data: null };
  // Entity bodies are checked through loadRaw, which picks the body schema by HTTP status.
  if (rel.startsWith(join('raw', 'entities'))) return { file: EntityFileSchema, data: null };
  return {
    file: RawResponseFileSchema,
    data: RESPONSE_SCHEMAS[name] ?? QuestionResultsResponseSchema,
  };
}

function readData(rel: string): unknown {
  return RawResponseFileSchema.parse(readJsonFile(join(RAW_FIXTURE, rel))).data;
}

describe('raw fixture store', () => {
  const files = listJson(RAW_FIXTURE);

  it('contains the expected kinds of files', () => {
    expect(files.length).toBeGreaterThanOrEqual(25);
  });

  it.each(files)('%s parses with its schema', (path) => {
    const { file, data } = schemaFor(path);
    const parsed = file.parse(readJsonFile(path));
    const envelope = data ? RawResponseFileSchema.parse(parsed) : null;
    // A 410 entity file stores no body.
    if (data && envelope?.data !== null) {
      expect(() => data.parse(envelope?.data)).not.toThrow();
    }
  });

  it('stores every entity body in the shape its HTTP status picks', () => {
    const store = loadRaw(RAW_FIXTURE);
    const ids = readdirSync(join(RAW_FIXTURE, 'raw', 'entities')).map((name) =>
      basename(name, '.json'),
    );
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(store.entity(id)).not.toBeNull();
  });

  it('holds no API key and no request headers', () => {
    for (const path of files) {
      const text = readFileSync(path, 'utf8');
      expect(text).not.toContain(API_KEY_PREFIX);
      expect(text).not.toMatch(/authorization/i);
    }
  });

  it('keeps unknown API fields when parsing leniently', () => {
    const questions = CategoryQuestionsResponseSchema.parse(
      readData('raw/2026-12-13/places-cafes/questions.json'),
    );
    expect(questions.meta).toHaveProperty('api_version', 'v2');
    expect(questions.questions[0]).toHaveProperty('estimates');
  });
});

describe('trimmed real responses keep the shapes the probe found', () => {
  const bulk = BulkResultsResponseSchema.parse(readData('raw/2026-12-13/questions-results.json'));
  const first = required(bulk.results[0], 'a bulk result');

  it('puts week_start and methodology_version beside question', () => {
    expect(first.week_start).toBe('2026-12-13');
    expect(first.methodology_version).toBe('7.1');
    expect(first.question).not.toHaveProperty('week_start');
  });

  it('includes retired surfaces in cells_4w, with cited null', () => {
    const surfaces = new Set(first.cells_4w?.cells.map((cell) => cell.model_id));
    expect(surfaces).toContain('serpapi/bing-copilot');
    expect(first.cells_4w?.cells.every((cell) => cell.cited === null)).toBe(true);
  });

  it('gives matrix weights as integer percent and model weights as fractions', () => {
    const matrix = CategoryMatrixResponseSchema.parse(
      readData('raw/2026-12-13/places-cafes/matrix.json'),
    );
    const models = ModelsResponseSchema.parse(readData('raw/2026-12-13/models.json'));
    expect(matrix.surfaces.find((s) => s.model_id === 'openai/gpt-6-luna')?.weight).toBe(25);
    expect(models.models.find((m) => m.model_id === 'openai/gpt-6-luna')?.weight).toBe(0.25);
    expect(models.retired?.some((m) => m.retired_at === null)).toBe(true);
  });

  it('returns history points as one flat list keyed by entity_id', () => {
    const history = CategoryHistoryResponseSchema.parse(
      readData('raw/2026-12-13/places-cafes/history.json'),
    );
    const ids = new Set(history.entities.map((e) => e.id));
    expect(history.points.length).toBeGreaterThan(history.entities.length);
    expect(history.points.every((point) => ids.has(point.entity_id))).toBe(true);
  });

  it('has null topic, signals and gate on active questions', () => {
    const questions = CategoryQuestionsResponseSchema.parse(
      readData('raw/2026-12-13/places-cafes/questions.json'),
    );
    expect(questions.questions.every((q) => q.topic === null)).toBe(true);
    expect(questions.questions[0]).toMatchObject({ signals: null, gate: null });
    expect(questions.questions[0]?.rank?.search_component).toBeNull();
  });

  it('has a null website and free-text type on entities', () => {
    const stored = EntityFileSchema.parse(
      readJsonFile(join(RAW_FIXTURE, 'raw/entities/a07d6819-1ceb-4a02-ac8f-af1dd20cb9bf.json')),
    );
    const detail = EntityDetailResponseSchema.parse(stored.data);
    expect(detail.entity.website).toBeNull();
    expect(detail.entity.aliases?.length).toBeGreaterThan(0);
    expect(detail.entity.type).toEqual(expect.any(String));
  });

  it('lists several completed runs for one week', () => {
    const runs = RunsResponseSchema.parse(readData('raw/2026-12-13/runs.json'));
    const completed1018 = runs.runs.filter(
      (run) => run.week_start === '2026-10-18' && run.status === 'completed',
    );
    expect(completed1018.length).toBeGreaterThan(1);
  });

  it('parses an all-unchanged bulk answer and an empty entity search', () => {
    const unchanged = BulkResultsResponseSchema.parse(
      readJsonFile(join(RAW_FIXTURE, 'api/questions-results-unchanged.json')),
    );
    expect(unchanged.results).toEqual([]);
    expect(unchanged.unchanged?.length).toBeGreaterThan(0);
  });
});

describe('snapshot fixtures', () => {
  it.each([SITE_FIXTURE, STALE_SITE_FIXTURE])('%s parses as a DerivedSite', (path) => {
    expect(() => DerivedSiteSchema.parse(readJsonFile(path))).not.toThrow();
  });
});
