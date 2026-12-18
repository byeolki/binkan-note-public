import { readFileSync } from 'node:fs';
import { SCHEMA_VERSION } from './types.ts';

/** Thrown when a stored file was written under a different contract version. */
export class SchemaVersionMismatchError extends Error {
  constructor(
    readonly path: string,
    readonly found: unknown,
  ) {
    super(`${path}: schemaVersion ${String(found)} does not match ${String(SCHEMA_VERSION)}`);
    this.name = 'SchemaVersionMismatchError';
  }
}

/** Thrown when a stored file cannot be read or does not match its schema. */
export class StoreFileError extends Error {
  constructor(
    readonly path: string,
    options: { cause: unknown },
  ) {
    super(
      `${path}: ${options.cause instanceof Error ? options.cause.message : String(options.cause)}`,
      options,
    );
    this.name = 'StoreFileError';
  }
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new StoreFileError(path, { cause: error });
  }
}

function schemaVersionOf(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || !('schemaVersion' in value)) return undefined;
  return value.schemaVersion;
}

/**
 * Reads a JSON file, checks its top-level `schemaVersion` (or `manifest.schemaVersion` for a
 * derived site) before anything else so a version bump fails with a clear error, then parses it.
 */
export function readVersionedJson<T>(
  path: string,
  schema: { parse(x: unknown): T },
  versionOf: (value: unknown) => unknown = schemaVersionOf,
): T {
  const value = readJson(path);
  const found = versionOf(value);
  if (found !== SCHEMA_VERSION) throw new SchemaVersionMismatchError(path, found);
  try {
    return schema.parse(value);
  } catch (error) {
    throw new StoreFileError(path, { cause: error });
  }
}

export function manifestSchemaVersionOf(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || !('manifest' in value)) return undefined;
  return schemaVersionOf(value.manifest);
}
