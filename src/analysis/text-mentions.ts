/**
 * Answers whose text names a brand that GenRank's entity list for the answer leaves out. Such an
 * answer cannot stand as evidence that only rivals were recommended, so it is kept out of quotes,
 * source panels and checklist evidence; GenRank's own counts are not changed.
 */
import type { EntityId, SurfaceId, WeekStart } from '@contracts/types.ts';
import { matchBrands, prepareText, type BrandTerms } from './mention.ts';
import type { QuestionWeeks } from './missing.ts';

/**
 * Whether `text` has a sure (not stoplist-only) match for the brand.
 *
 * @param brands every brand of the category, the brand included, so a name inside a longer rival
 *   name does not count.
 */
export function textNamesBrand(
  text: string,
  brandId: EntityId,
  brands: readonly BrandTerms[],
): boolean {
  const match = matchBrands(prepareText(text), brands).get(brandId);
  return match !== undefined && match.matchedChars > 0 && !match.ambiguous;
}

export interface TextMentionOptions {
  brandId: EntityId;
  surfaceIds: readonly SurfaceId[];
  windowWeeks: readonly WeekStart[];
  brands: readonly BrandTerms[];
}

/**
 * Answered responses in the window, on the current surfaces, whose text names the brand while
 * GenRank did not list it.
 */
export function textMentionsNotCounted(
  question: QuestionWeeks,
  options: TextMentionOptions,
): number {
  let count = 0;
  for (const week of options.windowWeeks) {
    const answers = question.weeks.get(week);
    if (!answers) continue;
    for (const surfaceId of options.surfaceIds) {
      const answer = answers.get(surfaceId);
      if (answer?.state !== 'answered' || answer.entityIds.has(options.brandId)) continue;
      const text = answer.response.response_text ?? '';
      if (textNamesBrand(text, options.brandId, options.brands)) count += 1;
    }
  }
  return count;
}
