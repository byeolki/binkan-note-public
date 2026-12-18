import { describe, expect, it } from 'vitest';
import {
  actionableShareLine,
  categoryMatchLead,
  checklistFindingLine,
  gapsShownLine,
  graphFallbackTitle,
  noGapLine,
  rankLine,
  rateBaseLine,
  subHeadline,
  uncoveredLead,
  uncoveredOutLink,
} from '../../src/components/copy.ts';
import { actionTarget, nextGap } from '../../src/components/site-data.ts';
import type { Worklist } from '../../src/contracts/types.ts';
import { loadDerivedSite } from '../../src/contracts/load-derived-site.ts';

const site = loadDerivedSite('fixtures/snapshot/site-derived.json');

function worklistWith(predicate: (worklist: Worklist) => boolean): Worklist {
  const worklist = site.worklists.find(predicate);
  if (worklist === undefined) throw new Error('fixture lacks a worklist for this case');
  return worklist;
}

describe('audit rate base and no-gap state (C1)', () => {
  it('names the questions the rate pools and the category total', () => {
    expect(rateBaseLine('다른제과', 1, 6)).toBe(
      '다른제과가 한 번이라도 나온 질문 1개 기준 (카테고리 질문 6개 중)',
    );
    expect(rateBaseLine('구름다방', 5, 5)).toBe(
      '구름다방이 한 번이라도 나온 질문 5개 기준 (카테고리 질문 5개 중)',
    );
  });

  it('points to the never-named questions only when there are some', () => {
    expect(noGapLine('다른제과', 1, 5)).toBe(
      '다른제과가 나온 질문 1개에서는 격차가 없습니다. 한 번도 나오지 않은 질문 5개는 표 아래에 따로 적었습니다.',
    );
    expect(noGapLine('리드커피', 6, 0)).toBe('리드커피가 나온 질문 6개에서는 격차가 없습니다.');
  });
});

describe('hero (C3)', () => {
  it('says who measures, which AIs, the scope and no rank promise', () => {
    expect(
      subHeadline({ surfaceNames: ['ChatGPT', 'Claude'], categoryCount: 12, coveredTopN: 30 }),
    ).toBe(
      'GenRank.com이 매주 AI 2곳(ChatGPT, Claude)에 같은 질문을 묻고 모은 답변으로 만듭니다. 12개 카테고리의 GenRank 순위 상위 30개 브랜드를 다룹니다. 순위 상승을 약속하지 않습니다.',
    );
  });
});

describe('search states (C5)', () => {
  it('states why a brand is missing and picks the particle', () => {
    expect(uncoveredLead('스타벅스', 12, 30)).toBe(
      "'스타벅스'는 아직 다루지 않습니다. 12개 카테고리의 GenRank 순위 상위 30개 브랜드만 분석합니다. 다루는 카테고리에서 브랜드 고르기:",
    );
    expect(uncoveredLead('빽다방', 2, 30).startsWith("'빽다방'은 ")).toBe(true);
    expect(uncoveredOutLink('스타벅스')).toBe("GenRank.com에서 '스타벅스' 찾아보기");
    expect(categoryMatchLead('카페')).toBe("'카페'는 카테고리 이름입니다.");
  });
});

describe('gap card wording (C8)', () => {
  it('says the list is cut and what the share counts', () => {
    expect(gapsShownLine(5, 3)).toBe('격차 질문 5개 중 위 3개');
    expect(actionableShareLine({ k: 6, n: 9 })).toBe(
      '인용된 페이지 9개 중 6개는 대응 방법이 있는 유형',
    );
  });
});

describe('scope labels (C9)', () => {
  it('names the domain table as category-wide', () => {
    expect(graphFallbackTitle('테스트 카페', '구름다방')).toBe(
      '테스트 카페 전체 질문 기준: 경쟁사를 언급한 답변과 구름다방을 언급한 답변이 인용한 도메인',
    );
  });

  it("states GenRank's ranked count, and drops it when it cannot hold the rank", () => {
    expect(rankLine(9, 12)).toEqual({ rank: '9위', total: 'GenRank.com 순위표 12개 브랜드 중' });
    expect(rankLine(9, 4)).toEqual({ rank: '9위', total: null });
  });
});

describe('checklist finding (C10)', () => {
  it('opens with brand, category, edition and the tiered result', () => {
    const worklist = worklistWith((w) => w.gaps.length > 0);
    const clear = worklist.gaps.filter((gap) => gap.verdict === 'clear').length;
    const line = checklistFindingLine(worklist);
    expect(line).toContain(`${worklist.brand.name} · ${worklist.category.nameKo} · `);
    expect(line).toContain(
      `질문 ${String(worklist.grid.length)}개 중 ${String(clear)}개에서 분명한 격차`,
    );
  });

  it('says no gap when there is none', () => {
    const worklist = worklistWith((w) => w.gaps.length === 0);
    expect(checklistFindingLine(worklist)).toMatch(/질문 \d+개에서 격차 없음$/);
  });
});

describe('question page exits (C4)', () => {
  const worklist = worklistWith((w) => w.gaps.length > 1 && w.actions.length > 0);
  const [first, second] = worklist.gaps;

  it('leads to the next gap, the first gap from a question without one, and stops at the last', () => {
    expect(nextGap(worklist, first?.question.slug ?? '')).toBe(second);
    expect(nextGap(worklist, 'no-such-question')).toBe(first);
    expect(nextGap(worklist, worklist.gaps.at(-1)?.question.slug ?? '')).toBeUndefined();
  });

  it('links the strongest checklist item that cites the question', () => {
    const slug = worklist.actions[0]?.evidence[0]?.questionSlug ?? '';
    expect(actionTarget(worklist, slug)).toBe(
      `/b/${worklist.brand.id}/${worklist.category.key}/actions/#todo-${worklist.actions[0]?.id ?? ''}`,
    );
    expect(actionTarget(worklist, 'no-such-question')).toBeNull();
  });
});
