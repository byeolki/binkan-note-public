/**
 * Disclosure lines that the stored record holds but that do not disclose the cited page's own
 * tie. The records keep only short quotes, not the page around them, so in general a stored
 * Coupang Partners line cannot be told apart from one that covers the article. These are the
 * narrow cases a hand check (2026-12-24, 40 sampled disclosed pages plus 4 pages re-read to
 * confirm the patterns) found, each matched on what the record stores:
 *
 * - ajd.co.kr (아정당, a rental broker): the Coupang Partners sentence is a site-wide footer that
 *   sits right after "아정당은 어떠한 경제적 대가없이 구매 과정을 돕기 위해 활동합니다", on pages
 *   without a Coupang link in the content. Only a record with no stored affiliate link matches:
 *   ajd pages that link Coupang by hand exist, and there the line may disclose them.
 * - tilnote.io pages of one author whose stored Coupang link is that author's dynamic banner
 *   (`link.coupang.com/re/AFFSDP` with Partners tag `AF3742148`): the line covers one Coupang
 *   banner of products unrelated to the article (a tumbler under a dishwasher-rental guide,
 *   vitamins under a child-insurance guide). Other tilnote authors keep their line, since only
 *   this author's pages were read to confirm the pattern.
 *
 * The affiliate link itself stays, so a banner page still counts as a page with an affiliate link.
 *
 * A stored `consideration` line that the detector now skips (`CONSIDERATION_NOT_DISCLOSURE`, a
 * warning about selling account access) is dropped too, so records audited before that rule
 * read as a fresh audit would.
 */
import type { DisclosureItem, PageAudit, UncountedDisclosureReason } from '@contracts/types.ts';
import { CONSIDERATION_NOT_DISCLOSURE } from './disclosures.ts';
import { hostOf } from './seller.ts';

const COUPANG_PARTNERS = '쿠팡파트너스';
const SITE_FOOTER_HOSTS: readonly string[] = ['ajd.co.kr'];
const BANNER_LINE_HOSTS: readonly string[] = ['tilnote.io'];
const DYNAMIC_BANNER_LINK = /^https?:\/\/link\.coupang\.com\/re\/AFFSDP\b/iu;
/** The Partners tag of the one tilnote author whose banner pages were read. */
const BANNER_AUTHOR_TAG = /[?&](?:amp;)?lptag=AF3742148(?:&|$)/iu;

function onHost(host: string, hosts: readonly string[]): boolean {
  return hosts.some((known) => host === known || host.endsWith(`.${known}`));
}

function isCoupangPartnersLine(item: DisclosureItem): boolean {
  return item.class === 'label_text' && item.quote.replace(/\s/gu, '').includes(COUPANG_PARTNERS);
}

function isSkippedConsiderationLine(item: DisclosureItem): boolean {
  return (
    item.rule === 'consideration' &&
    CONSIDERATION_NOT_DISCLOSURE.test(item.quote.replace(/\s/gu, ''))
  );
}

function affiliateLinks(disclosures: readonly DisclosureItem[]): DisclosureItem[] {
  return disclosures.filter((item) => item.class === 'affiliate_link_only');
}

function isAuthorBannerLink(item: DisclosureItem): boolean {
  return DYNAMIC_BANNER_LINK.test(item.quote) && BANNER_AUTHOR_TAG.test(item.quote);
}

/** Why the page's Coupang Partners lines cover something other than the page, or null. */
function otherContentReason(
  audit: Pick<PageAudit, 'url' | 'disclosures'>,
): UncountedDisclosureReason | null {
  const host = hostOf(audit.url);
  const links = affiliateLinks(audit.disclosures);
  if (onHost(host, SITE_FOOTER_HOSTS)) return links.length === 0 ? 'site_footer' : null;
  if (onHost(host, BANNER_LINE_HOSTS) && links.some(isAuthorBannerLink)) return 'unrelated_banner';
  return null;
}

/**
 * Why a disclosure line the page holds is not counted for it, or null when every line counts or
 * the page has no such line.
 */
export function uncountedDisclosureOf(
  audit: Pick<PageAudit, 'url' | 'disclosures'>,
): UncountedDisclosureReason | null {
  const reason = otherContentReason(audit);
  return reason !== null && audit.disclosures.some(isCoupangPartnersLine) ? reason : null;
}

/**
 * The page's disclosure items without the Coupang Partners lines that cover something else and
 * without skipped `consideration` lines.
 */
export function pageDisclosures(audit: Pick<PageAudit, 'url' | 'disclosures'>): DisclosureItem[] {
  const disclosures = audit.disclosures.filter((item) => !isSkippedConsiderationLine(item));
  if (otherContentReason(audit) === null) return disclosures;
  return disclosures.filter((item) => !isCoupangPartnersLine(item));
}

/** The record as the label reads it: only disclosures about the page itself. */
export function scopedAudit(audit: PageAudit): PageAudit {
  return { ...audit, disclosures: pageDisclosures(audit) };
}
