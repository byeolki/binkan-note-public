import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DerivedSiteSchema } from '@contracts/index';
import { SITE_AUDIT_FIXTURE } from '@contracts/fixtures/audit';
import { disclosureWordLines, runDerive } from '../../scripts/derive.ts';
import {
  BRAND,
  LEAD,
  CATEGORY,
  SAMPLE_BRAND_HOSTS,
  WEEKS,
  sampleCurated,
  sampleSpec,
  writeStore,
} from './derive-store.ts';

const NOW = '2026-12-18T06:00:00Z';
let root: string;
let store: string;
let curated: string;
let brandHosts: string;

function baseArgs(dataDir = store): string[] {
  return ['--data-dir', dataDir, '--curated', curated, '--brand-hosts', brandHosts];
}

function args(out: string, extra: string[] = []): string[] {
  return [...baseArgs(), '--out', out, '--now', NOW, ...extra];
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

  it('defaults --out to derived/<latestWeek>/site.json and --now to the raw generatedAt', () => {
    const first = runDerive(baseArgs());
    expect(first.out).toBe(join(store, 'derived', '2026-12-13', 'site.json'));
    const text = readFileSync(first.out, 'utf8');
    const second = runDerive(baseArgs());
    expect(readFileSync(second.out, 'utf8')).toBe(text);
    expect(first.site.manifest.generatedAt).toBe('2026-12-14T00:00:00Z');
  });

  it('warns about covered brands without a brand-hosts entry and skipped shortlist entries', () => {
    const shortlist = join(root, 'curated-skip.json');
    writeFileSync(
      shortlist,
      JSON.stringify(
        sampleCurated({
          featuredShortlist: [
            { entityId: 'ent-not-covered', categoryKey: CATEGORY },
            { entityId: BRAND.id, categoryKey: CATEGORY },
          ],
        }),
      ),
    );
    const run = runDerive([
      ...args(join(root, 'out', 'warn.json')).map((a) => (a === curated ? shortlist : a)),
    ]);
    expect(run.warnings).toEqual([
      `featured shortlist entry ent-not-covered in ${CATEGORY} skipped: not_covered`,
      'covered brands without a brand-hosts entry: 라이벌커피 (ent-rival), 다른제과 (ent-other)',
    ]);
  });

  it('warns when the featured case passes only the possible tier', () => {
    const thin = join(root, 'store-thin');
    const kept = WEEKS.filter((w) => !['2026-11-22', '2026-11-29', '2026-12-06'].includes(w.week));
    writeStore(thin, { ...sampleSpec(), weeks: kept });
    const run = runDerive([...baseArgs(thin), '--out', join(root, 'out', 'thin.json')]);
    expect(run.site.featured.gate).toBe('possible');
    expect(run.warnings).toContain(
      `featured case ${BRAND.id} passed only the possible tier (no shortlist entry has three clear gaps)`,
    );
  });

  it('uses an empty brand-host map when the file is missing', () => {
    const out = join(root, 'out', 'no-hosts.json');
    const { site } = runDerive([
      ...args(out).slice(0, 4),
      '--brand-hosts',
      join(root, 'absent.json'),
      '--out',
      out,
    ]);
    expect(site.brands.every((brand) => brand.websiteHosts.length === 0)).toBe(true);
  });

  it('rejects a missing --data-dir', () => {
    expect(() => runDerive(['--out', join(root, 'x.json')])).toThrow(/usage/u);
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
    expect(run.stderr).toContain(`featured shortlist entry ${LEAD.id} in ${CATEGORY} skipped`);
  });
});

describe('disclosureWordLines', () => {
  it('logs every word mention with its question, surface and sentence', () => {
    const quote = '일부 추천 글은 쿠팡 파트너스 링크가 포함된 광고성 글입니다.';
    expect(disclosureWordLines(SITE_AUDIT_FIXTURE)).toEqual([
      `answer mentions '광고' (mattress-best-value, google/gemini-3-flash, sentence 4): ${quote}`,
      `answer mentions '파트너스' (mattress-best-value, google/gemini-3-flash, sentence 4): ${quote}`,
    ]);
  });

  it('logs nothing without an audit', () => {
    expect(disclosureWordLines(undefined)).toEqual([]);
  });
});
