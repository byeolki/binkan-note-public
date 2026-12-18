import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readVersionedJson } from './read-json.ts';
import { PageCheckRecordSchema } from './store-schemas.ts';
import type { PageCheckRecord, PageCheckStore } from './types.ts';

/**
 * Loads every `*.json` page-check record in `dir` (the store's `pagecheck/` folder).
 * A missing folder is an empty store: page checks are optional input to the analysis.
 *
 * @throws SchemaVersionMismatchError or StoreFileError for a bad record.
 * @throws Error when two records describe the same URL.
 */
export function loadPageChecks(dir: string): PageCheckStore {
  const byUrl = new Map<string, PageCheckRecord>();
  if (existsSync(dir)) {
    const files = readdirSync(dir)
      .filter((name) => name.endsWith('.json'))
      .sort();
    for (const name of files) {
      const record = readVersionedJson(join(dir, name), PageCheckRecordSchema);
      if (byUrl.has(record.url)) throw new Error(`${dir}: duplicate page check for ${record.url}`);
      byUrl.set(record.url, record);
    }
  }
  const records = Object.freeze([...byUrl.values()]);
  return {
    get: (url) => byUrl.get(url) ?? null,
    all: () => records,
  };
}
