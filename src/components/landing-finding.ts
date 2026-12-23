/*
 * The landing's one-sentence finding and its first-screen copy, pure over the derived audit so a
 * unit test reproduces every number. The finding names the purchase category with the highest
 * share of answers citing a disclosed page, then attaches a count only this site makes: answer
 * sentences almost the same as a sentence on a disclosed page, or, when the category has no such
 * pair, cited pages that are the recommended brand's own (left out when that count is zero).
 */
import type { Count, SiteAudit } from '@contracts/types.ts';
import { floorCount } from './label-copy.ts';
import { disclosedSentenceCount } from './landing-result.ts';

/** The first screen's one-line result definition, the landing h1. */
export const LANDING_HED =
  'AI가 추천한 두 브랜드, 협찬·제휴 표시가 있는 글과 자기 페이지를 빼면 남는 인용 페이지를 보세요';

/** The key term of the h1 and the finding, which must not break at its middle dot. */
export const LANDING_HED_TERM = '협찬·제휴';

/** Who opens the site and when; the h1 already says what they see. */
export const LANDING_SUB =
  '내일 매트리스를 결제할 사람이 오늘 밤, 두 브랜드 중 하나를 고르기 직전에 보는 곳이에요';

/** The landing's page title, before the site name. */
export const LANDING_TITLE =
  'AI가 추천한 두 브랜드, 협찬·제휴 표시가 있는 글과 자기 페이지를 빼면 남는 인용 페이지';

/** The whole definition in one sentence, for the landing description. */
export const LANDING_DEFINITION =
  'AI가 추천한 브랜드 둘 가운데 하나를 결제하기 전에, 협찬·제휴 표시를 찾은 글과 그 브랜드 자기 페이지를 빼면 각 브랜드 이름이 남는 인용 페이지가 몇 곳이고 어디인지 보여 줘요.';

export type FindingPart =
  | { kind: 'disclosed_sentences'; sentences: number }
  | { kind: 'brand_side'; pages: number; pagesCited: number };

export interface LandingFinding {
  categoryKey: string;
  nameKo: string;
  /** Answers with a citation in the category, k of them citing a page with a visible disclosure. */
  answers: Count;
  part: FindingPart;
  /** The finding, one sentence. */
  sentence: string;
  /** The attached count, one sentence; null when it would be a zero of a lower bound. */
  partSentence: string | null;
}

function findingPart(
  audit: Pick<SiteAudit, 'categories' | 'questions'>,
  categoryKey: string,
): FindingPart {
  const sentences = audit.questions
    .filter((label) => label.categoryKey === categoryKey)
    .reduce((sum, label) => sum + disclosedSentenceCount(label), 0);
  if (sentences > 0) return { kind: 'disclosed_sentences', sentences };
  const category = audit.categories.find((item) => item.categoryKey === categoryKey);
  return {
    kind: 'brand_side',
    pages: category?.rows.find((row) => row.labelClass === 'brand_side')?.pages ?? 0,
    pagesCited: category?.pagesCited ?? 0,
  };
}

function partSentence(part: FindingPart): string | null {
  if (part.kind === 'disclosed_sentences') {
    return `그 답변들의 문장 ${floorCount(part.sentences, '개')}는 표시가 있는 페이지의 문장과 거의 같아요.`;
  }
  // Brand-side pages are a lower bound, so "0곳" would state an absence the matcher cannot know.
  if (part.pages === 0) return null;
  return `답변들이 인용한 페이지 ${String(part.pagesCited)}곳 중 ${floorCount(part.pages, '곳')}은 추천된 브랜드 쪽 페이지예요.`;
}

/**
 * The finding, or undefined when no purchase category has an answer citing a disclosed page.
 * Ties keep the headline's category order.
 */
export function landingFinding(
  audit: Pick<SiteAudit, 'headline' | 'categories' | 'questions'>,
): LandingFinding | undefined {
  const share = (count: Count): number => count.k / count.n;
  const candidates = audit.headline.byCategory.filter(
    (entry) => entry.purchase && entry.count.n > 0 && entry.count.k > 0,
  );
  const top = candidates.reduce<(typeof candidates)[number] | undefined>(
    (best, entry) => (best === undefined || share(entry.count) > share(best.count) ? entry : best),
    undefined,
  );
  if (top === undefined) return undefined;
  const part = findingPart(audit, top.categoryKey);
  return {
    categoryKey: top.categoryKey,
    nameKo: top.nameKo,
    answers: top.count,
    part,
    sentence: `인용이 있는 ${top.nameKo} 답변 ${String(top.count.n)}개 중 ${floorCount(top.count.k, '개')}가 협찬·제휴 표시가 있는 페이지를 인용했어요.`,
    partSentence: partSentence(part),
  };
}
