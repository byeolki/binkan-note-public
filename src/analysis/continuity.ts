/**
 * Methodology continuity and the surface-alias map.
 */
import type { ContinuityNote, SurfaceId, WeekStart } from '@contracts/types.ts';

/** Thrown for a methodology_version the continuity table does not list; a human must add it. */
export class UnknownMethodologyError extends Error {
  readonly version: string;
  constructor(version: string, week?: WeekStart) {
    super(
      `methodology_version ${version}${week === undefined ? '' : ` (week ${week})`} is not in the continuity table`,
    );
    this.name = 'UnknownMethodologyError';
    this.version = version;
  }
}

interface ContinuityRow {
  era: string;
  matches: (version: string) => boolean;
  /** Note shown when a window holds weeks on both sides of this row's first week. */
  noteAtStart: ContinuityNote | null;
}

// Rows in chronological order; 2.9.4 of the API changelog says 4.x continues into 7.x, so every
// listed row is comparable with its neighbours.
const CONTINUITY_TABLE: readonly ContinuityRow[] = [
  { era: '4.x', matches: (version) => /^4\.\d+$/.test(version), noteAtStart: null },
  { era: '7.0', matches: (version) => version === '7.0', noteAtStart: 'panel_change' },
  { era: '7.1', matches: (version) => version === '7.1', noteAtStart: 'entity_merge' },
  // 7.2 adds reader-proposed questions only; those show as `new_question`, not as a note.
  { era: '7.2', matches: (version) => version === '7.2', noteAtStart: null },
  // 7.3 caps a category ranking at 8 counted questions and measures the rest as additional
  // questions, adds a monthly question review, and keeps panel, weights and scoring; the site
  // reads every question's answers, so nothing it shows changes.
  { era: '7.3', matches: (version) => version === '7.3', noteAtStart: null },
  // 7.4 (from 2027-01-03) adds 35 categories outside the curated set, which the site does not
  // read, and 277 Korean questions to existing categories, 75 of them measured as additional
  // questions. Like 7.2 it only adds questions: a new one in a curated category shows as
  // `new_question`, and the questions already measured keep their comparison.
  { era: '7.4', matches: (version) => version === '7.4', noteAtStart: null },
];

/** Position of a version in the continuity table. @throws UnknownMethodologyError */
function eraIndex(version: string, week?: WeekStart): number {
  const index = CONTINUITY_TABLE.findIndex((row) => row.matches(version));
  if (index === -1) throw new UnknownMethodologyError(version, week);
  return index;
}

/** The continuity-table era of a version ("4.x", "7.0", ...). @throws UnknownMethodologyError */
export function methodologyEra(version: string): string {
  const row = CONTINUITY_TABLE[eraIndex(version)];
  if (row === undefined) throw new UnknownMethodologyError(version);
  return row.era;
}

/**
 * Old model ids mapped onto the six current surfaces. A model id that is neither current nor in
 * `aliases` belongs to a retired surface and is dropped.
 */
export interface SurfaceAliasMap {
  current: readonly SurfaceId[];
  /** Old model_id -> current surface id. */
  aliases: Readonly<Record<SurfaceId, SurfaceId>>;
  /** For each aliased surface, the first week it answered under its current model_id. */
  modelChangeWeeks: readonly WeekStart[];
}

function vendorOf(modelId: SurfaceId): string {
  const slash = modelId.indexOf('/');
  return slash === -1 ? modelId : modelId.slice(0, slash);
}

function weeksByModel(
  seenByWeek: Readonly<Record<WeekStart, readonly SurfaceId[]>>,
): Map<SurfaceId, WeekStart[]> {
  const weeks = new Map<SurfaceId, WeekStart[]>();
  for (const week of Object.keys(seenByWeek).sort()) {
    for (const modelId of new Set(seenByWeek[week])) {
      weeks.set(modelId, [...(weeks.get(modelId) ?? []), week]);
    }
  }
  return weeks;
}

function nextStoredWeek(storedWeeks: readonly WeekStart[], week: WeekStart): WeekStart | null {
  const index = storedWeeks.indexOf(week);
  return index === -1 ? null : (storedWeeks[index + 1] ?? null);
}

