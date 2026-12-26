/*
 * "남는 인용 페이지, 여기서 바로 확인" under a landing result: the open pages behind the two lead
 * brands' counts, each page once with every lead brand it names, and per brand what the outcome
 * line recounts. Built from the same lines and the same order as the first-screen row, so the
 * block and the row never disagree on a brand or its M.
 */
import type { QuestionLabel, SurfaceId } from '@contracts/types.ts';
import { arrivalTagFor, landingStartSentence, type LandingStart } from './brand-since.ts';
import { leadBrands } from './landing-brands.ts';
import type { CheckBrand } from './page-seen.ts';
import { brandLines, hasSeenButton, type BrandPageLink } from './question-top.ts';

export interface LandingCheckRow extends BrandPageLink {
  /** The lead brands whose pages without a text label found include this one. */
  names: string[];
  /** Set when an AI service first cited the page in the week it first named a lead brand. */
  arrival: string | null;
}

export interface LandingCheck {
  /** The rows the start line counts first, then other rows with an arrival tag, then the rest. */
  rows: LandingCheckRow[];
  brands: CheckBrand[];
  /** The block's first line, when a lead brand's start has an arrival page among `rows`. */
  start: LandingStart | null;
}

/** The block for one landing result, or null when no open page of the lead brands has buttons. */
export function landingCheck(
  label: Pick<
    QuestionLabel,
    'questionSlug' | 'brandSupport' | 'categoryKey' | 'sources' | 'agreement'
  >,
  surfaceName: (id: SurfaceId) => string,
): LandingCheck | null {
  const lead = leadBrands(label);
  if (lead === null) return null;
  const byId = new Map(brandLines(label, () => null).map((line) => [line.entityId, line]));
  const lines = lead.brands.flatMap((brand) => {
    const line = byId.get(brand.entityId);
    return line === undefined ? [] : [{ brand, line }];
  });
  // A page without buttons can never carry a mark; M still counts it, as the first-screen row does.
  const urlsOf = ({ line }: (typeof lines)[number]): string[] => [
    ...new Set(
      [...line.noLabelPages.shown, ...line.noLabelPages.folded]
        .map((page) => page.url)
        .filter(hasSeenButton),
    ),
  ];
  const rows = new Map<string, LandingCheckRow>();
  for (const { line } of lines) {
    for (const page of line.noLabelPages.shown) {
      if (!hasSeenButton(page.url) || rows.has(page.url)) continue;
      const names = lines
        .filter((item) => urlsOf(item).includes(page.url))
        .map((item) => item.brand.name);
      rows.set(page.url, { ...page, names, arrival: null });
    }
  }
  if (rows.size === 0) return null;
  const start = landingStartSentence(lead.brands, label.brandSupport, surfaceName, [
    ...rows.keys(),
  ]);
  const leadStarts = lead.brands.map((brand) => ({
    name: brand.name,
    starts: label.brandSupport.find((item) => item.entityId === brand.entityId)?.starts,
  }));
  const tagged = [...rows.values()].map((row) => ({
    ...row,
    arrival:
      start?.urls.includes(row.url) === true
        ? start.tag
        : arrivalTagFor(row.url, leadStarts, surfaceName),
  }));
  const isCounted = (row: LandingCheckRow): boolean => start?.urls.includes(row.url) === true;
  return {
    rows: [
      ...tagged.filter(isCounted),
      ...tagged.filter((row) => !isCounted(row) && row.arrival !== null),
      ...tagged.filter((row) => row.arrival === null),
    ],
    brands: lines.map((item) => {
      const urls = urlsOf(item);
      return {
        name: item.brand.name,
        total: item.brand.noTextLabel,
        urls,
        listed: urls.filter((url) => rows.has(url)).length,
        note: item.brand.note,
      };
    }),
    start,
  };
}
