import { describe, expect, it } from 'vitest';
import type { ActionabilityClass, BrandRef, CitedPage, GapItem, PageCheck } from '@contracts/index';
import {
  ACTIONABLE_SHARE_DESCRIPTION_KO,
  MAX_ACTIONS,
  NOT_RECOMMENDED_PRACTICES_KO,
  buildActions,
  checkKeyOf,
  formatWeekKo,
} from '../../src/analysis/actions.ts';

const SURFACE_NAMES: Record<string, string> = { a: 'GPT', b: 'Claude', c: 'Gemini' };
const OPTIONS = {
  surfaceIds: ['a', 'b', 'c'],
  surfaceName: (id: string) => SURFACE_NAMES[id] ?? id,
};

function brand(id: string, name: string): BrandRef {
  return { id, slug: id, name, genrankUrl: `https://www.genrank.com/ko-kr/e/${id}` };
}
const LEAD = brand('lead', '리드커피');
const RIVAL = brand('rival', '라이벌커피');

const CHECKS = {
  mentioned: {
    status: 'mentioned',
    checkedAt: '2026-12-15T00:00:00Z',
    matchedChars: 4,
    ambiguous: false,
  },
  ambiguous: {
    status: 'mentioned',
    checkedAt: '2026-12-15T00:00:00Z',
    matchedChars: 2,
    ambiguous: true,
  },
  notMentioned: {
    status: 'not_mentioned',
    checkedAt: '2026-12-15T00:00:00Z',
    matchedChars: 0,
    ambiguous: false,
  },
  notRun: {
    status: 'not_checked',
    reason: 'not_run',
    checkedAt: null,
    matchedChars: 0,
    ambiguous: false,
  },
  policy: {
    status: 'not_checked',
    reason: 'policy',
    checkedAt: '2026-12-15T00:00:00Z',
    matchedChars: 0,
    ambiguous: false,
  },
  unreachable: {
    status: 'unreachable',
    reason: 'timeout',
    checkedAt: '2026-12-15T00:00:00Z',
    matchedChars: 0,
    ambiguous: false,
  },
} satisfies Record<string, PageCheck>;

interface PageSpec {
  url: string;
  label: ActionabilityClass;
  check?: PageCheck;
  cites: [surfaceId: string, week: string][];
  rivals?: BrandRef[];
  title?: string | null;
}

function page(spec: PageSpec): CitedPage {
  return {
    url: spec.url,
    domain: new URL(spec.url).hostname,
    title: spec.title ?? null,
    genrankType: null,
    citedBy: spec.cites.map(([surfaceId, week]) => ({
      surfaceId,
      week,
      rivalsNamed: spec.rivals ?? [LEAD],
    })),
    evidenceCount: spec.cites.length,
    ruleId: 1,
    label: spec.label,
    check: spec.check ?? CHECKS.notMentioned,
  };
}

function gap(slug: string, pages: CitedPage[]): GapItem {
  const labels = [...new Set(pages.map((p) => p.label))];
  return {
    question: {
      slug,
      text: slug,
      state: 'active',
      genrankQuestionScore: null,
      genrankUrl: 'https://www.genrank.com/ko-kr/q/x',
    },
    brandRate: { k: 0, n: 4, low: 0, high: 0.5 },
    benchmark: { brands: [LEAD], rate: { k: 4, n: 4, low: 0.5, high: 1 } },
    rivalSurfaces: 3,
    brandSurfaces: 0,
    verdict: 'clear',
    quotes: [],
    sources: {
      week: '2026-12-13',
      groups: labels.map((label) => ({ label, pages: pages.filter((p) => p.label === label) })),
      citedPages: pages.length,
      unclassifiedPages: 0,
      uncitedSurfaces: [],
      coverage: { checked: 0, reachable: 0, notCheckedPolicy: 0, unreachable: 0 },
      graphFallback: null,
    },
    actionableShare: { k: 0, n: pages.length },
  };
}

const W1 = '2026-11-29';
const W2 = '2026-12-06';
const W3 = '2026-12-13';

