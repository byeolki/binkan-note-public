import { describe, expect, it } from 'vitest';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import {
  LEAD_PAIR_MIN_ANSWER_CHARS,
  type CopiedPair,
  type LeadPair,
  type QuestionLabel,
  type SiteAudit,
} from '../../src/contracts/types.ts';
import {
  allPairsLinkFor,
  isPrefixPair,
  landingPlate,
  leadPairPlate,
  pageLineFor,
  plateLabelFor,
  plateMetaLead,
  questionLeadPair,
} from '../../src/components/lead-pair-view.ts';

const surfaceName = (id: string): string => `name:${id}`;

function withLead(update: (lead: LeadPair) => LeadPair | null): SiteAudit {
  const audit = structuredClone(SITE_AUDIT_FIXTURE);
  const lead = audit.headline.leadPair;
  if (lead === null) throw new Error('the fixture has a lead pair');
  audit.headline.leadPair = update(lead);
  return audit;
}

describe('leadPairPlate', () => {
  const lead = SITE_AUDIT_FIXTURE.headline.leadPair;
  if (lead === null) throw new Error('the fixture has a lead pair');
  const label = SITE_AUDIT_FIXTURE.questions.find(
    (question) => question.questionSlug === lead.questionSlug,
  );
  if (label === undefined) throw new Error('the lead pair has its question');

  it('shows both sentences of a differing pair, with the page host and its own source numbers', () => {
    const plate = leadPairPlate(SITE_AUDIT_FIXTURE, surfaceName);
    expect(plate).not.toBeNull();
    expect(lead.pair.answerSentence).not.toBe(lead.pair.pageSentence);
    expect(plate).toMatchObject({
      surfaceName: `name:${lead.pair.surfaceId}`,
      questionText: lead.questionText,
      questionPath: `/q/${lead.questionSlug}/`,
      genrankUrl: label.genrankUrl,
      answerSentence: lead.pair.answerSentence,
      pageSentence: lead.pair.pageSentence,
      isSame: false,
      showsPageSentence: true,
      linksQuestion: true,
      domain: label.sources.find((source) => source.url === lead.pair.url)?.domain,
      similarityNote: '유사도 0.71 자체 계산',
    });
    expect(plate?.pageLine).toContain('거의 같은 문장이');
    expect(plate?.allPairsLink).toBe(
      `거의 같은 문장 최소 ${String(SITE_AUDIT_FIXTURE.headline.pairsOnDisclosedPages.k)}쌍 모아 보기`,
    );
  });

  it('prints one sentence when the page carries the answer sentence as written', () => {
    const audit = withLead((item) => ({
      ...item,
      pair: { ...item.pair, pageSentence: ` ${item.pair.answerSentence} `, jaccard: 1 },
    }));
    const plate = leadPairPlate(audit, surfaceName);
    expect(plate?.isSame).toBe(true);
    expect(plate?.showsPageSentence).toBe(false);
    expect(plate?.similarityNote).toBe('유사도 1.00 자체 계산');
    expect(plate?.pageLine).toBe(
      `이 답변이 인용한 ${plate?.domain ?? ''} 글에도 같은 문장이 있고, 그 글에는 협찬·제휴 표시가 있어요.`,
    );
  });

  it('prints one sentence, still "거의 같은", when the page sentence is the answer sentence cut short', () => {
    const answerSentence = '유로탑이 적용되어 겉은 부드럽고 중심은 단단하게 지지하는 구조입니다.';
    const audit = withLead((item) => ({
      ...item,
      pair: {
        ...item.pair,
        answerSentence,
        pageSentence: '유로탑이 적용되어 겉은 부드럽고 중심은  단단하게 지지하는 구조',
        jaccard: 0.89,
      },
    }));
    const plate = leadPairPlate(audit, surfaceName);
    expect(plate).toMatchObject({ isSame: false, showsPageSentence: false, answerSentence });
    expect(plate?.pageLine).toContain('거의 같은 문장이');
    expect(plate?.similarityNote).toBe('유사도 0.89 자체 계산');
    expect(plateLabelFor(plate?.isSame ?? true)).toBe(
      '협찬·제휴 표시가 있는 글과 거의 같은 AI 답변 문장',
    );
  });

  it('is absent without a lead pair, for a pair off a disclosed page, and with no disclosed pair to list', () => {
    expect(
      leadPairPlate(
        withLead(() => null),
        surfaceName,
      ),
    ).toBeNull();
    expect(
      leadPairPlate(
        withLead((item) => ({ ...item, onDisclosedPage: false })),
        surfaceName,
      ),
    ).toBeNull();
    const none = structuredClone(SITE_AUDIT_FIXTURE);
    none.headline.pairsOnDisclosedPages = { ...none.headline.pairsOnDisclosedPages, k: 0 };
    expect(leadPairPlate(none, surfaceName)).toBeNull();
  });

  it('is absent when its question is not in the edition', () => {
    const audit = withLead((item) => ({ ...item, questionSlug: 'no-such-question' }));
    expect(leadPairPlate(audit, surfaceName)).toBeNull();
  });
});

