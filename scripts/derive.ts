// Builds site.json from the raw store: npm run derive -- --data-dir <store> [--out <site.json>]
// [--curated config/curated.json] [--brand-hosts config/brand-hosts.json] [--now <iso>]
// --out defaults to <store>/derived/<latestWeek>/site.json and --now to the raw manifest's
// generatedAt, so two runs on one store write the same bytes. Makes no API calls; it reads the
// store (raw answers, page checks and the page audits under <store>/pageaudit/ for the latest
// edition and the one before it), validates the result and writes one file.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import {
  BrandHostMapSchema,
  CuratedConfigSchema,
  DerivedSiteSchema,
  SCHEMA_VERSION,
  loadPageAudits,
  loadPageChecks,
  loadRaw,
  type BrandHostMap,
  type CuratedConfig,
  type DeriveInputs,
  type DerivedSite,
  type PageAuditStore,
  type RawStore,
  type SiteAudit,
} from '@contracts/index.ts';
import { readVersionedJson } from '@contracts/read-json.ts';
import { deriveSite, type DeriveOptions } from '../src/analysis/derive.ts';
import { FeaturedGateError, type FeaturedSkipLog } from '../src/analysis/featured.ts';
import { consecutiveWeeks } from '../src/analysis/raw-view.ts';

const DEFAULT_CURATED = 'config/curated.json';
const DEFAULT_BRAND_HOSTS = 'config/brand-hosts.json';
const PAGE_CHECK_DIR = 'pagecheck';
const PAGE_AUDIT_DIR = 'pageaudit';
const DERIVED_DIR = 'derived';
const SITE_FILE = 'site.json';

interface CliOptions {
  dataDir: string;
  curated: string;
  brandHosts: string;
  out: string | undefined;
  now: string | undefined;
}

function parseCli(argv: readonly string[]): CliOptions {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      'data-dir': { type: 'string' },
      curated: { type: 'string', default: DEFAULT_CURATED },
      'brand-hosts': { type: 'string', default: DEFAULT_BRAND_HOSTS },
      out: { type: 'string' },
      now: { type: 'string' },
    },
    strict: true,
  });
  const dataDir = values['data-dir'];
  if (dataDir === undefined) {
    throw new Error(
      'usage: derive --data-dir <store> [--out <site.json>] [--curated <path>] [--brand-hosts <path>] [--now <iso>]',
    );
  }
  const now = values.now;
  if (now !== undefined && Number.isNaN(Date.parse(now))) {
    throw new Error(`--now is not an ISO time: ${now}`);
  }
  return {
    dataDir,
    curated: values.curated,
    brandHosts: values['brand-hosts'],
    out: values.out,
    now,
  };
}

function readCurated(path: string): CuratedConfig {
  return CuratedConfigSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}

function readBrandHosts(path: string): BrandHostMap {
  if (!existsSync(path)) {
    console.warn(`warning: ${path} not found; no brand has own-site hosts (rule 1 never fires)`);
    return { schemaVersion: SCHEMA_VERSION, brands: {} };
  }
  return readVersionedJson(path, BrandHostMapSchema);
}

/** Covered brands without a brand-hosts entry: their own site cannot be recognised (rule 1). */
export function brandsWithoutHosts(site: DerivedSite, brandHosts: BrandHostMap): string[] {
  return site.brands
    .filter((brand) => brandHosts.brands[brand.id] === undefined)
    .map((brand) => `${brand.name} (${brand.id})`);
}

/**
 * One line per answer whose `disclosureTold` is set, naming the question, surface and sentence,
 * so every unattended refresh logs the sentences behind the told count and a misfire of the
 * phrase rule shows up in the run log.
 */
export function disclosureTellLines(audit: SiteAudit | undefined): string[] {
  if (audit === undefined) return [];
  return audit.questions.flatMap((question) =>
    question.answers.flatMap((answer) => {
      const told = answer.disclosureTold;
      if (told === null) return [];
      return [
        `answer tells a paid source (${question.questionSlug}, ${answer.surfaceId}, sentence ${String(told.sentenceIndex)}): ${told.quote}`,
      ];
    }),
  );
}

export interface DeriveRun {
  site: DerivedSite;
  /** Where site.json was written. */
  out: string;
  /** Lines worth a reader's attention; the CLI prints them as warnings. */
  warnings: string[];
}

/**
 * Runs `deriveSite`, collecting the featured shortlist entries the gate skipped and the cited
 * URLs it could not parse; a failed gate's error lists the skipped entries too, since no warnings
 * are printed then.
 */
