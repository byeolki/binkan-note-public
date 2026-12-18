import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BulkResultsResponseSchema,
  CategoryHistoryResponseSchema,
  ModelsResponseSchema,
  QuestionResultsResponseSchema,
  RunsResponseSchema,
  SchemaVersionMismatchError,
  StoreFileError,
  findCategoryRecord,
  findGlobalRecord,
  loadRaw,
  type RawRequestRecord,
} from '@contracts/index';
import { RAW_FIXTURE, copyRawFixture, editJson } from './helpers.ts';

const LATEST_WEEK = '2026-12-13';
const BACKFILL_WEEK = '2026-11-15';
const UNSEALED_WEEK = '2026-12-20';
const CATEGORY = 'places-cafes';
const PAUL_BASSETT = 'a07d6819-1ceb-4a02-ac8f-af1dd20cb9bf';
const OLD_ID = '00000000-0000-4000-8000-000000000104';
const KEEPER = '3d8f9016-55c6-4b6b-a656-b9d38c60e3fa';
const GONE_ID = '00000000-0000-4000-8000-000000000105';

function required<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`fixture lost ${what}`);
  return value;
}

describe('loadRaw on the fixture store', () => {
  const store = loadRaw(RAW_FIXTURE);

  it('lists sealed weeks only and ignores the newer unsealed bundle', () => {
    const manifest = store.manifest();
    expect(manifest.dataMode).toBe('sample');
    expect(manifest.latestWeek).toBe(LATEST_WEEK);
    expect(manifest.weeks).toEqual([BACKFILL_WEEK, LATEST_WEEK]);
    expect(manifest.weeks).not.toContain(UNSEALED_WEEK);
    for (const week of manifest.weeks) expect(store.week(week).sealed).toBe(true);
    expect(store.week(UNSEALED_WEEK).sealed).toBe(false);
  });

  it('keeps the stale, failed, missing and not-measured cases in the unsealed week', () => {
    const bundle = store.week(UNSEALED_WEEK);
    const outcomes = (bundle.categories[CATEGORY] ?? []).map((record) => record.outcome);
    expect(outcomes).toEqual(expect.arrayContaining(['stale', 'failed', 'not_modified']));
    expect(bundle.questions['cafes-best-general-9']?.outcome).toBe('missing');
    const notMeasured = required(bundle.questions['cafes-best-general-6'], 'not measured record');
    expect(notMeasured).toMatchObject({ outcome: 'failed', file: null });
    expect(notMeasured.meta).toMatchObject({ status: 404, errorCode: 'WEEK_NOT_MEASURED' });
    const rankings = required(findCategoryRecord(bundle, CATEGORY, 'rankings'), 'rankings');
    expect(rankings.meta.errorCode).toBe('UNAVAILABLE');
  });

  it('reads a bulk record through a schema', () => {
    const record = required(store.week(LATEST_WEEK).questions['cafes-best-general'], 'bulk');
    const bulk = store.read(record, BulkResultsResponseSchema);
    expect(bulk?.results.map((result) => result.question.slug)).toContain('cafes-best-general');
    expect(bulk?.results.every((result) => result.week_start === LATEST_WEEK)).toBe(true);
  });

  it('reads empty and failed answers and the missing list of a bulk read', () => {
    const record = required(store.week(UNSEALED_WEEK).questions['cafes-best-general'], 'bulk');
    const bulk = store.read(record, BulkResultsResponseSchema);
    const statuses = bulk?.results.flatMap((result) => result.responses.map((r) => r.status));
    expect(statuses).toEqual(expect.arrayContaining(['ok', 'empty', 'failed']));
    expect(bulk?.missing).toEqual(['cafes-best-general-9']);
  });

  it('reads a stale record and a backfilled single-week read', () => {
    const stale = required(
      findCategoryRecord(store.week(UNSEALED_WEEK), CATEGORY, 'history'),
      'stale history',
    );
    expect(stale.outcome).toBe('stale');
    expect(stale.meta.staleAt).not.toBeNull();
    expect(store.read(stale, CategoryHistoryResponseSchema)?.weeks.length).toBeGreaterThan(0);
    const single = required(store.week(BACKFILL_WEEK).questions['cafes-best-general-6'], 'single');
    expect(store.read(single, QuestionResultsResponseSchema)?.week_start).toBe(BACKFILL_WEEK);
  });

  it('follows a 304 record to the body stored under an earlier week', () => {
    const models = required(findGlobalRecord(store.week(UNSEALED_WEEK), 'models'), 'models');
    expect(models.outcome).toBe('not_modified');
    expect(models.meta.status).toBe(304);
    expect(models.file).toBe(`raw/${LATEST_WEEK}/models.json`);
    expect(store.read(models, ModelsResponseSchema)?.models).toHaveLength(6);
  });

  it('returns null for records without a file', () => {
    const bundle = store.week(UNSEALED_WEEK);
    const missing = required(bundle.questions['cafes-best-general-9'], 'missing');
    const failed = required(findCategoryRecord(bundle, CATEGORY, 'rankings'), 'failed');
    expect(store.read(missing, BulkResultsResponseSchema)).toBeNull();
    expect(store.read(failed, BulkResultsResponseSchema)).toBeNull();
  });

  it('exposes entities with their fetch meta, and merge redirects', () => {
    const paul = required(store.entity(PAUL_BASSETT), 'entity');
    expect(paul.meta.etag).not.toBeNull();
    expect(paul.meta.fetchedAt).toMatch(/^2026-12-18T/);
    if (paul.kind !== 'detail') throw new Error('expected an entity detail');
    expect(paul.data.entity.name).toBe('폴바셋');
    const merged = required(store.entity(OLD_ID), 'redirect');
    expect(merged.kind).toBe('redirect');
    expect(merged.meta.status).toBe(301);
    expect(merged.data).toMatchObject({ redirected_to: { id: KEEPER } });
    expect(store.entity('unknown-entity')).toBeNull();
  });

  it('tells a removed entity (410) apart from one never fetched', () => {
    const gone = required(store.entity(GONE_ID), 'gone entity');
    expect(gone).toMatchObject({ kind: 'gone', data: null });
    expect(gone.meta).toMatchObject({ status: 410, errorCode: 'GONE' });
  });

  it('holds a not-measured question as a terminal failure inside a sealed week', () => {
    const bundle = store.week(LATEST_WEEK);
    expect(bundle.sealed).toBe(true);
    const notMeasured = required(bundle.questions['cafes-best-general-3'], 'not measured');
    expect(notMeasured).toMatchObject({ outcome: 'failed', file: null });
    expect(notMeasured.meta.errorCode).toBe('WEEK_NOT_MEASURED');
  });

  it('has backfilled data under a merged id so the alias map can be applied', () => {
    expect(store.idAlias()).toEqual({ [OLD_ID]: KEEPER });
    const single = required(store.week(BACKFILL_WEEK).questions['cafes-best-general-6'], 'single');
    const result = store.read(single, QuestionResultsResponseSchema);
    const named = result?.responses.flatMap((r) => r.entities?.map((e) => e.id) ?? []);
    expect(named).toContain(OLD_ID);
    expect(result?.cells_4w?.cells.some((cell) => cell.entity_id === OLD_ID)).toBe(true);
  });

  it('refuses entity ids that could leave the store', () => {
    expect(() => store.entity('../manifest')).toThrow(/invalid entity id/);
  });

  it('throws for a week that is not stored', () => {
    expect(() => store.week('2026-11-29')).toThrow(StoreFileError);
    expect(() => store.week('2026-12-14')).toThrow(/Sunday/);
  });

  it('returns deeply frozen manifest and bundles', () => {
    const manifest = store.manifest();
    expect(Object.isFrozen(manifest)).toBe(true);
    expect(Object.isFrozen(manifest.weeks)).toBe(true);
    expect(() => {
      (manifest.weeks as string[]).push('2026-12-20');
    }).toThrow(TypeError);
    const bundle = store.week(LATEST_WEEK);
    expect(Object.isFrozen(bundle.questions['cafes-best-general']?.meta)).toBe(true);
    expect(store.manifest().weeks).toHaveLength(2);
  });
});

