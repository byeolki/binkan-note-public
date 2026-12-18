import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ApiMeta, RunsResponse } from '../../src/contracts/index.ts';
import {
  budgetOf,
  buildPlan,
  formatPlan,
  pickTargetRun,
  reserveOf,
  type PlanInput,
  type PlanningState,
} from '../../src/pipeline/plan.ts';
import { RawStoreWriter, isSettled, storeFiles } from '../../src/pipeline/store-writer.ts';
import { editionLabelOf, isKstSunday, kstSundayOnOrBefore } from '../../src/pipeline/weeks.ts';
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
    expect(types.slice(0, 8)).toEqual([
      'latest:models',
      ...Array.from({ length: 6 }, () => 'latest:category'),
      'latest:bulk',
    ]);
    const backfillWeeks = new Set(
      plan.requests.filter((request) => request.priority === 'backfill').map((r) => r.week),
    );
    // 2026-11-22 is before the questions' first measured week.
    expect(backfillWeeks).toEqual(new Set(['2026-12-06', '2026-11-29']));
    expect(plan.requests.filter((request) => request.priority === 'entity')).toHaveLength(2);
    expect(plan.scheduledCost).toBe(1 + 6 + 8 + 16 + 2);
  });

  it('trims from the end so backfill goes before any latest-week read', () => {
    const short = buildPlan(planInput({ budget: 12 }));
    const scheduled = short.requests.filter((request) => request.status === 'scheduled');
    expect(scheduled.every((request) => request.priority === 'latest')).toBe(true);
    // The 8-slug bulk read does not fit, so nothing after it runs, not even 1-unit reads.
    expect(short.scheduledCost).toBe(7);
    expect(short.trimmedCost).toBe(8 + 16 + 2);

    const partial = buildPlan(planInput({ budget: 20 }));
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
