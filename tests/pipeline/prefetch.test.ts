import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CategoryGraphResponseSchema,
  CategoryHistoryResponseSchema,
  CategoryQuestionsResponseSchema,
  CategoryRankingsResponseSchema,
  ModelsResponseSchema,
  RawWeekBundleSchema,
  RunsResponseSchema,
  findCategoryRecord,
  loadRaw,
  readQuestionResult,
  type CategoryKind,
  type RawStore,
} from '../../src/contracts/index.ts';
import { formatPrefetchReport, prefetchExitCode } from '../../src/pipeline/prefetch.ts';
import { RawStoreWriter, UNKNOWN_METHODOLOGY } from '../../src/pipeline/store-writer.ts';
import { BACKFILL_WEEKS, CATEGORY, FakeClient, LATEST_WEEK, SLUGS } from './fake-client.ts';
import {
  CURATED,
  MONDAY_RUN,
  SUNDAY_NOON,
  listFiles,
  prefetch,
  readJson,
  tempDir,
} from './helpers.ts';

const CATEGORY_SCHEMAS: Record<CategoryKind, { parse(x: unknown): unknown }> = {
  questions: CategoryQuestionsResponseSchema,
  rankings: CategoryRankingsResponseSchema,
  history: CategoryHistoryResponseSchema,
  graph: CategoryGraphResponseSchema,
};

/** Opens the store and reads every record of every sealed week through the contract schemas. */
function readEverything(dir: string): RawStore {
  const store = loadRaw(dir);
  for (const week of store.manifest().weeks) {
    const bundle = store.week(week);
    for (const record of bundle.globals) {
      if (record.key === 'runs') store.read(record, RunsResponseSchema);
      else store.read(record, ModelsResponseSchema);
    }
    for (const [categoryKey, records] of Object.entries(bundle.categories)) {
      for (const kind of Object.keys(CATEGORY_SCHEMAS) as CategoryKind[]) {
        const record = findCategoryRecord(bundle, categoryKey, kind);
        if (record) store.read(record, CATEGORY_SCHEMAS[kind]);
      }
      expect(records.length).toBeGreaterThan(0);
    }
    for (const slug of Object.keys(bundle.questions)) readQuestionResult(store, week, slug);
  }
  return store;
}

describe('prefetch on an empty store', () => {
  it('seals the latest week and the backfill, and the store loads with loadRaw', async () => {
    const dir = tempDir();
    const client = new FakeClient();
    const { summary } = prefetch(client, dir);
    const result = await summary;

    expect(result.stop).toBe('done');
    expect(result.sealedWeeks).toEqual([...BACKFILL_WEEKS].reverse().concat(LATEST_WEEK));
    const store = readEverything(dir);
    const manifest = store.manifest();
    expect(manifest.dataMode).toBe('live');
    expect(manifest.latestWeek).toBe(LATEST_WEEK);
    expect(manifest.editionLabel).toBe('2026년 12월 13일 에디션');
    expect(manifest.methodologyVersions[LATEST_WEEK]).toBe('7.1');
    expect(manifest.methodologyVersions['2026-12-06']).toBe('7.0');
    expect(manifest.provenance.runId).toBe('a0aba8c1-56bf-4bb3-9eff-51318b0c1ac3');
    expect(manifest.categories).toEqual([CATEGORY]);
    expect(manifest.newerRunAtBuild).toBeNull();

    const latest = store.week(LATEST_WEEK);
    expect(Object.keys(latest.questions).sort()).toEqual([...SLUGS].sort());
    for (const slug of SLUGS) {
      expect(readQuestionResult(store, LATEST_WEEK, slug)?.week_start).toBe(LATEST_WEEK);
      for (const week of BACKFILL_WEEKS) {
        expect(readQuestionResult(store, week, slug)?.week_start).toBe(week);
      }
    }
    const entityCalls = client.calls.filter((call) => call.method === 'getEntity');
    expect(entityCalls).toHaveLength(5);
    for (const call of entityCalls) {
      expect(store.entity(String(call.args[0]))?.kind).toBe('detail');
    }
  });

  it('plans the bulk read with updated_since from the previous run and costs one unit per slug', async () => {
    const dir = tempDir();
    const client = new FakeClient();
    const result = await prefetch(client, dir).summary;
    const bulk = client.calls.filter((call) => call.method === 'getQuestionResultsBulk');
    expect(bulk).toHaveLength(1);
    expect(bulk[0]?.args[0]).toEqual(SLUGS);
    // 1 runs + 1 models + 4 category reads + 8 bulk slugs + 56 backfill + 5 entities
    expect(result.unitsSpent).toBe(1 + 1 + 4 + 8 + 56 + 5);
    const bulkCall = await client.getQuestionResultsBulk(SLUGS, {
      updatedSince: '2026-12-05T16:36:01.416763+00:00',
    });
    expect(bulkCall.meta.params).toMatchObject({
      updated_since: '2026-12-05T16:36:01.416763+00:00',
    });
    expect(existsSync(join(dir, 'ledger.jsonl'))).toBe(false);
  });

  it('leaves manifest.json byte-identical on a later run with nothing new', async () => {
    const dir = tempDir();
    await prefetch(new FakeClient(), dir).summary;
    const first = readFileSync(join(dir, 'manifest.json'), 'utf8');
    await prefetch(new FakeClient(), dir, { now: () => new Date(MONDAY_RUN.getTime() + 3_600_000) })
      .summary;
    expect(readFileSync(join(dir, 'manifest.json'), 'utf8')).toBe(first);
  });

  it('writes no temp files and no file the loader would refuse', async () => {
    const dir = tempDir();
    await prefetch(new FakeClient(), dir).summary;
    const files = listFiles(dir);
    expect(files.some((file) => file.includes('.tmp-'))).toBe(false);
    for (const file of files.filter((name) => name.endsWith('bundle.json'))) {
      expect(() => RawWeekBundleSchema.parse(readJson(join(dir, file)))).not.toThrow();
    }
  });
});

