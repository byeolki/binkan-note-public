/**
 * Page audit CLI: fetches every page cited in one sealed edition and stores its audit under
 * `<data-dir>/pageaudit/{week}/`. Sends no GenRank request; page text is never written.
 *
 *   npm run pageaudit -- --data-dir data [--week YYYY-MM-DD] [--host-workers N] [--urls FILE]
 *
 * SITE_URL (the deployed site) is required: the user agent names its /about page. Re-running for
 * the same week resumes and keeps the records already stored for it. `--urls` names a file with
 * one cited URL per line; only those pages are fetched, and their stored records are replaced.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { WeekStartSchema, loadRaw } from '../src/contracts/index.ts';
import { AUDIT_DETECTORS } from '../src/pipeline/pageaudit-detectors.ts';
import {
  DEFAULT_HOST_WORKERS,
  auditEdition,
  formatPageAuditReport,
  type PageAuditDetectors,
} from '../src/pipeline/pageaudit.ts';
import type { FetchLike, Sleep } from '../src/pipeline/ports.ts';

export interface CliDeps {
  now: () => Date;
  log: (line: string) => void;
  env: Readonly<Record<string, string | undefined>>;
  fetch?: FetchLike;
  sleep?: Sleep;
  detectors?: PageAuditDetectors;
}

function timerSleep(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

/** One URL per line; blank lines and lines starting with `#` are skipped. */
export function readUrlList(file: string): string[] {
  const urls = readFileSync(file, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
  if (urls.length === 0) throw new Error(`${file} lists no URL`);
  return urls;
}

function positiveInt(value: string | undefined, flag: string): number | null {
  if (value === undefined) return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${flag} needs a whole number of 1 or more`);
  }
  return parsed;
}

export async function main(argv: readonly string[], deps: CliDeps): Promise<number> {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      'data-dir': { type: 'string', default: 'data' },
      week: { type: 'string' },
      'host-workers': { type: 'string' },
      urls: { type: 'string' },
    },
    strict: true,
  });
  const siteUrl = deps.env['SITE_URL'];
  if (!siteUrl) throw new Error('SITE_URL is not set; the user agent names its /about page');
  const dataDir = resolve(values['data-dir']);
  const week = values.week === undefined ? undefined : WeekStartSchema.parse(values.week);
  const result = await auditEdition({
    store: loadRaw(dataDir),
    dataDir,
    siteUrl,
    ...(week !== undefined && { week }),
    ...(values.urls !== undefined && { urls: readUrlList(values.urls) }),
    detectors: deps.detectors ?? AUDIT_DETECTORS,
    fetch: deps.fetch ?? ((input, init) => fetch(input, init)),
    now: deps.now,
    sleep: deps.sleep ?? timerSleep,
    hostWorkers: positiveInt(values['host-workers'], '--host-workers') ?? DEFAULT_HOST_WORKERS,
    log: deps.log,
  });
  const report = formatPageAuditReport(result);
  for (const line of report) deps.log(line);
  const stepSummary = deps.env['GITHUB_STEP_SUMMARY'];
  if (stepSummary) appendFileSync(stepSummary, `${report.join('\n')}\n`);
  return 0;
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  main(process.argv.slice(2), {
    now: () => new Date(),
    log: (line) => {
      console.log(line);
    },
    env: process.env,
  }).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    },
  );
}
