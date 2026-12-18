import { describe, expect, it } from 'vitest';
import type { ActionabilityClass, BrandRef, CitedPage, GapItem, PageCheck } from '@contracts/index';
import {
  ACTIONABLE_SHARE_DESCRIPTION_KO,
  ACTIONABLE_SHARE_LABEL_KO,
  MAX_ACTIONS,
  NOT_RECOMMENDED_PRACTICES_KO,
  buildActions,
  checkKeyOf,
  formatWeekKo,
  quotedTitle,
} from '../../src/analysis/actions.ts';

const SURFACE_NAMES: Record<string, string> = { a: 'ChatGPT', b: 'Claude', c: 'Gemini' };
const OPTIONS = {
  brandName: '구름다방',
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

  it('names the page, each citing answer with its week, the count and the rivals', () => {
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
    expect(action?.titleKo).toBe("ranking.example '카페 TOP 10'에 등재 요청하기");
    expect(action?.whyKo).toBe(
      '왜: 경쟁사만 나온 답변 2개가 이 페이지를 인용했습니다. 그 답변에 나온 경쟁 브랜드: 리드커피, 라이벌커피. 페이지 본문에서 구름다방 이름을 찾지 못했습니다.',
    );
    expect(action?.howKo).toBe(
      '방법: 근거 자료를 붙여 운영자에게 등재를 요청합니다. 순위를 돈으로 사는 계약은 하지 않습니다.',
    );
    expect(action?.detailKo).toContain('ranking.example의 "카페 TOP 10"');
    expect(action?.detailKo).toContain(
      '인용한 답변 2개: ChatGPT(12월 6일 주), Claude(12월 13일 주).',
    );
    expect(action?.evidenceCount).toBe(2);
    expect(action?.detailKo).toContain('그 답변에 나온 경쟁 브랜드: 리드커피, 라이벌커피.');
    expect(action?.detailKo).toContain('페이지 본문에서 구름다방 이름을 찾지 못했습니다.');
  });

  it('folds one surface-week cited under two gap questions into one pair with its count', () => {
    const url = 'https://ranking.example/top';
    const [action] = buildActions(
      [
        gap('q1', [page({ url, label: 'comparison_site', cites: [['a', W3]] })]),
        gap('q2', [
          page({
            url,
            label: 'comparison_site',
            cites: [
              ['a', W3],
              ['b', W2],
            ],
          }),
        ]),
      ],
      OPTIONS,
    );
    expect(action?.evidenceCount).toBe(3);
    expect(action?.detailKo).toContain(
      '인용한 답변 3개: Claude(12월 6일 주), ChatGPT(12월 13일 주) 2개.',
    );
  });

  it('summarises many citations as surfaces and a week range, with the count', () => {
    const cites: PageSpec['cites'] = [
      ['a', W1],
      ['b', W1],
      ['c', W2],
      ['a', W3],
      ['b', W3],
    ];
    const [action] = buildActions(
      [gap('q1', [page({ url: 'https://a.example/', label: 'media', cites })])],
      OPTIONS,
    );
    expect(action?.detailKo).toContain(
      '인용한 답변 5개: ChatGPT, Claude 외 · 11월 29일~12월 13일 주.',
    );
    expect(action?.evidenceCount).toBe(5);
    const twoSurfaces = buildActions(
      [
        gap('q1', [
          page({
            url: 'https://b.example/',
            label: 'media',
            cites: [
              ['a', W3],
              ['b', W3],
              ['a', W3],
              ['b', W3],
            ],
          }),
        ]),
      ],
      OPTIONS,
    )[0];
    expect(twoSurfaces?.detailKo).toContain('인용한 답변 4개: ChatGPT, Claude · 12월 13일 주.');
  });

  it('leaves out a title that only repeats the domain', () => {
    const titled = (title: string) =>
      buildActions(
        [
          gap('q1', [
            page({
              url: 'https://www.leadersfact.co.kr/x',
              title,
              label: 'media',
              cites: [['a', W3]],
            }),
          ]),
        ],
        OPTIONS,
      )[0];
    expect(titled('leadersfact.co.kr')?.detailKo).toContain('인용 페이지: www.leadersfact.co.kr.');
    expect(titled('leadersfact.co.kr')?.titleKo).toBe(
      'www.leadersfact.co.kr에 사실 기반 자료 제공하기',
    );
    expect(titled('www.leadersfact.co.kr')?.detailKo).toContain(
      '인용 페이지: www.leadersfact.co.kr.',
    );
    expect(titled('리더스팩트 순위')?.detailKo).toContain(
      'www.leadersfact.co.kr의 "리더스팩트 순위"',
    );
    expect(titled('리더스팩트 순위')?.titleKo).toBe(
      'www.leadersfact.co.kr에 사실 기반 자료 제공하기',
    );
  });

  it('names the platform or outlet by domain where the page is not the object', () => {
    const titleFor = (label: ActionabilityClass, check: PageCheck) =>
      buildActions(
        [
          gap('q1', [
            page({
              url: 'https://map.example/place/1',
              title: '리드커피 강남점',
              label,
              check,
              cites: [['a', W3]],
            }),
          ]),
        ],
        OPTIONS,
      )[0]?.titleKo;
    const expected: Record<string, [PageCheck, string][]> = {
      own_site: [
        [CHECKS.mentioned, "map.example '리드커피 강남점'의 사실 정보 점검하기"],
        [CHECKS.notMentioned, "map.example '리드커피 강남점'에 브랜드 이름을 본문 텍스트로 싣기"],
        [CHECKS.notRun, "map.example '리드커피 강남점'의 사실 정보 점검하기"],
      ],
      directory_listing: [
        [CHECKS.mentioned, 'map.example의 자사 등록 정보 확인하기'],
        [CHECKS.notMentioned, 'map.example에 자사 등록 여부 확인하기'],
        [CHECKS.notRun, 'map.example의 자사 등록 정보 확인하기'],
      ],
      review_platform: [
        [CHECKS.mentioned, 'map.example의 자사 페이지에서 후기에 답하기'],
        [CHECKS.notMentioned, 'map.example에 자사 페이지가 있는지 확인하기'],
        [CHECKS.notRun, 'map.example의 자사 페이지 확인하기'],
      ],
      media: [
        [CHECKS.mentioned, "map.example '리드커피 강남점'의 사실 정보 확인하기"],
        [CHECKS.notMentioned, 'map.example에 사실 기반 자료 제공하기'],
        [CHECKS.notRun, 'map.example에 사실 기반 자료 제공하기'],
      ],
      comparison_site: [
        [CHECKS.mentioned, "map.example '리드커피 강남점'에 정보 정정 요청하기"],
        [CHECKS.notMentioned, "map.example '리드커피 강남점'에 등재 요청하기"],
        [CHECKS.notRun, "map.example '리드커피 강남점'에 등재나 정정 요청하기"],
      ],
      community: [
        [CHECKS.mentioned, "map.example '리드커피 강남점'의 사실 정보 확인하기"],
        [CHECKS.notMentioned, "map.example '리드커피 강남점'에서 다룬 주제로 공식 채널 운영하기"],
        [CHECKS.notRun, "map.example '리드커피 강남점'에서 다룬 주제로 공식 채널 운영하기"],
      ],
    };
    for (const [label, cases] of Object.entries(expected)) {
      for (const [check, title] of cases) {
        expect(titleFor(label as ActionabilityClass, check)).toBe(title);
      }
      // An ambiguous match uses the unconfirmed template.
      expect(titleFor(label as ActionabilityClass, CHECKS.ambiguous)).toBe(cases[2]?.[1]);
    }
  });

  it('caps a long quoted page title and drops quote marks inside it', () => {
    const long = '[서울 카페] 성수동 감성 카페 추천 베스트 5 (주차, 메뉴, 가격 총정리)';
    const capped = quotedTitle(long);
    expect([...new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(capped)]).toHaveLength(
      30,
    );
    expect(capped).toBe('[서울 카페] 성수동 감성 카페 추천 베스트 5 (주…');
    expect(quotedTitle('카페 TOP 10')).toBe('카페 TOP 10');
    expect(quotedTitle("Kim's '성수' 카페")).toBe('Kims 성수 카페');
    expect(quotedTitle('‘따옴표’ 제목')).toBe('따옴표 제목');
    const emoji = `${'가'.repeat(28)}👩‍👩‍👧‍👦👩‍👩‍👧‍👦`;
    expect(quotedTitle(emoji)).toBe(emoji);
    expect(quotedTitle(`${'가'.repeat(28)}👩‍👩‍👧‍👦👩‍👩‍👧‍👦나`)).toBe(`${'가'.repeat(28)}👩‍👩‍👧‍👦…`);
    const [action] = buildActions(
      [
        gap('q1', [
          page({
            url: 'https://blog.example/1',
            title: long,
            label: 'community',
            cites: [['a', W3]],
          }),
        ]),
      ],
      OPTIONS,
    );
    expect(action?.titleKo).toBe(
      "blog.example '[서울 카페] 성수동 감성 카페 추천 베스트 5 (주…'에서 다룬 주제로 공식 채널 운영하기",
    );
    expect(action?.detailKo).toContain(`"${long}"`);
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
    expect(action?.detailKo).toContain('가, 나, 다 외 2개 브랜드');
    expect(action?.rivals).toHaveLength(5);
  });

  it('gives an ambiguous mention its own state and sentence', () => {
    expect(checkKeyOf(CHECKS.ambiguous)).toBe('ambiguous');
    const [action] = buildActions(
      [
        gap('q1', [
          page({
            url: 'https://a.example/',
            label: 'community',
            check: CHECKS.ambiguous,
            cites: [['a', W3]],
          }),
        ]),
      ],
      OPTIONS,
    );
    expect(action?.templateId).toBe('community.ambiguous');
    expect(action?.detailKo).toContain(
      '페이지 본문에 구름다방 이름과 같은 낱말이 있지만, 브랜드를 가리키는지는 확인하지 못했습니다.',
    );
    expect(action?.detailKo).not.toContain('언급 여부는');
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
  const checks = [CHECKS.mentioned, CHECKS.notMentioned, CHECKS.ambiguous, CHECKS.notRun];
  const allCopy = labels.flatMap((label) =>
    checks.flatMap((check) =>
      buildActions(
        [gap('q1', [page({ url: 'https://a.example/', label, check, cites: [['a', W3]] })])],
        OPTIONS,
      ).flatMap((action) => [
        action.titleKo,
        action.detailKo,
        action.whyKo ?? '',
        action.howKo ?? '',
      ]),
    ),
  );

  it('has a template for every actionable label and check state', () => {
    expect(allCopy).toHaveLength(labels.length * checks.length * 4);
    expect(allCopy.every((text) => text.length > 0)).toBe(true);
  });

  it('leads every title with the page and ends it with the action', () => {
    for (const label of labels) {
      for (const check of checks) {
        const [action] = buildActions(
          [gap('q1', [page({ url: 'https://a.example/', label, check, cites: [['a', W3]] })])],
          OPTIONS,
        );
        expect(action?.titleKo.startsWith('a.example')).toBe(true);
        expect(action?.titleKo).toMatch(/기$/u);
        expect(action?.titleKo).not.toContain(':');
        expect(action?.whyKo).toMatch(/^왜: 경쟁사만 나온 답변 1개가 이 페이지를 인용했습니다\./u);
        expect(action?.whyKo).toContain('구름다방');
        expect(action?.howKo).toMatch(/^방법: /u);
      }
    }
  });

  it('keeps the never-recommended practices out of titles', () => {
    const titles = labels.flatMap((label) =>
      checks.flatMap((check) =>
        buildActions(
          [gap('q1', [page({ url: 'https://a.example/', label, check, cites: [['a', W3]] })])],
          OPTIONS,
        ).map((action) => action.titleKo),
      ),
    );
    for (const title of titles) {
      for (const practice of NOT_RECOMMENDED_PRACTICES_KO) expect(title).not.toContain(practice);
      expect(title).not.toMatch(/대가|협찬|순위 보장|후기 요청/u);
    }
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

  it('names the brand in the page-check sentence, without "아직" for unchecked pages', () => {
    const sentenceFor = (check: PageCheck) =>
      buildActions(
        [
          gap('q1', [
            page({ url: 'https://a.example/', label: 'media', check, cites: [['a', W3]] }),
          ]),
        ],
        OPTIONS,
      )[0]?.detailKo ?? '';
    expect(sentenceFor(CHECKS.mentioned)).toContain('페이지 본문에 구름다방 이름이 있습니다.');
    expect(sentenceFor(CHECKS.notRun)).toContain(
      '이 페이지의 구름다방 언급 여부는 확인하지 못했습니다.',
    );
    for (const text of allCopy) expect(text).not.toContain('아직');
  });

  it("names the cited page as the brand's own in every own-site how", () => {
    for (const check of checks) {
      const [action] = buildActions(
        [
          gap('q1', [
            page({ url: 'https://a.example/', label: 'own_site', check, cites: [['a', W3]] }),
          ]),
        ],
        OPTIONS,
      );
      expect(action?.howKo).toMatch(/^방법: 자사 페이지/u);
    }
  });

  it("speaks of the brand's own page on the same platform for review and listing pages", () => {
    const own = labels
      .filter((label) => label === 'review_platform' || label === 'directory_listing')
      .flatMap((label) =>
        checks.flatMap((check) =>
          buildActions(
            [gap('q1', [page({ url: 'https://a.example/', label, check, cites: [['a', W3]] })])],
            OPTIONS,
          ),
        ),
      );
    expect(own).toHaveLength(8);
    for (const action of own) {
      expect(action.titleKo).toContain('자사');
      expect(action.detailKo).toMatch(/같은 (?:플랫폼|목록)/u);
      expect(action.howKo).toMatch(/같은 (?:플랫폼|목록)/u);
    }
  });

  it('uses the reviewed wording', () => {
    const text = allCopy.join(' ');
    expect(text).toContain('공식 채널 운영하기');
    expect(text).toContain('협업 콘텐츠에는 대가 관계를 표시합니다');
    expect(text).toContain('협업 콘텐츠에는 대가 관계 표시가 필요합니다');
    expect(text).toContain('후기를 남길 수 있는 곳을 안내하는');
    expect(text).toContain('등록된 정보');
    expect(text).toContain('근거 자료를 붙여');
    expect(text).toContain('그 답변에 나온 경쟁 브랜드');
    expect(text).toContain(
      '방법: 같은 플랫폼에 자사 페이지가 있는지 확인하고, 있으면 실제 이용자 후기에 답글로 응대합니다. 대가를 건 후기 요청은 하지 않습니다.',
    );
    expect(text).toContain(
      '방법: 사실과 다른 내용이 있으면 공식 계정임을 밝히고 근거 자료와 함께 답합니다. 협업 콘텐츠에는 대가 관계 표시가 필요합니다.',
    );
    for (const stale of ['위치를 안내', '영업 정보', '출처를 붙여', '협업 표시', '외 1곳']) {
      expect(text).not.toContain(stale);
    }
  });

  it('keeps the "권하지 않는 방법" list as fixed noun phrases', () => {
    expect(NOT_RECOMMENDED_PRACTICES_KO).toEqual([
      '가짜 후기',
      '대가 미표시 협찬',
      '위키 홍보성 편집',
      '키워드 도배 페이지',
      '순위 보장 대행 계약',
      '커뮤니티 위장 홍보글 (카페 바이럴)',
      '별점 유도 리뷰 이벤트',
    ]);
    for (const phrase of NOT_RECOMMENDED_PRACTICES_KO) expect(phrase).not.toMatch(/[.다요]$/u);
  });

  it('describes the actionable share as a page count, not as pages the brand can edit', () => {
    expect(ACTIONABLE_SHARE_LABEL_KO).toBe('대응 방법이 있는 유형의 페이지');
    expect(ACTIONABLE_SHARE_DESCRIPTION_KO).toContain('대응 방법이 있는 출처 유형');
    expect(ACTIONABLE_SHARE_DESCRIPTION_KO).toContain('페이지의 수입니다');
    expect(ACTIONABLE_SHARE_DESCRIPTION_KO).toContain(
      '브랜드가 그 페이지를 직접 고칠 수 있다는 뜻은 아닙니다',
    );
    expect(ACTIONABLE_SHARE_DESCRIPTION_KO).not.toMatch(/비중|분모|바꿀 수 있는/u);
  });

  it('formats weeks as month and day', () => {
    expect(formatWeekKo('2026-01-04')).toBe('1월 4일');
  });
});
