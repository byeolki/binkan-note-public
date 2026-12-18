/**
 * Writes the raw store that `loadRaw` reads. Every file is validated against its contract schema
 * before it is written, and written atomically (temp file + rename), so a crash never leaves a
 * half-written file and a run can resume from whatever is on disk.
 */
import { createHash, randomBytes } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import {
  EntityFileSchema,
  IdAliasFileSchema,
  ManifestSchema,
  RawResponseFileSchema,
  RawWeekBundleSchema,
  SCHEMA_VERSION,
  TERMINAL_ERROR_CODES,
  bulkQuestionKey,
  entityKey,
  type ApiMeta,
  type ApiResult,
  type EntityId,
  type Manifest,
  type Provenance,
  type RawRequestRecord,
  type RawResponseFile,
  type RawWeekBundle,
  type WeekStart,
} from '../contracts/index.ts';
import { readVersionedJson } from '../contracts/read-json.ts';
import type { Clock } from './ports.ts';
import { editionLabelOf } from './weeks.ts';

/** Placeholder until a stored response tells the week's methodology; a week never seals with it. */
export const UNKNOWN_METHODOLOGY = 'unknown';

const SAFE_SEGMENT = /^[a-z0-9][a-z0-9-]*$/;
const ENTITY_ID = /^[A-Za-z0-9_-]+$/;
const HTTP_OK = 200;
const HTTP_MOVED_PERMANENTLY = 301;
const HTTP_GONE = 410;
const GONE_ERROR_CODE = 'GONE';
const TERMINAL_CODES: readonly (string | null)[] = TERMINAL_ERROR_CODES;
const BULK_FILE_HASH_LENGTH = 12;

/** Where a record sits inside a week bundle. */
export type RecordSlot =
  | { section: 'globals' }
  | { section: 'categories'; categoryKey: string }
  | { section: 'questions'; slug: string };

/** The requests a week needs before it can seal (design 2.2). */
export interface WeekRequirements {
  globals: readonly string[];
  categories: Readonly<Record<string, readonly string[]>>;
  questionSlugs: readonly string[];
}

/** Throws unless `segment` is safe to use as one path segment. */
export function assertSafeSegment(segment: string, what: string): string {
  if (!SAFE_SEGMENT.test(segment)) throw new Error(`unsafe ${what} for a store path: ${segment}`);
  return segment;
}

function assertEntityId(id: EntityId): EntityId {
  if (!ENTITY_ID.test(id)) throw new Error(`invalid entity id: ${id}`);
  return id;
}

/**
 * A record is settled when a later run has nothing left to fetch for it: a body (`ok`), an
 * explicit `missing`, or a failure no retry this week can fix. `stale` and other failures are
 * refetched on the next run.
 */
export function isSettled(record: RawRequestRecord | undefined | null): boolean {
  if (!record) return false;
  if (record.outcome === 'ok' || record.outcome === 'missing') return true;
  if (record.outcome === 'not_modified') return true;
  return record.outcome === 'failed' && TERMINAL_CODES.includes(record.meta.errorCode);
}

export function outcomeOf(result: ApiResult<unknown>): RawRequestRecord['outcome'] {
  if (result.data === null) return 'failed';
  return result.meta.staleAt === null ? 'ok' : 'stale';
}

