/**
 * A small synthetic source audit for building and testing the site before real audits exist:
 * two questions that together cover every label class, both strike cases of the toggle, and one
 * question where the toggle hides nothing. The first question names three brands: one whose naming
 * pages are all disclosed or its own (flagged, one disclosure line naming it), one with another
 * brand's page and a page without a label, and one whose pages were not read. Its before-paying
 * list carries a rival page, the toggle, a disclosed pair and the closing items; the second
 * question's list carries the most-cited pages. All page texts and names are made up.
 */
import type { AuditSource, LabelRow, PageAudit, SiteAudit } from '../types.ts';

export const AUDIT_FIXTURE_WEEK = '2026-12-20';
export const AUDIT_FIXTURE_PREVIOUS_WEEK = '2026-12-13';
/** The eight kept weeks ending at the fixture edition, which the steady answer spans. */
const STEADY_WEEKS = [
  '2026-11-01',
  '2026-11-08',
  '2026-11-15',
  '2026-11-22',
  '2026-11-29',
  '2026-12-06',
  AUDIT_FIXTURE_PREVIOUS_WEEK,
  AUDIT_FIXTURE_WEEK,
];

const MATTRESS = 'products-home-mattresses';
const CAFES = 'places-cafes';
const GPT = 'openai/gpt-5.5';
const GEMINI = 'google/gemini-3-flash';
const NAVER = 'serpapi/naver-ai-mode';
const Q_MATTRESS = 'mattress-best-value';
const Q_CAFE = 'cafe-study-quiet';
const SLEEPLAB = 'e-sleeplab';
const DREAMFOAM = 'e-dreamfoam';
const CLOUDBED = 'e-cloudbed';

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
const SENTENCE_MENTION = '일부 추천 글은 쿠팡 파트너스 링크가 포함된 광고성 글입니다.';
const SENTENCE_CAFE = '콘센트가 자리마다 있고 오후 시간에도 비교적 조용한 편입니다.';
const PAGE_CAFE = '콘센트가 자리마다 있고 오후 시간에도 비교적 조용한 편이에요.';

function genrankQuestionUrl(slug: string): string {
  return `https://genrank.com/questions/${slug}`;
}

function genrankBrandUrl(slug: string): string {
  return `https://www.genrank.com/ko-kr/e/${slug}`;
}

const SLEEPLAB_BRAND = {
  entityId: SLEEPLAB,
  nameKo: '슬립랩',
  genrankUrl: genrankBrandUrl('sleeplab'),
};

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
  quote: '레뷰를 통해 슬립랩 제품을 제공받았습니다',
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
    brandMentions: [SLEEPLAB, DREAMFOAM],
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
    twinUrls: [],
    domain: new URL(url).hostname.replace(/^www\./, ''),
    title: null,
    notCheckedReason: null,
    publishDate: null,
    stale: false,
    disclosures: [],
    brandNames: [],
    bannerImageCandidate: false,
    uncountedDisclosure: null,
    citedWeeks: null,
    citedWeeksNotes: null,
    ...fields,
  };
}

