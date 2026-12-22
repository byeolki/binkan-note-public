import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const RAW_FIXTURE = 'fixtures/raw';
export const SITE_FIXTURE = 'fixtures/snapshot/site.json';
export const DERIVED_SITE_FIXTURE = 'fixtures/snapshot/site-derived.json';
export const STALE_SITE_FIXTURE = 'fixtures/snapshot/site-stale.json';

export function readJsonFile(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** Copies the raw fixture store into a fresh temp dir so a test can corrupt it safely. */
export function copyRawFixture(): string {
  const dir = mkdtempSync(join(tmpdir(), 'bn-raw-'));
  cpSync(RAW_FIXTURE, dir, { recursive: true });
  return dir;
}

export function editJson(path: string, edit: (value: Record<string, unknown>) => void): void {
  const value = readJsonFile(path) as Record<string, unknown>;
  edit(value);
  writeFileSync(path, JSON.stringify(value));
}