describe('loadRaw failure modes', () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  function freshCopy(): string {
    dir = copyRawFixture();
    return dir;
  }

  it('throws on a manifest schemaVersion mismatch', () => {
    const storeDir = freshCopy();
    editJson(join(storeDir, 'manifest.json'), (manifest) => {
      manifest['schemaVersion'] = 1;
    });
    expect(() => loadRaw(storeDir)).toThrow(SchemaVersionMismatchError);
  });

  it('throws on a bundle schemaVersion mismatch', () => {
    const storeDir = freshCopy();
    editJson(join(storeDir, 'raw', LATEST_WEEK, 'bundle.json'), (bundle) => {
      bundle['schemaVersion'] = 3;
    });
    expect(() => loadRaw(storeDir).week(LATEST_WEEK)).toThrow(SchemaVersionMismatchError);
  });

  it('throws on a response file schemaVersion mismatch', () => {
    const storeDir = freshCopy();
    editJson(join(storeDir, 'raw', LATEST_WEEK, 'runs.json'), (file) => {
      file['schemaVersion'] = 1;
    });
    const store = loadRaw(storeDir);
    const runs = required(findGlobalRecord(store.week(LATEST_WEEK), 'runs'), 'runs');
    expect(() => store.read(runs, RunsResponseSchema)).toThrow(SchemaVersionMismatchError);
  });

  it('names the file when a body does not match its schema', () => {
    const store = loadRaw(RAW_FIXTURE);
    const runs = required(findGlobalRecord(store.week(LATEST_WEEK), 'runs'), 'runs');
    expect(() => store.read(runs, ModelsResponseSchema)).toThrow(StoreFileError);
    expect(() => store.read(runs, ModelsResponseSchema)).toThrow(/raw\/2026-12-13\/runs\.json/);
  });

  it('throws when a record points at a file stored under another key', () => {
    const store = loadRaw(RAW_FIXTURE);
    const runs = required(findGlobalRecord(store.week(LATEST_WEEK), 'runs'), 'runs');
    const wrong: RawRequestRecord = { ...runs, key: 'models' };
    expect(() => store.read(wrong, ModelsResponseSchema)).toThrow(/does not match record key/);
  });

  it('throws when a week listed in the manifest is not sealed', () => {
    const storeDir = freshCopy();
    editJson(join(storeDir, 'manifest.json'), (manifest) => {
      manifest['weeks'] = [BACKFILL_WEEK, LATEST_WEEK, UNSEALED_WEEK];
      manifest['latestWeek'] = UNSEALED_WEEK;
      const versions = manifest['methodologyVersions'] as Record<string, string>;
      versions[UNSEALED_WEEK] = '7.1';
    });
    expect(() => loadRaw(storeDir).week(UNSEALED_WEEK)).toThrow(
      /listed in the manifest but not sealed/,
    );
  });

  it('rejects a sealed week that holds a stale record', () => {
    const storeDir = freshCopy();
    editJson(join(storeDir, 'raw', UNSEALED_WEEK, 'bundle.json'), (bundle) => {
      bundle['sealed'] = true;
      bundle['sealedAt'] = '2026-12-22T00:00:00Z';
    });
    expect(() => loadRaw(storeDir).week(UNSEALED_WEEK)).toThrow(/stale record can never be sealed/);
  });

  it('rejects an entity file without fetch meta', () => {
    const storeDir = freshCopy();
    editJson(join(storeDir, 'raw', 'entities', `${PAUL_BASSETT}.json`), (file) => {
      delete file['meta'];
    });
    expect(() => loadRaw(storeDir).entity(PAUL_BASSETT)).toThrow(StoreFileError);
  });

  it('rejects an entity body that does not fit its status', () => {
    const storeDir = freshCopy();
    editJson(join(storeDir, 'raw', 'entities', `${PAUL_BASSETT}.json`), (file) => {
      const meta = file['meta'] as Record<string, unknown>;
      meta['status'] = 301;
    });
    editJson(join(storeDir, 'raw', 'entities', `${OLD_ID}.json`), (file) => {
      const meta = file['meta'] as Record<string, unknown>;
      meta['status'] = 200;
    });
    const store = loadRaw(storeDir);
    expect(() => store.entity(PAUL_BASSETT)).toThrow(StoreFileError);
    expect(() => store.entity(OLD_ID)).toThrow(StoreFileError);
  });

  it('rejects entity files for other statuses and a body on a 410', () => {
    const storeDir = freshCopy();
    editJson(join(storeDir, 'raw', 'entities', `${PAUL_BASSETT}.json`), (file) => {
      const meta = file['meta'] as Record<string, unknown>;
      meta['status'] = 404;
      meta['errorCode'] = 'NOT_FOUND';
      file['data'] = null;
    });
    editJson(join(storeDir, 'raw', 'entities', `${GONE_ID}.json`), (file) => {
      file['data'] = { redirected_to: { id: KEEPER, slug: '성심당' } };
    });
    const store = loadRaw(storeDir);
    expect(() => store.entity(PAUL_BASSETT)).toThrow(StoreFileError);
    expect(() => store.entity(GONE_ID)).toThrow(StoreFileError);
  });

  it('rejects a 410 entity file without errorCode GONE', () => {
    const storeDir = freshCopy();
    editJson(join(storeDir, 'raw', 'entities', `${GONE_ID}.json`), (file) => {
      (file['meta'] as Record<string, unknown>)['errorCode'] = 'NOT_FOUND';
    });
    expect(() => loadRaw(storeDir).entity(GONE_ID)).toThrow(StoreFileError);
  });

  it('refuses record files outside the store', () => {
    const store = loadRaw(RAW_FIXTURE);
    const record = required(findGlobalRecord(store.week(LATEST_WEEK), 'runs'), 'runs');
    expect(() =>
      store.read({ ...record, file: '../../package.json' }, BulkResultsResponseSchema),
    ).toThrow(/outside the raw store/);
  });
});
