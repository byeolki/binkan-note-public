import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PageAuditSchema } from './audit-schemas.ts';
import { readVersionedJson } from './read-json.ts';
import type { PageAudit, PageAuditStore, WeekStart } from './types.ts';

/**
 * The form of a cited URL that names its audit file: parsed by WHATWG URL rules (lowercase scheme
 * and host, default port dropped) without the fragment, which never changes the fetched page.
 * A string that does not parse is kept as given, trimmed, since GenRank returns some such URLs.
 */
export function normalizeAuditUrl(url: string): string {
  try {
    const parsed = new URL(url.trim());
    parsed.hash = '';
    return parsed.toString();
  } catch (error) {
    if (error instanceof TypeError) return url.trim();
    throw error;
  }
}

/** File name of a page audit: the SHA-1 of the normalized cited URL. */
export function pageAuditFileName(url: string): string {
  return `${createHash('sha1').update(normalizeAuditUrl(url)).digest('hex')}.json`;
}

/** Path of a page audit inside the store's `pageaudit/` folder: `{week}/{sha1(normalizedUrl)}.json`. */
export function pageAuditPath(week: WeekStart, url: string): string {
  return `${week}/${pageAuditFileName(url)}`;
}

/**
 * Loads one edition's page audits from `{dir}/{week}/`, where `dir` is the store's `pageaudit/`
 * folder. A missing folder is an empty store, so the site still builds before the first crawl.
 *
 * @throws SchemaVersionMismatchError or StoreFileError for a bad record.
 * @throws Error when a record's file name is not `pageAuditFileName(url)` or its week is not
 *   `week`, either of which would let two files describe the same page.
 */
export function loadPageAudits(dir: string, week: WeekStart): PageAuditStore {
  const weekDir = join(dir, week);
  const byUrl = new Map<string, PageAudit>();
  if (existsSync(weekDir)) {
    const files = readdirSync(weekDir)
      .filter((name) => name.endsWith('.json'))
      .sort();
    for (const name of files) {
      const path = join(weekDir, name);
      const audit = readVersionedJson(path, PageAuditSchema);
      if (name !== pageAuditFileName(audit.url)) {
        throw new Error(`${path}: file name must be ${pageAuditFileName(audit.url)}`);
      }
      if (audit.week !== week) throw new Error(`${path}: week ${audit.week} is not ${week}`);
      byUrl.set(normalizeAuditUrl(audit.url), audit);
    }
  }
  const audits = Object.freeze([...byUrl.values()]);
  return {
    week,
    get: (url) => byUrl.get(normalizeAuditUrl(url)) ?? null,
    all: () => audits,
  };
}
