import { describe, expect, it } from 'vitest';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import { loadDerivedSite } from '../../src/contracts/load-derived-site.ts';
import type { QuestionLabel } from '../../src/contracts/types.ts';
import {
  answerEvidence,
  answersByEvidence,
  answersCitingDisclosed,
  closestPair,
  nextEditionWeek,
  orderedCategories,
  questionsOf,
  reAskLink,
  recommendedQuestions,
  resolveAudit,
  sourceGroups,
  workedExample,
} from '../../src/components/audit-data.ts';
import { buildQuestionIndex, searchQuestions } from '../../src/components/question-search.ts';
import {
  answerEvidenceLine,
  foldedPagesLine,
  headlineFact,
  pairsCount,
  staleLine,
  toggleEffectLine,
} from '../../src/components/label-copy.ts';

const site = loadDerivedSite('fixtures/snapshot/site-derived.json');
const audit = SITE_AUDIT_FIXTURE;

function question(slug: string): QuestionLabel {
  const label = audit.questions.find((item) => item.questionSlug === slug);
  if (label === undefined) throw new Error(`fixture lacks ${slug}`);
  return label;
}

const mattress = question('mattress-best-value');

describe('where the audit comes from', () => {
  it('uses the site audit when present', () => {
    expect(resolveAudit({ ...site, audit }, {})).toBe(audit);
  });

  it('falls back to the contract fixture only in a fixture build', () => {
    const bare = { ...site };
    delete bare.audit;
    expect(resolveAudit(bare, {})?.week).toBe(audit.week);
    expect(resolveAudit(bare, { SITE_JSON: 'x.json' })).toBeUndefined();
  });
});

describe('orderings', () => {
  it('lists purchase categories first and toggle questions first within them', () => {
    expect(orderedCategories(audit).map((category) => category.purchase)).toEqual([true, false]);
    expect(questionsOf(audit, 'products-home-mattresses')[0]?.questionSlug).toBe(
      'mattress-best-value',
    );
    expect(workedExample(audit)?.questionSlug).toBe('mattress-best-value');
  });

  it('orders answers by evidence marks and keeps derive order on ties', () => {
    expect(answersByEvidence(mattress).map((answer) => answer.surfaceId)).toEqual([
      'openai/gpt-5.5',
      'google/gemini-3-flash',
      'serpapi/naver-ai-mode',
    ]);
  });

  it('puts no-text-label pages first and banner candidates after them', () => {
    const groups = sourceGroups(mattress);
    expect(groups.noTextLabel).toEqual([]);
    expect(groups.bannerCandidates.map((source) => source.domain)).toEqual(['blog.naver.com']);
    expect(groups.disclosed).toHaveLength(2);
    expect(groups.rest.map((group) => group.labelClass)).toEqual([
      'brand_side',
      'affiliate_link_only',
      'unreachable',
      'not_checked',
    ]);
  });

  it('finds the most similar pair', () => {
    expect(closestPair(audit)?.pair.jaccard).toBe(0.83);
  });
});

describe('counts', () => {
  it('reproduces the headline answer count from the question labels', () => {
    const counted = audit.questions.flatMap(answersCitingDisclosed).length;
    expect(counted).toBe(audit.headline.answersCitingDisclosed.k);
  });

  it('words each answer evidence line with the disclosed pages taken out', () => {
    const gemini = mattress.answers[1];
    if (gemini === undefined) throw new Error('fixture lacks the second answer');
    expect(answerEvidenceLine(answerEvidence(mattress, gemini))).toBe(
      '인용 페이지 3곳 중 협찬·제휴 표시를 찾은 1곳을 빼면 2곳',
    );
  });

  it('writes pair counts as lower bounds and folded pages as the pages a label was found on', () => {
    expect(pairsCount(5)).toBe('최소 5쌍');
    expect(pairsCount(0)).toBe('0쌍');
    expect(foldedPagesLine(2)).toBe('협찬·제휴 표시를 찾은 페이지 2곳을 접었어요.');
  });

  it('states the toggle effect and the headline with "적어도" and the denominator first', () => {
    expect(toggleEffectLine(mattress.toggleEffect)).toBe(
      '이 질문에서 가려지는 것: 문장 1개, 답변 1개, 인용 페이지 2곳',
    );
    expect(headlineFact({ k: 2, n: 4 })).toBe(
      '인용이 있는 AI 답변 4개 중 적어도 2개 (50%)가 협찬·제휴 표시가 있는 페이지를 인용했어요.',
    );
    expect(headlineFact({ k: 0, n: 4 })).toBe(
      '인용이 있는 AI 답변 4개 중 0개 (0%)가 협찬·제휴 표시가 있는 페이지를 인용했어요.',
    );
    expect(staleLine('2026-12-20')).toBe('오래된 글 (발행 24개월 넘음, 2024년 12월 20일 이전)');
    expect(nextEditionWeek('2026-12-27')).toBe('2027-01-03');
  });
});

describe('re-ask links', () => {
  it('names a prefilled search link as a search page, not as the AI box', () => {
    const naver = mattress.answers[2];
    if (naver === undefined) throw new Error('fixture lacks the Naver answer');
    expect(reAskLink(naver)).toMatchObject({ destination: '네이버 검색', kind: 'prefilled' });
  });

  it('falls back to the service home page, and refuses non-web addresses', () => {
    expect(reAskLink({ surfaceId: 'openai/gpt-5.5', reAskUrl: null })).toEqual({
      href: 'https://chatgpt.com/',
      destination: 'ChatGPT',
      kind: 'home',
    });
    expect(
      reAskLink({ surfaceId: 'anthropic/claude', reAskUrl: 'javascript:alert(1)' })?.kind,
    ).toBe('home');
    expect(reAskLink({ surfaceId: 'unknown/x', reAskUrl: null })).toBeNull();
  });
});

describe('brand page rows', () => {
  it('lists the questions whose latest answers named the brand', () => {
    const worklist = site.worklists[0];
    if (worklist === undefined) throw new Error('fixture has no worklist');
    const rows = recommendedQuestions(worklist, audit);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.surfaces.length).toBeGreaterThan(0);
  });
});

describe('search index', () => {
  const index = buildQuestionIndex(audit);

  it('holds questions and categories only, without answer text', () => {
    expect(Object.keys(index).sort()).toEqual(['categories', 'questions']);
    const json = JSON.stringify(index);
    for (const label of audit.questions) {
      for (const answer of label.answers) {
        for (const sentence of answer.sentences) expect(json).not.toContain(sentence.text);
      }
    }
  });

  it('matches with or without spaces, and by category name', () => {
    expect(searchQuestions(index, '매트 리스').questions.map((entry) => entry.path)).toEqual([
      '/q/mattress-best-value/',
    ]);
    expect(searchQuestions(index, '카페').categories).toHaveLength(1);
    expect(searchQuestions(index, '  ').questions).toEqual([]);
  });
});
