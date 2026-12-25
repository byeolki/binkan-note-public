import { SiteAuditSchema, deltaSize, questionChanged } from '../../src/contracts/audit-schemas.ts';
import type { QuestionLabel, SiteAudit } from '../../src/contracts/types.ts';

/*
 * The audit with every near-copy pair removed, edition totals kept consistent, for the /copied/
 * empty state: the committed fixture has pairs on disclosed pages.
 */

function withoutPairs(label: QuestionLabel): QuestionLabel {
  const effect = { ...label.toggleEffect, sentences: 0 };
  return {
    ...label,
    copiedPairs: 0,
    pairs: [],
    toggleEffect: effect,
    counts: { ...label.counts, pairs: { k: 0, n: 0 } },
    // The previous edition's pairs go too, so no question reads as changed by the removal.
    previous: label.previous === null ? null : { ...label.previous, pairs: { k: 0, n: 0 } },
    answers: label.answers.map((answer) => ({
      ...answer,
      sentences: answer.sentences.map((sentence) => ({ ...sentence, pairIds: [], strike: null })),
    })),
    beforePaying: label.beforePaying
      .filter((item) => item.kind !== 'disclosed_pair')
      .map((item) => (item.kind === 'toggle' ? { ...item, effect } : item)),
  };
}

export function withoutCopiedPairs(source: SiteAudit): SiteAudit {
  return SiteAuditSchema.parse({
    ...source,
    headline: {
      ...source.headline,
      copiedPairs: {
        total: 0,
        bySurface: source.headline.copiedPairs.bySurface.map((entry) => ({ ...entry, pairs: 0 })),
      },
      pairsOnDisclosedPages: { k: 0, n: 0 },
      leadPair: null,
    },
    categories: source.categories.map((category) => ({ ...category, copiedPairs: 0 })),
    questions: source.questions.map(withoutPairs),
    changedQuestions: source.changedQuestions
      .map((entry) => ({ ...entry, deltas: { ...entry.deltas, pairs: 0 } }))
      .filter((entry) => questionChanged(entry.deltas))
      .sort(
        (a, b) =>
          deltaSize(b.deltas) - deltaSize(a.deltas) || a.questionSlug.localeCompare(b.questionSlug),
      ),
  });
}
