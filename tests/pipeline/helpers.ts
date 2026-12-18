import { mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import type { CuratedConfig } from '../../src/contracts/index.ts';
import { runPrefetch, type PrefetchOptions } from '../../src/pipeline/prefetch.ts';
import { CATEGORY, FakeClient } from './fake-client.ts';

/** Monday 05:10 KST, the scheduled run time. */
export const MONDAY_RUN = new Date('2026-12-14T20:10:00.000Z');
/** Sunday 12:00 KST. */
export const SUNDAY_NOON = new Date('2026-12-13T03:00:00.000Z');

export const CURATED: CuratedConfig = {
  categories: [{ key: CATEGORY, nameKo: '카페', coveredTopN: 5 }],
  featuredShortlist: [],
  pageCheck: { topPagesPerGapQuestion: 5, reachThreshold: 0.4 },
};

export function tempDir(prefix = 'bn-pipeline-'): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function prefetch(
  client: FakeClient,
  dataDir: string,
  overrides: Partial<PrefetchOptions> = {},
) {
  const sleeps: number[] = [];
  const summary = runPrefetch({
    client,
    dataDir,
    curated: CURATED,
    now: () => MONDAY_RUN,
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
    maxUnits: null,
    backfillWeeks: 7,
    backfill: false,
    force: false,
    ...overrides,
  });
  return { summary, sleeps };
}

/** Every file under `dir`, relative to it. */
export function listFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (current: string) => {
    for (const name of readdirSync(current)) {
      const path = join(current, name);
      if (statSync(path).isDirectory()) walk(path);
      else out.push(relative(dir, path));
    }
  };
  walk(dir);
  return out.sort();
}

export function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}
