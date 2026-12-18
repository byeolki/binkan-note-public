import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BULK_RESULTS_KEY,
  BulkResultsResponseSchema,
  CATEGORY_KINDS,
  bulkQuestionKey,
  categoryRequestKey,
  entityKey,
  fileKeyOf,
  findCategoryRecord,
  findGlobalRecord,
  globalKey,
  loadRaw,
  parseQuestionKey,
  readQuestionResult,
  weekQuestionKey,
} from '@contracts/index';
import { RAW_FIXTURE, copyRawFixture, editJson } from './helpers.ts';

function fail(what: string): never {
  throw new Error(`fixture lost ${what}`);
}

describe('raw key builders', () => {
  it('builds one key per request kind', () => {
    expect(globalKey('runs')).toBe('runs');
    expect(categoryRequestKey('places-cafes', 'rankings')).toBe('categories/places-cafes/rankings');
    expect(bulkQuestionKey('cafes-best-general')).toBe('questions/results#cafes-best-general');
    expect(weekQuestionKey('cafes-best-general', '2026-11-15')).toBe(
      'questions/cafes-best-general/results?week=2026-11-15',
    );
    expect(entityKey('e1')).toBe('entities/e1');
  });

  it('maps a record key to the envelope key of its file', () => {
    expect(fileKeyOf(bulkQuestionKey('cafes-best-general'))).toBe(BULK_RESULTS_KEY);
    expect(fileKeyOf('categories/places-cafes/graph')).toBe('categories/places-cafes/graph');
  });

  it('parses question keys back', () => {
    expect(parseQuestionKey(bulkQuestionKey('a'))).toEqual({ kind: 'bulk', slug: 'a' });
    expect(parseQuestionKey(weekQuestionKey('a', '2026-11-15'))).toEqual({
      kind: 'week',
      slug: 'a',
      week: '2026-11-15',
    });
    expect(parseQuestionKey('categories/places-cafes/questions')).toBeNull();
    expect(parseQuestionKey(`${BULK_RESULTS_KEY}#`)).toBeNull();
  });
});

describe('record lookups on the fixture store', () => {
  const store = loadRaw(RAW_FIXTURE);
  const latest = store.week('2026-12-13');

  it('finds every category kind and both globals of the latest week', () => {
    for (const kind of CATEGORY_KINDS) {
      expect(findCategoryRecord(latest, 'places-cafes', kind)?.outcome).toBe('ok');
    }
    expect(findGlobalRecord(latest, 'runs')).not.toBeNull();
    expect(findGlobalRecord(latest, 'models')).not.toBeNull();
    expect(findCategoryRecord(latest, 'unknown-category', 'rankings')).toBeNull();
  });

  it('keys every fixture record with the builders', () => {
    const weeks = ['2026-11-15', '2026-12-13', '2026-12-20'];
    for (const week of weeks) {
      const bundle = store.week(week);
      for (const [categoryKey, records] of Object.entries(bundle.categories)) {
        const built = CATEGORY_KINDS.map((kind) => categoryRequestKey(categoryKey, kind));
        for (const record of records) expect(built).toContain(record.key);
      }
      for (const [slug, record] of Object.entries(bundle.questions)) {
        expect(parseQuestionKey(record.key)?.slug).toBe(slug);
      }
    }
  });
});

