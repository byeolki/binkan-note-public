import { describe, expect, it } from 'vitest';
import { withPlainSentences } from '../../src/components/audit-text.ts';
import { loadDerivedSite } from '../../src/contracts/load-derived-site.ts';
import type { DerivedSite, QuestionLabel } from '../../src/contracts/types.ts';

const site = loadDerivedSite('fixtures/snapshot/site-derived.json');

function firstLabelWithPair(input: DerivedSite): QuestionLabel {
  const label = input.audit?.questions.find((item) => item.pairs.length > 0);
  if (label === undefined) throw new Error('fixture has no question with a copied pair');
  return label;
}

function withEncodedText(input: DerivedSite): DerivedSite {
  const label = firstLabelWithPair(input);
  const [pair, ...otherPairs] = label.pairs;
  if (pair === undefined || input.audit === undefined) return input;
  const encoded: QuestionLabel = {
    ...label,
    pairs: [{ ...pair, pageSentence: '연계&middot;분석 &lsquo;1위&rsquo;' }, ...otherPairs],
    answers: label.answers.map((answer) => ({
      ...answer,
      sentences: answer.sentences.map((sentence) => ({
        ...sentence,
        text: `${sentence.text} 티 &amp; 디저트`,
      })),
    })),
  };
  return {
    ...input,
    audit: {
      ...input.audit,
      questions: input.audit.questions.map((item) => (item === label ? encoded : item)),
    },
  };
}

describe('withPlainSentences', () => {
  const encoded = withEncodedText(site);
  const plain = withPlainSentences(encoded);
  const before = firstLabelWithPair(encoded);
  const after = firstLabelWithPair(plain);

  it('decodes pair page sentences and answer sentences', () => {
    expect(after.pairs[0]?.pageSentence).toBe('연계·분석 ‘1위’');
    const texts = after.answers.flatMap((answer) => answer.sentences.map((s) => s.text));
    expect(texts.every((text) => text.endsWith(' 티 & 디저트'))).toBe(true);
  });

  it('keeps pair marks, strikes and similarity as they were', () => {
    const marks = (label: QuestionLabel) =>
      label.answers.map((answer) => answer.sentences.map((s) => [s.pairIds, s.strike]));
    expect(marks(after)).toEqual(marks(before));
    expect(after.pairs.map((pair) => [pair.id, pair.jaccard, pair.url])).toEqual(
      before.pairs.map((pair) => [pair.id, pair.jaccard, pair.url]),
    );
  });

  it('leaves its input unchanged', () => {
    expect(firstLabelWithPair(encoded).pairs[0]?.pageSentence).toBe(
      '연계&middot;분석 &lsquo;1위&rsquo;',
    );
  });

  it('returns a site without an audit as it is', () => {
    const { audit, ...rest } = site;
    expect(audit).toBeDefined();
    const noAudit: DerivedSite = rest;
    expect(withPlainSentences(noAudit)).toBe(noAudit);
  });
});
