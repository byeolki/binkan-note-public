import { decodeEntities } from './html-entities.ts';

/**
 * A cited page's title as plain text (see `decodeEntities`). A missing title stays missing, so
 * callers keep their own fallback after `??`.
 */
export function citedTitle(title: string): string;
export function citedTitle(title: string | null | undefined): string | null;
export function citedTitle(title: string | null | undefined): string | null {
  if (title === null || title === undefined) return null;
  return decodeEntities(title);
}
