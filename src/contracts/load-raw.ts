import { existsSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { readVersionedJson } from './read-json.ts';
import {
  IdAliasFileSchema,
  ManifestSchema,
  RawResponseFileSchema,
  RawWeekBundleSchema,
  WeekStartSchema,
} from './store-schemas.ts';
import type { EntityId, RawRequestRecord, RawStore, RawWeekBundle, WeekStart } from './types.ts';

const ENTITY_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

/** Resolves a store-relative path and refuses anything that would escape the store. */
function resolveInside(root: string, path: string): string {
  const target = resolve(root, path);
  const fromRoot = relative(root, target);
  if (fromRoot.startsWith('..') || isAbsolute(fromRoot)) {
    throw new Error(`${path}: path points outside the raw store ${root}`);
  }
  return target;
}

/**
 * Opens the raw store at `dir` read-only.
 *
 * Layout: `manifest.json`, `raw/{week}/bundle.json` with per-request files named by each
 * record's `file` (relative to `dir`), `raw/entities/{id}.json` and `raw/idAlias.json`.
 * The manifest and alias map are read eagerly; week bundles and response files on first use.
 *
 * @throws SchemaVersionMismatchError when any file read carries another schemaVersion.
 * @throws StoreFileError when a file is missing or does not match its schema.
 */
export function loadRaw(dir: string): RawStore {
  const root = resolve(dir);
  const manifest = readVersionedJson(join(root, 'manifest.json'), ManifestSchema);
  const aliasPath = join(root, 'raw', 'idAlias.json');
  const aliases = existsSync(aliasPath)
    ? readVersionedJson(aliasPath, IdAliasFileSchema).aliases
    : {};
  const bundles = new Map<WeekStart, RawWeekBundle>();

  function week(weekStart: WeekStart): RawWeekBundle {
    const cached = bundles.get(weekStart);
    if (cached) return cached;
    const validWeek = WeekStartSchema.parse(weekStart);
    const path = join(root, 'raw', validWeek, 'bundle.json');
    const bundle = readVersionedJson(path, RawWeekBundleSchema);
    if (bundle.week !== validWeek) {
      throw new Error(`${path}: bundle week ${bundle.week} does not match its folder ${validWeek}`);
    }
    bundles.set(validWeek, bundle);
    return bundle;
  }

  function read<T>(record: RawRequestRecord, schema: { parse(x: unknown): T }): T | null {
    if (record.file === null) return null;
    const file = readVersionedJson(resolveInside(root, record.file), RawResponseFileSchema);
    if (file.data === null) return null;
    return schema.parse(file.data);
  }

  function entity(id: EntityId): unknown {
    if (!ENTITY_ID_PATTERN.test(id)) throw new Error(`invalid entity id: ${id}`);
    const path = join(root, 'raw', 'entities', `${id}.json`);
    if (!existsSync(path)) return null;
    return readVersionedJson(path, RawResponseFileSchema).data;
  }

  return {
    manifest: () => manifest,
    week,
    read,
    entity,
    idAlias: () => ({ ...aliases }),
  };
}
