/*
 * The brand choice of a question page as it travels in the URL hash (`#b=key1,key2`). Browser-safe:
 * no build-time imports, so the page script and the build share one parser.
 */

/** At most this many brands can be picked; the picker disables the rest until one is released. */
export const MAX_PICKED_BRANDS = 2;

/** Parses the brand part of a URL hash (`#b=key1,key2`) against the question's keys. */
export function pickedFromHash(hash: string, keys: readonly string[]): string[] {
  const match = /^#?b=([^&]*)$/u.exec(hash);
  if (match === null) return [];
  let raw: string;
  try {
    raw = decodeURIComponent(match[1] ?? '');
  } catch {
    // A hand-edited hash with a broken escape picks nothing rather than breaking the page.
    return [];
  }
  const known = new Set(keys);
  const picked = raw.split(',').filter((key) => known.has(key));
  return [...new Set(picked)].slice(0, MAX_PICKED_BRANDS);
}

export function hashFor(picked: readonly string[]): string {
  return picked.length === 0 ? '' : `#b=${picked.join(',')}`;
}
