/**
 * The label class of one cited page on a question's label: first match wins in
 * `AUDIT_LABEL_CLASSES` order, and a page whose text the Korean rules could not read is never
 * reported as having no label.
 */
import type {
  AuditLabelClass,
  EntityId,
  NotCheckedReason,
  PageAudit,
  PageAuditReason,
} from '@contracts/types.ts';
import { isVisibleDisclosure } from './disclosures.ts';

export interface PageLabel {
  labelClass: AuditLabelClass;
  /** Set exactly when `labelClass` is `not_checked`. */
  notCheckedReason: NotCheckedReason | null;
  /** Names of the brands the page was matched to among `namedEntityIds`, in match order. */
  brandNames: string[];
}

/** The stored reasons a `not_checked` audit may carry; the schema allows no other. */
const STORED_NOT_CHECKED: Partial<Record<PageAuditReason, NotCheckedReason>> = {
  robots: 'robots',
  policy: 'policy',
  not_html: 'not_html',
  too_large: 'too_large',
};

function notChecked(reason: NotCheckedReason, brandNames: string[]): PageLabel {
  return { labelClass: 'not_checked', notCheckedReason: reason, brandNames };
}

function checked(labelClass: AuditLabelClass, brandNames: string[]): PageLabel {
  return { labelClass, notCheckedReason: null, brandNames };
}

/**
 * Classifies a cited page for a question.
 *
 * @param audit the page's audit in the label's edition, or null when there is none.
 * @param namedEntityIds the brands the answers citing this page name; only a match with one of
 *   them makes the page `brand_side`.
 */
export function pageLabel(
  audit: PageAudit | null,
  namedEntityIds: ReadonlySet<EntityId>,
): PageLabel {
  if (audit === null) return notChecked('no_audit', []);
  const brandNames = audit.sellerOwned
    .filter((match) => namedEntityIds.has(match.entityId))
    .map((match) => match.name);
  if (audit.disclosures.some(isVisibleDisclosure)) return checked('disclosed', brandNames);
  if (brandNames.length > 0) return checked('brand_side', brandNames);
  if (audit.disclosures.some((item) => item.class === 'affiliate_link_only')) {
    return checked('affiliate_link_only', brandNames);
  }
  switch (audit.outcome) {
    case 'unreachable':
      return checked('unreachable', brandNames);
    case 'not_checked':
      return notChecked(
        (audit.reason === undefined ? undefined : STORED_NOT_CHECKED[audit.reason]) ?? 'no_audit',
        brandNames,
      );
    case 'fetched':
      if (audit.scriptRendered) return notChecked('script_rendered', brandNames);
      // Records converted from the first page audit carry no language; their text was read by
      // the same rules.
      if (audit.language === 'other') return notChecked('not_korean', brandNames);
      return checked('no_text_label', brandNames);
  }
}
