import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ApiMeta, RunsResponse } from '../../src/contracts/index.ts';
import {
  budgetOf,
  buildPlan,
  chooseTargetRun,
  formatPlan,
  pickTargetRun,
  reserveOf,
  type PlanInput,
  type PlanningState,
} from '../../src/pipeline/plan.ts';
import {
  RawStoreWriter,
  blockingRecords,
  isSettled,
  storeFiles,
} from '../../src/pipeline/store-writer.ts';
import { isKstSunday } from '../../src/genrank/index.ts';
import { editionLabelOf, kstSundayOnOrBefore } from '../../src/pipeline/weeks.ts';
import { CATEGORY, LATEST_WEEK, SLUGS } from './fake-client.ts';
import { CURATED, MONDAY_RUN, SUNDAY_NOON, tempDir } from './helpers.ts';

function run(id: string, week: string, questions: number, status = 'completed') {
  return {
    id,
    week_start: week,
    status,
    questions_total: questions,
    questions_completed: questions,
    completed_at: `${week}T01:00:00Z`,
  };
}

function meta(overrides: Partial<ApiMeta> = {}): ApiMeta {
  return {
    route: '/models',
    params: { language: 'ko' },
    fetchedAt: '2026-12-14T20:10:00.000Z',
    status: 200,
    errorCode: null,
    etag: null,
    staleAt: null,
    quotaRemaining: 900,
    quotaMonthRemaining: 9000,
    ...overrides,
  };
}

const KNOWN_STATE: PlanningState = {
  bundles: new Map(),
  questions: new Map([
    [CATEGORY, SLUGS.map((slug) => ({ slug, firstMeasuredWeek: '2026-11-29' }))],
  ]),
  rankings: new Map([
    [
      CATEGORY,
      [
        { id: 'b', rank: 2 },
        { id: 'a', rank: 1 },
      ],
    ],
  ]),
  entityFetchedAt: new Map(),
  idAlias: {},
};

function planInput(overrides: Partial<PlanInput> = {}): PlanInput {
  const target = { week: LATEST_WEEK, runId: 'run-13', completedAt: null };
  return {
    target,
    updatedSince: null,
    runsByWeek: new Map(
      ['2026-12-13', '2026-12-06', '2026-11-29', '2026-11-22'].map((week) => [
        week,
        { week, runId: `run-${week}`, completedAt: null },
      ]),
    ),
    curated: CURATED,
    state: KNOWN_STATE,
    budget: null,
    backfillWeeks: 3,
    now: MONDAY_RUN,
    isSunday: false,
    force: false,
    ...overrides,
  };
}

describe('run selection', () => {
  it('takes the newest week and, within it, the completed run with the most questions', () => {
    const runs = {
      meta: null,
      runs: [
        run('small', '2026-12-13', 5),
        run('full', '2026-12-13', 2929),
        run('running', '2026-12-20', 2929, 'running'),
        run('older', '2026-12-06', 2929),
      ],
    } as RunsResponse;
    expect(pickTargetRun(runs)).toEqual({
      week: '2026-12-13',
      runId: 'full',
      completedAt: '2026-12-13T01:00:00Z',
    });
  });
});

