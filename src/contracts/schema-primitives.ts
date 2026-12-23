/** Schema building blocks shared by the store and audit schemas. */
import { z } from 'zod';
import type { ContinuityNote } from './types.ts';

const WEEK_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SUNDAY = 0;

/** A GenRank week start: a real calendar Sunday written as YYYY-MM-DD. */
export const WeekStartSchema = z
  .string()
  .regex(WEEK_PATTERN, 'week must be YYYY-MM-DD')
  .refine(
    (week) => {
      const date = new Date(`${week}T00:00:00Z`);
      // Date rolls impossible days over (2026-02-29 -> 2026-03-01), so compare the round trip.
      return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === week;
    },
    { error: 'week must be a real calendar date' },
  )
  .refine((week) => new Date(`${week}T00:00:00Z`).getUTCDay() === SUNDAY, {
    error: 'week must start on a Sunday',
  });

export const CONTINUITY_NOTES = [
  'panel_change',
  'entity_merge',
  'surface_model_change',
] as const satisfies readonly ContinuityNote[];
export const ContinuityNoteSchema = z.enum(CONTINUITY_NOTES);