function deriveWithSkipLog(
  inputs: DeriveInputs,
  options: DeriveOptions,
): { site: DerivedSite; skipped: string[]; unparsable: string[]; unplaced: string[] } {
  const skipped: string[] = [];
  const unparsable: string[] = [];
  const unplaced: string[] = [];
  const onUnplacedPair = (message: string): void => {
    unplaced.push(message);
  };
  const onUnparsableUrl = (maskedUrl: string): void => {
    unparsable.push(
      `cited URL could not be parsed; only JWT-like parameters were dropped: ${maskedUrl}`,
    );
  };
  const onFeaturedSkip: FeaturedSkipLog = (entry, reason) => {
    skipped.push(
      `featured shortlist entry ${entry.entityId} in ${entry.categoryKey} skipped: ${reason}`,
    );
  };
  try {
    return {
      site: deriveSite(inputs, { ...options, onFeaturedSkip, onUnparsableUrl, onUnplacedPair }),
      skipped,
      unparsable,
      unplaced,
    };
  } catch (error) {
    if (!(error instanceof FeaturedGateError) || skipped.length === 0) throw error;
    throw new Error(`${error.message}; ${skipped.join('; ')}`, { cause: error });
  }
}

/** Page audits of the raw store's latest edition and of the week before it. */
function readPageAudits(
  dataDir: string,
  raw: RawStore,
): { current: PageAuditStore; previous: PageAuditStore } {
  const dir = join(dataDir, PAGE_AUDIT_DIR);
  const [previousWeek, latestWeek] = consecutiveWeeks(raw.manifest().latestWeek, 2);
  if (previousWeek === undefined || latestWeek === undefined) {
    throw new Error('could not compute the previous edition week');
  }
  return { current: loadPageAudits(dir, latestWeek), previous: loadPageAudits(dir, previousWeek) };
}

/** Derives, validates and writes the site; returns it with the warnings for the caller to print. */
export function runDerive(argv: readonly string[]): DeriveRun {
  const options = parseCli(argv);
  const raw = loadRaw(options.dataDir);
  const brandHosts = readBrandHosts(options.brandHosts);
  const pageAudits = readPageAudits(options.dataDir, raw);
  const { site, skipped, unparsable, unplaced } = deriveWithSkipLog(
    {
      raw,
      pageChecks: loadPageChecks(join(options.dataDir, PAGE_CHECK_DIR)),
      curated: readCurated(options.curated),
      brandHosts,
    },
    options.now === undefined ? { pageAudits } : { generatedAt: options.now, pageAudits },
  );
  const valid = DerivedSiteSchema.parse(site);
  const warnings = [...unparsable, ...skipped, ...unplaced];
  if (valid.featured.gate === 'possible') {
    warnings.push(
      `featured case ${valid.featured.entityId} passed only the possible tier (no shortlist entry has three clear gaps)`,
    );
  }
  const missingHosts = brandsWithoutHosts(valid, brandHosts);
  if (missingHosts.length > 0) {
    warnings.push(`covered brands without a brand-hosts entry: ${missingHosts.join(', ')}`);
  }
  warnings.push(...disclosureTellLines(valid.audit));
  const out =
    options.out ?? join(options.dataDir, DERIVED_DIR, valid.manifest.latestWeek, SITE_FILE);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(valid, null, 2)}\n`);
  return { site: valid, out, warnings };
}

function auditSummary(site: DerivedSite): string {
  if (site.audit === undefined) return 'no page audits';
  const { headline, questions } = site.audit;
  const { k, n } = headline.answersCitingDisclosed;
  return `audit ${String(questions.length)} questions, ${String(k)}/${String(n)} answers citing a disclosed page, ${String(headline.copiedPairs.total)} pairs`;
}

function isMain(): boolean {
  const entry = process.argv[1];
  return entry !== undefined && pathToFileURL(entry).href === import.meta.url;
}

if (isMain()) {
  try {
    const { site, out, warnings } = runDerive(process.argv.slice(2));
    for (const warning of warnings) console.warn(`warning: ${warning}`);
    console.log(
      `derive: ${String(site.worklists.length)} worklists, featured ${site.featured.entityId} (${site.featured.gate}), page checks ${site.pageCheck.mode}, ${auditSummary(site)}, wrote ${out}`,
    );
  } catch (error) {
    console.error(`derive failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
