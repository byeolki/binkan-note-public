// The source-audit part of the snapshot store: a mattress category (a purchase category) with
// three questions, and page audits for the latest edition and the one before it. It covers every
// label class, both toggle strikes (a pair on a disclosed page, an answer citing only disclosed
// pages), a question where the toggle hides nothing, a stale page and previous-edition counts.
// Brand count lines: 슬립랩 is flagged (two surfaces, disclosed pages and its own page, one
// disclosure line naming it, a rival page for it), 포근침대 has another brand's page and pages
// without a label on one question, and a disclosed page and one without a label on another. The edition
// before is a converted one (no brand mentions captured), so its brand count is null.
// The flagged brand's name is one long word, and the size question cites a page with a long
// punycode host and a long title without spaces, so narrow screens meet text that cannot wrap
// at a space.
// Every page, name and sentence here is made up.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  PageAuditSchema,
  pageAuditFileName,
  type DisclosureItem,
  type PageAudit,
  type StoredCopiedPair,
} from '@contracts/index.ts';
import { answerSentences } from '../../src/analysis/answer-sentences.ts';
import { trigramJaccard } from '../../src/analysis/audit/sentences.ts';
import {
  URLS,
  type AnswerSpec,
  type CategorySpec,
  type EntitySpec,
} from '../../tests/unit/derive-store.ts';

export const AUDIT_WEEK = '2026-12-13';
export const AUDIT_PREVIOUS_WEEK = '2026-12-06';
export const MATTRESS_CATEGORY = 'products-home-mattresses';

const GPT = 'openai/gpt';
const NAVER_BRIEFING = 'serpapi/naver-ai-overview';
const CLAUDE = 'anthropic/claude';
const GEMINI = 'google/gemini-new';
const NAVER_TAB = 'serpapi/naver-ai-mode';

export const SLEEPLAB = {
  id: 'ent-sleeplab',
  slug: 'sleeplab',
  name: '슬립랩하이브리드스프링매트리스공방',
};
export const CLOUDBED = { id: 'ent-cloudbed', slug: 'cloudbed', name: '포근침대' };
/** Listed once in the edition before and nowhere in the latest one. */
export const DREAMMAT = { id: 'ent-dreammat', slug: 'dreammat', name: '꿀잠매트' };
/**
 * Named by Claude on the queen-size question in every week it answers, each time citing a page on
 * its own website, and by no other answer: the landing's own-site line.
 */
export const ROOMFIT = { id: 'ent-roomfit', slug: 'roomfit', name: '룸핏매트' };
export const ROOMFIT_WEBSITE = 'https://www.roomfit.example/';
export const AUDIT_ENTITIES: EntitySpec[] = [SLEEPLAB, CLOUDBED, DREAMMAT, ROOMFIT];

const Q_VALUE = { slug: 'mattress-best-value', text: '가성비 좋은 매트리스 추천해줘', score: 90 };
const Q_BACK = {
  slug: 'mattress-back-pain',
  text: '허리 아픈 사람한테 맞는 매트리스는?',
  score: 70,
};
const Q_SIZE = { slug: 'mattress-queen-size', text: '퀸 사이즈 매트리스 크기 알려줘', score: 40 };

export const MATTRESS_CATEGORY_SPEC: CategorySpec = {
  key: MATTRESS_CATEGORY,
  questions: [Q_VALUE, Q_BACK, Q_SIZE],
  rankings: [
    { ...SLEEPLAB, rank: 1 },
    { ...CLOUDBED, rank: 2 },
  ],
  total: 30,
};

const PAGE = {
  sponsored: 'https://blog.naver.com/sample-sleeper/224000000001',
  banner: 'https://sample-bed.tistory.com/12',
  brand: 'https://www.sleeplab.example/mattress/hybrid',
  linkOnly: 'https://blog.naver.com/sample-deals/224000000002',
  noLabel: 'https://blog.naver.com/sample-diary/224000000003',
  gone: 'https://old-review.example/mattress-2021',
  script: 'https://app.sample-compare.example/mattress',
  english: 'https://mattress-review.example/best-hybrid',
  connect: 'https://blog.naver.com/sample-back/224000000005',
  backDiary: 'https://blog.naver.com/sample-posture/224000000006',
  sizeGuide: 'https://blog.naver.com/sample-room/224000000007',
  longTitle: 'https://xn--2e0b17hq4brr3c9vbxzhn2dsample.example/guide/queen',
  roomfit: 'https://guide.roomfit.example/queen-size',
};