/** A question of the fixture other than the lead pair's, so the plate's source shows. */
function otherQuestion(): QuestionLabel {
  const lead = SITE_AUDIT_FIXTURE.headline.leadPair;
  const label = SITE_AUDIT_FIXTURE.questions.find(
    (question) => question.questionSlug !== lead?.questionSlug && question.sources.length > 0,
  );
  if (label === undefined) throw new Error('the fixture has a second question with sources');
  return structuredClone(label);
}

function pairOn(label: QuestionLabel, fields: Partial<CopiedPair>): CopiedPair {
  const url = label.sources[0]?.url ?? 'https://a.example/post';
  return {
    id: `pair-${String(fields.jaccard ?? 0)}-${fields.answerSentence ?? ''}`,
    surfaceId: 'openai/gpt',
    url,
    answerSentence: '가'.repeat(LEAD_PAIR_MIN_ANSWER_CHARS),
    pageSentence: '나'.repeat(LEAD_PAIR_MIN_ANSWER_CHARS),
    jaccard: 0.5,
    pageDisclosed: true,
    ...fields,
  };
}

describe('landingPlate', () => {
  const fallback = leadPairPlate(SITE_AUDIT_FIXTURE, surfaceName);

  it("shows the first chip's question's most similar disclosed pair, not the edition's lead pair", () => {
    const label = otherQuestion();
    const best = pairOn(label, { jaccard: 0.9, answerSentence: '다'.repeat(40) });
    label.pairs = [
      pairOn(label, { jaccard: 0.6 }),
      best,
      pairOn(label, { jaccard: 0.99, pageDisclosed: false }),
    ];
    const plate = landingPlate(SITE_AUDIT_FIXTURE, label, surfaceName);
    expect(plate).toMatchObject({
      questionText: label.questionText,
      questionPath: `/q/${label.questionSlug}/`,
      genrankUrl: label.genrankUrl,
      answerSentence: best.answerSentence,
      domain: label.sources[0]?.domain,
      similarityNote: '유사도 0.90 자체 계산',
      allPairsLink: fallback?.allPairsLink,
      linksQuestion: false,
    });
  });

  it('skips a pair whose answer sentence is under the lead minimum, however similar', () => {
    const label = otherQuestion();
    const short = pairOn(label, {
      jaccard: 1,
      answerSentence: '짧'.repeat(LEAD_PAIR_MIN_ANSWER_CHARS - 1),
    });
    const long = pairOn(label, { jaccard: 0.7 });
    label.pairs = [short, long];
    expect(questionLeadPair(label)).toBe(long);
    expect(landingPlate(SITE_AUDIT_FIXTURE, label, surfaceName)?.answerSentence).toBe(
      long.answerSentence,
    );
  });

  it('keeps the first pair on a tie of similarity', () => {
    const label = otherQuestion();
    const first = pairOn(label, { jaccard: 0.8, answerSentence: '라'.repeat(35) });
    label.pairs = [first, pairOn(label, { jaccard: 0.8, answerSentence: '마'.repeat(35) })];
    expect(questionLeadPair(label)).toBe(first);
  });

  it("falls back to the edition's lead pair when the question has no pair to show, or there is no chip", () => {
    const label = otherQuestion();
    label.pairs = [
      pairOn(label, { jaccard: 0.9, pageDisclosed: false }),
      pairOn(label, { jaccard: 0.9, answerSentence: '짧은 문장' }),
    ];
    expect(fallback).not.toBeNull();
    expect(fallback?.linksQuestion).toBe(true);
    expect(landingPlate(SITE_AUDIT_FIXTURE, label, surfaceName)).toEqual(fallback);
    expect(landingPlate(SITE_AUDIT_FIXTURE, undefined, surfaceName)).toEqual(fallback);
  });

  it("drops the question link when the fallback pair is from the first chip's own question", () => {
    const lead = SITE_AUDIT_FIXTURE.headline.leadPair;
    const label = structuredClone(
      SITE_AUDIT_FIXTURE.questions.find((question) => question.questionSlug === lead?.questionSlug),
    );
    if (label === undefined) throw new Error('the lead pair has its question');
    label.pairs = [];
    expect(landingPlate(SITE_AUDIT_FIXTURE, label, surfaceName)).toEqual({
      ...fallback,
      linksQuestion: false,
    });
  });

  it('is absent when the edition counts no disclosed pair to link to', () => {
    const none = structuredClone(SITE_AUDIT_FIXTURE);
    none.headline.pairsOnDisclosedPages = { ...none.headline.pairsOnDisclosedPages, k: 0 };
    const label = otherQuestion();
    label.pairs = [pairOn(label, { jaccard: 0.9 })];
    expect(landingPlate(none, label, surfaceName)).toBeNull();
  });
});