describe('stores written before /matrix and /citations were dropped', () => {
  const RETIRED_ROUTE = /\/(matrix|citations)\b/;

  function legacyMeta(kind: 'matrix' | 'citations') {
    return {
      route: `/categories/${CATEGORY}/${kind}`,
      params: { limit: '50' },
      fetchedAt: MONDAY_RUN.toISOString(),
      status: 200,
      errorCode: null,
      etag: null,
      staleAt: null,
      quotaRemaining: 900,
      quotaMonthRemaining: 9000,
    };
  }

  async function legacyStore(): Promise<{ dir: string; writer: RawStoreWriter }> {
    const dir = tempDir();
    const writer = new RawStoreWriter(dir, () => MONDAY_RUN);
    const runs = (await new FakeClient().getRuns({ weeks: 12 })).data;
    const runId = runs?.runs.find((run) => run.week_start === LATEST_WEEK)?.id;
    if (runId === undefined) throw new Error('fixture runs lost the latest week');
    writer.ensureBundle(LATEST_WEEK, runId, UNKNOWN_METHODOLOGY);
    return { dir, writer };
  }

  /** Runs prefetch and asserts no request, by recorded call or ledger route, hit a retired route. */
  async function prefetchWithoutRetiredRoutes(dir: string) {
    const routes: string[] = [];
    const client = new FakeClient({ ledger: (entry) => routes.push(entry.route) });
    const result = await prefetch(client, dir).summary;
    expect(routes.length).toBeGreaterThan(0);
    expect(routes.filter((route) => RETIRED_ROUTE.test(route))).toEqual([]);
    expect(client.callKeys().filter((key) => RETIRED_ROUTE.test(key))).toEqual([]);
    return result;
  }

  const slot = { section: 'categories', categoryKey: CATEGORY } as const;
  const matrixKey = `categories/${CATEGORY}/matrix`;
  const matrixFile = `raw/${LATEST_WEEK}/${CATEGORY}/matrix.json`;
  const citationsKey = `categories/${CATEGORY}/citations`;

  it('seals and loads a week that still holds their records, without fetching them', async () => {
    const { dir, writer } = await legacyStore();
    const meta = legacyMeta('matrix');
    writer.writeEnvelope(matrixFile, matrixKey, { data: { surfaces: [] }, meta });
    writer.upsertRecord(LATEST_WEEK, slot, {
      key: matrixKey,
      file: matrixFile,
      outcome: 'ok',
      meta,
    });
    // A retryable legacy record would block the seal forever if it still counted.
    writer.upsertRecord(LATEST_WEEK, slot, {
      key: citationsKey,
      file: null,
      outcome: 'failed',
      meta: { ...legacyMeta('citations'), status: 503, errorCode: 'UNAVAILABLE' },
    });

    const result = await prefetchWithoutRetiredRoutes(dir);
    expect(result.stop).toBe('done');
    expect(result.sealedWeeks).toContain(LATEST_WEEK);
    const store = readEverything(dir);
    const keys = store.week(LATEST_WEEK).categories[CATEGORY]?.map((record) => record.key);
    expect(keys).toContain(matrixKey);
    expect(keys).not.toContain(citationsKey);
    expect(existsSync(join(dir, matrixFile))).toBe(true);
  });

  it('drops a stale legacy record on sealing and deletes its response file', async () => {
    const { dir, writer } = await legacyStore();
    const meta = { ...legacyMeta('matrix'), staleAt: MONDAY_RUN.toISOString() };
    writer.writeEnvelope(matrixFile, matrixKey, { data: { surfaces: [] }, meta });
    writer.upsertRecord(LATEST_WEEK, slot, {
      key: matrixKey,
      file: matrixFile,
      outcome: 'stale',
      meta,
    });

    const result = await prefetchWithoutRetiredRoutes(dir);
    expect(result.sealedWeeks).toContain(LATEST_WEEK);
    const bundle = readEverything(dir).week(LATEST_WEEK);
    expect(bundle.sealed).toBe(true);
    expect(bundle.categories[CATEGORY]?.map((record) => record.key)).not.toContain(matrixKey);
    expect(existsSync(join(dir, matrixFile))).toBe(false);
  });

  it('deletes the files of stale records dropped from a week that is no longer the target', async () => {
    const dir = tempDir();
    const writer = new RawStoreWriter(dir, () => MONDAY_RUN);
    const week = BACKFILL_WEEKS[0] ?? '';
    const runs = (await new FakeClient().getRuns({ weeks: 12 })).data;
    const runId = runs?.runs.find((run) => run.week_start === week)?.id;
    if (runId === undefined) throw new Error('fixture runs lost the backfill week');
    writer.ensureBundle(week, runId, UNKNOWN_METHODOLOGY);
    const staleAt = MONDAY_RUN.toISOString();
    const retiredFile = `raw/${week}/${CATEGORY}/matrix.json`;
    const retiredMeta = { ...legacyMeta('matrix'), staleAt };
    writer.writeEnvelope(retiredFile, matrixKey, { data: { surfaces: [] }, meta: retiredMeta });
    writer.upsertRecord(week, slot, {
      key: matrixKey,
      file: retiredFile,
      outcome: 'stale',
      meta: retiredMeta,
    });
    const historyKey = `categories/${CATEGORY}/history`;
    const historyFile = `raw/${week}/${CATEGORY}/history.json`;
    const historyMeta = {
      ...legacyMeta('matrix'),
      route: `/categories/${CATEGORY}/history`,
      staleAt,
    };
    writer.writeEnvelope(historyFile, historyKey, { data: { points: [] }, meta: historyMeta });
    writer.upsertRecord(week, slot, {
      key: historyKey,
      file: historyFile,
      outcome: 'stale',
      meta: historyMeta,
    });

    const result = await prefetchWithoutRetiredRoutes(dir);
    expect(result.sealedWeeks).toContain(week);
    const bundle = readEverything(dir).week(week);
    expect(bundle.sealed).toBe(true);
    const keys = Object.values(bundle.categories)
      .flat()
      .map((record) => record.key);
    expect(keys).not.toContain(matrixKey);
    expect(keys).not.toContain(historyKey);
    expect(existsSync(join(dir, retiredFile))).toBe(false);
    expect(existsSync(join(dir, historyFile))).toBe(false);
  });
});