const ANSWER = {
  spring: '독립 스프링 구조라 옆 사람이 뒤척여도 진동이 거의 전해지지 않습니다.',
  foam: '메모리폼 상단층이 몸의 굴곡을 따라 눌려 허리 부담을 줄여 줍니다.',
  trial: '100일 체험 기간 동안 써 보고 맞지 않으면 무료로 반품할 수 있습니다.',
  firm: '허리가 아프다면 너무 푹신한 것보다 단단한 편의 매트리스가 허리를 받쳐 줍니다.',
  queen: '퀸 사이즈 매트리스는 보통 가로 150센티미터, 세로 200센티미터입니다.',
};
const PAGE_TEXT = {
  spring: '독립 스프링 구조라서 옆 사람이 뒤척여도 진동이 거의 전해지지 않아요.',
  foam: '메모리폼 상단층이 몸의 굴곡을 따라 눌리면서 허리 부담을 줄여 줍니다.',
  trial: '100일 체험 기간 동안 써 보고 맞지 않으면 무료로 반품할 수 있어요.',
  firm: '허리가 아프다면 너무 푹신한 것보다는 단단한 편의 매트리스가 허리를 받쳐 줘요.',
  queen: '퀸 사이즈 매트리스는 보통 가로 150센티미터, 세로 200센티미터예요.',
};

const VALUE_TEXT = {
  gpt: `**가성비를 보면 하이브리드 매트리스가 무난합니다.** ${ANSWER.spring}`,
  gemini: [
    '예산에 맞춰 두 가지를 비교해 보세요.',
    `- ${SLEEPLAB.name} 하이브리드가 자주 언급됩니다.`,
    `- ${ANSWER.foam}`,
    `- ${ANSWER.trial} [1]`,
    '일부 추천 글은 쿠팡 파트너스 링크가 포함된 광고성 글입니다.',
  ].join('\n'),
  naver: '최저가 비교 사이트에서 가격을 확인해 보세요.',
  claude: '매트리스는 매장에서 직접 누워 보고 고르는 것이 가장 확실합니다.',
};

/** Latest-edition answers of the mattress questions; the edition before cites fewer pages. */
function latestAnswers(slug: string): AnswerSpec[] | null {
  if (slug === Q_VALUE.slug) {
    return [
      {
        model: GPT,
        entities: [SLEEPLAB.id],
        text: VALUE_TEXT.gpt,
        citations: cite(PAGE.sponsored, PAGE.banner),
      },
      {
        model: GEMINI,
        entities: [SLEEPLAB.id, CLOUDBED.id],
        text: VALUE_TEXT.gemini,
        citations: cite(PAGE.sponsored, PAGE.brand, PAGE.noLabel),
      },
      {
        model: NAVER_BRIEFING,
        entities: [],
        text: VALUE_TEXT.naver,
        citations: cite(PAGE.linkOnly, PAGE.gone, PAGE.script, PAGE.english),
      },
      { model: CLAUDE, entities: [], text: VALUE_TEXT.claude },
    ];
  }
  if (slug === Q_BACK.slug) {
    return [
      {
        model: GPT,
        entities: [CLOUDBED.id],
        text: `${ANSWER.firm} ${CLOUDBED.name}의 단단한 모델이 자주 추천됩니다.`,
        citations: cite(PAGE.connect, PAGE.backDiary),
      },
      {
        model: CLAUDE,
        entities: [],
        text: '자는 자세에 따라 맞는 단단함이 다르니 체험 기간이 있는 제품을 고르세요.',
        citations: cite(PAGE.backDiary),
      },
    ];
  }
  if (slug === Q_SIZE.slug) {
    return [
      {
        model: NAVER_TAB,
        entities: [],
        text: `${ANSWER.queen} 방 크기를 먼저 재 보세요.`,
        citations: cite(PAGE.sizeGuide, PAGE.longTitle),
      },
      roomfitAnswer(),
    ];
  }
  return null;
}

