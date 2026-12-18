/**
 * Prefetch CLI: reads the GenRank API into the raw store, or checks cited pages.
 *
 *   npm run prefetch -- --data-dir data [--max-units N] [--backfill] [--backfill-weeks 7] [--force]
 *   npm run prefetch -- --data-dir data --dry-run [--week YYYY-MM-DD] [--max-units N]
 *   npm run prefetch -- --data-dir data --page-check --site data/derived/<week>/site.json
 *
 * `--dry-run` prints the request plan with costs from what the store already holds and sends no
 * request at all. The API key is read from GENRANK_API_KEY and only for a real run.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import {
  CuratedConfigSchema,
  RunsResponseSchema,
  findGlobalRecord,
  loadDerivedSite,
  type CuratedConfig,
  type WeekStart,
} from '../src/contracts/index.ts';
import { pageTargetsFromSite, runPageChecks } from '../src/pipeline/pagecheck.ts';
import {
  DEFAULT_BACKFILL_WEEKS,
  buildPlan,
  completedRunsByWeek,
  formatPlan,
  pickTargetRun,
  type TargetRun,
} from '../src/pipeline/plan.ts';
import { readPlanningState, runPrefetch } from '../src/pipeline/prefetch.ts';
import type { GenRankClientPort, MatchBrands } from '../src/pipeline/ports.ts';
import { RawStoreWriter } from '../src/pipeline/store-writer.ts';
import { addWeeks, isKstSunday, kstSundayOnOrBefore } from '../src/pipeline/weeks.ts';

const DEFAULT_CURATED = 'config/curated.json';
const UNKNOWN_RUN = '(not read in a dry run)';

export interface CliDeps {
  now: () => Date;
  log: (line: string) => void;
  env: Readonly<Record<string, string | undefined>>;
  /** Builds the API client for a real run; absent until the client module is wired in. */
  createClient?: (apiKey: string) => GenRankClientPort;
  /** The page-check matcher (src/analysis/mention.ts); absent until it is wired in. */
  matchBrands?: MatchBrands;
}

function readCurated(path: string): CuratedConfig {
  return CuratedConfigSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}

function positiveInt(value: string | undefined, flag: string): number | null {
  if (value === undefined) return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) throw new Error(`${flag} needs a whole number`);
  return parsed;
}

/** The newest stored /runs body tells the dry run which week and run it would target. */
function storedTarget(
  writer: RawStoreWriter,
): { target: TargetRun; runsByWeek: Map<WeekStart, TargetRun> } | null {
  for (const week of writer.bundleWeeks().reverse()) {
    const bundle = writer.bundle(week);
    const file = bundle && findGlobalRecord(bundle, 'runs')?.file;
    const runs = file ? writer.readData(file, RunsResponseSchema) : null;
    const target = runs && pickTargetRun(runs);
    if (runs && target) return { target, runsByWeek: completedRunsByWeek(runs) };
  }
  return null;
}

function dryRun(options: {
  writer: RawStoreWriter;
  curated: CuratedConfig;
  week: string | undefined;
  maxUnits: number | null;
  backfillWeeks: number;
  force: boolean;
  deps: CliDeps;
}): void {
  const { writer, curated, deps } = options;
  const now = deps.now();
  const stored = storedTarget(writer);
  const week = options.week ?? stored?.target.week ?? kstSundayOnOrBefore(now);
  const target =
    stored?.target.week === week ? stored.target : { week, runId: UNKNOWN_RUN, completedAt: null };
  // Without a stored /runs body, assume every backfill week had a run so its cost is listed.
  const runsByWeek =
    stored?.runsByWeek ??
    new Map(
      Array.from({ length: options.backfillWeeks + 1 }, (_, offset) => {
        const runWeek = addWeeks(week, -offset);
        return [runWeek, { week: runWeek, runId: UNKNOWN_RUN, completedAt: null }];
      }),
    );
  const plan = buildPlan({
    target,
    updatedSince: runsByWeek.get(addWeeks(week, -1))?.completedAt ?? null,
    runsByWeek,
    curated,
    state: readPlanningState(writer, curated, week),
    budget: options.maxUnits,
    backfillWeeks: options.backfillWeeks,
    now,
    isSunday: isKstSunday(now),
    force: options.force,
  });
  deps.log('dry run: no request is sent');
  deps.log(formatPlan(plan));
}

async function pageCheck(dataDir: string, sitePath: string, deps: CliDeps): Promise<void> {
  if (!deps.matchBrands) {
    throw new Error('page check needs the brand matcher from src/analysis/mention.ts');
  }
  const site = loadDerivedSite(sitePath);
  const targets = pageTargetsFromSite(site);
  const summary = await runPageChecks(targets, {
    dir: join(dataDir, 'pagecheck'),
    fetch: (input, init) => fetch(input, init),
    match: deps.matchBrands,
    now: deps.now,
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
  });
  deps.log(
    `page check: ${String(targets.length)} pages, ${String(summary.checked)} checked, ${String(summary.cached)} cached; ` +
      `fetched ${String(summary.byStatus.fetched)}, unreachable ${String(summary.byStatus.unreachable)}, policy ${String(summary.byStatus.not_checked)}`,
  );
}

export async function main(argv: readonly string[], deps: CliDeps): Promise<number> {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      'data-dir': { type: 'string', default: 'data' },
      curated: { type: 'string', default: DEFAULT_CURATED },
      'dry-run': { type: 'boolean', default: false },
      week: { type: 'string' },
      'max-units': { type: 'string' },
      backfill: { type: 'boolean', default: false },
      'backfill-weeks': { type: 'string' },
      force: { type: 'boolean', default: false },
      'page-check': { type: 'boolean', default: false },
      site: { type: 'string' },
    },
    strict: true,
  });
  const dataDir = resolve(values['data-dir']);
  if (values['page-check']) {
    if (values.site === undefined) throw new Error('--page-check needs --site <site.json>');
    await pageCheck(dataDir, values.site, deps);
    return 0;
  }
  const curated = readCurated(values.curated);
  const maxUnits = positiveInt(values['max-units'], '--max-units');
  const backfillWeeks =
    positiveInt(values['backfill-weeks'], '--backfill-weeks') ?? DEFAULT_BACKFILL_WEEKS;
  const writer = new RawStoreWriter(dataDir, deps.now);
  if (values['dry-run']) {
    dryRun({
      writer,
      curated,
      week: values.week,
      maxUnits,
      backfillWeeks,
      force: values.force,
      deps,
    });
    return 0;
  }
  const apiKey = deps.env['GENRANK_API_KEY'];
  if (!apiKey) throw new Error('GENRANK_API_KEY is not set');
  if (!deps.createClient) throw new Error('no GenRank client is wired into this script yet');
  const summary = await runPrefetch({
    client: deps.createClient(apiKey),
    dataDir,
    curated,
    now: deps.now,
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    maxUnits,
    backfillWeeks,
    backfill: values.backfill,
    force: values.force,
  });
  deps.log(
    `prefetch: ${summary.stop}; ${String(summary.calls)} calls, ${String(summary.unitsSpent)} units; ` +
      `target ${summary.target?.week ?? '-'}; sealed ${summary.sealedWeeks.join(', ') || '-'}`,
  );
  return summary.stop === 'runs_unavailable' ? 1 : 0;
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
