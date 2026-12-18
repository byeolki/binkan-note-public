import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { afterEach, describe, expect, it } from 'vitest';
import { runDerive } from '../../scripts/derive.ts';
import { SNAPSHOT_NOW, writeSnapshotInputs } from '../../fixtures/snapshot/generate-store.ts';

const SNAPSHOT = 'fixtures/snapshot/site-derived.json';

describe('derived site snapshot', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('regenerates byte for byte from the generator and npm run derive', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bn-snapshot-'));
    dirs.push(dir);
    writeSnapshotInputs(dir);
    const out = join(dir, 'site.json');
    runDerive([
      '--data-dir',
      join(dir, 'store'),
      '--curated',
      join(dir, 'curated.json'),
      '--brand-hosts',
      join(dir, 'brand-hosts.json'),
      '--now',
      SNAPSHOT_NOW,
      '--out',
      out,
    ]);
    const options = (await resolveConfig(SNAPSHOT)) ?? {};
    const regenerated = await format(readFileSync(out, 'utf8'), { ...options, filepath: SNAPSHOT });
    expect(regenerated).toBe(readFileSync(SNAPSHOT, 'utf8'));
  });
});
