import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, statSync } from 'node:fs';
import { dirname } from 'node:path';

/*
 * Every `astro build` in this checkout writes its prerender chunks to the same .astro/ directory,
 * so two specs building fixture variants at once delete each other's chunks. Test builds take
 * this lock (an atomic mkdir) and run one at a time.
 */

// Under node_modules/.cache, which git already ignores.
const LOCK_DIR = 'node_modules/.cache/astro-test-build.lock';
const POLL_MS = 200;
// A lock older than any real build was left by a killed run and is taken over.
const STALE_LOCK_MS = 5 * 60_000;
const sleepCell = new Int32Array(new SharedArrayBuffer(4));

function sleep(ms: number): void {
  Atomics.wait(sleepCell, 0, 0, ms);
}

function acquire(): void {
  mkdirSync(dirname(LOCK_DIR), { recursive: true });
  for (;;) {
    try {
      mkdirSync(LOCK_DIR);
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const lockedAt = statSync(LOCK_DIR, { throwIfNoEntry: false })?.mtimeMs ?? Date.now();
      if (Date.now() - lockedAt > STALE_LOCK_MS) {
        rmSync(LOCK_DIR, { recursive: true, force: true });
        continue;
      }
      sleep(POLL_MS);
    }
  }
}

/** Builds the site from `siteJson` into `outDir`, one test build at a time. */
export function buildSite(siteJson: string, outDir: string): void {
  acquire();
  try {
    execFileSync('npx', ['astro', 'build', '--outDir', outDir], {
      env: { ...process.env, SITE_JSON: siteJson },
      stdio: 'pipe',
    });
  } finally {
    rmSync(LOCK_DIR, { recursive: true, force: true });
  }
}
