import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadSite, siteSource } from '../../src/components/site-data.ts';

const FIXTURE = 'fixtures/snapshot/site-derived.json';
const OLDER_WEEK = '2026-12-06';
const NEWER_WEEK = '2026-12-13';

interface SiteJson {
  manifest: { dataMode: string; weeks: string[]; latestWeek: string };
}

const sampleSite = JSON.parse(readFileSync(FIXTURE, 'utf8')) as SiteJson;
const liveSite: SiteJson = {
  ...sampleSite,
  manifest: { ...sampleSite.manifest, dataMode: 'live' },
};

let dataDir: string;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'site-source-'));
});

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

function writeJson(path: string, value: unknown): void {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, JSON.stringify(value));
}

/** A store manifest whose sealed weeks are listed out of order, to show the newest is picked. */
function writeManifest(): void {
  writeJson(join(dataDir, 'manifest.json'), {
    ...liveSite.manifest,
    weeks: [NEWER_WEEK, OLDER_WEEK],
    latestWeek: NEWER_WEEK,
    methodologyVersions: { [OLDER_WEEK]: 'v1', [NEWER_WEEK]: 'v1' },
  });
}

function sitePath(week: string): string {
  return join(dataDir, 'derived', week, 'site.json');
}

describe('build input (siteSource, loadSite)', () => {
  it('reads SITE_JSON first, even with DATA_DIR set', () => {
    expect(siteSource({ SITE_JSON: 'x/site.json', DATA_DIR: dataDir })).toEqual({
      kind: 'site_json',
      path: 'x/site.json',
    });
  });

  it('falls back to the fixture snapshot without SITE_JSON or DATA_DIR', () => {
    expect(siteSource({})).toEqual({ kind: 'fixture', path: FIXTURE });
    expect(loadSite({}).manifest.dataMode).toBe('sample');
  });

  it('reads the newest sealed week under DATA_DIR', () => {
    writeManifest();
    writeJson(sitePath(OLDER_WEEK), { broken: true });
    writeJson(sitePath(NEWER_WEEK), liveSite);
    expect(siteSource({ DATA_DIR: dataDir })).toEqual({
      kind: 'data_dir',
      path: sitePath(NEWER_WEEK),
    });
    expect(loadSite({ DATA_DIR: dataDir }).manifest.dataMode).toBe('live');
  });

  it('fails when DATA_DIR has no manifest', () => {
    expect(() => siteSource({ DATA_DIR: dataDir })).toThrow(/manifest\.json cannot be read/u);
  });

  it('fails when the manifest does not parse', () => {
    writeFileSync(join(dataDir, 'manifest.json'), '{ not json');
    expect(() => siteSource({ DATA_DIR: dataDir })).toThrow(/manifest\.json cannot be read/u);
  });

  // The schema requires latestWeek to be one of weeks, so an empty list never reaches the
  // "lists no sealed week" guard; it is reported as an unreadable manifest with that cause.
  it('fails on a manifest that lists no sealed week', () => {
    writeJson(join(dataDir, 'manifest.json'), {
      ...liveSite.manifest,
      weeks: [],
      methodologyVersions: {},
    });
    let thrown: unknown;
    try {
      siteSource({ DATA_DIR: dataDir });
    } catch (error) {
      thrown = error;
    }
    if (!(thrown instanceof Error)) throw new Error('siteSource did not throw an Error');
    expect(thrown.message).toMatch(/manifest\.json cannot be read/u);
    expect(String(thrown.cause)).toContain('latestWeek must be one of weeks');
  });

  it('fails instead of using the fixture when the week has no site.json', () => {
    writeManifest();
    writeJson(sitePath(OLDER_WEEK), liveSite);
    expect(() => loadSite({ DATA_DIR: dataDir })).toThrow(
      `DATA_DIR is set but ${sitePath(NEWER_WEEK)} does not exist`,
    );
  });

  it('fails when the site.json does not parse', () => {
    writeManifest();
    writeJson(sitePath(NEWER_WEEK), { ...liveSite, worklists: 'nope' });
    expect(() => loadSite({ DATA_DIR: dataDir })).toThrow(
      `DATA_DIR is set but ${sitePath(NEWER_WEEK)} does not parse`,
    );
  });

  it('fails when the DATA_DIR site is sample data', () => {
    writeManifest();
    writeJson(sitePath(NEWER_WEEK), sampleSite);
    expect(() => loadSite({ DATA_DIR: dataDir })).toThrow(/holds sample data/u);
  });
});
