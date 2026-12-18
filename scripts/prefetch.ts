/**
 * Prefetch CLI: reads the GenRank API into the raw store, or checks cited pages.
 *
 *   npm run prefetch -- --data-dir data [--max-units N] [--backfill-weeks 7] [--force]
 *   npm run prefetch -- --data-dir data --dry-run [--week YYYY-MM-DD] [--max-units N]
 *   npm run prefetch -- --data-dir data --page-check --site data/derived/<week>/site.json
 *
 * `--dry-run` prints the request plan with costs from what the store already holds and sends no
 * request at all. The API key is read from GENRANK_API_KEY and only for a real run.
 *
 * A real run writes one ledger line per HTTP request to `<data-dir>/ledger.jsonl`, prints what
 * keeps each unsealed week open (also to $GITHUB_STEP_SUMMARY when set) and exits non-zero when
 * the key was refused, the API was down, or the target week stayed open for a reason other than
 * quota.
 */
import { appendFileSync, readFileSync } from 'node:fs';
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
import { createGenRankClient, isKstSunday, type LedgerEntry } from '../src/genrank/index.ts';
import { pageTargetsFromSite, runPageChecks } from '../src/pipeline/pagecheck.ts';
import {
  DEFAULT_BACKFILL_WEEKS,
  buildPlan,
  completedRunsByWeek,
  formatPlan,
  pickTargetRun,
  type TargetRun,
} from '../src/pipeline/plan.ts';
import {
  formatPrefetchReport,
  prefetchExitCode,
  readPlanningState,
  runPrefetch,
} from '../src/pipeline/prefetch.ts';
import type { GenRankClientPort, MatchBrands } from '../src/pipeline/ports.ts';
import { RawStoreWriter } from '../src/pipeline/store-writer.ts';
import { addWeeks, kstSundayOnOrBefore } from '../src/pipeline/weeks.ts';

const DEFAULT_CURATED = 'config/curated.json';
const UNKNOWN_RUN = '(not read in a dry run)';

export interface CliDeps {
  now: () => Date;
  log: (line: string) => void;
  env: Readonly<Record<string, string | undefined>>;
  /** Builds the API client for a real run; defaults to `createGenRankClient` (src/genrank). */
  createClient?: (options: ClientOptions) => GenRankClientPort;
  /** The page-check matcher (src/analysis/mention.ts); absent until it is wired in. */
  matchBrands?: MatchBrands;
}

export interface ClientOptions {
  apiKey: string;
  /** Receives one entry per HTTP request the client sends, retries included. */
  ledger: (entry: LedgerEntry) => void;
}

function createRealClient({ apiKey, ledger }: ClientOptions): GenRankClientPort {
  return createGenRankClient({ apiKey, language: 'ko', ledger });
}

function readCurated(path: string): CuratedConfig {
  return CuratedConfigSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}

function positiveInt(value: string | undefined, flag: string): number | null {
  if (value === undefined) return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1)
    throw new Error(`${flag} needs a whole number of 1 or more`);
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
    throw new Error(
      'page check is unavailable: the brand matcher (src/analysis/mention.ts) is not wired into this script yet',
    );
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
      `fetched ${String(summary.byStatus.fetched)}, unreachable ${String(summary.byStatus.unreachable)}, policy ${String(summary.byStatus.not_checked)}; ` +
      `deferred ${String(summary.deferred)} (robots.txt unavailable)`,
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
  const createClient = deps.createClient ?? createRealClient;
  const client = createClient({
    apiKey,
    ledger: (entry) => {
      writer.appendLedger(entry);
    },
  });
  const summary = await runPrefetch({
    client,
    dataDir,
    curated,
    now: deps.now,
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    maxUnits,
    backfillWeeks,
    force: values.force,
  });
  const report = formatPrefetchReport(summary);
  for (const line of report) deps.log(line);
  const stepSummary = deps.env['GITHUB_STEP_SUMMARY'];
  if (stepSummary) appendFileSync(stepSummary, `${report.join('\n')}\n`);
  return prefetchExitCode(summary);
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
