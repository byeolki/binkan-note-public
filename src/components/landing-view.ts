/*
 * Counts the landing and index tables show, computed from the derived audit only. Pure, so every
 * figure on the landing is reproducible in a unit test.
 */
import type { CategoryAudit, Count, QuestionLabel, SiteAudit } from '@contracts/types.ts';
import { answersCitingDisclosed, questionsOf } from './audit-data.ts';

/** k of n as a fraction of 1 for a bar; 0 when nothing was counted. */
export function shareOf(count: Count): number {
  return count.n === 0 ? 0 : count.k / count.n;
}

/** "51.1%", one decimal, or an empty string when n is 0. */
export function percentText(count: Count): string {
  return count.n === 0 ? '' : `${(Math.round(shareOf(count) * 1000) / 10).toFixed(1)}%`;
}

/** Answers of one question citing a page with a visible disclosure, out of answers with citations. */
export function questionCount(label: QuestionLabel): Count {
  return {
    k: answersCitingDisclosed(label).length,
    n: label.answers.filter((answer) => answer.citedUrls.length > 0).length,
  };
}

/** Categories by share of answers citing a disclosed page, highest first; ties keep their order. */
export function byShare(categories: readonly CategoryAudit[]): CategoryAudit[] {
  return categories
    .map((category, index) => ({ category, index }))
    .sort(
      (a, b) =>
        shareOf(b.category.answersCitingDisclosed) - shareOf(a.category.answersCitingDisclosed) ||
        a.index - b.index,
    )
    .map(({ category }) => category);
}

/** Questions of a category by share, highest first, then by pairs; ties keep index order. */
export function questionsByShare(audit: SiteAudit, categoryKey: string): QuestionLabel[] {
  return questionsOf(audit, categoryKey)
    .map((label, index) => ({ label, index, count: questionCount(label) }))
    .sort(
      (a, b) =>
        shareOf(b.count) - shareOf(a.count) ||
        b.label.copiedPairs - a.label.copiedPairs ||
        a.index - b.index,
    )
    .map(({ label }) => label);
}

export interface PairTotals {
  pairs: number;
  /** Distinct answer sentences that have at least one pair. */
  sentences: number;
  answers: number;
  /** Distinct cited pages, per question, that hold a paired sentence. */
  pages: number;
  /** Pairs whose two sentences are the same to the character (similarity 1.00). */
  identical: number;
}

export function pairTotals(audit: SiteAudit): PairTotals {
  let sentences = 0;
  let answers = 0;
  let pages = 0;
  let pairs = 0;
  let identical = 0;
  for (const label of audit.questions) {
    pairs += label.pairs.length;
    identical += label.pairs.filter((pair) => pair.jaccard >= 1).length;
    pages += new Set(label.pairs.map((pair) => pair.url)).size;
    for (const answer of label.answers) {
      const marked = answer.sentences.filter((sentence) => sentence.pairIds.length > 0).length;
      sentences += marked;
      if (marked > 0) answers += 1;
    }
  }
  return { pairs, sentences, answers, pages, identical };
}