describe('repeat runs', () => {
  it('a second run with everything stored makes only the /runs call', async () => {
    const dir = tempDir();
    await prefetch(new FakeClient(), dir).summary;
    const second = new FakeClient();
    const result = await prefetch(second, dir).summary;
    expect(result.stop).toBe('done');
    expect(second.callKeys()).toEqual(['getRuns']);
    expect(prefetchExitCode(result)).toBe(0);
  });

  it('continues the backfill and entity reads once the latest week is sealed', async () => {
    const dir = tempDir();
    const first = await prefetch(new FakeClient(), dir, { maxUnits: 20 }).summary;
    expect(first.sealedWeeks).toEqual([LATEST_WEEK]);
    const next = new FakeClient();
    const second = await prefetch(next, dir).summary;
    expect(second.stop).toBe('done');
    expect(next.calls.some((call) => call.method === 'getQuestionResultsWeek')).toBe(true);
    expect(next.calls.filter((call) => call.method === 'getEntity')).toHaveLength(5);
    expect(second.sealedWeeks).toEqual([...BACKFILL_WEEKS].reverse().concat(LATEST_WEEK));
  });

  it('QUOTA_EXCEEDED mid-run leaves a valid, unsealed, resumable week', async () => {
    const dir = tempDir();
    const first = new FakeClient({ quotaExceededFromCall: 6 });
    const stopped = await prefetch(first, dir).summary;
    expect(stopped.stop).toBe('quota_stopped');
    expect(first.calls).toHaveLength(6);
    const writer = new RawStoreWriter(dir, () => MONDAY_RUN);
    const bundle = writer.bundle(LATEST_WEEK);
    expect(bundle?.sealed).toBe(false);
    expect(() => RawWeekBundleSchema.parse(bundle)).not.toThrow();
    expect(existsSync(join(dir, 'manifest.json'))).toBe(false);
    const storedKeys = [
      ...(bundle?.globals ?? []),
      ...Object.values(bundle?.categories ?? {}).flat(),
    ].map((record) => record.key);
    expect(storedKeys).toEqual([
      'runs',
      'models',
      `categories/${CATEGORY}/questions`,
      `categories/${CATEGORY}/rankings`,
      `categories/${CATEGORY}/history`,
    ]);

    const resumed = new FakeClient();
    const result = await prefetch(resumed, dir).summary;
    expect(result.stop).toBe('done');
    expect(result.sealedWeeks).toContain(LATEST_WEEK);
    const repeated = resumed
      .callKeys()
      .filter((key) =>
        [
          'getModels',
          `getCategoryQuestions:${CATEGORY}`,
          `getRankings:${CATEGORY}`,
          `getHistory:${CATEGORY}`,
        ].includes(key),
      );
    expect(repeated).toEqual([]);
    readEverything(dir);
  });

  it('a stale response blocks sealing and is refetched on the next run', async () => {
    const dir = tempDir();
    const client = new FakeClient({
      overrides: { [`getHistory:${CATEGORY}`]: [{ staleAt: '2026-12-07T06:30:00.000Z' }] },
    });
    const first = await prefetch(client, dir).summary;
    expect(first.sealedWeeks).not.toContain(LATEST_WEEK);
    const writer = new RawStoreWriter(dir, () => MONDAY_RUN);
    const bundle = writer.bundle(LATEST_WEEK);
    expect(bundle && findCategoryRecord(bundle, CATEGORY, 'history')?.outcome).toBe('stale');
    // Backfilled weeks seal, but the manifest waits for a week with category reads.
    expect(existsSync(join(dir, 'manifest.json'))).toBe(false);

    const next = new FakeClient();
    const second = await prefetch(next, dir).summary;
    expect(next.callKeys()).toEqual(['getRuns', `getHistory:${CATEGORY}`]);
    expect(second.sealedWeeks).toContain(LATEST_WEEK);
    expect(loadRaw(dir).manifest().latestWeek).toBe(LATEST_WEEK);
  });
});

