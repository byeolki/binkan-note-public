/*
 * The landing result's two-brand row: the brands the question page opens by default (the two the
 * most AI services named), each with its read cited pages that name it and carry no text label
 * found, linking to the question page with those brands picked. The same rule and the same count
 * as the brand rows there, so the two pages never disagree. The row's label uses the h1's words,
 * so a reader sees that this row is what the h1 promised.
 */
import type { QuestionLabel } from '@contracts/types.ts';
import { questionLabelPath } from './audit-data.ts';
import { hashFor } from './question-pick.ts';
import { brandLines, defaultBrands, isDefaultTied } from './question-top.ts';

/** The row's label, in the words of the h1 ("…빼면 남는 인용 페이지"). */
export const LEAD_BRANDS_LABEL = '남는 인용 페이지';

/**
 * M is what the text rules did not find; on the landing the row's counts sit under an h1 about
 * what is left, so the caution goes right under them, short enough for one line at 390.
 */
export const LEAD_BRANDS_CAUTION = '표시를 못 찾았다고 협찬이 없던 건 아니에요';

export interface LeadBrand {
  entityId: string;
  name: string;
  /** The brand's GenRank.com page, linked beside its name. */
  genrankUrl: string;
  /** M: read cited pages naming the brand with no text label found; not a lower bound. */
  noTextLabel: number;
  /** N: read cited pages naming the brand. */
  named: number;
  /** Cited pages that could not be read, which may name the brand. */
  notRead: number;
  /** The question page with this brand picked first and the other default brand second. */
  href: string;
  /** The count after the name inside the link, or null when no read page names the brand. */
  count: string | null;
  /** Plain text after the link when no read page names the brand, kept apart from any number. */
  note: string | null;
}

export interface LeadBrands {
  label: string;
  /** Which brands these are, for the label's title: the most named two, or two of a tie. */
  which: string;
  caution: string;
  brands: LeadBrand[];
}

function whichText(count: number, isTied: boolean): string {
  if (count === 1) return 'AI 서비스가 가장 많이 말한 브랜드예요';
  return isTied
    ? 'AI 서비스가 가장 많이 말한 브랜드 가운데 두 곳이에요'
    : 'AI 서비스가 가장 많이 말한 두 브랜드예요';
}

/** Unread pages may name the brand, so "no name found" speaks of the read ones only. */
function noneNamedNote(notRead: number): string {
  return notRead > 0 ? `읽은 곳엔 이름 없음 · 못 읽은 곳 ${String(notRead)}` : '이름 나온 곳 없음';
}

/**
 * The row for the question's default brands, or null when its answers name no brand. The brand the
 * figure above names as agreed leads the row when it is one of the two, so the two blocks name it
 * in the same place on every chip.
 */
export function leadBrands(
  label: Pick<
    QuestionLabel,
    'questionSlug' | 'brandSupport' | 'categoryKey' | 'sources' | 'agreement'
  >,
): LeadBrands | null {
  const lines = brandLines(label, () => null);
  const split = defaultBrands(lines);
  const agreedId = label.agreement?.brand.entityId;
  const isAgreed = (line: (typeof lines)[number]): number => (line.entityId === agreedId ? 1 : 0);
  const shown = split.shown.toSorted((a, b) => isAgreed(b) - isAgreed(a));
  if (split.shown.length === 0) return null;
  const path = questionLabelPath(label.questionSlug);
  return {
    label: LEAD_BRANDS_LABEL,
    which: whichText(split.shown.length, isDefaultTied(split)),
    caution: LEAD_BRANDS_CAUTION,
    brands: shown.map((line) => {
      const others = shown.filter((other) => other.key !== line.key).map((o) => o.key);
      const isNamed = line.counts.named > 0;
      return {
        entityId: line.entityId,
        name: line.name,
        genrankUrl: line.genrankUrl,
        noTextLabel: line.counts.noTextLabel,
        named: line.counts.named,
        notRead: line.counts.notRead,
        href: `${path}${hashFor([line.key, ...others])}`,
        count: isNamed ? `${String(line.counts.noTextLabel)}곳` : null,
        note: isNamed ? null : noneNamedNote(line.counts.notRead),
      };
    }),
  };
}