function assertOneOldIdPerSurface(aliases: Readonly<Record<SurfaceId, SurfaceId>>): void {
  const bySurface = new Map<SurfaceId, SurfaceId[]>();
  for (const [oldId, surfaceId] of Object.entries(aliases)) {
    bySurface.set(surfaceId, [...(bySurface.get(surfaceId) ?? []), oldId]);
  }
  for (const [surfaceId, oldIds] of bySurface) {
    if (oldIds.length > 1) {
      throw new Error(`model_ids ${oldIds.join(', ')} would all alias to ${surfaceId}; add a rule`);
    }
  }
}

/**
 * Builds the surface-alias map from the model_ids seen in stored responses per week, never from
 * `/models` `effective_from`, which is unreliable.
 *
 * An old model id X becomes an alias of current surface C when both share the vendor prefix
 * (`google/`) and C first answered in the stored week directly after X's last week. An X with no
 * such C is a retired surface (Copilot, Google AI Mode) and is dropped.
 *
 * @param current the six current surface ids from `/models`.
 * @param seenByWeek model_ids that answered in each stored week, as the union over every stored
 *   response (at least the whole category, never one question or a filtered subset): a surface
 *   missing from a partial view would look new and attract a retired one. Weeks with an empty
 *   list are ignored.
 * @throws Error when an old model id fits more than one current surface, or two old ids would
 *   alias to the same current surface.
 */
export function buildSurfaceAliasMap(
  current: readonly SurfaceId[],
  seenByWeek: Readonly<Record<WeekStart, readonly SurfaceId[]>>,
): SurfaceAliasMap {
  // A week with no responses is not a stored week: as the week after X's last one it would hide
  // the week C actually took over.
  const storedWeeks = Object.keys(seenByWeek)
    .filter((week) => (seenByWeek[week]?.length ?? 0) > 0)
    .sort();
  const weeks = weeksByModel(seenByWeek);
  const currentSet = new Set(current);
  const aliases: Record<SurfaceId, SurfaceId> = {};
  const changeWeeks = new Set<WeekStart>();
  for (const [modelId, oldWeeks] of weeks) {
    if (currentSet.has(modelId)) continue;
    const handoverWeek = nextStoredWeek(storedWeeks, oldWeeks.at(-1) ?? '');
    const candidates = current.filter(
      (surfaceId) =>
        vendorOf(surfaceId) === vendorOf(modelId) &&
        handoverWeek !== null &&
        weeks.get(surfaceId)?.[0] === handoverWeek,
    );
    if (candidates.length > 1) {
      throw new Error(
        `model_id ${modelId} could be an earlier model of ${candidates.join(', ')}; add a rule`,
      );
    }
    const [surfaceId] = candidates;
    if (surfaceId === undefined || handoverWeek === null) continue;
    aliases[modelId] = surfaceId;
    changeWeeks.add(handoverWeek);
  }
  assertOneOldIdPerSurface(aliases);
  return {
    current: [...current],
    aliases,
    modelChangeWeeks: [...changeWeeks].sort(),
  };
}

/** The current surface a model_id answers for, or null for a retired surface. */
export function resolveSurface(map: SurfaceAliasMap, modelId: SurfaceId): SurfaceId | null {
  if (map.current.includes(modelId)) return modelId;
  return map.aliases[modelId] ?? null;
}

function straddles(weeks: readonly WeekStart[], boundary: WeekStart): boolean {
  return weeks.some((week) => week < boundary) && weeks.some((week) => week >= boundary);
}

/**
 * Continuity notes for a set of weeks (a window or the change test's eight weeks).
 *
 * @param versions methodology_version per week; every week in `weeks` needs an entry.
 * @throws UnknownMethodologyError when a week's version is not in the table or is absent.
 */
export function continuityNotes(
  weeks: readonly WeekStart[],
  versions: Readonly<Record<WeekStart, string>>,
  surfaces: SurfaceAliasMap,
): ContinuityNote[] {
  const eras = weeks.map((week) => eraIndex(versions[week] ?? 'missing', week));
  const notes: ContinuityNote[] = [];
  CONTINUITY_TABLE.forEach((row, index) => {
    if (row.noteAtStart === null) return;
    if (eras.some((era) => era < index) && eras.some((era) => era >= index)) {
      notes.push(row.noteAtStart);
    }
  });
  if (surfaces.modelChangeWeeks.some((boundary) => straddles(weeks, boundary))) {
    notes.push('surface_model_change');
  }
  return notes;
}
