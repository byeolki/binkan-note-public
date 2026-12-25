import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { loadDerivedSite } from '@contracts/load-derived-site.ts';
import { readVersionedJson } from '@contracts/read-json.ts';
import { ManifestSchema } from '@contracts/store-schemas.ts';
import type { DerivedSite, Worklist } from '@contracts/types.ts';
import { withPlainSentences } from './audit-text.ts';

// Built by `npm run derive` from the synthetic store in fixtures/snapshot/generate-store.ts.
const DEFAULT_SITE_JSON = 'fixtures/snapshot/site-derived.json';
// The store layout scripts/derive.ts writes: <DATA_DIR>/derived/<week>/site.json.
const MANIFEST_FILE = 'manifest.json';
const DERIVED_DIR = 'derived';
const SITE_FILE = 'site.json';

export type BuildEnv = Readonly<Record<string, string | undefined>>;

export type SiteSource =
  | { kind: 'site_json'; path: string }
  | { kind: 'data_dir'; path: string }
  | { kind: 'fixture'; path: string };

/**
 * Where the build reads its derived site: `SITE_JSON` if set; else, with `DATA_DIR` set, the
 * site derive wrote for the store's newest sealed week; else the fixture snapshot.
 *
 * @throws Error when `DATA_DIR` is set and its manifest or that week's site.json is missing or
 *   unreadable. A real-data build must never fall back to the fixture without saying so.
 */
export function siteSource(env: BuildEnv): SiteSource {
  const siteJson = env['SITE_JSON'];
  if (siteJson !== undefined) return { kind: 'site_json', path: siteJson };
  const dataDir = env['DATA_DIR'];
  if (dataDir === undefined) return { kind: 'fixture', path: DEFAULT_SITE_JSON };
  const week = newestSealedWeek(dataDir);
  const path = join(dataDir, DERIVED_DIR, week, SITE_FILE);
  if (!existsSync(path)) {
    throw new Error(
      `DATA_DIR is set but ${path} does not exist; run \`npm run derive -- --data-dir ${dataDir}\` first`,
    );
  }
  return { kind: 'data_dir', path };
}

function newestSealedWeek(dataDir: string): string {
  const manifestPath = join(dataDir, MANIFEST_FILE);
  let weeks: readonly string[];
  try {
    weeks = readVersionedJson(manifestPath, ManifestSchema).weeks;
  } catch (error) {
    throw new Error(`DATA_DIR is set but ${manifestPath} cannot be read`, { cause: error });
  }
  // `weeks` lists sealed weeks only, and ISO dates sort as strings.
  const newest = [...weeks].sort().at(-1);
  if (newest === undefined) {
    throw new Error(`DATA_DIR is set but ${manifestPath} lists no sealed week`);
  }
  return newest;
}

/**
 * Loads the derived site from `siteSource(env)`.
 *
 * @throws Error when a `DATA_DIR` site does not parse or is sample data, since `DATA_DIR` marks
 *   a build meant to publish live GenRank data.
 */
export function loadSite(env: BuildEnv): DerivedSite {
  const source = siteSource(env);
  if (source.kind !== 'data_dir') return loadDerivedSite(source.path);
  let site: DerivedSite;
  try {
    site = loadDerivedSite(source.path);
  } catch (error) {
    throw new Error(`DATA_DIR is set but ${source.path} does not parse`, { cause: error });
  }
  if (site.manifest.dataMode === 'sample') {
    throw new Error(`DATA_DIR is set but ${source.path} holds sample data (dataMode: 'sample')`);
  }
  return site;
}

let cachedSite: DerivedSite | undefined;

/**
 * The derived site the whole build renders, answer and pair sentences entity-decoded; see
 * `siteSource` for where it comes from.
 */
export function getSite(): DerivedSite {
  cachedSite ??= withPlainSentences(loadSite(process.env));
  return cachedSite;
}

export const ABOUT_PATH = '/about/';
export const STATUS_PATH = '/status/';
export const SEARCH_INDEX_PATH = '/search-index.json';

export function findWorklist(
  site: DerivedSite,
  entityId: string,
  categoryKey: string,
): Worklist | undefined {
  return site.worklists.find((w) => w.brand.id === entityId && w.category.key === categoryKey);
}