describe('readQuestionResult', () => {
  const store = loadRaw(RAW_FIXTURE);
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it('reads a slug out of a bulk read', () => {
    const result = readQuestionResult(store, '2026-12-13', 'cafes-best-general-2');
    expect(result?.question.slug).toBe('cafes-best-general-2');
    expect(result?.week_start).toBe('2026-12-13');
  });

  it('reads a single-week read', () => {
    const result = readQuestionResult(store, '2026-11-15', 'cafes-best-general-6');
    expect(result?.question.slug).toBe('cafes-best-general-6');
    expect(result?.week_start).toBe('2026-11-15');
  });

  it('returns null for missing, failed and absent records', () => {
    expect(readQuestionResult(store, '2026-12-20', 'cafes-best-general-9')).toBeNull();
    expect(readQuestionResult(store, '2026-12-20', 'cafes-best-general-6')).toBeNull();
    expect(readQuestionResult(store, '2026-12-13', 'not-a-question')).toBeNull();
  });

  it('returns null for a slug the bulk body lists as unchanged or missing', () => {
    expect(
      store.read(
        store.week('2026-12-20').questions['cafes-best-general'] ?? fail('bulk record'),
        BulkResultsResponseSchema,
      )?.unchanged,
    ).toEqual(['cafes-best-general-6']);
    dir = copyRawFixture();
    editJson(join(dir, 'raw', '2026-12-13', 'questions-results.json'), (file) => {
      const data = file['data'] as { unchanged: string[]; missing: string[] };
      data.unchanged = ['cafes-best-general'];
      data.missing = ['cafes-best-general-2'];
    });
    const edited = loadRaw(dir);
    expect(readQuestionResult(edited, '2026-12-13', 'cafes-best-general')).toBeNull();
    expect(readQuestionResult(edited, '2026-12-13', 'cafes-best-general-2')).toBeNull();
    expect(readQuestionResult(edited, '2026-12-13', 'cafes-best-general-6')).not.toBeNull();
  });

  it('keeps the sealed fixture week on the documented unchanged -> single-week read flow', () => {
    const bundle = store.week('2026-12-13');
    const bulk = store.read(
      bundle.questions['cafes-best-general'] ?? fail('bulk record'),
      BulkResultsResponseSchema,
    );
    expect(bulk?.unchanged).toContain('cafes-best-general-3');
    const record = bundle.questions['cafes-best-general-3'] ?? fail('week record');
    expect(record.key).toBe(weekQuestionKey('cafes-best-general-3', '2026-12-13'));
    expect(record).toMatchObject({ outcome: 'failed', meta: { errorCode: 'WEEK_NOT_MEASURED' } });
  });

  it('throws when a bulk result is for another week', () => {
    dir = copyRawFixture();
    editJson(join(dir, 'raw', '2026-12-13', 'questions-results.json'), (file) => {
      const data = file['data'] as { results: { week_start: string }[] };
      for (const result of data.results) result.week_start = '2026-12-06';
    });
    expect(() =>
      readQuestionResult(loadRaw(dir ?? ''), '2026-12-13', 'cafes-best-general'),
    ).toThrow(/week_start 2026-12-06 is not week 2026-12-13/);
  });

  it('throws when a single-week result is for another week', () => {
    dir = copyRawFixture();
    editJson(join(dir, 'raw', '2026-11-15', 'questions', 'cafes-best-general-6.json'), (file) => {
      const data = file['data'] as { week_start: string };
      data.week_start = '2026-11-08';
    });
    expect(() =>
      readQuestionResult(loadRaw(dir ?? ''), '2026-11-15', 'cafes-best-general-6'),
    ).toThrow(/is not week 2026-11-15/);
  });

  it('throws when a bulk body lacks the slug', () => {
    dir = copyRawFixture();
    editJson(join(dir, 'raw', '2026-12-13', 'questions-results.json'), (file) => {
      const data = file['data'] as { results: { question: { slug: string } }[] };
      data.results = data.results.filter((r) => r.question.slug !== 'cafes-best-general');
    });
    expect(() =>
      readQuestionResult(loadRaw(dir ?? ''), '2026-12-13', 'cafes-best-general'),
    ).toThrow(/has no result for cafes-best-general/);
  });

  it('throws when a record key belongs to another slug or week', () => {
    dir = copyRawFixture();
    editJson(join(dir, 'raw', '2026-11-15', 'bundle.json'), (bundle) => {
      const questions = bundle['questions'] as Record<string, { key: string }>;
      const record = questions['cafes-best-general-6'];
      if (record) record.key = weekQuestionKey('cafes-best-general-6', '2026-11-22');
    });
    expect(() =>
      readQuestionResult(loadRaw(dir ?? ''), '2026-11-15', 'cafes-best-general-6'),
    ).toThrow(/names another week/);
  });
});
