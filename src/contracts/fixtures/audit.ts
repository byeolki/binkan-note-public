/**
 * A small synthetic source audit for building and testing the site before real audits exist:
 * two questions that together cover every label class, both strike cases of the toggle, and one
 * question where the toggle hides nothing. The first question also has a brand resting only on
 * disclosed or brand-side pages (with its before-paying list) and one that does not. All page
 * texts and names are made up.
 */
import type { AuditSource, LabelRow, PageAudit, SiteAudit } from '../types.ts';

export const AUDIT_FIXTURE_WEEK = '2026-12-20';
export const AUDIT_FIXTURE_PREVIOUS_WEEK = '2026-12-13';

const MATTRESS = 'products-home-mattresses';
const CAFES = 'places-cafes';
const GPT = 'openai/gpt-5.5';
const GEMINI = 'google/gemini-3-flash';
const NAVER = 'serpapi/naver-ai-mode';
const Q_MATTRESS = 'mattress-best-value';
const Q_CAFE = 'cafe-study-quiet';
const SLEEPLAB = 'e-sleeplab';
const DREAMFOAM = 'e-dreamfoam';

const URL_SPONSORED = 'https://blog.naver.com/sample-sleeper/224000000001';
const URL_BANNER = 'https://sample-bed.tistory.com/12';
const URL_BRAND = 'https://www.sleeplab.example/mattress/hybrid';
const URL_LINK_ONLY = 'https://blog.naver.com/sample-deals/224000000002';
const URL_NO_LABEL = 'https://blog.naver.com/sample-diary/224000000003';
const URL_GONE = 'https://old-review.example/mattress-2021';
const URL_SCRIPT = 'https://app.sample-compare.example/mattress';
const URL_ENGLISH = 'https://mattress-review.example/best-hybrid';
const URL_CAFE_BLOG = 'https://blog.naver.com/sample-study/224000000004';
const URL_CAFE_POLICY = 'https://cafe.naver.com/sample-study-club/101';

const SENTENCE_SPRING = '독립 스프링 구조라 옆 사람이 뒤척여도 진동이 거의 전해지지 않습니다.';
const PAGE_SPRING = '독립 스프링 구조라서 옆 사람이 뒤척여도 진동이 거의 전해지지 않아요.';
const SENTENCE_FOAM = '메모리폼 상단층이 몸의 굴곡을 따라 눌려 허리 부담을 줄여 줍니다.';
const PAGE_FOAM = '메모리폼 상단층이 몸의 굴곡을 따라 눌리면서 허리 부담을 줄여 줍니다.';
const SENTENCE_TRIAL = '100일 체험 기간 동안 써 보고 맞지 않으면 무료로 반품할 수 있습니다.';
const PAGE_TRIAL = '100일 체험 기간 동안 써 보고 맞지 않으면 무료로 반품할 수 있어요.';
const SENTENCE_CAFE = '콘센트가 자리마다 있고 오후 시간에도 비교적 조용한 편입니다.';
const PAGE_CAFE = '콘센트가 자리마다 있고 오후 시간에도 비교적 조용한 편이에요.';

function genrankQuestionUrl(slug: string): string {
  return `https://genrank.com/questions/${slug}`;
}

function genrankBrandUrl(slug: string): string {
  return `https://www.genrank.com/ko-kr/e/${slug}`;
}

function rows(counts: Partial<Record<LabelRow['labelClass'], number>>): LabelRow[] {
  return (
    [
      'disclosed',
      'brand_side',
      'affiliate_link_only',
      'no_text_label',
      'unreachable',
      'not_checked',
    ] as const
  ).map((labelClass) => ({ labelClass, pages: counts[labelClass] ?? 0 }));
}

const FETCHED_BASE = {
  schemaVersion: 2,
  week: AUDIT_FIXTURE_WEEK,
  fetchedAt: '2026-12-21T02:00:00Z',
  outcome: 'fetched',
  httpStatus: 200,
  scriptRendered: false,
  language: 'ko',
  stale: false,
  disclosures: [],
  sellerOwned: [],
  businessBlog: null,
  brandMentions: [],
  bannerImageCandidate: false,
  pairs: [],
} as const satisfies Partial<PageAudit>;