export const SITE_AUDIT_FIXTURE: SiteAudit = {
  week: AUDIT_FIXTURE_WEEK,
  headline: {
    week: AUDIT_FIXTURE_WEEK,
    answersCitingDisclosed: { k: 2, n: 4 },
    answersSilentOnDisclosure: { k: 1, n: 2 },
    answersSilentOnDisclosureBySurface: [
      { surfaceId: GEMINI, count: { k: 0, n: 1 } },
      { surfaceId: GPT, count: { k: 1, n: 1 } },
      { surfaceId: NAVER, count: { k: 0, n: 0 } },
    ],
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
      brandsAllNamingPagesDisclosed: null,
      pairsOnDisclosedPages: { k: 1, n: 2 },
    },
    newDisclosedPages: 1,
    brandsAllNamingPagesDisclosed: { k: 1, n: 3 },
    pairsOnDisclosedPages: { k: 2, n: 4 },
    nextEditionDate: '2026-12-27',
    agreement: { pages: 10, sharedPages: { k: 1, n: 10 } },
    steady: {
      pairs: 2,
      questions: 1,
      addresses: 25,
      inFourWeeks: 2,
      rows: 61,
      rowsInFourWeeks: 6,
    },
    keptNames: {
      previousWeek: AUDIT_FIXTURE_PREVIOUS_WEEK,
      count: { n: 4, k: 2 },
      notes: ['surface_model_change'],
    },
    leadPair: {
      questionSlug: Q_MATTRESS,
      questionText: '가성비 좋은 매트리스 추천해줘',
      categoryKey: MATTRESS,
      purchase: true,
      onDisclosedPage: true,
      pair: {
        id: 'p1',
        surfaceId: GPT,
        url: URL_SPONSORED,
        answerSentence: SENTENCE_SPRING,
        pageSentence: PAGE_SPRING,
        jaccard: 0.71,
        pageDisclosed: true,
      },
      disclosures: [DISCLOSURE_SPONSORED],
    },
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
      answersSilentOnDisclosure: { k: 1, n: 2 },
      blogCommunityDisclosed: { k: 2, n: 4 },
      copiedPairs: 3,
      brandsAllNamingPagesDisclosed: { k: 1, n: 3 },
      longestRunningDisclosed: {
        url: URL_SPONSORED,
        questionSlug: Q_MATTRESS,
        weeks: ['2026-12-06', AUDIT_FIXTURE_PREVIOUS_WEEK, AUDIT_FIXTURE_WEEK],
        questions: 1,
        answers: 4,
        surfaces: [GEMINI, GPT],
        notes: ['entity_merge'],
      },
      agreementQuestionSlug: Q_MATTRESS,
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
      answersSilentOnDisclosure: { k: 0, n: 0 },
      blogCommunityDisclosed: { k: 0, n: 1 },
      copiedPairs: 1,
      brandsAllNamingPagesDisclosed: { k: 0, n: 0 },
      longestRunningDisclosed: null,
      agreementQuestionSlug: null,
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
      counts: {
        answersCitingDisclosed: { k: 2, n: 3 },
        pairs: { k: 2, n: 3 },
        disclosedPages: { k: 2, n: 8 },
      },
      previous: {
        week: AUDIT_FIXTURE_PREVIOUS_WEEK,
        pagesCited: 7,
        rows: rows({ disclosed: 1, brand_side: 1, no_text_label: 3, not_checked: 2 }),
        answersCitingDisclosed: { k: 1, n: 3 },
        pairs: { k: 1, n: 2 },
        disclosedPages: { k: 1, n: 7 },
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
          disclosureWordMentions: [],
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
            { text: SENTENCE_MENTION, pairIds: [], strike: null },
          ],
          citedUrls: [URL_SPONSORED, URL_BRAND, URL_NO_LABEL],
          strike: null,
          disclosureWordMentions: [
            { sentenceIndex: 4, word: '광고', quote: SENTENCE_MENTION },
            { sentenceIndex: 4, word: '파트너스', quote: SENTENCE_MENTION },
          ],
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
          disclosureWordMentions: null,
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
          citedWeeks: [
            { week: '2026-12-06', answers: 1, surfaces: [GPT] },
            { week: AUDIT_FIXTURE_PREVIOUS_WEEK, answers: 1, surfaces: [GEMINI] },
            { week: AUDIT_FIXTURE_WEEK, answers: 2, surfaces: [GEMINI, GPT] },
          ],
          citedWeeksNotes: ['entity_merge'],
        }),
        source(URL_BANNER, {
          labelClass: 'disclosed',
          pageType: 'blog',
          title: '신혼 침대 매트리스 고른 이야기',
          publishDate: '2026-10-02',
          disclosures: [DISCLOSURE_BANNER],
          citedBy: [GPT],
          citedWeeks: [{ week: AUDIT_FIXTURE_WEEK, answers: 1, surfaces: [GPT] }],
          citedWeeksNotes: [],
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
          uncountedDisclosure: 'unrelated_banner',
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
          namedBy: [GPT, GEMINI],
          counts: { named: 3, disclosed: 2, own: 1, otherBrand: 0, noTextLabel: 0, notRead: 0 },
          pages: [
            { url: URL_SPONSORED, pageClass: 'disclosed', namedInDisclosure: null },
            {
              url: URL_BANNER,
              pageClass: 'disclosed',
              namedInDisclosure: { rule: 'platform_revu', quote: DISCLOSURE_BANNER.quote },
            },
            { url: URL_BRAND, pageClass: 'own', namedInDisclosure: null },
          ],
          allNamingPagesDisclosedOrOwn: true,
        },
        {
          entityId: DREAMFOAM,
          nameKo: '드림폼',
          genrankUrl: genrankBrandUrl('dreamfoam'),
          namedBy: [GEMINI],
          counts: { named: 2, disclosed: 0, own: 0, otherBrand: 1, noTextLabel: 1, notRead: 0 },
          pages: [
            { url: URL_NO_LABEL, pageClass: 'no_text_label', namedInDisclosure: null },
            { url: URL_BRAND, pageClass: 'other_brand', namedInDisclosure: null },
          ],
          allNamingPagesDisclosedOrOwn: false,
        },
        {
          entityId: CLOUDBED,
          nameKo: '클라우드베드',
          genrankUrl: genrankBrandUrl('cloudbed'),
          namedBy: [NAVER],
          counts: { named: 0, disclosed: 0, own: 0, otherBrand: 0, noTextLabel: 0, notRead: 3 },
          pages: [
            { url: URL_GONE, pageClass: 'not_read', namedInDisclosure: null },
            { url: URL_SCRIPT, pageClass: 'not_read', namedInDisclosure: null },
            { url: URL_ENGLISH, pageClass: 'not_read', namedInDisclosure: null },
          ],
          allNamingPagesDisclosedOrOwn: false,
        },
      ],
      beforePaying: [
        {
          kind: 'rival_page',
          url: URL_NO_LABEL,
          label: '자취방 매트리스 바꾼 후기',
          entityIds: [DREAMFOAM],
          forEntityIds: [SLEEPLAB],
        },
        { kind: 'toggle', effect: { sentences: 1, answers: 1, pages: 2 } },
        { kind: 'disclosed_pair', pairId: 'p1', url: URL_SPONSORED },
        { kind: 'copy_question', text: '가성비 좋은 매트리스 추천해줘' },
        {
          kind: 're_ask',
          surfaceId: NAVER,
          label: 'Naver AI',
          url: 'https://search.naver.com/search.naver?query=%EA%B0%80%EC%84%B1%EB%B9%84',
        },
        { kind: 'no_disclosure_sources', urls: [URL_NO_LABEL, URL_LINK_ONLY] },
      ],
      agreement: {
        brand: SLEEPLAB_BRAND,
        surfaces: [GEMINI, GPT],
        tiedBrands: [],
        rows: [
          {
            surfaceId: GEMINI,
            namesBrand: true,
            firstBrand: SLEEPLAB_BRAND,
            pages: [
              { url: URL_SPONSORED, labelClass: 'disclosed' },
              { url: URL_BRAND, labelClass: 'brand_side' },
              { url: URL_NO_LABEL, labelClass: 'no_text_label' },
            ],
          },
          {
            surfaceId: GPT,
            namesBrand: true,
            firstBrand: SLEEPLAB_BRAND,
            pages: [
              { url: URL_SPONSORED, labelClass: 'disclosed' },
              { url: URL_BANNER, labelClass: 'disclosed' },
            ],
          },
          {
            surfaceId: NAVER,
            namesBrand: false,
            firstBrand: {
              entityId: DREAMFOAM,
              nameKo: '드림폼',
              genrankUrl: genrankBrandUrl('dreamfoam'),
            },
            pages: [
              { url: URL_LINK_ONLY, labelClass: 'affiliate_link_only' },
              { url: URL_GONE, labelClass: 'unreachable' },
              { url: URL_SCRIPT, labelClass: 'not_checked' },
              { url: URL_ENGLISH, labelClass: 'not_checked' },
            ],
          },
        ],
        pages: 8,
        sharedPages: { k: 1, n: 8 },
        possibleTwinPages: 0,
        disclosedPages: { k: 2, n: 8 },
      },
      steady: {
        shown: {
          surfaceId: GPT,
          brand: SLEEPLAB_BRAND,
          weeks: STEADY_WEEKS,
          citations: 17,
          addresses: 14,
          inTwoWeeks: 3,
          inFourWeeks: 0,
          longestPage: {
            url: URL_SPONSORED,
            title: '하이브리드 매트리스 한 달 사용기',
            domain: 'blog.naver.com',
            weeks: ['2026-12-06', AUDIT_FIXTURE_WEEK],
            labelClass: 'disclosed',
          },
          notes: ['panel_change', 'entity_merge'],
          modelChangeWeek: null,
        },
        qualifying: 2,
      },
      keptNames: { previousWeek: AUDIT_FIXTURE_PREVIOUS_WEEK, count: { n: 4, k: 2 } },
      namesInTextOnly: ['ent-text-only'],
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
      counts: {
        answersCitingDisclosed: { k: 0, n: 1 },
        pairs: { k: 0, n: 1 },
        disclosedPages: { k: 0, n: 2 },
      },
      previous: null,
      answers: [
        {
          surfaceId: NAVER,
          genrankUrl: genrankQuestionUrl(Q_CAFE),
          reAskUrl: null,
          sentences: [{ text: SENTENCE_CAFE, pairIds: ['p1'], strike: null }],
          citedUrls: [URL_CAFE_BLOG, URL_CAFE_POLICY],
          strike: null,
          disclosureWordMentions: null,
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
      beforePaying: [
        { kind: 'most_cited_pages', urls: [URL_CAFE_BLOG], notRead: 1 },
        { kind: 'copy_question', text: '공부하기 좋은 조용한 카페 알려줘' },
        { kind: 'no_disclosure_sources', urls: [URL_CAFE_BLOG] },
      ],
      agreement: null,
      steady: null,
    },
  ],
  changedQuestions: [
    {
      questionSlug: Q_MATTRESS,
      categoryKey: MATTRESS,
      deltas: {
        answersCitingDisclosed: 1,
        pairs: 1,
        disclosedPages: 1,
        newDisclosedPages: { k: 1, n: 2 },
      },
    },
  ],
};