describe('buildPlan', () => {
  it('lists latest-week reads, then backfill skipping unmeasured weeks, then entities', () => {
    const plan = buildPlan(planInput());
    const types = plan.requests.map((request) => `${request.priority}:${request.spec.type}`);
    expect(types.slice(0, 6)).toEqual([
      'latest:models',
      ...Array.from({ length: 4 }, () => 'latest:category'),
      'latest:bulk',
    ]);
    const backfillWeeks = new Set(
      plan.requests.filter((request) => request.priority === 'backfill').map((r) => r.week),
    );
    // 2026-11-22 is before the questions' first measured week.
    expect(backfillWeeks).toEqual(new Set(['2026-12-06', '2026-11-29']));
    expect(plan.requests.filter((request) => request.priority === 'entity')).toHaveLength(2);
    expect(plan.scheduledCost).toBe(1 + 4 + 8 + 16 + 2);
  });

  it('trims from the end so backfill goes before any latest-week read', () => {
    const short = buildPlan(planInput({ budget: 10 }));
    const scheduled = short.requests.filter((request) => request.status === 'scheduled');
    expect(scheduled.every((request) => request.priority === 'latest')).toBe(true);
    // The 8-slug bulk read is split to the 5 units left; nothing after it runs.
    expect(short.scheduledCost).toBe(10);
    expect(short.trimmedCost).toBe(3 + 16 + 2);
    const bulkParts = short.requests.filter((request) => request.spec.type === 'bulk');
    expect(bulkParts.map((request) => [request.status, request.cost])).toEqual([
      ['scheduled', 5],
      ['trimmed', 3],
    ]);
    expect(
      bulkParts.flatMap((request) => (request.spec.type === 'bulk' ? request.spec.slugs : [])),
    ).toEqual(SLUGS);

    const partial = buildPlan(planInput({ budget: 18 }));
    const backfill = partial.requests.filter((request) => request.priority === 'backfill');
    expect(
      partial.requests
        .filter((r) => r.priority === 'latest')
        .every((r) => r.status === 'scheduled'),
    ).toBe(true);
    expect(backfill.filter((request) => request.status === 'scheduled')).toHaveLength(5);
    expect(
      partial.requests.filter((r) => r.priority === 'entity').every((r) => r.status === 'trimmed'),
    ).toBe(true);
  });

  it('schedules nothing on a KST Sunday unless forced', () => {
    expect(buildPlan(planInput({ isSunday: true })).scheduledCost).toBe(0);
    expect(buildPlan(planInput({ isSunday: true, force: true })).scheduledCost).toBeGreaterThan(0);
  });

  it('marks requests with unknown inputs as estimated stand-ins', () => {
    const plan = buildPlan(
      planInput({
        state: { ...KNOWN_STATE, questions: new Map([[CATEGORY, null]]), rankings: new Map() },
      }),
    );
    const pending = plan.requests.filter((request) => request.spec.type === 'pending');
    expect(pending.length).toBeGreaterThan(0);
    expect(pending.every((request) => request.estimated)).toBe(true);
    expect(formatPlan(plan)).toContain('~8');
  });

  it('computes the budget from the lower quota minus a 10% reserve, capped by max units', () => {
    expect(reserveOf({ remaining: 200, monthRemaining: 900 })).toEqual({
      remaining: 200,
      reserve: 20,
    });
    expect(reserveOf({ remaining: null, monthRemaining: null })).toEqual({
      remaining: null,
      reserve: 0,
    });
    expect(budgetOf({ remaining: 200, reserve: 20, maxUnits: null, spent: 0 })).toBe(180);
    expect(budgetOf({ remaining: 200, reserve: 20, maxUnits: 50, spent: 10 })).toBe(40);
    expect(budgetOf({ remaining: null, reserve: 0, maxUnits: null, spent: 0 })).toBeNull();
  });
});

describe('RawStoreWriter', () => {
  it('writes atomically and refuses a record that breaks the bundle schema', () => {
    const dir = tempDir();
    const writer = new RawStoreWriter(dir, () => MONDAY_RUN);
    writer.ensureBundle(LATEST_WEEK, 'run', '7.1');
    expect(() =>
      writer.upsertRecord(
        LATEST_WEEK,
        { section: 'globals' },
        { key: 'models', file: null, outcome: 'ok', meta: meta() },
      ),
    ).toThrow(/invalid bundle/);
    expect(readdirSync(join(dir, 'raw', LATEST_WEEK))).toEqual(['bundle.json']);
  });

  it('settles ok, missing and terminal failures only', () => {
    const record = (outcome: 'ok' | 'missing' | 'failed' | 'stale', errorCode: string | null) => ({
      key: 'k',
      file: outcome === 'ok' || outcome === 'stale' ? 'f' : null,
      outcome,
      meta: meta({ errorCode, staleAt: outcome === 'stale' ? '2026-12-14T00:00:00Z' : null }),
    });
    expect(isSettled(record('ok', null))).toBe(true);
    expect(isSettled(record('missing', null))).toBe(true);
    expect(isSettled(record('failed', 'WEEK_NOT_MEASURED'))).toBe(true);
    expect(isSettled(record('failed', 'UNAVAILABLE'))).toBe(false);
    expect(isSettled(record('stale', null))).toBe(false);
    expect(isSettled(undefined)).toBe(false);
  });

  it('keeps idAlias chains resolved to the final keeper', () => {
    const writer = new RawStoreWriter(tempDir(), () => MONDAY_RUN);
    writer.addAlias('a', 'b');
    writer.addAlias('b', 'c');
    writer.addAlias('x', 'a');
    expect(writer.idAlias()).toEqual({ a: 'c', b: 'c', x: 'c' });
  });

  it('writes no manifest until a week with category reads seals', () => {
    const dir = tempDir();
    const writer = new RawStoreWriter(dir, () => MONDAY_RUN);
    writer.ensureBundle('2026-12-06', 'run', '7.0');
    writer.sealIfComplete('2026-12-06', { globals: [], categories: {}, questionSlugs: [] });
    writer.updateManifest({ categories: [CATEGORY], newerRunWeek: null });
    expect(existsSync(join(dir, 'manifest.json'))).toBe(false);
  });

  it('refuses path segments that could escape the store', () => {
    expect(() => storeFiles.category(LATEST_WEEK, '../etc', 'rankings')).toThrow(/unsafe/);
    expect(() => storeFiles.weekQuestion(LATEST_WEEK, 'a/b')).toThrow(/unsafe/);
    expect(() => storeFiles.entity('../x')).toThrow(/invalid entity id/);
  });
});

