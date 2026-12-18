import { existsSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { EntityDetailResponseSchema, EntityRedirectSchema } from './api-schemas.ts';
import { entityKey, fileKeyOf } from './raw-keys.ts';
import { StoreFileError, readVersionedJson } from './read-json.ts';
import {
  EntityFileSchema,
  IdAliasFileSchema,
  ManifestSchema,
  RawResponseFileSchema,
  RawWeekBundleSchema,
  WeekStartSchema,
} from './store-schemas.ts';
import type {
  EntityId,
  RawRequestRecord,
  RawStore,
  RawWeekBundle,
  StoredEntity,
  WeekStart,
} from './types.ts';

// Real GenRank entity ids are UUIDs; this only guards the file path built from an id.
const ENTITY_ID_PATTERN = /^[A-Za-z0-9_-]+$/;
const HTTP_MOVED_PERMANENTLY = 301;

/** Resolves a store-relative path and refuses anything that would escape the store. */
function resolveInside(root: string, path: string): string {
  const target = resolve(root, path);
  const fromRoot = relative(root, target);
  if (fromRoot.startsWith('..') || isAbsolute(fromRoot)) {
    throw new Error(`${path}: path points outside the raw store ${root}`);
  }
  return target;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

function parseAt<T>(path: string, schema: { parse(x: unknown): T }, value: unknown): T {
  try {
    return schema.parse(value);
  } catch (error) {
    throw new StoreFileError(path, { cause: error });
  }
}

/**
 * Opens the raw store at `dir` read-only.
 *
 * Layout: `manifest.json`, `raw/{week}/bundle.json` with per-request files named by each
 * record's `file` (relative to `dir`), `raw/entities/{id}.json` and `raw/idAlias.json`.
 * The manifest and alias map are read eagerly; week bundles and response files on first use.
 * The manifest and bundles are returned deeply frozen.
 *
 * @throws SchemaVersionMismatchError when any file read carries another schemaVersion.
 * @throws StoreFileError when a file is missing, does not match its schema, or its envelope key
 *   does not match the record that points at it; for an entity file also when its status is not
 *   200, 301 or 410, or its body does not fit that status.
 * @throws Error from week() when a week listed in the manifest is not sealed.
 */
export function loadRaw(dir: string): RawStore {
  const root = resolve(dir);
  const manifest = deepFreeze(readVersionedJson(join(root, 'manifest.json'), ManifestSchema));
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
    const bundle = deepFreeze(readVersionedJson(path, RawWeekBundleSchema));
    if (bundle.week !== validWeek) {
      throw new Error(`${path}: bundle week ${bundle.week} does not match its folder ${validWeek}`);
    }
    if (manifest.weeks.includes(validWeek) && !bundle.sealed) {
      throw new Error(`${path}: week ${validWeek} is listed in the manifest but not sealed`);
    }
    bundles.set(validWeek, bundle);
    return bundle;
  }

  function read<T>(record: RawRequestRecord, schema: { parse(x: unknown): T }): T | null {
    if (record.file === null) return null;
    const path = resolveInside(root, record.file);
    const file = readVersionedJson(path, RawResponseFileSchema);
    const expectedKey = fileKeyOf(record.key);
    if (file.key !== expectedKey) {
      throw new StoreFileError(path, {
        cause: new Error(`file key ${file.key} does not match record key ${record.key}`),
      });
    }
    if (file.data === null) return null;
    return parseAt(path, schema, file.data);
  }

  function entity(id: EntityId): StoredEntity | null {
    if (!ENTITY_ID_PATTERN.test(id)) throw new Error(`invalid entity id: ${id}`);
    const path = join(root, 'raw', 'entities', `${id}.json`);
    if (!existsSync(path)) return null;
    const file = readVersionedJson(path, EntityFileSchema);
    if (file.key !== entityKey(id)) {
      throw new StoreFileError(path, {
        cause: new Error(`file key ${file.key} is not ${entityKey(id)}`),
      });
    }
    if (file.data === null) return { kind: 'gone', data: null, meta: file.meta };
    // The status picks the schema, so a 301 without a redirect body (or a 200 with one) fails.
    if (file.meta.status === HTTP_MOVED_PERMANENTLY) {
      return {
        kind: 'redirect',
        data: parseAt(path, EntityRedirectSchema, file.data),
        meta: file.meta,
      };
    }
    return {
      kind: 'detail',
      data: parseAt(path, EntityDetailResponseSchema, file.data),
      meta: file.meta,
    };
  }

  return {
    manifest: () => manifest,
    week,
    read,
    entity,
    idAlias: () => ({ ...aliases }),
  };
}
