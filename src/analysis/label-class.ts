/**
 * The label class of one cited page (pivot plan Decision 4 with plan review M7): one class per
 * page, first match wins, in `AUDIT_LABEL_CLASSES` order.
 */
import { AUDIT_LABEL_CLASSES } from '@contracts/audit-schemas.ts';
import type {
  AuditLabelClass,
  DisclosureClass,
  EntityId,
  LabelRow,
  NotCheckedReason,
  PageAudit,
  PageAuditReason,
} from '@contracts/types.ts';

export interface PageClass {
  labelClass: AuditLabelClass;
  /** Set exactly when `labelClass` is `not_checked`. */
  notCheckedReason: NotCheckedReason | null;
  /** Names of the matched brands when `labelClass` is `brand_side`; empty otherwise. */
  brandNames: string[];
}

/** Classes a reader can see on the page; affiliate links alone do not count (design Amendment 5). */
const VISIBLE_DISCLOSURES: readonly DisclosureClass[] = ['label_text', 'banner'];

const NOT_CHECKED_FETCH_REASONS: Partial<Record<PageAuditReason, NotCheckedReason>> = {
  robots: 'robots',
  policy: 'policy',
  not_html: 'not_html',
  too_large: 'too_large',
};

function notChecked(reason: NotCheckedReason): PageClass {
  return { labelClass: 'not_checked', notCheckedReason: reason, brandNames: [] };
}

function plain(labelClass: Exclude<AuditLabelClass, 'not_checked'>): PageClass {
  return { labelClass, notCheckedReason: null, brandNames: [] };
}

/** Seller matches only count for a brand the citing answers named, after id merges. */
function matchedBrandNames(
  audit: PageAudit,
  namedBrands: ReadonlySet<EntityId>,
  keeperOf: (id: EntityId) => EntityId,
): string[] {
  const names = audit.sellerOwned
    .filter((match) => namedBrands.has(keeperOf(match.entityId)))
    .map((match) => match.name);
  return [...new Set(names)];
}

/**
 * A fetched page that the Korean text rules could not read goes to `not_checked`, never to
 * `no_text_label`. A null language comes from records converted from the kill test, whose rules
 * did read those pages, so it counts as read.
 */
function unreadReason(audit: PageAudit): NotCheckedReason | null {
  if (audit.scriptRendered) return 'script_rendered';
  if (audit.language === 'other') return 'not_korean';
  return null;
}

/**
 * Classifies one cited page.
 *
 * @param audit the page's audit in the edition, or null when it has none.
 * @param namedBrands keeper ids of the brands the citing answers name.
 * @throws Error when a `not_checked` audit carries a reason that belongs to `unreachable`, which
 *   the store schema rules out.
 */
export function classifyPage(
  audit: PageAudit | null,
  namedBrands: ReadonlySet<EntityId>,
  keeperOf: (id: EntityId) => EntityId,
): PageClass {
  if (audit === null) return notChecked('no_audit');
  if (audit.disclosures.some((item) => VISIBLE_DISCLOSURES.includes(item.class))) {
    return plain('disclosed');
  }
  const brandNames = matchedBrandNames(audit, namedBrands, keeperOf);
  if (brandNames.length > 0)
    return { labelClass: 'brand_side', notCheckedReason: null, brandNames };
  if (audit.disclosures.some((item) => item.class === 'affiliate_link_only')) {
    return plain('affiliate_link_only');
  }
  if (audit.outcome === 'fetched') {
    const reason = unreadReason(audit);
    return reason === null ? plain('no_text_label') : notChecked(reason);
  }
  if (audit.outcome === 'unreachable') return plain('unreachable');
  const reason = audit.reason === undefined ? undefined : NOT_CHECKED_FETCH_REASONS[audit.reason];
  if (reason === undefined) {
    throw new Error(`${audit.url}: not_checked audit has reason ${String(audit.reason)}`);
  }
  return notChecked(reason);
}

/** All six label rows in display order, counting each class once per entry of `classes`. */
export function labelRows(classes: Iterable<AuditLabelClass>): LabelRow[] {
  const counts = new Map<AuditLabelClass, number>();
  for (const labelClass of classes) counts.set(labelClass, (counts.get(labelClass) ?? 0) + 1);
  return AUDIT_LABEL_CLASSES.map((labelClass) => ({
    labelClass,
    pages: counts.get(labelClass) ?? 0,
  }));
}

/** Whether the Korean text rules read the page: fetched, not script-rendered, not another language. */
export function wasRead(audit: PageAudit | null): boolean {
  return audit !== null && audit.outcome === 'fetched' && unreadReason(audit) === null;
}
