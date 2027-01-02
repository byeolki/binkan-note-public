/*
 * The landing's one-sentence finding and its first-screen copy, pure over the derived audit so a
 * unit test reproduces every number. The finding names the purchase category with the highest
 * share of answers citing a disclosed page, then attaches how many of those answers hold none of
 * the disclosure words in their own text. The category's other count, answer sentences almost the
 * same as a sentence on a disclosed page (or, without such a pair, cited pages that are the
 * recommended brand's own), goes to the category's result block, where the pair itself sits.
 */
import type { Count, SiteAudit } from '@contracts/types.ts';
import { silentAfterLine } from './answer-words.ts';
import { floorCount } from './label-copy.ts';
import { disclosedSentenceCount } from './landing-result.ts';

/**
 * The landing h1: what to check in the posts an AI cites, before paying. It promises no timing; the
 * time a trip took is said only after the visitor comes back from the page.
 */
export const LANDING_HED = 'AI가 추천 근거로 든 글, 결제하기 전에 협찬·제휴 표시부터 보세요';

/** The key term of the h1 and the finding, which must not break at its middle dot. */
export const LANDING_HED_TERM = '협찬·제휴';

/** Who opens the site and when; the h1 already says what they see. */
export const LANDING_SUB =
  '내일 매트리스를 결제할 사람이 오늘 밤, 두 브랜드 중 하나를 고르기 직전에 보는 곳이에요';

/** The landing's page title, before the site name. */
export const LANDING_TITLE =
  'AI가 추천 근거로 든 글에서 협찬·제휴 표시를 직접 찾아보고 걸린 시간을 재는 곳';

export type FindingPart =
  | { kind: 'disclosed_sentences'; sentences: number }
  | { kind: 'brand_side'; pages: number; pagesCited: number };

export interface LandingFinding {
  categoryKey: string;
  nameKo: string;
  /** Answers with a citation in the category, k of them citing a page with a visible disclosure. */
  answers: Count;
  part: FindingPart;
  /** Of the answers citing a disclosed page (n), those whose text holds no disclosure word (k). */
  silent: Count;
  /** The finding, one sentence. */
  sentence: string;
  /** The silent count after the finding, one sentence; null when it is zero. */
  silentSentence: string | null;
  /**
   * The category's part for its result block, one sentence read under the block's heading; null
   * when it would be a zero of a lower bound.
   */
  partSentence: string | null;
  /** The same part as a sentence that stands on its own, for the landing card; null as above. */
  partLead: string | null;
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

function brandSideSentence(
  nameKo: string,
  part: FindingPart & { kind: 'brand_side' },
): string | null {
  // Brand-side pages are a lower bound, so "0곳" would state an absence the matcher cannot know.
  if (part.pages === 0) return null;
  return `${nameKo} 답변들이 인용한 페이지 ${String(part.pagesCited)}곳 중 ${floorCount(part.pages, '곳')}은 추천된 브랜드 쪽 페이지예요.`;
}

// The block's heading already names sentences almost the same as a disclosed page's, so the part
// only adds the category's total; restating the heading read as a repeat with another number.
function partSentence(nameKo: string, part: FindingPart): string | null {
  if (part.kind === 'brand_side') return brandSideSentence(nameKo, part);
  return `${nameKo} 답변 전체에서는 그런 문장이 ${floorCount(part.sentences, '개')}예요.`;
}

function partLead(nameKo: string, part: FindingPart): string | null {
  if (part.kind === 'brand_side') return brandSideSentence(nameKo, part);
  return `${nameKo} 답변 전체로 보면 문장 ${floorCount(part.sentences, '개')}가 협찬·제휴 표시가 있는 페이지의 문장과 거의 같아요.`;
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
  const silent = audit.categories.find((item) => item.categoryKey === top.categoryKey)
    ?.answersSilentOnDisclosure ?? { k: 0, n: top.count.k };
  return {
    categoryKey: top.categoryKey,
    nameKo: top.nameKo,
    answers: top.count,
    part,
    silent,
    sentence: `인용이 있는 ${top.nameKo} 답변 ${String(top.count.n)}개 중 ${floorCount(top.count.k, '개')}가 협찬·제휴 표시가 있는 페이지를 인용했어요.`,
    silentSentence: silentAfterLine(silent),
    partSentence: partSentence(top.nameKo, part),
    partLead: partLead(top.nameKo, part),
  };
}
