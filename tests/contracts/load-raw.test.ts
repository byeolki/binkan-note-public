import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BulkResultsResponseSchema,
  CategoryHistoryResponseSchema,
  EntityDetailResponseSchema,
  QuestionResultsResponseSchema,
  SchemaVersionMismatchError,
  StoreFileError,
  loadRaw,
} from '@contracts/index';
import { RAW_FIXTURE, copyRawFixture, editJson } from './helpers.ts';

const SEALED_WEEK = '2026-12-13';
const UNSEALED_WEEK = '2026-12-06';
const CATEGORY = 'sample-bakery-cafe';

describe('loadRaw on the fixture store', () => {
  const store = loadRaw(RAW_FIXTURE);

  it('returns a sample manifest whose latest week is sealed', () => {
    const manifest = store.manifest();
    expect(manifest.dataMode).toBe('sample');
    expect(manifest.latestWeek).toBe(SEALED_WEEK);
    const bundle = store.week(manifest.latestWeek);
    expect(bundle.sealed).toBe(true);
    expect(bundle.sealedAt).not.toBeNull();
    expect(Object.keys(bundle.questions)).toHaveLength(3);
  });

  it('reports the week with a stale record as unsealed', () => {
    const bundle = store.week(UNSEALED_WEEK);
    expect(bundle.sealed).toBe(false);
    const outcomes = Object.values(bundle.categories)
      .flat()
      .map((record) => record.outcome);
    expect(outcomes).toContain('stale');
    expect(bundle.questions['sample-bakery-study']?.outcome).toBe('missing');
  });

  it('reads stored responses through a schema', () => {
    const record = store.week(SEALED_WEEK).questions['sample-bakery-best'];
    if (!record) throw new Error('fixture lost its question record');
    const bulk = store.read(record, BulkResultsResponseSchema);
    expect(bulk?.results).toHaveLength(3);
    expect(bulk?.results[0]?.question.week_start).toBe(SEALED_WEEK);
    const surfaces = new Set(bulk?.results[0]?.responses.map((response) => response.model_id));
    expect(surfaces.size).toBe(6);
    const statuses = bulk?.results.flatMap((result) => result.responses.map((r) => r.status));
    expect(statuses).toEqual(expect.arrayContaining(['ok', 'empty', 'failed']));
  });

  it('reads a stale record and a single-week read', () => {
    const bundle = store.week(UNSEALED_WEEK);
    const stale = bundle.categories[CATEGORY]?.find((record) => record.outcome === 'stale');
    if (!stale) throw new Error('fixture lost its stale record');
    expect(stale.meta.staleAt).not.toBeNull();
    expect(store.read(stale, CategoryHistoryResponseSchema)?.weeks.length).toBeGreaterThan(0);
    const single = bundle.questions['sample-bakery-best'];
    if (!single) throw new Error('fixture lost its single-week record');
    expect(store.read(single, QuestionResultsResponseSchema)?.question.week_start).toBe(
      UNSEALED_WEEK,
    );
    const bulk = bundle.questions['sample-bakery-salt-bread'];
    if (!bulk) throw new Error('fixture lost its bulk record');
    expect(store.read(bulk, BulkResultsResponseSchema)?.missing).toEqual(['sample-bakery-study']);
  });

  it('returns null for records without a file', () => {
    const bundle = store.week(UNSEALED_WEEK);
    const missing = bundle.questions['sample-bakery-study'];
    const failed = bundle.categories[CATEGORY]?.find((record) => record.outcome === 'failed');
    if (!missing || !failed) throw new Error('fixture lost its missing/failed records');
    expect(store.read(missing, BulkResultsResponseSchema)).toBeNull();
    expect(store.read(failed, BulkResultsResponseSchema)).toBeNull();
  });

  it('exposes entities and the id alias map', () => {
    expect(EntityDetailResponseSchema.parse(store.entity('ent-s004')).entity.name).toBe('구름다방');
    expect(store.entity('ent-unknown')).toBeNull();
    expect(store.idAlias()).toEqual({ 'ent-s104': 'ent-s004' });
  });

  it('refuses entity ids that could leave the store', () => {
    expect(() => store.entity('../manifest')).toThrow(/invalid entity id/);
  });

  it('throws for a week that is not stored', () => {
    expect(() => store.week('2026-11-29')).toThrow(StoreFileError);
    expect(() => store.week('2026-12-14')).toThrow(/Sunday/);
  });
});

describe('loadRaw failure modes', () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it('throws on a manifest schemaVersion mismatch', () => {
    dir = copyRawFixture();
    editJson(join(dir, 'manifest.json'), (manifest) => {
      manifest['schemaVersion'] = 1;
    });
    const storeDir = dir;
    expect(() => loadRaw(storeDir)).toThrow(SchemaVersionMismatchError);
  });

  it('throws on a bundle schemaVersion mismatch', () => {
    dir = copyRawFixture();
    editJson(join(dir, 'raw', SEALED_WEEK, 'bundle.json'), (bundle) => {
      bundle['schemaVersion'] = 3;
    });
    expect(() => loadRaw(dir ?? '').week(SEALED_WEEK)).toThrow(SchemaVersionMismatchError);
  });

  it('throws on a response file schemaVersion mismatch', () => {
    dir = copyRawFixture();
    editJson(join(dir, 'raw', SEALED_WEEK, 'runs.json'), (file) => {
      file['schemaVersion'] = 1;
    });
    const store = loadRaw(dir);
    const runs = store.week(SEALED_WEEK).globals[0];
    if (!runs) throw new Error('fixture lost its runs record');
    expect(() => store.read(runs, BulkResultsResponseSchema)).toThrow(SchemaVersionMismatchError);
  });

  it('rejects a sealed week that holds a stale record', () => {
    dir = copyRawFixture();
    editJson(join(dir, 'raw', UNSEALED_WEEK, 'bundle.json'), (bundle) => {
      bundle['sealed'] = true;
      bundle['sealedAt'] = '2026-12-08T00:00:00Z';
    });
    expect(() => loadRaw(dir ?? '').week(UNSEALED_WEEK)).toThrow(
      /stale record can never be sealed/,
    );
  });

  it('refuses record files outside the store', () => {
    const store = loadRaw(RAW_FIXTURE);
    const record = store.week(SEALED_WEEK).globals[0];
    if (!record) throw new Error('fixture lost its runs record');
    expect(() =>
      store.read({ ...record, file: '../../package.json' }, BulkResultsResponseSchema),
    ).toThrow(/outside the raw store/);
  });
});
