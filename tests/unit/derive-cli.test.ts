import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DerivedSiteSchema } from '@contracts/index';
import { runDerive } from '../../scripts/derive.ts';
import {
  LEAD,
  CATEGORY,
  SAMPLE_BRAND_HOSTS,
  sampleCurated,
  sampleSpec,
  writeStore,
} from './derive-store.ts';

const NOW = '2026-12-18T06:00:00Z';
let root: string;
let store: string;
let curated: string;
let brandHosts: string;

function args(out: string, extra: string[] = []): string[] {
  return [
    '--data-dir',
    store,
    '--curated',
    curated,
    '--brand-hosts',
    brandHosts,
    '--out',
    out,
    '--now',
    NOW,
    ...extra,
  ];
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'bn-cli-'));
  store = join(root, 'store');
  writeStore(store, sampleSpec());
  curated = join(root, 'curated.json');
  writeFileSync(curated, JSON.stringify(sampleCurated()));
  brandHosts = join(root, 'brand-hosts.json');
  writeFileSync(brandHosts, JSON.stringify(SAMPLE_BRAND_HOSTS));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('scripts/derive.ts', () => {
  it('writes a valid site.json, byte-identical across runs', () => {
    const first = join(root, 'out', 'a', 'site.json');
    const second = join(root, 'out', 'b', 'site.json');
    runDerive(args(first));
    runDerive(args(second));
    const text = readFileSync(first, 'utf8');
    expect(readFileSync(second, 'utf8')).toBe(text);
    const site = DerivedSiteSchema.parse(JSON.parse(text));
    expect(site.manifest.generatedAt).toBe(NOW);
    expect(site.featured.gate).toBe('clear');
  });

  it('uses an empty brand-host map when the file is missing', () => {
    const out = join(root, 'out', 'no-hosts.json');
    const site = runDerive([
      ...args(out).slice(0, 4),
      '--brand-hosts',
      join(root, 'absent.json'),
      '--out',
      out,
    ]);
    expect(site.brands.every((brand) => brand.websiteHosts.length === 0)).toBe(true);
  });

  it('rejects a missing --out', () => {
    expect(() => runDerive(['--data-dir', store])).toThrow(/usage/u);
  });

  it('exits non-zero when the featured gate fails', () => {
    const failing = join(root, 'curated-failing.json');
    writeFileSync(
      failing,
      JSON.stringify(
        sampleCurated({ featuredShortlist: [{ entityId: LEAD.id, categoryKey: CATEGORY }] }),
      ),
    );
    const out = join(root, 'out', 'failing.json');
    const run = spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        'scripts/derive.ts',
        ...args(out).map((a) => (a === curated ? failing : a)),
      ],
      { encoding: 'utf8' },
    );
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('featured-case gate failed');
  });
});
