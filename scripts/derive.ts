// Builds site.json from the raw store: npm run derive -- --data-dir <store> --out <site.json>
// [--curated config/curated.json] [--brand-hosts config/brand-hosts.json] [--now <iso>]
// Makes no API calls; it reads the store, validates the result and writes one file.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import {
  BrandHostMapSchema,
  CuratedConfigSchema,
  DerivedSiteSchema,
  SCHEMA_VERSION,
  loadPageChecks,
  loadRaw,
  type BrandHostMap,
  type CuratedConfig,
  type DerivedSite,
} from '@contracts/index.ts';
import { readVersionedJson } from '@contracts/read-json.ts';
import { deriveSite } from '../src/analysis/derive.ts';

const DEFAULT_CURATED = 'config/curated.json';
const DEFAULT_BRAND_HOSTS = 'config/brand-hosts.json';
const PAGE_CHECK_DIR = 'pagecheck';

interface CliOptions {
  dataDir: string;
  curated: string;
  brandHosts: string;
  out: string;
  now: string;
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
  const out = values.out;
  if (dataDir === undefined || out === undefined) {
    throw new Error(
      'usage: derive --data-dir <store> --out <site.json> [--curated <path>] [--brand-hosts <path>] [--now <iso>]',
    );
  }
  const now = values.now ?? new Date().toISOString();
  if (Number.isNaN(Date.parse(now))) throw new Error(`--now is not an ISO time: ${now}`);
  return { dataDir, curated: values.curated, brandHosts: values['brand-hosts'], out, now };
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

/** Derives, validates and writes the site; returns it for callers that want to inspect it. */
export function runDerive(argv: readonly string[]): DerivedSite {
  const options = parseCli(argv);
  const site = deriveSite(
    {
      raw: loadRaw(options.dataDir),
      pageChecks: loadPageChecks(join(options.dataDir, PAGE_CHECK_DIR)),
      curated: readCurated(options.curated),
      brandHosts: readBrandHosts(options.brandHosts),
    },
    { generatedAt: options.now },
  );
  const valid = DerivedSiteSchema.parse(site);
  mkdirSync(dirname(options.out), { recursive: true });
  writeFileSync(options.out, `${JSON.stringify(valid, null, 2)}\n`);
  return valid;
}

function isMain(): boolean {
  const entry = process.argv[1];
  return entry !== undefined && pathToFileURL(entry).href === import.meta.url;
}

if (isMain()) {
  try {
    const site = runDerive(process.argv.slice(2));
    console.log(
      `derive: ${String(site.worklists.length)} worklists, featured ${site.featured.entityId} (${site.featured.gate}), page checks ${site.pageCheck.mode}`,
    );
  } catch (error) {
    console.error(`derive failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