describe('bulk question reads', () => {
  it('re-reads a slug with results?week= when the bulk result has another week_start', async () => {
    const dir = tempDir();
    const client = new FakeClient({ bulkWrongWeek: ['cafes-best-general-2'] });
    const result = await prefetch(client, dir).summary;
    expect(client.callKeys()).toContain(
      `getQuestionResultsWeek:cafes-best-general-2:${LATEST_WEEK}`,
    );
    expect(result.sealedWeeks).toContain(LATEST_WEEK);
    const store = readEverything(dir);
    expect(store.week(LATEST_WEEK).questions['cafes-best-general-2']?.key).toBe(
      `questions/cafes-best-general-2/results?week=${LATEST_WEEK}`,
    );
    expect(store.week(LATEST_WEEK).questions['cafes-best-general']?.key).toBe(
      'questions/results#cafes-best-general',
    );
  });

  it('records bulk missing slugs and still seals the week', async () => {
    const dir = tempDir();
    const client = new FakeClient({ bulkMissing: ['cafes-best-general-7'] });
    const result = await prefetch(client, dir).summary;
    expect(result.sealedWeeks).toContain(LATEST_WEEK);
    const record = loadRaw(dir).week(LATEST_WEEK).questions['cafes-best-general-7'];
    expect(record).toMatchObject({
      outcome: 'missing',
      file: null,
      key: 'questions/results#cafes-best-general-7',
    });
    expect(client.callKeys()).not.toContain(
      `getQuestionResultsWeek:cafes-best-general-7:${LATEST_WEEK}`,
    );
  });

  it('reads an unchanged slug by week; WEEK_NOT_MEASURED becomes a terminal failed record', async () => {
    const dir = tempDir();
    const client = new FakeClient({
      bulkUnchanged: ['cafes-best-general-3'],
      overrides: {
        [`getQuestionResultsWeek:cafes-best-general-3:${LATEST_WEEK}`]: [
          { status: 404, errorCode: 'WEEK_NOT_MEASURED' },
        ],
      },
    });
    const result = await prefetch(client, dir).summary;
    expect(result.sealedWeeks).toContain(LATEST_WEEK);
    const record = loadRaw(dir).week(LATEST_WEEK).questions['cafes-best-general-3'];
    expect(record?.outcome).toBe('failed');
    expect(record?.meta.errorCode).toBe('WEEK_NOT_MEASURED');
  });

  it('a non-terminal failure keeps the week open and is retried by week read next run', async () => {
    const dir = tempDir();
    const client = new FakeClient({
      bulkUnchanged: ['cafes-best-general-3'],
      overrides: {
        [`getQuestionResultsWeek:cafes-best-general-3:${LATEST_WEEK}`]: [
          { status: 503, errorCode: 'UNAVAILABLE' },
        ],
      },
    });
    const first = await prefetch(client, dir).summary;
    expect(first.sealedWeeks).not.toContain(LATEST_WEEK);
    const next = new FakeClient();
    const second = await prefetch(next, dir).summary;
    expect(next.callKeys()).toEqual([
      'getRuns',
      `getQuestionResultsWeek:cafes-best-general-3:${LATEST_WEEK}`,
    ]);
    expect(second.sealedWeeks).toContain(LATEST_WEEK);
  });
});