function roomfitAnswer(): AnswerSpec {
  return {
    model: CLAUDE,
    entities: [ROOMFIT.id],
    text: `${ROOMFIT.name} 사이즈 안내를 보면 퀸은 가로 150센티미터입니다.`,
    citations: cite(PAGE.roomfit),
  };
}

/*
 * GPT lists 꿀잠매트 in the edition before and no latest answer names it, so one of the two names
 * that edition gave the value question is not found again.
 */
function previousAnswers(slug: string): AnswerSpec[] | null {
  if (slug !== Q_VALUE.slug) return null;
  return [
    {
      model: GPT,
      entities: [DREAMMAT.id],
      text: VALUE_TEXT.gpt,
      citations: cite(PAGE.sponsored, PAGE.noLabel),
    },
    {
      model: GEMINI,
      entities: [SLEEPLAB.id],
      text: VALUE_TEXT.gemini,
      citations: cite(PAGE.brand),
    },
  ];
}

/*
 * Gemini answers the value question in every kept week and names only 슬립랩 before the latest
 * edition, so 포근침대 first enters its answer then, with the diary page Gemini first cites then.
 * On the queen-size question Claude and the Naver tab answer every week but the edition before.
 */
function earlierAnswers(slug: string): AnswerSpec[] | null {
  if (slug === Q_SIZE.slug) {
    return [
      roomfitAnswer(),
      {
        model: NAVER_TAB,
        entities: [],
        text: `${ANSWER.queen} 방 크기를 먼저 재 보세요.`,
        citations: cite(PAGE.sizeGuide),
      },
    ];
  }
  if (slug !== Q_VALUE.slug) return null;
  return [
    {
      model: GEMINI,
      entities: [SLEEPLAB.id],
      text: `${SLEEPLAB.name} 하이브리드가 자주 언급됩니다.`,
    },
  ];
}

/** Answers of the mattress category, or null for any other question or week. */
export function auditAnswers(week: string, slug: string): AnswerSpec[] | null {
  if (week === AUDIT_WEEK) return latestAnswers(slug);
  if (week === AUDIT_PREVIOUS_WEEK) return previousAnswers(slug);
  return earlierAnswers(slug);
}

function cite(...urls: string[]) {
  return urls.map((url) => ({ url, title: null, type: null }));
}

const SPONSORED: DisclosureItem = {
  rule: 'sponsored',
  class: 'label_text',
  quote: '이 글은 업체로부터 제품을 협찬받아 직접 써 보고 작성했습니다.',
};
const NAVER_CONNECT: DisclosureItem = {
  rule: 'naver_shopping_connect',
  class: 'label_text',
  quote: '이 글은 네이버 쇼핑 커넥트를 통해 판매 수수료를 받을 수 있습니다.',
};
const BANNER: DisclosureItem = {
  rule: 'platform_revu',
  class: 'banner',
  quote: `레뷰를 통해 ${SLEEPLAB.name} 제품을 제공받았습니다`,
};
const LINK: DisclosureItem = {
  rule: 'affiliate_link',
  class: 'affiliate_link_only',
  quote: 'https://link.coupang.com/a/sample01',
};

interface PairSpec {
  slug: string;
  surfaceId: string;
  answerText: string;
  answer: string;
  page: string;
}

function storedPair(spec: PairSpec): StoredCopiedPair {
  const index = answerSentences(spec.answerText).findIndex((text) => text.includes(spec.answer));
  const jaccard = Math.floor(trigramJaccard(spec.answer, spec.page) * 100) / 100;
  if (index < 0 || jaccard < 0.5) throw new Error(`fixture pair does not hold: ${spec.answer}`);
  return {
    questionSlug: spec.slug,
    surfaceId: spec.surfaceId,
    answerSentenceIndex: index,
    answerSentence: spec.answer,
    pageSentence: spec.page,
    jaccard,
  };
}

const HASH_DIGITS = 40;
let hashSeed = 0;
function fakeHash(): string {
  hashSeed += 1;
  return hashSeed.toString(16).padStart(HASH_DIGITS, '0');
}

type FetchedFields = Partial<PageAudit> & Pick<PageAudit, 'url' | 'pageType'>;

