import { describe, expect, it } from 'vitest';
import {
  actionableShareLine,
  categoryMatchLead,
  checklistFindingLine,
  gapCounts,
  gapsShownLine,
  graphFallbackTitle,
  moreOutOfScopeLine,
  noGapLine,
  outOfScopeTag,
  rankLine,
  rateBaseLine,
  subHeadline,
  uncoveredLead,
  uncoveredOutLink,
  worklistFinding,
  worklistStatParts,
  worklistTopGapSentence,
} from '../../src/components/copy.ts';
import {
  actionTarget,
  nextGap,
  outOfScopeId,
  scopeWeekCount,
} from '../../src/components/site-data.ts';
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
      '다른제과가 기록된 주에 한 번이라도 나온 질문 1개 기준 (카테고리 질문 6개 중)',
    );
    expect(rateBaseLine('구름다방', 5, 5)).toBe(
      '구름다방이 기록된 주에 한 번이라도 나온 질문 5개 기준 (카테고리 질문 5개 중)',
    );
  });

  const base = worklistWith((worklist) => worklist.grid.length > 0);
  function noGapFor(
    brand: string,
    inScope: number,
    outOfScope: Worklist['outOfScope'],
    outOfScopeQuestions = outOfScope?.length ?? 0,
  ): string {
    return noGapLine({
      brand: { ...base.brand, name: brand },
      grid: base.grid.slice(0, 1).flatMap((row) => Array.from({ length: inScope }, () => row)),
      outOfScopeQuestions,
      ...(outOfScope === undefined ? {} : { outOfScope }),
    });
  }
  const named = Array.from({ length: 5 }, (_, index) => ({
    slug: `q-${String(index)}`,
    text: `질문 ${String(index)}`,
    genrankUrl: `https://www.genrank.com/ko-kr/q/q-${String(index)}`,
  }));

  it('points below the grid when the never-named questions are listed there', () => {
    expect(noGapFor('다른제과', 1, named)).toBe(
      '다른제과가 나온 질문 1개에서는 격차가 없습니다. 한 번도 나오지 않은 질문 5개는 표 아래에 따로 적었습니다.',
    );
  });

  it('says they were left out when the worklist does not name them (F3)', () => {
    expect(noGapFor('다른제과', 1, undefined, 5)).toBe(
      '다른제과가 나온 질문 1개에서는 격차가 없습니다. 한 번도 나오지 않은 질문 5개는 격차 판정에서 뺐습니다.',
    );
  });

  it('names no never-named questions when there are none', () => {
    expect(noGapFor('리드커피', 6, [])).toBe('리드커피가 나온 질문 6개에서는 격차가 없습니다.');
  });

  it('names the folded out-of-scope rows and the id the gap list links to', () => {
    expect(moreOutOfScopeLine(25)).toBe('나머지 범위 밖 질문 25개 보기');
    const [worklist] = site.worklists;
    if (worklist === undefined) throw new Error('fixture has no worklist');
    expect(outOfScopeId(worklist)).toBe(
      `grid-${worklist.brand.id}-${worklist.category.key}-out-of-scope`,
    );
  });

  it('tags out-of-scope rows with the recorded kept weeks, up to 8', () => {
    expect(outOfScopeTag(8)).toBe('8주 동안 한 번도 안 나옴');
    expect(
      scopeWeekCount({
        latestWeek: '2026-12-13',
        weeks: ['2026-10-11', '2026-10-25', '2026-11-29', '2026-12-06', '2026-12-13'],
      }),
    ).toBe(4);
    expect(scopeWeekCount(site.manifest)).toBe(8);
  });
});

describe('hero (C3)', () => {
  it('says who measures, which AIs, the scope and no rank promise', () => {
    expect(subHeadline({ surfaceCount: 6, categoryCount: 12, coveredTopN: 30 })).toBe(
      'AI 6곳의 답변은 GenRank.com이 매주 같은 질문으로 모읍니다. 12개 카테고리마다 GenRank 상위 30개 브랜드를 다룹니다. 순위 상승을 약속하지 않습니다.',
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

describe('landing finding (landing polish follow-up)', () => {
  it('counts gaps once for both the stat line and the finding', () => {
    const worklist = worklistWith(
      (w) =>
        w.gaps.some((gap) => gap.verdict === 'clear') &&
        w.gaps.some((gap) => gap.verdict === 'possible'),
    );
    const counts = gapCounts(worklist);
    expect(counts.questions).toBe(worklist.grid.length);
    expect(counts.clearGaps + counts.possibleGaps).toBe(worklist.gaps.length);
    expect(worklistStatParts(worklist)[0]).toBe(
      `질문 ${String(counts.questions)}개 중 분명한 격차 ${String(counts.clearGaps)}개`,
    );
    expect(worklistFinding(worklist)).toContain(`${String(counts.clearGaps)}개에서 분명한 격차`);
  });

  it('keeps the audit finding as the lead plus the landing top-gap line', () => {
    const worklist = worklistWith((w) => w.gaps.length > 0);
    const topGap = worklistTopGapSentence(worklist);
    if (topGap === undefined) throw new Error('expected a top-gap line');
    const finding = worklistFinding(worklist);
    expect(finding.endsWith(` ${topGap}`)).toBe(true);
    expect(topGap).not.toContain('보였습니다');
  });

  it('shows no top-gap line for a case with no gap', () => {
    const worklist = worklistWith((w) => w.gaps.length === 0);
    expect(worklistTopGapSentence(worklist)).toBeUndefined();
  });
});
