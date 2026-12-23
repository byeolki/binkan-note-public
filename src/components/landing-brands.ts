/*
 * The landing result's two-brand line: the brands the question page opens by default (the two the
 * most AI services named), each with its read cited pages that name it and carry no text label
 * found, linking to the question page with those brands picked. The same rule and the same count
 * as the brand rows there, so the two pages never disagree.
 */
import type { QuestionLabel } from '@contracts/types.ts';
import { questionLabelPath } from './audit-data.ts';
import { hashFor } from './question-pick.ts';
import { NO_LABEL_HEAD, brandLines, defaultBrands, isDefaultTied } from './question-top.ts';

export interface LeadBrand {
  name: string;
  /** M: read cited pages naming the brand with no text label found; not a lower bound. */
  noTextLabel: number;
  /** N: read cited pages naming the brand. */
  named: number;
  /** The question page with this brand picked first and the other default brand second. */
  href: string;
  /** The words after the name: the count, or that no page named the brand. */
  count: string;
  /** The link text: the name and the count joined by a no-break space. */
  text: string;
  /**
   * The text bound to the link on one line: the lead's last word for the first brand, a middle dot
   * for the others. A link then never stands alone on a line, where it would need a 44px target.
   */
  before: string;
}

export interface LeadBrands {
  /** Before the links, e.g. "AI 서비스가 가장 많이 말한 두 브랜드, 글자로 된 표시를 못 찾은 곳". */
  lead: string;
  /** The lead without its last word, which the first brand carries in `before`. */
  leadHead: string;
  brands: LeadBrand[];
}

function leadText(count: number, isTied: boolean): string {
  if (count === 1) return `AI 서비스가 가장 많이 말한 브랜드, ${NO_LABEL_HEAD}`;
  return isTied
    ? `AI 서비스가 가장 많이 말한 브랜드 가운데 두 곳, ${NO_LABEL_HEAD}`
    : `AI 서비스가 가장 많이 말한 두 브랜드, ${NO_LABEL_HEAD}`;
}

/** The line for the question's default brands, or null when its answers name no brand. */
export function leadBrands(
  label: Pick<QuestionLabel, 'questionSlug' | 'brandSupport' | 'categoryKey' | 'sources'>,
): LeadBrands | null {
  const lines = brandLines(label, () => null);
  const split = defaultBrands(lines);
  if (split.shown.length === 0) return null;
  const path = questionLabelPath(label.questionSlug);
  const lead = leadText(split.shown.length, isDefaultTied(split));
  const cut = lead.lastIndexOf(' ') + 1;
  return {
    lead,
    leadHead: lead.slice(0, cut),
    brands: split.shown.map((line, index) => {
      const others = split.shown.filter((other) => other.key !== line.key).map((o) => o.key);
      const count =
        line.counts.named === 0 ? '이름이 나온 곳 못 찾음' : `${String(line.counts.noTextLabel)}곳`;
      return {
        name: line.name,
        noTextLabel: line.counts.noTextLabel,
        named: line.counts.named,
        href: `${path}${hashFor([line.key, ...others])}`,
        count,
        text: `${line.name}\u00a0${count}`,
        before: index === 0 ? lead.slice(cut) : '·',
      };
    }),
  };
}