describe('isPrefixPair', () => {
  it('reads a sentence cut short, either way round, as one sentence once trailing punctuation goes', () => {
    expect(
      isPrefixPair('겉은 부드럽고 중심은 단단한 구조입니다.', '겉은 부드럽고 중심은 단단한 구조'),
    ).toBe(true);
    expect(
      isPrefixPair('겉은 부드럽고 중심은 단단한 구조', '겉은 부드럽고 중심은 단단한 구조입니다!'),
    ).toBe(true);
    expect(isPrefixPair('겉은 부드러운 구조입니다.', '겉은 부드러운 구조입니다')).toBe(true);
  });

  it('keeps both sentences when either one has words the other lacks', () => {
    expect(
      isPrefixPair(
        '겉은 부드럽고 중심은 단단한 구조입니다.',
        '겉은 딱딱하고 중심은 단단한 구조입니다.',
      ),
    ).toBe(false);
    expect(
      isPrefixPair('중심은 단단한 구조입니다.', '겉은 부드럽고 중심은 단단한 구조입니다.'),
    ).toBe(false);
    expect(
      isPrefixPair(
        '강의 녹음까지 필요하면 Notability가 좋다는 평가가 있어요.',
        '강의 녹음까지 필요하면 Notability.',
      ),
    ).toBe(false);
    expect(isPrefixPair('겉은 부드럽고 중심은 단단한 구조입니다.', '...')).toBe(false);
  });
});

describe('lead pair copy', () => {
  it('says the sentences match without saying which way the text went', () => {
    for (const line of [pageLineFor('a.example', true), pageLineFor('a.example', false)]) {
      expect(line).toMatch(/^이 답변이 인용한 a\.example 글에도 /u);
      expect(line).not.toMatch(/베끼|베낀|복사|따라/u);
      expect(line).not.toMatch(/[\u2013\u2014]/u);
    }
  });

  it('counts the near-same pairs as a lower bound', () => {
    expect(allPairsLinkFor(13)).toBe('거의 같은 문장 최소 13쌍 모아 보기');
  });

  it('frames the plate as one answer out of the whole edition', () => {
    expect(plateMetaLead(93)).toBe('질문 93개 중 한 답변');
  });

  it('names the plate "거의 같은" whenever the sentences differ', () => {
    expect(plateLabelFor(true)).toBe('협찬·제휴 표시가 있는 글과 같은 AI 답변 문장');
    expect(plateLabelFor(false)).toBe('협찬·제휴 표시가 있는 글과 거의 같은 AI 답변 문장');
  });
});