describe('weeks', () => {
  it('knows KST Sundays and edition labels', () => {
    expect(isKstSunday(SUNDAY_NOON)).toBe(true);
    expect(isKstSunday(MONDAY_RUN)).toBe(false);
    // Saturday 23:30 UTC is Sunday 08:30 KST.
    expect(isKstSunday(new Date('2026-12-12T23:30:00Z'))).toBe(true);
    expect(kstSundayOnOrBefore(MONDAY_RUN)).toBe('2026-12-13');
    expect(editionLabelOf('2026-12-06')).toBe('2026년 12월 6일 에디션');
  });
});

describe('target run sanity (item 12)', () => {
  it('refuses a newest run with less than half the questions of the week before', () => {
    const runs = {
      meta: null,
      runs: [run('partial', '2026-12-20', 24), run('full', '2026-12-13', 2929)],
    } as RunsResponse;
    const choice = chooseTargetRun(runs);
    expect(choice.target?.runId).toBe('full');
    expect(choice.refused.map((refused) => refused.runId)).toEqual(['partial']);
    expect(pickTargetRun(runs)?.runId).toBe('full');

    const grown = {
      meta: null,
      runs: [run('a', '2026-12-20', 1500), run('b', '2026-12-13', 2929)],
    };
    expect(chooseTargetRun(grown as RunsResponse).refused).toEqual([]);
  });
});

describe('sealed weeks in the plan (item 6)', () => {
  it('lists requests into a sealed week as skipped and never schedules them', () => {
    const sealedBundle = (week: string) => ({
      schemaVersion: 1,
      week,
      runId: `run-${week}`,
      methodologyVersion: '7.1',
      globals: [],
      categories: {},
      questions: {},
      sealed: true,
      sealedAt: '2026-12-14T20:10:00.000Z',
    });
    const state: PlanningState = {
      ...KNOWN_STATE,
      bundles: new Map([
        [LATEST_WEEK, sealedBundle(LATEST_WEEK)],
        ['2026-12-06', sealedBundle('2026-12-06')],
      ]) as PlanningState['bundles'],
    };
    const plan = buildPlan(planInput({ state }));
    const sealedWeeks = new Set([LATEST_WEEK, '2026-12-06']);
    const intoSealed = plan.requests.filter(
      (request) => request.week !== null && sealedWeeks.has(request.week),
    );
    expect(intoSealed.length).toBeGreaterThan(0);
    expect(intoSealed.every((request) => request.status === 'skipped')).toBe(true);
    expect(plan.skippedCost).toBe(intoSealed.reduce((sum, request) => sum + request.cost, 0));
    // 2026-11-29 is not sealed, so its 8 reads and the 2 entity reads are still scheduled.
    expect(plan.scheduledCost).toBe(8 + 2);
    expect(formatPlan(plan)).toContain('skipped (sealed week)');
  });
});