describe('guards and budget', () => {
  it('sends nothing on a KST Sunday unless forced', async () => {
    const dir = tempDir();
    const client = new FakeClient();
    const result = await prefetch(client, dir, { now: () => SUNDAY_NOON }).summary;
    expect(result.stop).toBe('kst_sunday');
    expect(client.calls).toHaveLength(0);

    const forced = new FakeClient();
    const run = await prefetch(forced, dir, { now: () => SUNDAY_NOON, force: true }).summary;
    expect(run.stop).toBe('done');
    expect(forced.calls.length).toBeGreaterThan(1);
  });

  it('re-reads a stale /runs after a minute before acting on it', async () => {
    const dir = tempDir();
    const client = new FakeClient({
      overrides: { getRuns: [{ staleAt: '2026-12-12T10:00:00.000Z' }] },
    });
    const { summary, sleeps } = prefetch(client, dir);
    const result = await summary;
    expect(sleeps).toContain(60_000);
    expect(client.callKeys().slice(0, 2)).toEqual(['getRuns', 'getRuns']);
    expect(result.stop).toBe('done');
  });

  it('stops without acting when /runs is still stale', async () => {
    const dir = tempDir();
    const stale = { staleAt: '2026-12-12T10:00:00.000Z' };
    const client = new FakeClient({ overrides: { getRuns: [stale, stale] } });
    const result = await prefetch(client, dir).summary;
    expect(result.stop).toBe('runs_stale');
    expect(client.calls).toHaveLength(2);
  });

  it('trims entity reads and backfill before latest-week reads', async () => {
    const dir = tempDir();
    const client = new FakeClient();
    const result = await prefetch(client, dir, { maxUnits: 14 }).summary;
    expect(result.unitsSpent).toBe(14);
    expect(result.sealedWeeks).toEqual([LATEST_WEEK]);
    const methods = new Set(client.calls.map((call) => call.method));
    expect(methods.has('getQuestionResultsWeek')).toBe(false);
    expect(methods.has('getEntity')).toBe(false);
    expect(result.lastPlan?.requests.some((request) => request.status === 'trimmed')).toBe(true);
  });

  it('keeps a 10% reserve of the remaining quota', async () => {
    const dir = tempDir();
    const client = new FakeClient({ quotaRemaining: 30 });
    const result = await prefetch(client, dir).summary;
    // 30 remaining at the start leaves a reserve of 3: 27 units may be spent.
    expect(result.unitsSpent).toBeLessThanOrEqual(27);
    expect(result.sealedWeeks).toContain(LATEST_WEEK);
  });
});

