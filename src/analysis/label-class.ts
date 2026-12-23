/**
 * Label rows and the "was read" test on top of the one page classifier, `pageLabel`
 * (src/analysis/audit/label-class.ts), so a single rule decides every class.
 */
import { AUDIT_LABEL_CLASSES } from '@contracts/audit-schemas.ts';
import type { AuditLabelClass, LabelRow, PageAudit } from '@contracts/types.ts';
import { pageLabel } from './audit/label-class.ts';

/** All six label rows in display order, counting each class once per entry of `classes`. */
export function labelRows(classes: Iterable<AuditLabelClass>): LabelRow[] {
  const counts = new Map<AuditLabelClass, number>();
  for (const labelClass of classes) counts.set(labelClass, (counts.get(labelClass) ?? 0) + 1);
  return AUDIT_LABEL_CLASSES.map((labelClass) => ({
    labelClass,
    pages: counts.get(labelClass) ?? 0,
  }));
}

const NO_BRANDS: ReadonlySet<string> = new Set();

/**
 * Whether the Korean text rules read the page: what `pageLabel` calls `no_text_label` once the
 * findings are set aside (fetched, not script-rendered, not another language).
 */
export function wasRead(audit: PageAudit | null): boolean {
  if (audit === null) return false;
  const bare = { ...audit, disclosures: [], sellerOwned: [] };
  return pageLabel(bare, NO_BRANDS).labelClass === 'no_text_label';
}