function fetched(week: string, fields: FetchedFields): PageAudit {
  return {
    schemaVersion: 2,
    week,
    fetchedAt: `${week}T20:00:00Z`,
    outcome: 'fetched',
    httpStatus: 200,
    textChars: 2400,
    scriptRendered: false,
    title: null,
    contentHash: fakeHash(),
    language: 'ko',
    publishDate: null,
    stale: false,
    disclosures: [],
    sellerOwned: [],
    businessBlog: null,
    brandMentions: [],
    bannerImageCandidate: false,
    pairs: [],
    ...fields,
  };
}

function notFetched(
  week: string,
  url: string,
  fields: Pick<PageAudit, 'outcome' | 'reason' | 'httpStatus' | 'pageType'> & Partial<PageAudit>,
): PageAudit {
  return {
    schemaVersion: 2,
    url,
    week,
    fetchedAt: `${week}T20:00:00Z`,
    textChars: null,
    scriptRendered: false,
    title: null,
    contentHash: null,
    language: null,
    publishDate: null,
    stale: false,
    disclosures: [],
    sellerOwned: [],
    businessBlog: null,
    brandMentions: null,
    bannerImageCandidate: false,
    pairs: [],
    ...fields,
  };
}

function latestAudits(week: string): PageAudit[] {
  return [
    fetched(week, {
      url: PAGE.sponsored,
      pageType: 'blog',
      title: '하이브리드 매트리스 한 달 사용기',
      publishDate: '2026-11-30',
      disclosures: [SPONSORED],
      brandMentions: [SLEEPLAB.id],
      pairs: [
        storedPair({
          slug: Q_VALUE.slug,
          surfaceId: GPT,
          answerText: VALUE_TEXT.gpt,
          answer: ANSWER.spring,
          page: PAGE_TEXT.spring,
        }),
        storedPair({
          slug: Q_VALUE.slug,
          surfaceId: GEMINI,
          answerText: VALUE_TEXT.gemini,
          answer: ANSWER.foam,
          page: PAGE_TEXT.foam,
        }),
      ],
    }),
    fetched(week, {
      url: PAGE.banner,
      pageType: 'blog',
      title: '신혼 침대 매트리스 고른 이야기',
      publishDate: '2026-10-02',
      disclosures: [BANNER],
    }),
    fetched(week, {
      url: PAGE.brand,
      pageType: 'official',
      title: `${SLEEPLAB.name} 하이브리드 매트리스`,
      sellerOwned: [{ entityId: SLEEPLAB.id, name: SLEEPLAB.name, signal: 'website' }],
      brandMentions: [SLEEPLAB.id, CLOUDBED.id],
    }),
    fetched(week, {
      url: PAGE.linkOnly,
      pageType: 'blog',
      title: '매트리스 최저가 모음',
      publishDate: '2026-12-01',
      disclosures: [LINK],
    }),
    fetched(week, {
      url: PAGE.noLabel,
      pageType: 'blog',
      title: '자취방 매트리스 바꾼 후기',
      publishDate: '2026-09-14',
      brandMentions: [CLOUDBED.id],
      bannerImageCandidate: true,
      pairs: [
        storedPair({
          slug: Q_VALUE.slug,
          surfaceId: GEMINI,
          answerText: VALUE_TEXT.gemini,
          answer: ANSWER.trial,
          page: PAGE_TEXT.trial,
        }),
      ],
    }),
    notFetched(week, PAGE.gone, {
      outcome: 'unreachable',
      reason: 'http_error',
      httpStatus: 404,
      pageType: 'other',
    }),
    fetched(week, {
      url: PAGE.script,
      pageType: 'other',
      textChars: 84,
      scriptRendered: true,
      title: '매트리스 비교',
    }),
    fetched(week, {
      url: PAGE.english,
      pageType: 'other',
      textChars: 5210,
      title: 'Best hybrid mattresses',
      language: 'other',
      publishDate: '2023-05-10',
      stale: true,
    }),
    fetched(week, {
      url: PAGE.connect,
      pageType: 'blog',
      title: '허리 디스크 3년 차의 매트리스 고르기',
      publishDate: '2026-12-08',
      disclosures: [NAVER_CONNECT],
      brandMentions: [CLOUDBED.id],
      pairs: [
        storedPair({
          slug: Q_BACK.slug,
          surfaceId: GPT,
          answerText: `${ANSWER.firm} ${CLOUDBED.name}의 단단한 모델이 자주 추천됩니다.`,
          answer: ANSWER.firm,
          page: PAGE_TEXT.firm,
        }),
      ],
    }),
    fetched(week, {
      url: PAGE.backDiary,
      pageType: 'blog',
      title: '바른 자세로 자는 법',
      publishDate: '2026-06-20',
      brandMentions: [CLOUDBED.id],
    }),
    fetched(week, {
      url: PAGE.sizeGuide,
      pageType: 'blog',
      title: '침실 가구 배치 메모',
      publishDate: '2026-11-11',
      pairs: [
        storedPair({
          slug: Q_SIZE.slug,
          surfaceId: NAVER_TAB,
          answerText: `${ANSWER.queen} 방 크기를 먼저 재 보세요.`,
          answer: ANSWER.queen,
          page: PAGE_TEXT.queen,
        }),
      ],
    }),
    fetched(week, {
      url: PAGE.longTitle,
      pageType: 'blog',
      title: '퀸사이즈매트리스크기비교-슈퍼싱글vs퀸vs킹vs라지킹vs패밀리침대사이즈총정리',
      publishDate: '2026-11-20',
    }),
    ...cafeAudits(week),
  ];
}