describe('entities', () => {
  it('stores a 301 merge with its idAlias entry and a 410 as gone', async () => {
    const dir = tempDir();
    const rankings = (await new FakeClient().getRankings(CATEGORY, { limit: 100 })).data;
    const [first, second] = rankings?.rankings ?? [];
    if (!first || !second) throw new Error('fixture rankings lost their top entries');
    const client = new FakeClient({
      overrides: {
        [`getEntity:${first.id}`]: [
          { status: 301, data: { redirected_to: { id: 'keeper-id', slug: 'keeper' } } },
        ],
        [`getEntity:${second.id}`]: [{ status: 410, errorCode: 'GONE' }],
      },
    });
    await prefetch(client, dir).summary;
    const store = loadRaw(dir);
    expect(store.entity(first.id)?.kind).toBe('redirect');
    expect(store.entity(second.id)?.kind).toBe('gone');
    expect(store.idAlias()).toEqual({ [first.id]: 'keeper-id' });
  });

  it('refreshes entity details only after 28 days', async () => {
    const dir = tempDir();
    await prefetch(new FakeClient(), dir).summary;
    const soon = new FakeClient();
    await prefetch(soon, dir, { now: () => new Date('2027-01-05T20:10:00Z') }).summary;
    expect(soon.calls.filter((call) => call.method === 'getEntity')).toHaveLength(0);
    const later = new FakeClient();
    await prefetch(later, dir, { now: () => new Date('2027-01-12T20:10:00Z') }).summary;
    expect(later.calls.filter((call) => call.method === 'getEntity')).toHaveLength(5);
  });
});

const SCHEMA_MISMATCH = { status: 200, errorCode: 'SCHEMA_MISMATCH', data: null };

describe('bodies that fail the schema (item 2)', () => {
  it('a category read with SCHEMA_MISMATCH is a retryable failure, never a crash', async () => {
    const dir = tempDir();
    const client = new FakeClient({ overrides: { [`getGraph:${CATEGORY}`]: [SCHEMA_MISMATCH] } });
    const first = await prefetch(client, dir).summary;
    expect(first.stop).toBe('done');
    expect(first.targetSealed).toBe(false);
    const bundle = new RawStoreWriter(dir, () => MONDAY_RUN).bundle(LATEST_WEEK);
    expect(bundle && findCategoryRecord(bundle, CATEGORY, 'graph')).toMatchObject({
      outcome: 'failed',
      file: null,
      meta: { errorCode: 'SCHEMA_MISMATCH', status: 200 },
    });
    const next = new FakeClient();
    const second = await prefetch(next, dir).summary;
    expect(next.callKeys()).toEqual(['getRuns', `getGraph:${CATEGORY}`]);
    expect(second.targetSealed).toBe(true);
  });

  it('a week read with SCHEMA_MISMATCH or a body the schema refuses is retried next run', async () => {
    const dir = tempDir();
    const [first, second] = ['cafes-best-general-3', 'cafes-best-general-4'];
    const client = new FakeClient({
      bulkUnchanged: [first ?? '', second ?? ''],
      overrides: {
        [`getQuestionResultsWeek:${first ?? ''}:${LATEST_WEEK}`]: [SCHEMA_MISMATCH],
        [`getQuestionResultsWeek:${second ?? ''}:${LATEST_WEEK}`]: [{ data: { unexpected: true } }],
      },
    });
    const run = await prefetch(client, dir).summary;
    expect(run.stop).toBe('done');
    const questions = new RawStoreWriter(dir, () => MONDAY_RUN).bundle(LATEST_WEEK)?.questions;
    expect(questions?.[first ?? '']?.meta.errorCode).toBe('SCHEMA_MISMATCH');
    expect(questions?.[second ?? '']?.meta.errorCode).toBe('SCHEMA_MISMATCH');
    const next = new FakeClient();
    await prefetch(next, dir).summary;
    expect(next.callKeys().filter((key) => key.startsWith('getQuestionResultsWeek'))).toEqual([
      `getQuestionResultsWeek:${first ?? ''}:${LATEST_WEEK}`,
      `getQuestionResultsWeek:${second ?? ''}:${LATEST_WEEK}`,
    ]);
  });

  it('an entity read with SCHEMA_MISMATCH writes no file and is read again next run', async () => {
    const dir = tempDir();
    const rankings = (await new FakeClient().getRankings(CATEGORY, { limit: 100 })).data;
    const top = rankings?.rankings[0];
    if (!top) throw new Error('fixture rankings lost their top entry');
    const client = new FakeClient({ overrides: { [`getEntity:${top.id}`]: [SCHEMA_MISMATCH] } });
    const run = await prefetch(client, dir).summary;
    expect(run.stop).toBe('done');
    expect(new RawStoreWriter(dir, () => MONDAY_RUN).entityFile(top.id)).toBeNull();
    const next = new FakeClient();
    await prefetch(next, dir).summary;
    expect(next.callKeys()).toEqual(['getRuns', `getEntity:${top.id}`]);
  });
});

