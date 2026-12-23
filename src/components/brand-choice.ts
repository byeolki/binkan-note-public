/*
 * The brands picked on a question page, kept only in this browser's localStorage, one key per
 * question. The same storage rules as watches apply: every access wrapped, so blocked storage
 * leaves the page working with nothing remembered. Browser-safe: no build-time imports.
 */
import type { StorageLike } from './watch.ts';

export const BRAND_CHOICE_PREFIX = 'hyeopchan:brands:';

export function brandChoiceKey(slug: string): string {
  return `${BRAND_CHOICE_PREFIX}${slug}`;
}

/** The stored choice of one question as written, or '' when there is none or storage refuses. */
export function readBrandChoice(storage: StorageLike | null, slug: string): string {
  if (storage === null) return '';
  try {
    return storage.getItem(brandChoiceKey(slug)) ?? '';
  } catch {
    return '';
  }
}

/** Stores the choice, or removes it when empty; false when storage refuses. */
export function storeBrandChoice(
  storage: StorageLike | null,
  slug: string,
  picked: readonly string[],
): boolean {
  if (storage === null) return false;
  try {
    if (picked.length === 0) storage.removeItem(brandChoiceKey(slug));
    else storage.setItem(brandChoiceKey(slug), picked.join(','));
    return true;
  } catch {
    return false;
  }
}

function brandChoiceKeys(storage: StorageLike): string[] {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key?.startsWith(BRAND_CHOICE_PREFIX) === true) keys.push(key);
  }
  return keys;
}

/** How many questions have a stored brand choice; 0 when storage refuses. */
export function countBrandChoices(storage: StorageLike | null): number {
  if (storage === null) return 0;
  try {
    return brandChoiceKeys(storage).length;
  } catch {
    return 0;
  }
}

/** Removes every brand choice this site wrote and nothing else; false when storage refuses. */
export function clearBrandChoices(storage: StorageLike | null): boolean {
  if (storage === null) return false;
  try {
    for (const key of brandChoiceKeys(storage)) storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