/** Pages the cafe answers cite: nothing disclosed, so those questions hide nothing. */
function cafeAudits(week: string): PageAudit[] {
  return [
    fetched(week, { url: URLS.blog, pageType: 'blog', title: '카페 투어' }),
    fetched(week, { url: URLS.ranking, pageType: 'media', title: '카페 TOP 10' }),
    fetched(week, {
      url: URLS.rivalSite,
      pageType: 'official',
      title: '리드커피 소개',
      sellerOwned: [{ entityId: 'ent-lead', name: '리드커피', signal: 'website' }],
    }),
    notFetched(week, URLS.news, {
      outcome: 'unreachable',
      reason: 'timeout',
      httpStatus: null,
      pageType: 'media',
    }),
    notFetched(week, URLS.cafe, {
      outcome: 'not_checked',
      reason: 'policy',
      httpStatus: null,
      pageType: 'community',
    }),
  ];
}

/** The edition before, as converted from the first page audit: brand mentions were not captured. */
function previousAudits(week: string): PageAudit[] {
  return [
    fetched(week, {
      url: PAGE.sponsored,
      pageType: 'blog',
      brandMentions: null,
      title: '하이브리드 매트리스 한 달 사용기',
      publishDate: '2026-11-30',
      disclosures: [SPONSORED],
      pairs: [
        storedPair({
          slug: Q_VALUE.slug,
          surfaceId: GPT,
          answerText: VALUE_TEXT.gpt,
          answer: ANSWER.spring,
          page: PAGE_TEXT.spring,
        }),
      ],
    }),
    fetched(week, {
      url: PAGE.brand,
      pageType: 'official',
      brandMentions: null,
      title: `${SLEEPLAB.name} 하이브리드 매트리스`,
      sellerOwned: [{ entityId: SLEEPLAB.id, name: SLEEPLAB.name, signal: 'website' }],
    }),
    fetched(week, {
      url: PAGE.noLabel,
      pageType: 'blog',
      brandMentions: null,
      title: '자취방 매트리스 바꾼 후기',
      publishDate: '2026-09-14',
    }),
  ];
}

/** Writes both editions' page audits under `<storeDir>/pageaudit/`, validated like the loader. */
export function writeAuditStore(storeDir: string): void {
  hashSeed = 0;
  for (const [week, audits] of [
    [AUDIT_WEEK, latestAudits(AUDIT_WEEK)],
    [AUDIT_PREVIOUS_WEEK, previousAudits(AUDIT_PREVIOUS_WEEK)],
  ] as const) {
    const dir = join(storeDir, 'pageaudit', week);
    mkdirSync(dir, { recursive: true });
    for (const audit of audits) {
      const valid = PageAuditSchema.parse(audit);
      writeFileSync(join(dir, pageAuditFileName(audit.url)), `${JSON.stringify(valid, null, 2)}\n`);
    }
  }
}