const NO_TEXT_BASE = {
  ...FETCHED_BASE,
  httpStatus: null,
  textChars: null,
  title: null,
  contentHash: null,
  language: null,
  publishDate: null,
  brandMentions: null,
} as const satisfies Partial<PageAudit>;

const DISCLOSURE_SPONSORED = {
  rule: 'sponsored',
  class: 'label_text',
  quote: '이 글은 업체로부터 제품을 협찬받아 직접 써 보고 작성했습니다.',
} as const;
const DISCLOSURE_BANNER = {
  rule: 'platform_revu',
  class: 'banner',
  quote: '레뷰를 통해 제품을 제공받았습니다',
} as const;
const DISCLOSURE_LINK = {
  rule: 'affiliate_link',
  class: 'affiliate_link_only',
  quote: 'https://link.coupang.com/a/sample01',
} as const;

/** Stored audits behind the two fixture questions, one per cited page. */
export const PAGE_AUDITS_FIXTURE: readonly PageAudit[] = [
  {
    ...FETCHED_BASE,
    url: URL_SPONSORED,
    pageType: 'blog',
    textChars: 3120,
    title: '하이브리드 매트리스 한 달 사용기',
    contentHash: 'a1'.repeat(20),
    publishDate: '2026-11-30',
    disclosures: [DISCLOSURE_SPONSORED],
    brandMentions: [SLEEPLAB],
    pairs: [
      {
        questionSlug: Q_MATTRESS,
        surfaceId: GPT,
        answerSentenceIndex: 1,
        answerSentence: SENTENCE_SPRING,
        pageSentence: PAGE_SPRING,
        jaccard: 0.71,
      },
      {
        questionSlug: Q_MATTRESS,
        surfaceId: GEMINI,
        answerSentenceIndex: 2,
        answerSentence: SENTENCE_FOAM,
        pageSentence: PAGE_FOAM,
        jaccard: 0.68,
      },
    ],
  },
  {
    ...FETCHED_BASE,
    url: URL_BANNER,
    pageType: 'blog',
    textChars: 2480,
    title: '신혼 침대 매트리스 고른 이야기',
    contentHash: 'b2'.repeat(20),
    publishDate: '2026-10-02',
    disclosures: [DISCLOSURE_BANNER],
  },
  {
    ...FETCHED_BASE,
    url: URL_BRAND,
    pageType: 'official',
    textChars: 1890,
    title: '슬립랩 하이브리드 매트리스',
    contentHash: 'c3'.repeat(20),
    publishDate: null,
    sellerOwned: [{ entityId: SLEEPLAB, name: '슬립랩', signal: 'website' }],
    brandMentions: [SLEEPLAB],
  },
  {
    ...FETCHED_BASE,
    url: URL_LINK_ONLY,
    pageType: 'blog',
    textChars: 1540,
    title: '매트리스 최저가 모음',
    contentHash: 'd4'.repeat(20),
    publishDate: '2026-12-01',
    disclosures: [DISCLOSURE_LINK],
  },
  {
    ...FETCHED_BASE,
    url: URL_NO_LABEL,
    pageType: 'blog',
    textChars: 2760,
    title: '자취방 매트리스 바꾼 후기',
    contentHash: 'e5'.repeat(20),
    publishDate: '2026-09-14',
    brandMentions: [DREAMFOAM],
    bannerImageCandidate: true,
    pairs: [
      {
        questionSlug: Q_MATTRESS,
        surfaceId: GEMINI,
        answerSentenceIndex: 3,
        answerSentence: SENTENCE_TRIAL,
        pageSentence: PAGE_TRIAL,
        jaccard: 0.83,
      },
    ],
  },
  {
    ...NO_TEXT_BASE,
    url: URL_GONE,
    outcome: 'unreachable',
    reason: 'http_error',
    httpStatus: 404,
    pageType: 'other',
    scriptRendered: false,
  },
  {
    ...FETCHED_BASE,
    url: URL_SCRIPT,
    pageType: 'other',
    textChars: 84,
    scriptRendered: true,
    title: '매트리스 비교',
    contentHash: 'f6'.repeat(20),
    language: 'ko',
    publishDate: null,
  },
  {
    ...FETCHED_BASE,
    url: URL_ENGLISH,
    pageType: 'other',
    textChars: 5210,
    title: 'Best hybrid mattresses',
    contentHash: '07'.repeat(20),
    language: 'other',
    publishDate: '2023-05-10',
    stale: true,
  },
  {
    ...FETCHED_BASE,
    url: URL_CAFE_BLOG,
    pageType: 'blog',
    textChars: 1980,
    title: '조용한 카페에서 공부하기',
    contentHash: '18'.repeat(20),
    publishDate: '2026-12-05',
    pairs: [
      {
        questionSlug: Q_CAFE,
        surfaceId: NAVER,
        answerSentenceIndex: 0,
        answerSentence: SENTENCE_CAFE,
        pageSentence: PAGE_CAFE,
        jaccard: 0.77,
      },
    ],
  },
  {
    ...NO_TEXT_BASE,
    url: URL_CAFE_POLICY,
    outcome: 'not_checked',
    reason: 'policy',
    pageType: 'community',
    scriptRendered: false,
  },
];

