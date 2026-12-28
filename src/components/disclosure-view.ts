import type { DisclosureItem } from '@contracts/types.ts';
import { decodeEntities } from './html-entities.ts';

/**
 * How one cited page's disclosure items read on the page. Several rules can match the same line
 * (a coupang-partners sentence also matches the generic commission rule), so equal lines are shown
 * once and keep every rule name. A review-platform banner found as a link in the markup has no
 * readable line; its stored quote is a raw image or link address, so it is shown as the platform's
 * name and host instead.
 */
export type DisclosureLine =
  | { kind: 'quote'; text: string; rules: string[] }
  | { kind: 'banner_link'; platform: string | null; host: string; rules: string[] };

export interface DisclosureView {
  lines: DisclosureLine[];
  /** Hosts of affiliate links, each once. */
  linkHosts: { host: string; rules: string[] }[];
}

/** Korean names and hosts of the review platforms the banner rules know (rule `platform_{id}`). */
const REVIEW_PLATFORMS_KO: Readonly<Record<string, { name: string; host: string }>> = {
  platform_revu: { name: '레뷰', host: 'revu.net' },
  platform_reviewnote: { name: '리뷰노트', host: 'reviewnote.co.kr' },
  platform_gangnam_matzip: { name: '강남맛집', host: '강남맛집.net' },
  platform_dinnerqueen: { name: '디너의여왕', host: 'dinnerqueen.net' },
  platform_mrblog: { name: '미블', host: 'mrblog.net' },
  platform_seoulouba: { name: '서울오빠', host: 'seoulouba.co.kr' },
  platform_ringble: { name: '링블', host: 'ringble.co.kr' },
  platform_reviewplace: { name: '리뷰플레이스', host: 'reviewplace.co.kr' },
  platform_cloudreview: { name: '클라우드리뷰', host: 'cloudreview.co.kr' },
  platform_chvu: { name: '체험뷰', host: 'chvu.co.kr' },
  platform_tble: { name: '티블', host: 'tble.kr' },
  platform_4blog: { name: '포블로그', host: '4blog.net' },
};

const HANGUL = /[가-힣]/;
const WEB_ADDRESS = /https?:\/\/[^\s"'<>]+/i;

/** Equal up to spacing and Unicode form; the stored quotes are already whitespace-collapsed. */
export function normalizeQuote(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** Host of the first web address in `text`, without `www.`, or null when there is none. */
export function firstHost(text: string): string | null {
  const match = WEB_ADDRESS.exec(text);
  if (match === null || !URL.canParse(match[0])) return null;
  return new URL(match[0]).hostname.replace(/^www\./, '');
}

// A quote is the page's own text, which can keep its source's entities ("공유&middot;판매").
function quoteLine(item: DisclosureItem): DisclosureLine {
  return { kind: 'quote', text: decodeEntities(item.quote), rules: [item.rule] };
}

function bannerLine(item: DisclosureItem): DisclosureLine {
  const known = REVIEW_PLATFORMS_KO[item.rule];
  // A banner found in the text is a line naming the platform, which reads as it is.
  const isTextHit = known === undefined ? HANGUL.test(item.quote) : item.quote.includes(known.name);
  if (isTextHit) return quoteLine(item);
  const host = known?.host ?? firstHost(item.quote);
  if (host === null) return quoteLine(item);
  return { kind: 'banner_link', platform: known?.name ?? null, host, rules: [item.rule] };
}

function lineKey(line: DisclosureLine): string {
  return line.kind === 'quote' ? `quote:${normalizeQuote(line.text)}` : `banner:${line.host}`;
}

function mergeByKey<T extends { rules: string[] }>(
  entries: readonly T[],
  keyOf: (entry: T) => string,
): T[] {
  const merged = new Map<string, T>();
  for (const entry of entries) {
    const key = keyOf(entry);
    const seen = merged.get(key);
    merged.set(
      key,
      seen === undefined ? entry : { ...seen, rules: [...seen.rules, ...entry.rules] },
    );
  }
  return [...merged.values()];
}

/** The disclosure lines and affiliate link hosts of one cited page, each shown once. */
export function disclosureView(items: readonly DisclosureItem[]): DisclosureView {
  const lines = items
    .filter((item) => item.class !== 'affiliate_link_only')
    .map((item) => (item.class === 'banner' ? bannerLine(item) : quoteLine(item)));
  const links = items
    .filter((item) => item.class === 'affiliate_link_only')
    .map((item) => ({ host: firstHost(item.quote) ?? item.quote, rules: [item.rule] }));
  return {
    lines: mergeByKey(lines, lineKey),
    linkHosts: mergeByKey(links, (link) => link.host),
  };
}

export function bannerLinkText(line: { platform: string | null; host: string }): string {
  return line.platform === null
    ? `리뷰 플랫폼 배너 링크: ${line.host}`
    : `리뷰 플랫폼 배너 링크: ${line.platform} (${line.host})`;
}
