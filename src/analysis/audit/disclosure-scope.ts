/**
 * Disclosure lines that the stored record holds but that do not disclose the cited page's own
 * tie. The records keep only short quotes, not the page around them, so in general a stored
 * Coupang Partners line cannot be told apart from one that covers the article. These are the
 * narrow cases a hand check (2026-12-24, 40 sampled disclosed pages plus 4 pages re-read to
 * confirm the patterns) found, each matched on what the record stores:
 *
 * - ajd.co.kr (아정당, a rental broker): the Coupang Partners sentence is a site-wide footer that
 *   sits right after "아정당은 어떠한 경제적 대가없이 구매 과정을 돕기 위해 활동합니다", on pages
 *   without a Coupang link in the content.
 * - tilnote.io pages whose Coupang link is a dynamic-banner target (`link.coupang.com/re/AFFSDP`):
 *   the line covers one Coupang dynamic banner of products unrelated to the article (a tumbler
 *   under a dishwasher-rental guide, vitamins under a child-insurance guide). A tilnote page that
 *   links Coupang products by hand (`link.coupang.com/a/...`) keeps its line.
 *
 * The affiliate link itself stays, so a banner page still counts as a page with an affiliate link.
 */
import type { DisclosureItem, PageAudit } from '@contracts/types.ts';
import { hostOf } from './seller.ts';

const COUPANG_PARTNERS = '쿠팡파트너스';
const SITE_FOOTER_HOSTS: readonly string[] = ['ajd.co.kr'];
const BANNER_LINE_HOSTS: readonly string[] = ['tilnote.io'];
const DYNAMIC_BANNER_LINK = /^https?:\/\/link\.coupang\.com\/re\/AFFSDP\b/iu;

function onHost(host: string, hosts: readonly string[]): boolean {
  return hosts.some((known) => host === known || host.endsWith(`.${known}`));
}

function isCoupangPartnersLine(item: DisclosureItem): boolean {
  return item.class === 'label_text' && item.quote.replace(/\s/gu, '').includes(COUPANG_PARTNERS);
}

function hasDynamicBannerLink(disclosures: readonly DisclosureItem[]): boolean {
  return disclosures.some(
    (item) => item.class === 'affiliate_link_only' && DYNAMIC_BANNER_LINK.test(item.quote),
  );
}

function coversOtherContent(audit: Pick<PageAudit, 'url' | 'disclosures'>): boolean {
  const host = hostOf(audit.url);
  if (onHost(host, SITE_FOOTER_HOSTS)) return true;
  return onHost(host, BANNER_LINE_HOSTS) && hasDynamicBannerLink(audit.disclosures);
}

/** The page's disclosure items without the Coupang Partners lines that cover something else. */
export function pageDisclosures(audit: Pick<PageAudit, 'url' | 'disclosures'>): DisclosureItem[] {
  if (!coversOtherContent(audit)) return [...audit.disclosures];
  return audit.disclosures.filter((item) => !isCoupangPartnersLine(item));
}

/** The record as the label reads it: only disclosures about the page itself. */
export function scopedAudit(audit: PageAudit): PageAudit {
  return { ...audit, disclosures: pageDisclosures(audit) };
}