describe('superseded weeks (item 5)', () => {
  const stale = '2026-12-07T06:30:00.000Z';

  function categoryRecord(kind: string, outcome: 'ok' | 'stale' | 'failed', errorCode = null) {
    return {
      key: `categories/${CATEGORY}/${kind}`,
      file: outcome === 'failed' ? null : `raw/2026-12-06/${CATEGORY}/${kind}.json`,
      outcome,
      meta: meta({ errorCode, staleAt: outcome === 'stale' ? stale : null }),
    };
  }

  it('drops unsettled global and category records of a non-target week, keeping questions', () => {
    const dir = tempDir();
    const writer = new RawStoreWriter(dir, () => MONDAY_RUN);
    const week = '2026-12-06';
    writer.ensureBundle(week, 'run', '7.0');
    writer.upsertRecord(
      week,
      { section: 'categories', categoryKey: CATEGORY },
      categoryRecord('rankings', 'ok'),
    );
    writer.upsertRecord(
      week,
      { section: 'categories', categoryKey: CATEGORY },
      categoryRecord('history', 'stale'),
    );
    writer.upsertRecord(
      week,
      { section: 'globals' },
      { key: 'models', file: null, outcome: 'failed', meta: meta({ errorCode: 'UNAVAILABLE' }) },
    );
    const questionRecord = {
      key: `questions/${SLUGS[0] ?? ''}/results?week=${week}`,
      file: null,
      outcome: 'failed' as const,
      meta: meta({ errorCode: 'UNAVAILABLE' }),
    };
    writer.upsertRecord(week, { section: 'questions', slug: SLUGS[0] ?? '' }, questionRecord);

    writer.dropUnsettledNonQuestionRecords(week);
    const bundle = writer.bundle(week);
    expect(bundle?.globals).toEqual([]);
    expect(bundle?.categories[CATEGORY]?.map((record) => record.key)).toEqual([
      `categories/${CATEGORY}/rankings`,
    ]);
    expect(bundle?.questions[SLUGS[0] ?? '']).toEqual(questionRecord);
  });

  it('deletes the files of dropped records unless a kept record still references them', () => {
    const dir = tempDir();
    const writer = new RawStoreWriter(dir, () => MONDAY_RUN);
    const week = '2026-12-06';
    writer.ensureBundle(week, 'run', '7.0');
    const slot = { section: 'categories', categoryKey: CATEGORY } as const;
    const keptFile = `raw/${week}/${CATEGORY}/rankings.json`;
    const kept = { ...categoryRecord('rankings', 'ok'), file: keptFile };
    writer.writeEnvelope(keptFile, kept.key, { data: {}, meta: kept.meta });
    writer.upsertRecord(week, slot, kept);
    // Points at the kept record's file, so dropping it must leave that file in place.
    writer.upsertRecord(week, slot, { ...categoryRecord('history', 'stale'), file: keptFile });
    const droppedFile = `raw/${week}/${CATEGORY}/questions.json`;
    const dropped = { ...categoryRecord('questions', 'stale'), file: droppedFile };
    writer.writeEnvelope(droppedFile, dropped.key, { data: {}, meta: dropped.meta });
    writer.upsertRecord(week, slot, dropped);
    const modelsFile = `raw/${week}/models.json`;
    const modelsMeta = meta({ staleAt: stale });
    writer.writeEnvelope(modelsFile, 'models', { data: {}, meta: modelsMeta });
    writer.upsertRecord(
      week,
      { section: 'globals' },
      { key: 'models', file: modelsFile, outcome: 'stale', meta: modelsMeta },
    );

    writer.dropUnsettledNonQuestionRecords(week);
    expect(writer.bundle(week)?.categories[CATEGORY]).toEqual([kept]);
    expect(existsSync(join(dir, keptFile))).toBe(true);
    expect(existsSync(join(dir, droppedFile))).toBe(false);
    expect(existsSync(join(dir, modelsFile))).toBe(false);
  });

  it('never makes a week with partial category reads the latest week', () => {
    const dir = tempDir();
    const writer = new RawStoreWriter(dir, () => MONDAY_RUN);
    const week = '2026-12-06';
    writer.ensureBundle(week, 'run', '7.0');
    writer.upsertRecord(
      week,
      { section: 'categories', categoryKey: CATEGORY },
      categoryRecord('rankings', 'ok'),
    );
    expect(writer.sealIfComplete(week, { globals: [], categories: {}, questionSlugs: [] })).toBe(
      true,
    );
    writer.updateManifest({ categories: [CATEGORY], newerRunWeek: null });
    expect(existsSync(join(dir, 'manifest.json'))).toBe(false);
  });

  it('lists what blocks a week, including required requests with no record', () => {
    const dir = tempDir();
    const writer = new RawStoreWriter(dir, () => MONDAY_RUN);
    const week = '2026-12-06';
    writer.ensureBundle(week, 'run', '7.0');
    writer.upsertRecord(
      week,
      { section: 'categories', categoryKey: CATEGORY },
      categoryRecord('history', 'stale'),
    );
    const bundle = writer.bundle(week);
    if (!bundle) throw new Error('bundle not written');
    expect(
      blockingRecords(bundle, {
        globals: ['models'],
        categories: { [CATEGORY]: [`categories/${CATEGORY}/history`] },
        questionSlugs: [],
      }),
    ).toEqual([
      { key: 'models', outcome: 'absent', errorCode: null },
      { key: `categories/${CATEGORY}/history`, outcome: 'stale', errorCode: null },
    ]);
  });
});

describe('entity files (item 2)', () => {
  it('writes no file for a 200 or 301 without a body, so the entity is read again', () => {
    const dir = tempDir();
    const writer = new RawStoreWriter(dir, () => MONDAY_RUN);
    const schemaMismatch = meta({ route: '/entities/abc', errorCode: 'SCHEMA_MISMATCH' });
    expect(writer.storeEntity('abc', { data: null, meta: schemaMismatch })).toBe(false);
    expect(
      writer.storeEntity('abc', { data: null, meta: { ...schemaMismatch, status: 301 } }),
    ).toBe(false);
    expect(writer.entityFile('abc')).toBeNull();
    expect(
      writer.storeEntity('gone', {
        data: null,
        meta: meta({ route: '/entities/gone', status: 410, errorCode: 'GONE' }),
      }),
    ).toBe(true);
  });
});
