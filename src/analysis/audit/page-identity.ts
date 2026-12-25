/**
 * Page identity: cited URLs that are one document. Answers cite the same page under several URLs
 * (a YouTube video with and without a `t=` start time, a blog post under `/pages/X` and
 * `/en/pages/X`, a page with and without `?viewType=pc`), and counting each URL as its own page
 * would print a '최소' count one higher per twin. Only stored evidence decides:
 *
 * - fetched pages: the same host (without `www.`), the same stored title and the same stored text
 *   hash. Script-rendered pages are left out, since many pages of one site share their shell.
 * - otherwise the URL: a YouTube video id, or one host, title and path that differ only by a
 *   leading language segment (`/en/`), for pages whose text hash differs by the site's own menus.
 * - any record, read or not: the same URL up to spelling that cannot name another page (a host
 *   with or without `www.`, repeated slashes in the path, query parameters in another order).
 *   Unread records need this, since they have no title or hash to compare; an `m.` host or a
 *   different path may be another page and stays apart.
 */
import { normalizeAuditUrl } from '@contracts/load-page-audits.ts';
import type { PageAudit } from '@contracts/types.ts';
import { hostOf } from './seller.ts';

/**
 * Which cited URLs are one document. The key is for counting, set membership and dedupe only: it
 * may be a twin the answer did not cite, so it is never shown as a cited URL.
 */
export interface PageIdentity {
  /** The key of a cited URL's document; a URL without a twin is its own key. */
  keyOf: (url: string) => string;
  /** The record URLs of the document a key names, representative first; empty without a record. */
  membersOf: (key: string) => string[];
}

const YOUTUBE_HOSTS: ReadonlySet<string> = new Set(['youtube.com', 'm.youtube.com']);
const YOUTUBE_SHORT_HOST = 'youtu.be';
const YOUTUBE_PATH_ID = /^\/(?:shorts|live|embed)\/([\w-]{6,})/u;
const YOUTUBE_ID = /^[\w-]{6,}$/u;
/** `/en/`, `/ko/`, `/zh-tw/` and the like as the first path segment. */
const LANGUAGE_SEGMENT = /^\/[a-z]{2}(?:-[a-z]{2,4})?(?=\/)/iu;

/** The video id of a YouTube watch, short, live or embed URL; null for anything else. */
export function youtubeVideoId(url: string): string | null {
  if (!URL.canParse(url)) return null;
  const parsed = new URL(url);
  const host = hostOf(url);
  if (host === YOUTUBE_SHORT_HOST) {
    const id = parsed.pathname.slice(1);
    return YOUTUBE_ID.test(id) ? id : null;
  }
  if (!YOUTUBE_HOSTS.has(host)) return null;
  if (parsed.pathname === '/watch') {
    const id = parsed.searchParams.get('v');
    return id !== null && YOUTUBE_ID.test(id) ? id : null;
  }
  return YOUTUBE_PATH_ID.exec(parsed.pathname)?.[1] ?? null;
}

function decodedPath(pathname: string): string {
  try {
    return decodeURIComponent(pathname);
  } catch (error) {
    if (error instanceof URIError) return pathname;
    throw error;
  }
}

const REPEATED_SLASHES = /\/{2,}/gu;