export function writeJsonAtomic(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.tmp-${String(process.pid)}-${randomBytes(4).toString('hex')}`;
  writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(temp, path);
}

function validated<T>(schema: { parse(x: unknown): T }, value: unknown, what: string): T {
  try {
    return schema.parse(value);
  } catch (error) {
    throw new Error(`refusing to write an invalid ${what}`, { cause: error });
  }
}

/** Store-relative file names, one per (week, request). */
export const storeFiles = {
  global: (week: WeekStart, kind: string) => `raw/${week}/${assertSafeSegment(kind, 'kind')}.json`,
  category: (week: WeekStart, categoryKey: string, kind: string) =>
    `raw/${week}/${assertSafeSegment(categoryKey, 'category key')}/${assertSafeSegment(kind, 'kind')}.json`,
  /** Bulk reads differ by slug set and `updated_since`, so the name carries a hash of both. */
  bulk: (week: WeekStart, slugs: readonly string[], updatedSince: string | null) => {
    const hash = createHash('sha1')
      .update(JSON.stringify([[...slugs].sort(), updatedSince]))
      .digest('hex')
      .slice(0, BULK_FILE_HASH_LENGTH);
    return `raw/${week}/questions-results-${hash}.json`;
  },
  weekQuestion: (week: WeekStart, slug: string) =>
    `raw/${week}/questions/${assertSafeSegment(slug, 'question slug')}.json`,
  entity: (id: EntityId) => `raw/entities/${assertEntityId(id)}.json`,
};

function routeGroup(route: string): string {
  if (route.startsWith('/categories/')) return '/categories/{key}/*';
  if (route === '/questions/results') return route;
  if (/^\/questions\/[^/]+\/results$/.test(route)) return '/questions/{slug}/results';
  if (route.startsWith('/entities/')) return '/entities/{id}';
  return route;
}

export class RawStoreWriter {
  constructor(
    readonly dir: string,
    private readonly now: Clock,
  ) {}

  private path(file: string): string {
    return join(this.dir, file);
  }

  private bundlePath(week: WeekStart): string {
    return this.path(`raw/${week}/bundle.json`);
  }

  bundle(week: WeekStart): RawWeekBundle | null {
    const path = this.bundlePath(week);
    return existsSync(path) ? readVersionedJson(path, RawWeekBundleSchema) : null;
  }

  /** Weeks that have a bundle on disk, oldest first. */
  bundleWeeks(): WeekStart[] {
    const rawDir = this.path('raw');
    if (!existsSync(rawDir)) return [];
    return readdirSync(rawDir)
      .filter((name) => /^\d{4}-\d{2}-\d{2}$/.test(name) && existsSync(this.bundlePath(name)))
      .sort();
  }

  private writeBundle(bundle: RawWeekBundle): void {
    writeJsonAtomic(
      this.bundlePath(bundle.week),
      validated(RawWeekBundleSchema, bundle, `bundle for ${bundle.week}`),
    );
  }

  /** Returns the week's bundle, creating an empty unsealed one when none exists. */
  ensureBundle(week: WeekStart, runId: string, methodologyVersion: string): RawWeekBundle {
    const existing = this.bundle(week);
    if (existing) return existing;
    const bundle: RawWeekBundle = {
      schemaVersion: SCHEMA_VERSION,
      week,
      runId,
      methodologyVersion,
      globals: [],
      categories: {},
      questions: {},
      sealed: false,
      sealedAt: null,
    };
    this.writeBundle(bundle);
    return bundle;
  }

  /** Replaces the placeholder methodology once a stored response states it. */
  noteMethodology(week: WeekStart, methodologyVersion: string | null | undefined): void {
    const bundle = this.bundle(week);
    if (!bundle || !methodologyVersion || bundle.methodologyVersion === methodologyVersion) return;
    if (bundle.sealed) return;
    this.writeBundle({ ...bundle, methodologyVersion });
  }

  envelope(file: string): RawResponseFile | null {
    const path = this.path(file);
    return existsSync(path) ? readVersionedJson(path, RawResponseFileSchema) : null;
  }

  /** The parsed body of a stored file, or null when the file or its body is absent. */
  readData<T>(file: string, schema: { parse(x: unknown): T }): T | null {
    const envelope = this.envelope(file);
    if (envelope === null || envelope.data === null) return null;
    return schema.parse(envelope.data);
  }

  /** Writes one response envelope; `key` is the envelope key (raw-keys.ts). */
  writeEnvelope(file: string, key: string, result: ApiResult<unknown>): void {
    const envelope: RawResponseFile = {
      schemaVersion: SCHEMA_VERSION,
      key,
      meta: result.meta,
      data: result.data,
    };
    writeJsonAtomic(this.path(file), validated(RawResponseFileSchema, envelope, file));
  }

  upsertRecord(week: WeekStart, slot: RecordSlot, record: RawRequestRecord): void {
    const bundle = this.bundle(week);
    if (!bundle) throw new Error(`no bundle for week ${week}; call ensureBundle first`);
    if (bundle.sealed) throw new Error(`week ${week} is sealed; records cannot change`);
    const replace = (records: readonly RawRequestRecord[]) => [
      ...records.filter((existing) => existing.key !== record.key),
      record,
    ];
    if (slot.section === 'globals') {
      this.writeBundle({ ...bundle, globals: replace(bundle.globals) });
    } else if (slot.section === 'categories') {
      const records = bundle.categories[slot.categoryKey] ?? [];
      this.writeBundle({
        ...bundle,
        categories: { ...bundle.categories, [slot.categoryKey]: replace(records) },
      });
    } else {
      this.writeBundle({ ...bundle, questions: { ...bundle.questions, [slot.slug]: record } });
    }
  }

  /**
   * Stores one response: the body file for `ok`/`stale`, then the record. A failed response has
   * no file, so a stored body from an earlier attempt is left alone.
   */
  storeResponse(
    week: WeekStart,
    slot: RecordSlot,
    key: string,
    file: string,
    result: ApiResult<unknown>,
  ): RawRequestRecord {
    const outcome = outcomeOf(result);
    if (outcome !== 'failed') this.writeEnvelope(file, key, result);
    const record: RawRequestRecord = {
      key,
      file: outcome === 'failed' ? null : file,
      outcome,
      meta: result.meta,
    };
    this.upsertRecord(week, slot, record);
    return record;
  }

  recordMissing(week: WeekStart, slug: string, meta: ApiMeta): void {
    this.upsertRecord(
      week,
      { section: 'questions', slug },
      { key: bulkQuestionKey(slug), file: null, outcome: 'missing', meta },
    );
  }

  /**
   * Seals the week when every required request has a settled record and no record anywhere in
   * the bundle is stale or retryable (design 2.2). Returns whether the week is sealed.
   */
  sealIfComplete(week: WeekStart, requirements: WeekRequirements): boolean {
    const bundle = this.bundle(week);
    if (!bundle) return false;
    if (bundle.sealed) return true;
    if (bundle.methodologyVersion === UNKNOWN_METHODOLOGY) return false;
    const globalsDone = requirements.globals.every((key) =>
      isSettled(bundle.globals.find((record) => record.key === key)),
    );
    const categoriesDone = Object.entries(requirements.categories).every(([categoryKey, keys]) =>
      keys.every((key) =>
        isSettled(bundle.categories[categoryKey]?.find((record) => record.key === key)),
      ),
    );
    const questionsDone = requirements.questionSlugs.every((slug) =>
      isSettled(bundle.questions[slug]),
    );
    const everyRecordSettled = [
      ...bundle.globals,
      ...Object.values(bundle.categories).flat(),
      ...Object.values(bundle.questions),
    ].every((record) => isSettled(record));
    if (!globalsDone || !categoriesDone || !questionsDone || !everyRecordSettled) return false;
    this.writeBundle({ ...bundle, sealed: true, sealedAt: this.now().toISOString() });
    return true;
  }

  sealedWeeks(): RawWeekBundle[] {
    return this.bundleWeeks()
      .map((week) => this.bundle(week))
      .filter((bundle): bundle is RawWeekBundle => bundle?.sealed === true);
  }

  /**
   * Rewrites `manifest.json` from the sealed weeks. Does nothing until a week with category reads
   * seals, so an opened store always has a sealed week to build from.
   */
  updateManifest(options: { categories: readonly string[]; newerRunWeek: WeekStart | null }): void {
    // Backfilled weeks hold question reads only; the site builds from a week with category reads.
    const latest = this.sealedWeeks()
      .filter((bundle) => Object.keys(bundle.categories).length > 0)
      .at(-1);
    if (!latest) return;
    const sealed = this.sealedWeeks().filter((bundle) => bundle.week <= latest.week);
    const newerRunAtBuild =
      options.newerRunWeek !== null && options.newerRunWeek > latest.week
        ? options.newerRunWeek
        : null;
    const manifest: Manifest = {
      schemaVersion: SCHEMA_VERSION,
      dataMode: 'live',
      latestWeek: latest.week,
      editionLabel: editionLabelOf(latest.week),
      weeks: sealed.map((bundle) => bundle.week),
      methodologyVersions: Object.fromEntries(
        sealed.map((bundle) => [bundle.week, bundle.methodologyVersion]),
      ),
      categories: options.categories.filter((key) => Object.hasOwn(latest.categories, key)),
      generatedAt: this.now().toISOString(),
      provenance: this.provenance(sealed, latest),
      newerRunAtBuild,
    };
    writeJsonAtomic(this.path('manifest.json'), validated(ManifestSchema, manifest, 'manifest'));
  }

  private provenance(sealed: readonly RawWeekBundle[], latest: RawWeekBundle): Provenance {
    const requests = new Map<string, ApiMeta>();
    for (const bundle of sealed) {
      const records = [
        ...bundle.globals,
        ...Object.values(bundle.categories).flat(),
        ...Object.values(bundle.questions),
      ];
      // Records of one bulk read share its meta, so the identity counts that read once.
      for (const { meta } of records) {
        requests.set(JSON.stringify([meta.route, meta.params, meta.fetchedAt]), meta);
      }
    }
    for (const meta of this.entityMetas()) {
      requests.set(JSON.stringify([meta.route, meta.params, meta.fetchedAt]), meta);
    }
    const counts = new Map<string, number>();
    for (const meta of requests.values()) {
      const group = routeGroup(meta.route);
      counts.set(group, (counts.get(group) ?? 0) + 1);
    }
    const latestTimes = [
      ...latest.globals,
      ...Object.values(latest.categories).flat(),
      ...Object.values(latest.questions),
    ].map((record) => record.meta.fetchedAt);
    const fetchedAt = latestTimes.sort().at(-1) ?? this.now().toISOString();
    return {
      runId: latest.runId,
      fetchedAt,
      requestCount: requests.size,
      routes: [...counts].map(([route, count]) => ({ route, count })),
    };
  }

  private entityMetas(): ApiMeta[] {
    const entityDir = this.path('raw/entities');
    if (!existsSync(entityDir)) return [];
    return readdirSync(entityDir)
      .filter((name) => name.endsWith('.json'))
      .map((name) => readVersionedJson(join(entityDir, name), EntityFileSchema).meta);
  }

  /** The stored entity envelope, or null when none was written. */
  entityFile(id: EntityId): { meta: ApiMeta } | null {
    const path = this.path(storeFiles.entity(id));
    return existsSync(path) ? readVersionedJson(path, EntityFileSchema) : null;
  }

  /**
   * Stores an entity read. Files are written only for 200, 301 (merge; adds an idAlias entry)
   * and 410 (gone); other statuses leave the store unchanged. Returns whether a file was written.
   */
  storeEntity(id: EntityId, result: ApiResult<unknown>): boolean {
    const { status } = result.meta;
    if (status !== HTTP_OK && status !== HTTP_MOVED_PERMANENTLY && status !== HTTP_GONE) {
      return false;
    }
    const meta =
      status === HTTP_GONE
        ? { ...result.meta, errorCode: result.meta.errorCode ?? GONE_ERROR_CODE }
        : result.meta;
    const envelope = {
      schemaVersion: SCHEMA_VERSION,
      key: entityKey(id),
      meta,
      data: status === HTTP_GONE ? null : result.data,
    };
    writeJsonAtomic(
      this.path(storeFiles.entity(id)),
      validated(EntityFileSchema, envelope, `entity file ${id}`),
    );
    if (status === HTTP_MOVED_PERMANENTLY) {
      const keeper = redirectTarget(result.data);
      if (keeper !== null) this.addAlias(id, keeper);
    }
    return true;
  }

  idAlias(): Record<EntityId, EntityId> {
    const path = this.path('raw/idAlias.json');
    return existsSync(path) ? { ...readVersionedJson(path, IdAliasFileSchema).aliases } : {};
  }

  /** Records `oldId -> keeper` and keeps every chain resolved to its final keeper. */
  addAlias(oldId: EntityId, keeper: EntityId): void {
    const aliases = this.idAlias();
    const finalKeeper = aliases[keeper] ?? keeper;
    if (finalKeeper === oldId) return;
    const resolved: Record<EntityId, EntityId> = {};
    for (const [from, to] of Object.entries(aliases)) {
      resolved[from] = to === oldId ? finalKeeper : to;
    }
    resolved[oldId] = finalKeeper;
    writeJsonAtomic(
      this.path('raw/idAlias.json'),
      validated(
        IdAliasFileSchema,
        { schemaVersion: SCHEMA_VERSION, aliases: resolved },
        'idAlias file',
      ),
    );
  }

  /** Appends one line per API response to `ledger.jsonl`; the key never reaches ApiMeta. */
  appendLedger(meta: ApiMeta): void {
    mkdirSync(this.dir, { recursive: true });
    const line = {
      time: meta.fetchedAt,
      route: meta.route,
      params: meta.params,
      status: meta.status,
      errorCode: meta.errorCode,
      stale: meta.staleAt !== null,
      quotaRemaining: meta.quotaRemaining,
      quotaMonthRemaining: meta.quotaMonthRemaining,
    };
    appendFileSync(this.path('ledger.jsonl'), `${JSON.stringify(line)}\n`);
  }
}

function redirectTarget(data: unknown): EntityId | null {
  if (typeof data !== 'object' || data === null || !('redirected_to' in data)) return null;
  const target = data.redirected_to;
  if (typeof target !== 'object' || target === null || !('id' in target)) return null;
  return typeof target.id === 'string' ? target.id : null;
}