describe('stop reasons and reporting (item 3)', () => {
  it('stops with auth_failed on UNAUTHORIZED and exits non-zero', async () => {
    const dir = tempDir();
    const client = new FakeClient({
      overrides: { getModels: [{ status: 401, errorCode: 'UNAUTHORIZED' }] },
    });
    const result = await prefetch(client, dir).summary;
    expect(result.stop).toBe('auth_failed');
    expect(client.callKeys()).toEqual(['getRuns', 'getModels']);
    expect(prefetchExitCode(result)).toBe(1);
  });

  it('stops with outage after five unanswered or 503 results in a row', async () => {
    const dir = tempDir();
    // Overrides are consumed in place, so every key gets its own list.
    const unavailable = () => [{ status: 503, errorCode: 'UNAVAILABLE' }];
    const client = new FakeClient({
      overrides: {
        getModels: unavailable(),
        [`getCategoryQuestions:${CATEGORY}`]: [{ status: 0, errorCode: 'TIMEOUT', data: null }],
        [`getRankings:${CATEGORY}`]: unavailable(),
        [`getHistory:${CATEGORY}`]: [{ status: 0, errorCode: 'NETWORK_ERROR', data: null }],
        [`getGraph:${CATEGORY}`]: unavailable(),
      },
    });
    const result = await prefetch(client, dir).summary;
    expect(result.stop).toBe('outage');
    expect(client.callKeys().at(-1)).toBe(`getGraph:${CATEGORY}`);
    expect(prefetchExitCode(result)).toBe(1);
  });

  it('a quota stop exits 0', async () => {
    const result = await prefetch(new FakeClient({ quotaExceededFromCall: 4 }), tempDir()).summary;
    expect(result.stop).toBe('quota_stopped');
    expect(prefetchExitCode(result)).toBe(0);
  });

  it('reports the records blocking an unsealed target week and exits non-zero', async () => {
    const dir = tempDir();
    const client = new FakeClient({
      overrides: { [`getHistory:${CATEGORY}`]: [{ staleAt: '2026-12-07T06:30:00.000Z' }] },
    });
    const result = await prefetch(client, dir).summary;
    expect(result.stop).toBe('done');
    expect(result.budgetLimited).toBe(false);
    expect(result.unsealedWeeks).toEqual([
      {
        week: LATEST_WEEK,
        blocking: [{ key: `categories/${CATEGORY}/history`, outcome: 'stale', errorCode: null }],
      },
    ]);
    expect(prefetchExitCode(result)).toBe(1);
    const report = formatPrefetchReport(result).join('\n');
    expect(report).toContain(`unsealed ${LATEST_WEEK}: 1 blocking`);
    expect(report).toContain(`- categories/${CATEGORY}/history: stale`);
  });

  it('an open target week cut by the budget exits 0', async () => {
    const result = await prefetch(new FakeClient(), tempDir(), { maxUnits: 5 }).summary;
    expect(result.targetSealed).toBe(false);
    expect(result.budgetLimited).toBe(true);
    expect(prefetchExitCode(result)).toBe(0);
  });
});

describe('superseded target week (item 5)', () => {
  it('drops its stale category read once a newer week is the target, then seals it', async () => {
    const dir = tempDir();
    await prefetch(
      new FakeClient({
        overrides: { [`getHistory:${CATEGORY}`]: [{ staleAt: '2026-12-07T06:30:00.000Z' }] },
      }),
      dir,
    ).summary;
    const runs = (await new FakeClient().getRuns({ weeks: 12 })).data;
    if (!runs) throw new Error('fixture runs missing');
    const newer = structuredClone(runs);
    newer.runs.unshift({
      ...structuredClone(runs.runs[0]),
      id: 'run-2026-12-20',
      week_start: '2026-12-20',
    } as (typeof runs.runs)[number]);
    const result = await prefetch(
      new FakeClient({ overrides: { getRuns: [{ data: newer }] } }),
      dir,
    ).summary;
    expect(result.target?.week).toBe('2026-12-20');
    const bundle = new RawStoreWriter(dir, () => MONDAY_RUN).bundle(LATEST_WEEK);
    expect(bundle?.sealed).toBe(true);
    expect(bundle && findCategoryRecord(bundle, CATEGORY, 'history')).toBeNull();
  });
});

