import { readdirSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BulkResultsResponseSchema,
  CategoryCitationsResponseSchema,
  CategoryGraphResponseSchema,
  CategoryHistoryResponseSchema,
  CategoryMatrixResponseSchema,
  CategoryQuestionsResponseSchema,
  CategoryRankingsResponseSchema,
  DerivedSiteSchema,
  EntityDetailResponseSchema,
  IdAliasFileSchema,
  ManifestSchema,
  ModelsResponseSchema,
  PageCheckRecordSchema,
  QuestionResultsResponseSchema,
  RawResponseFileSchema,
  RawWeekBundleSchema,
  RunsResponseSchema,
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

function listJson(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

/** Picks the schema for a raw store file from its place in the store layout. */
function schemaFor(path: string): { file: Parser; data: Parser | null } {
  const rel = relative(RAW_FIXTURE, path);
  const name = basename(path);
  if (rel === 'manifest.json') return { file: ManifestSchema, data: null };
  if (rel === join('raw', 'idAlias.json')) return { file: IdAliasFileSchema, data: null };
  if (rel.startsWith('pagecheck')) return { file: PageCheckRecordSchema, data: null };
  if (name === 'bundle.json') return { file: RawWeekBundleSchema, data: null };
  if (rel.startsWith(join('raw', 'entities'))) {
    return { file: RawResponseFileSchema, data: EntityDetailResponseSchema };
  }
  return {
    file: RawResponseFileSchema,
    data: RESPONSE_SCHEMAS[name] ?? QuestionResultsResponseSchema,
  };
}

describe('raw fixture store', () => {
  const files = listJson(RAW_FIXTURE);

  it('contains the expected kinds of files', () => {
    expect(files.length).toBeGreaterThanOrEqual(20);
  });

  it.each(files)('%s parses with its schema', (path) => {
    const { file, data } = schemaFor(path);
    const parsed = file.parse(readJsonFile(path));
    if (data) {
      const envelope = RawResponseFileSchema.parse(parsed);
      expect(() => data.parse(envelope.data)).not.toThrow();
    }
  });

  it('keeps unknown API fields when parsing leniently', () => {
    const envelope = RawResponseFileSchema.parse(
      readJsonFile(join(RAW_FIXTURE, 'raw/2026-12-13/runs.json')),
    );
    const runs = RunsResponseSchema.parse(envelope.data);
    expect(runs.runs[0]).toHaveProperty('unknown_future_field', 'kept');
  });
});

describe('snapshot fixtures', () => {
  it.each([SITE_FIXTURE, STALE_SITE_FIXTURE])('%s parses as a DerivedSite', (path) => {
    expect(() => DerivedSiteSchema.parse(readJsonFile(path))).not.toThrow();
  });
});