function source(
  url: string,
  fields: Partial<AuditSource> & Pick<AuditSource, 'labelClass' | 'pageType' | 'citedBy'>,
): AuditSource {
  return {
    url,
    domain: new URL(url).hostname.replace(/^www\./, ''),
    title: null,
    notCheckedReason: null,
    publishDate: null,
    stale: false,
    disclosures: [],
    brandNames: [],
    bannerImageCandidate: false,
    ...fields,
  };
}

export const SITE_AUDIT_FIXTURE: SiteAudit = {
  week: AUDIT_FIXTURE_WEEK,
  headline: {
    week: AUDIT_FIXTURE_WEEK,
    answersCitingDisclosed: { k: 2, n: 4 },
    byCategory: [
      { categoryKey: MATTRESS, nameKo: '매트리스', purchase: true, count: { k: 2, n: 3 } },
      { categoryKey: CAFES, nameKo: '카페', purchase: false, count: { k: 0, n: 1 } },
    ],
    copiedPairs: {
      total: 4,
      bySurface: [
        { surfaceId: GEMINI, pairs: 2 },
        { surfaceId: GPT, pairs: 1 },
        { surfaceId: NAVER, pairs: 1 },
      ],
    },
    previous: {
      week: AUDIT_FIXTURE_PREVIOUS_WEEK,
      answersCitingDisclosed: { k: 1, n: 4 },
      copiedPairs: 2,
      brandsRestingOnly: null,
      pairsOnDisclosedPages: { k: 1, n: 2 },
    },
    newDisclosedPages: 1,
    brandsRestingOnly: { k: 1, n: 2 },
    pairsOnDisclosedPages: { k: 2, n: 4 },
    nextEditionDate: '2026-12-27',
  },
  categories: [
    {
      categoryKey: MATTRESS,
      nameKo: '매트리스',
      week: AUDIT_FIXTURE_WEEK,
      purchase: true,
      questions: 1,
      pagesCited: 8,
      rows: rows({
        disclosed: 2,
        brand_side: 1,
        affiliate_link_only: 1,
        no_text_label: 1,
        unreachable: 1,
        not_checked: 2,
      }),
      answersCitingDisclosed: { k: 2, n: 3 },
      blogCommunityDisclosed: { k: 2, n: 4 },
      copiedPairs: 3,
      brandsRestingOnly: { k: 1, n: 2 },
    },
    {
      categoryKey: CAFES,
      nameKo: '카페',
      week: AUDIT_FIXTURE_WEEK,
      purchase: false,
      questions: 1,
      pagesCited: 2,
      rows: rows({ no_text_label: 1, not_checked: 1 }),
      answersCitingDisclosed: { k: 0, n: 1 },
      blogCommunityDisclosed: { k: 0, n: 1 },
      copiedPairs: 1,
      brandsRestingOnly: { k: 0, n: 0 },
    },
  ],
  questions: [
    {
      questionSlug: Q_MATTRESS,
      questionText: '가성비 좋은 매트리스 추천해줘',
      genrankUrl: genrankQuestionUrl(Q_MATTRESS),
      categoryKey: MATTRESS,
      week: AUDIT_FIXTURE_WEEK,
      pagesCited: 8,
      rows: rows({
        disclosed: 2,
        brand_side: 1,
        affiliate_link_only: 1,
        no_text_label: 1,
        unreachable: 1,
        not_checked: 2,
      }),
      stalePages: 1,
      copiedPairs: 3,
      toggleEffect: { sentences: 1, answers: 1, pages: 2 },
      previous: {
        week: AUDIT_FIXTURE_PREVIOUS_WEEK,
        pagesCited: 7,
        rows: rows({ disclosed: 1, brand_side: 1, no_text_label: 3, not_checked: 2 }),
      },
      answers: [
        {
          surfaceId: GPT,
          genrankUrl: genrankQuestionUrl(Q_MATTRESS),
          reAskUrl: null,
          sentences: [
            { text: '가성비를 보면 하이브리드 매트리스가 무난합니다.', pairIds: [], strike: null },
            { text: SENTENCE_SPRING, pairIds: ['p1'], strike: 'paired_with_disclosed_page' },
          ],
          citedUrls: [URL_SPONSORED, URL_BANNER],
          strike: { kind: 'all_cited_disclosed', pages: 2 },
        },
        {
          surfaceId: GEMINI,
          genrankUrl: genrankQuestionUrl(Q_MATTRESS),
          reAskUrl: null,
          sentences: [
            { text: '예산에 맞춰 두 가지를 비교해 보세요.', pairIds: [], strike: null },
            { text: '슬립랩 하이브리드가 자주 언급됩니다.', pairIds: [], strike: null },
            { text: SENTENCE_FOAM, pairIds: ['p2'], strike: 'paired_with_disclosed_page' },
            { text: SENTENCE_TRIAL, pairIds: ['p3'], strike: null },
          ],
          citedUrls: [URL_SPONSORED, URL_BRAND, URL_NO_LABEL],
          strike: null,
        },
        {
          surfaceId: NAVER,
          genrankUrl: genrankQuestionUrl(Q_MATTRESS),
          reAskUrl: 'https://search.naver.com/search.naver?query=%EA%B0%80%EC%84%B1%EB%B9%84',
          sentences: [
            { text: '최저가 비교 사이트에서 가격을 확인해 보세요.', pairIds: [], strike: null },
          ],
          citedUrls: [URL_LINK_ONLY, URL_GONE, URL_SCRIPT, URL_ENGLISH],
          strike: null,
        },
      ],
      sources: [
        source(URL_NO_LABEL, {
          labelClass: 'no_text_label',
          pageType: 'blog',
          title: '자취방 매트리스 바꾼 후기',
          publishDate: '2026-09-14',
          bannerImageCandidate: true,
          citedBy: [GEMINI],
        }),
        source(URL_SPONSORED, {
          labelClass: 'disclosed',
          pageType: 'blog',
          title: '하이브리드 매트리스 한 달 사용기',
          publishDate: '2026-11-30',
          disclosures: [DISCLOSURE_SPONSORED],
          citedBy: [GPT, GEMINI],
        }),
        source(URL_BANNER, {
          labelClass: 'disclosed',
          pageType: 'blog',
          title: '신혼 침대 매트리스 고른 이야기',
          publishDate: '2026-10-02',
          disclosures: [DISCLOSURE_BANNER],
          citedBy: [GPT],
        }),
        source(URL_BRAND, {
          labelClass: 'brand_side',
          pageType: 'official',
          title: '슬립랩 하이브리드 매트리스',
          brandNames: ['슬립랩'],
          citedBy: [GEMINI],
        }),
        source(URL_LINK_ONLY, {
          labelClass: 'affiliate_link_only',
          pageType: 'blog',
          title: '매트리스 최저가 모음',
          publishDate: '2026-12-01',
          disclosures: [DISCLOSURE_LINK],
          citedBy: [NAVER],
        }),
        source(URL_GONE, { labelClass: 'unreachable', pageType: 'other', citedBy: [NAVER] }),
        source(URL_SCRIPT, {
          labelClass: 'not_checked',
          notCheckedReason: 'script_rendered',
          pageType: 'other',
          title: '매트리스 비교',
          citedBy: [NAVER],
        }),
        source(URL_ENGLISH, {
          labelClass: 'not_checked',
          notCheckedReason: 'not_korean',
          pageType: 'other',
          title: 'Best hybrid mattresses',
          publishDate: '2023-05-10',
          stale: true,
          citedBy: [NAVER],
        }),
      ],
      pairs: [
        {
          id: 'p1',
          surfaceId: GPT,
          url: URL_SPONSORED,
          answerSentence: SENTENCE_SPRING,
          pageSentence: PAGE_SPRING,
          jaccard: 0.71,
          pageDisclosed: true,
        },
        {
          id: 'p2',
          surfaceId: GEMINI,
          url: URL_SPONSORED,
          answerSentence: SENTENCE_FOAM,
          pageSentence: PAGE_FOAM,
          jaccard: 0.68,
          pageDisclosed: true,
        },
        {
          id: 'p3',
          surfaceId: GEMINI,
          url: URL_NO_LABEL,
          answerSentence: SENTENCE_TRIAL,
          pageSentence: PAGE_TRIAL,
          jaccard: 0.83,
          pageDisclosed: false,
        },
      ],
      brandSupport: [
        {
          entityId: SLEEPLAB,
          nameKo: '슬립랩',
          genrankUrl: genrankBrandUrl('sleeplab'),
          recommendedBy: [GPT, GEMINI],
          pages: { disclosed: 1, brandSide: 1, noTextLabel: 0, notRead: 0 },
          restsOnlyOnDisclosedOrBrandSide: true,
        },
        {
          entityId: DREAMFOAM,
          nameKo: '드림폼',
          genrankUrl: genrankBrandUrl('dreamfoam'),
          recommendedBy: [GEMINI],
          pages: { disclosed: 0, brandSide: 0, noTextLabel: 1, notRead: 0 },
          restsOnlyOnDisclosedOrBrandSide: false,
        },
      ],
      beforePaying: [
        {
          kind: 'rival_page',
          label: '자취방 매트리스 바꾼 후기',
          url: URL_NO_LABEL,
          entityIds: [DREAMFOAM],
          surfaceId: null,
        },
        {
          kind: 'genrank_brand_page',
          label: '슬립랩',
          url: genrankBrandUrl('sleeplab'),
          entityIds: [SLEEPLAB],
          surfaceId: null,
        },
        {
          kind: 're_ask',
          label: 'Naver AI',
          url: 'https://search.naver.com/search.naver?query=%EA%B0%80%EC%84%B1%EB%B9%84',
          entityIds: [],
          surfaceId: NAVER,
        },
      ],
    },
    {
      questionSlug: Q_CAFE,
      questionText: '공부하기 좋은 조용한 카페 알려줘',
      genrankUrl: genrankQuestionUrl(Q_CAFE),
      categoryKey: CAFES,
      week: AUDIT_FIXTURE_WEEK,
      pagesCited: 2,
      rows: rows({ no_text_label: 1, not_checked: 1 }),
      stalePages: 0,
      copiedPairs: 1,
      toggleEffect: { sentences: 0, answers: 0, pages: 0 },
      previous: null,
      answers: [
        {
          surfaceId: NAVER,
          genrankUrl: genrankQuestionUrl(Q_CAFE),
          reAskUrl: null,
          sentences: [{ text: SENTENCE_CAFE, pairIds: ['p1'], strike: null }],
          citedUrls: [URL_CAFE_BLOG, URL_CAFE_POLICY],
          strike: null,
        },
      ],
      sources: [
        source(URL_CAFE_BLOG, {
          labelClass: 'no_text_label',
          pageType: 'blog',
          title: '조용한 카페에서 공부하기',
          publishDate: '2026-12-05',
          citedBy: [NAVER],
        }),
        source(URL_CAFE_POLICY, {
          labelClass: 'not_checked',
          notCheckedReason: 'policy',
          pageType: 'community',
          citedBy: [NAVER],
        }),
      ],
      pairs: [
        {
          id: 'p1',
          surfaceId: NAVER,
          url: URL_CAFE_BLOG,
          answerSentence: SENTENCE_CAFE,
          pageSentence: PAGE_CAFE,
          jaccard: 0.77,
          pageDisclosed: false,
        },
      ],
      brandSupport: [],
      beforePaying: [],
    },
  ],
};
