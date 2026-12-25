/*
 * Answer sentences and copied-pair sentences reach every view, card and index from the derived
 * audit, so they are decoded here once, at load, instead of at each place that shows them. Pairs
 * are placed by `pairIds` and strikes by `strike`, both set by the analysis, and similarity is a
 * stored number, so decoding the text moves no mark and changes no value.
 */
import type {
  AnswerView,
  CopiedPair,
  DerivedSite,
  QuestionLabel,
  SiteAudit,
} from '@contracts/types.ts';
import { decodeEntities } from './html-entities.ts';

function plainAnswer(answer: AnswerView): AnswerView {
  return {
    ...answer,
    sentences: answer.sentences.map((sentence) => ({
      ...sentence,
      text: decodeEntities(sentence.text),
    })),
  };
}

function plainPair(pair: CopiedPair): CopiedPair {
  return {
    ...pair,
    answerSentence: decodeEntities(pair.answerSentence),
    pageSentence: decodeEntities(pair.pageSentence),
  };
}

function plainLabel(label: QuestionLabel): QuestionLabel {
  return { ...label, answers: label.answers.map(plainAnswer), pairs: label.pairs.map(plainPair) };
}

function plainAudit(audit: SiteAudit): SiteAudit {
  return { ...audit, questions: audit.questions.map(plainLabel) };
}

/** The site with every answer sentence and copied-pair sentence entity-decoded; input unchanged. */
export function withPlainSentences(site: DerivedSite): DerivedSite {
  return site.audit === undefined ? site : { ...site, audit: plainAudit(site.audit) };
}