describe('buildActions', () => {
  it('never emits more than five items, ranked by evidence count then URL', () => {
    const pages = [1, 2, 3, 4, 5, 6, 7].map((n) =>
      page({
        url: `https://site${String(n)}.example/`,
        label: 'media',
        cites: Array.from({ length: n % 3 === 0 ? 1 : 2 }, (_, i) => [i === 0 ? 'a' : 'b', W3]),
      }),
    );
    const actions = buildActions([gap('q1', pages)], OPTIONS);
    expect(actions).toHaveLength(MAX_ACTIONS);
    expect(actions.map((a) => a.pageUrl)).toEqual([
      'https://site1.example/',
      'https://site2.example/',
      'https://site4.example/',
      'https://site5.example/',
      'https://site7.example/',
    ]);
    expect(actions.map((a) => a.id)).toEqual([
      'action-1',
      'action-2',
      'action-3',
      'action-4',
      'action-5',
    ]);
  });

  it('merges one page cited in several gap questions into one item with all evidence', () => {
    const url = 'https://ranking.example/top';
    const actions = buildActions(
      [
        gap('q1', [
          page({
            url,
            label: 'comparison_site',
            cites: [
              ['a', W1],
              ['b', W2],
            ],
          }),
        ]),
        gap('q2', [page({ url, label: 'comparison_site', cites: [['c', W3]], rivals: [RIVAL] })]),
      ],
      OPTIONS,
    );
    expect(actions).toHaveLength(1);
    expect(actions[0]?.evidence).toEqual([
      { questionSlug: 'q1', week: W1, surfaceId: 'a' },
      { questionSlug: 'q1', week: W2, surfaceId: 'b' },
      { questionSlug: 'q2', week: W3, surfaceId: 'c' },
    ]);
    expect(actions[0]?.evidenceCount).toBe(3);
    expect(actions[0]?.rivals).toEqual([LEAD, RIVAL]);
  });

  it('gives no item for out-of-reach, unclassified, policy-skipped or unreachable pages', () => {
    const cites: PageSpec['cites'] = [['a', W3]];
    const actions = buildActions(
      [
        gap('q1', [
          page({ url: 'https://a.example/', label: 'out_of_reach', cites }),
          page({ url: 'https://b.example/', label: 'unclassified', cites }),
          page({ url: 'https://c.example/', label: 'community', check: CHECKS.policy, cites }),
          page({ url: 'https://d.example/', label: 'media', check: CHECKS.unreachable, cites }),
          page({
            url: 'https://e.example/',
            label: 'directory_listing',
            check: CHECKS.notRun,
            cites,
          }),
        ]),
      ],
      OPTIONS,
    );
    expect(actions.map((a) => [a.pageUrl, a.templateId])).toEqual([
      ['https://e.example/', 'directory_listing.unconfirmed'],
    ]);
  });

  it('never emits an item without evidence', () => {
    const actions = buildActions(
      [gap('q1', [page({ url: 'https://a.example/', label: 'media', cites: [] })])],
      OPTIONS,
    );
    expect(actions).toEqual([]);
  });

  it('names the page, the surfaces, the weeks and the rivals', () => {
    const [action] = buildActions(
      [
        gap('q1', [
          page({
            url: 'https://ranking.example/top',
            title: '카페 TOP 10',
            label: 'comparison_site',
            cites: [
              ['b', W3],
              ['a', W2],
            ],
            rivals: [LEAD, RIVAL],
          }),
        ]),
      ],
      OPTIONS,
    );
    expect(action?.titleKo).toBe('ranking.example: 비교·순위 페이지에 등재 요청');
    expect(action?.detailKo).toContain('ranking.example의 "카페 TOP 10"');
    expect(action?.detailKo).toContain('GPT, Claude (12월 6일, 12월 13일 주)');
    expect(action?.detailKo).toContain('리드커피, 라이벌커피');
    expect(action?.detailKo).toContain('브랜드 이름이 없습니다');
  });

  it('summarises more than three rivals', () => {
    const rivals = ['가', '나', '다', '라', '마'].map((name, i) => brand(`r${String(i)}`, name));
    const [action] = buildActions(
      [
        gap('q1', [
          page({ url: 'https://a.example/', label: 'media', cites: [['a', W3]], rivals }),
        ]),
      ],
      OPTIONS,
    );
    expect(action?.detailKo).toContain('가, 나, 다 외 2곳');
    expect(action?.rivals).toHaveLength(5);
  });

  it('treats an ambiguous mention as unconfirmed', () => {
    expect(checkKeyOf(CHECKS.ambiguous)).toBe('unconfirmed');
    expect(checkKeyOf(CHECKS.mentioned)).toBe('mentioned');
    expect(checkKeyOf(CHECKS.notRun)).toBe('unconfirmed');
    expect(checkKeyOf(CHECKS.policy)).toBeNull();
    expect(checkKeyOf(CHECKS.unreachable)).toBeNull();
  });
});

describe('checklist copy', () => {
  const labels: ActionabilityClass[] = [
    'own_site',
    'directory_listing',
    'review_platform',
    'media',
    'comparison_site',
    'community',
  ];
  const checks = [CHECKS.mentioned, CHECKS.notMentioned, CHECKS.notRun];
  const allCopy = labels.flatMap((label) =>
    checks.flatMap((check) =>
      buildActions(
        [gap('q1', [page({ url: 'https://a.example/', label, check, cites: [['a', W3]] })])],
        OPTIONS,
      ).flatMap((action) => [action.titleKo, action.detailKo]),
    ),
  );

  it('has a template for every actionable label and check state', () => {
    expect(allCopy).toHaveLength(labels.length * checks.length * 2);
  });

  it('is descriptive: no imperative or request endings', () => {
    for (const text of allCopy)
      expect(text).not.toMatch(/(?:하세요|하십시오|해라|하라|해 주세요|마세요)/u);
  });

  it('never suggests seeding, undisclosed paid posts or rating incentives', () => {
    const community = allCopy.filter(
      (text) => text.includes('커뮤니티') || text.includes('공식 채널'),
    );
    expect(community.length).toBeGreaterThan(0);
    for (const text of allCopy) {
      expect(text).not.toMatch(/(?:체험단|원고료|적립금 지급|리뷰 이벤트|바이럴 마케팅)/u);
    }
  });

  it('keeps the "권하지 않는 방법" list as fixed noun phrases', () => {
    expect(NOT_RECOMMENDED_PRACTICES_KO).toEqual([
      '가짜 후기',
      '대가 미표시 협찬',
      '위키 홍보성 편집',
      '키워드 도배 페이지',
      '순위 보장 대행 계약',
      '카페 바이럴',
      '별점 유도 리뷰 이벤트',
    ]);
    for (const phrase of NOT_RECOMMENDED_PRACTICES_KO) expect(phrase).not.toMatch(/[.다요]$/u);
  });

  it('describes the actionable share as source types with a possible response', () => {
    expect(ACTIONABLE_SHARE_DESCRIPTION_KO).toContain('대응 방법이 있는 출처 유형');
    expect(ACTIONABLE_SHARE_DESCRIPTION_KO).not.toContain('바꿀 수 있는');
  });

  it('formats weeks as month and day', () => {
    expect(formatWeekKo('2026-01-04')).toBe('1월 4일');
  });
});