function compareNames(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function queryName(pair: string): string {
  const separator = pair.indexOf('=');
  return separator === -1 ? pair : pair.slice(0, separator);
}

/**
 * The URL spelled one way: host without `www.`, repeated path slashes collapsed, query parameters
 * sorted by name (values of one name keep their order, since some sites read them as a list).
 * Null for a URL that does not parse.
 */
export function spellingKey(url: string): string | null {
  if (!URL.canParse(url)) return null;
  const parsed = new URL(url);
  const host = parsed.host.replace(/^www\./u, '');
  const path = parsed.pathname.replace(REPEATED_SLASHES, '/');
  const pairs = parsed.search
    .slice(1)
    .split('&')
    .filter((pair) => pair !== '');
  const sorted = pairs
    .map((pair, index) => ({ pair, index, name: queryName(pair) }))
    .sort((a, b) => compareNames(a.name, b.name) || a.index - b.index)
    .map(({ pair }) => pair);
  const query = sorted.length === 0 ? '' : `?${sorted.join('&')}`;
  return `${parsed.protocol}//${host}${path}${query}`;
}

function spellingIdentityKey(url: string): string | null {
  const key = spellingKey(url);
  return key === null ? null : `spelling|${key}`;
}

/** Keys under which two records are the same document; see the module comment. */
function identityKeys(audit: PageAudit): string[] {
  const spelling = spellingIdentityKey(audit.url);
  const keys = spelling === null ? [] : [spelling];
  const video = youtubeVideoId(audit.url);
  if (video !== null) return [...keys, `video|${video}`];
  return [...keys, ...contentKeys(audit)];
}

function contentKeys(audit: PageAudit): string[] {
  if (audit.outcome !== 'fetched' || audit.scriptRendered || audit.title === null) return [];
  if (!URL.canParse(audit.url)) return [];
  const parsed = new URL(audit.url);
  const page = [hostOf(audit.url), audit.title];
  const path = decodedPath(parsed.pathname).replace(LANGUAGE_SEGMENT, '');
  const keys = [`url|${JSON.stringify([...page, path, parsed.search])}`];
  if (audit.contentHash !== null) keys.push(`text|${JSON.stringify([...page, audit.contentHash])}`);
  return keys;
}

/** The shorter URL, then the smaller one: `watch?v=X` over `watch?t=128&v=X`, `/pages/X` over `/en/pages/X`. */
function representativeOrder(a: string, b: string): number {
  if (a.length !== b.length) return a.length - b.length;
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

class Groups {
  private readonly parent = new Map<string, string>();

  find(item: string): string {
    let root = item;
    for (let next = this.parent.get(root); next !== undefined && next !== root;) {
      root = next;
      next = this.parent.get(root);
    }
    this.parent.set(item, root);
    return root;
  }

  join(a: string, b: string): void {
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA !== rootB) this.parent.set(rootB, rootA);
  }
}

/**
 * The page identity of one edition's page audits.
 *
 * @param audits every record of the edition.
 * @returns the edition's identity. A key is the shortest record URL of the group; a URL whose own
 *   record stands for the group is its own key, so `#page=` and text-fragment variants of one
 *   record stay apart as before. A URL without a record joins the record of the same video or the
 *   same spelling (`spellingKey`) when there is one.
 */
export function pageIdentity(audits: readonly PageAudit[]): PageIdentity {
  const groups = new Groups();
  const firstWithKey = new Map<string, string>();
  const urlOf = new Map<string, string>();
  for (const audit of audits) {
    const node = normalizeAuditUrl(audit.url);
    urlOf.set(node, audit.url);
    groups.find(node);
    for (const key of identityKeys(audit)) {
      const first = firstWithKey.get(key);
      if (first === undefined) firstWithKey.set(key, node);
      else groups.join(first, node);
    }
  }
  const representative = new Map<string, { node: string; url: string }>();
  for (const [node, url] of urlOf) {
    const root = groups.find(node);
    const current = representative.get(root);
    if (current === undefined || representativeOrder(url, current.url) < 0) {
      representative.set(root, { node, url });
    }
  }
  const members = new Map<string, string[]>();
  for (const [node, url] of urlOf) {
    const root = groups.find(node);
    members.set(root, [...(members.get(root) ?? []), url]);
  }
  for (const urls of members.values()) urls.sort(representativeOrder);
  const groupOf = (url: string): string | undefined => {
    const node = normalizeAuditUrl(url);
    if (urlOf.has(node)) return groups.find(node);
    const video = youtubeVideoId(url);
    const spelling = spellingIdentityKey(url);
    const member =
      (video === null ? undefined : firstWithKey.get(`video|${video}`)) ??
      (spelling === null ? undefined : firstWithKey.get(spelling));
    return member === undefined ? undefined : groups.find(member);
  };
  return {
    keyOf: (url) => {
      const root = groupOf(url);
      const document = root === undefined ? undefined : representative.get(root);
      if (document === undefined || document.node === normalizeAuditUrl(url)) return url;
      return document.url;
    },
    membersOf: (key) => {
      const root = groupOf(key);
      return root === undefined ? [] : [...(members.get(root) ?? [])];
    },
  };
}