describe('sealed weeks during a run (item 6)', () => {
  it('a new curated category on a sealed week is skipped, not written', async () => {
    const dir = tempDir();
    await prefetch(new FakeClient(), dir).summary;
    const grown = {
      ...CURATED,
      categories: [
        ...CURATED.categories,
        { key: 'places-bakeries', nameKo: '빵집', coveredTopN: 5 },
      ],
    };
    const client = new FakeClient();
    const result = await prefetch(client, dir, { curated: grown }).summary;
    expect(result.stop).toBe('done');
    expect(client.callKeys()).toEqual(['getRuns']);
    const skipped = result.lastPlan?.requests.filter((request) => request.status === 'skipped');
    expect(skipped?.some((request) => request.spec.type === 'category')).toBe(true);
  });
});

describe('budget during a run (items 8 and 9)', () => {
  it('re-checks the budget after bulk follow-ups before the next scheduled read', async () => {
    const dir = tempDir();
    const client = new FakeClient({
      bulkWrongWeek: ['cafes-best-general-6', 'cafes-best-general-2'],
    });
    const result = await prefetch(client, dir, { maxUnits: 16 }).summary;
    expect(client.callKeys()).toContain(
      `getQuestionResultsWeek:cafes-best-general-2:${LATEST_WEEK}`,
    );
    expect(result.unitsSpent).toBe(16);
    const backfillReads = client.calls.filter(
      (call) => call.method === 'getQuestionResultsWeek' && call.args[1] !== LATEST_WEEK,
    );
    expect(backfillReads).toHaveLength(0);
  });

  it('skips a bulk read refused whole by QUOTA_EXCEEDED while quota remains, and goes on', async () => {
    const dir = tempDir();
    const client = new FakeClient({
      overrides: { getQuestionResultsBulk: [{ status: 429, errorCode: 'QUOTA_EXCEEDED' }] },
    });
    const result = await prefetch(client, dir).summary;
    expect(result.stop).toBe('done');
    expect(client.calls.filter((call) => call.method === 'getEntity')).toHaveLength(5);
    expect(new RawStoreWriter(dir, () => MONDAY_RUN).bundle(LATEST_WEEK)?.questions).toEqual({});
    expect(result.budgetLimited).toBe(true);
    expect(prefetchExitCode(result)).toBe(0);
  });
});

describe('target sanity (item 12)', () => {
  it('records a rankings body for another week as a retryable WEEK_MISMATCH', async () => {
    const dir = tempDir();
    const rankings = (await new FakeClient().getRankings(CATEGORY, { limit: 100 })).data;
    const client = new FakeClient({
      overrides: {
        [`getRankings:${CATEGORY}`]: [{ data: { ...rankings, week_start: '2026-12-06' } }],
      },
    });
    const result = await prefetch(client, dir).summary;
    const bundle = new RawStoreWriter(dir, () => MONDAY_RUN).bundle(LATEST_WEEK);
    expect(bundle && findCategoryRecord(bundle, CATEGORY, 'rankings')).toMatchObject({
      outcome: 'failed',
      meta: { errorCode: 'WEEK_MISMATCH' },
    });
    expect(result.targetSealed).toBe(false);
    expect(prefetchExitCode(result)).toBe(1);
  });

  it('refuses a newest run far smaller than the week before and exits non-zero', async () => {
    const dir = tempDir();
    const runs = (await new FakeClient().getRuns({ weeks: 12 })).data;
    if (!runs) throw new Error('fixture runs missing');
    const withPartial = structuredClone(runs);
    withPartial.runs.unshift({
      ...structuredClone(runs.runs[0]),
      id: 'partial-run',
      week_start: '2026-12-20',
      questions_total: 24,
      questions_completed: 24,
    } as (typeof runs.runs)[number]);
    const result = await prefetch(
      new FakeClient({ overrides: { getRuns: [{ data: withPartial }] } }),
      dir,
    ).summary;
    expect(result.target?.week).toBe(LATEST_WEEK);
    expect(result.refusedRuns.map((run) => run.runId)).toEqual(['partial-run']);
    expect(result.targetSealed).toBe(true);
    expect(prefetchExitCode(result)).toBe(1);
    expect(formatPrefetchReport(result).join('\n')).toContain('refused run partial-run');
  });
});
