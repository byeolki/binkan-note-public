/*
 * Collection settings that ship with the site. Browser-safe: no imports, so the edition age band
 * and the build read the same value.
 */

/**
 * The week start (ISO date, KST Sunday) of the last edition the weekly collection will make, or
 * null while collection goes on. When it equals the week of the edition on screen, the notices
 * that would call that edition late say instead that collection ended with it; an older edition on
 * screen still gets the late notice, since that one did fail.
 */
export const FINAL_EDITION_WEEK: string | null = null;
