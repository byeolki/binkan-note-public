import { manifestSchemaVersionOf, readVersionedJson } from './read-json.ts';
import { DerivedSiteSchema } from './store-schemas.ts';
import type { DerivedSite } from './types.ts';

/**
 * Reads and validates a derived `site.json`, the only data the site build consumes.
 *
 * @throws SchemaVersionMismatchError when `manifest.schemaVersion` differs.
 * @throws StoreFileError when the file is missing or does not match DerivedSite.
 */
export function loadDerivedSite(path: string): DerivedSite {
  return readVersionedJson(path, DerivedSiteSchema, manifestSchemaVersionOf);
}
