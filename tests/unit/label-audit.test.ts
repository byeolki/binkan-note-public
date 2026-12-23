import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  SiteAuditSchema,
  loadRaw,
  normalizeAuditUrl,
  type DisclosureItem,
  type PageAudit,
  type PageAuditStore,
  type QuestionLabel,
  type SiteAudit,
  type StoredCopiedPair,
} from '@contracts/index';
import { readRawView, type RawView } from '../../src/analysis/raw-view.ts';
import { buildSiteAudit } from '../../src/analysis/site-audit.ts';
import { writeStore, type AnswerSpec, type StoreSpec } from './derive-store.ts';

const WEEK = '2026-12-13';
const PREVIOUS = '2026-12-06';
const S1 = 'openai/gpt';
const S2 = 'anthropic/claude';
const S3 = 'serpapi/naver-ai-mode';
const MATTRESS = 'products-home-mattresses';
const CAFES = 'places-cafes';

const URL_LABEL = 'https://blog.example/label';
const URL_BANNER = 'https://blog.example/banner';
const URL_PLAIN = 'https://blog.example/plain';
const URL_LINK = 'https://blog.example/link';
const URL_IMAGE = 'https://blog.example/image';
const URL_NO_AUDIT = 'https://unknown.example/page';

const SENTENCE = {
  spring: '독립 스프링 구조라 옆 사람이 뒤척여도 진동이 거의 전해지지 않습니다.',
  foam: '메모리폼 상단층이 몸의 굴곡을 따라 눌려 허리 부담을 줄여 줍니다.',
  trial: '100일 체험 기간 동안 써 보고 맞지 않으면 무료로 반품할 수 있습니다.',
  queen: '퀸 사이즈는 보통 가로 150센티미터, 세로 200센티미터입니다.',
};
const MENTION = '일부 글은 쿠팡 파트너스 링크를 담고 있습니다.';
const PAGE_SENTENCE = {
  spring: '독립 스프링 구조라서 옆 사람이 뒤척여도 진동이 거의 전해지지 않아요.',
  foam: '메모리폼 상단층이 몸의 굴곡을 따라 눌리면서 허리 부담을 줄여 줍니다.',
  trial: '100일 체험 기간 동안 써 보고 맞지 않으면 무료로 반품할 수 있어요.',
  queen: '퀸 사이즈는 보통 가로 150센티미터, 세로 200센티미터예요.',
};

function cite(...urls: string[]) {
  return urls.map((url) => ({ url, title: '인용 페이지', type: 'portal' }));
}

/**
 * qa: a pair on a disclosed page strikes one sentence. qb: every cited page is disclosed, so the
 * whole answer is struck. qc: affiliate link, banner image and a pair on a page without a label,
 * so nothing is struck. qd (cafes): one answer cites a disclosed page, one cites nothing. The
 * sentence `MENTION` (it holds 파트너스) sits in a qb answer citing a disclosed page and in a qc
 * answer citing none.
 */
function latestAnswers(slug: string): AnswerSpec[] | null {
  switch (slug) {
    case 'qa':
      return [
        {
          model: S1,
          entities: [],
          text: `하이브리드 매트리스가 무난한 선택입니다. ${SENTENCE.spring}`,
          citations: cite(URL_LABEL, URL_PLAIN),
        },
        { model: S2, entities: [], text: SENTENCE.foam, citations: cite(URL_PLAIN) },
      ];
    case 'qb':
      return [
        {
          model: S1,
          entities: [],
          text: `체험 기간을 먼저 확인하세요. ${SENTENCE.trial}`,
          citations: cite(URL_LABEL, URL_BANNER),
        },
        {
          model: S2,
          entities: [],
          text: `두 제품을 비교해 보세요. ${MENTION}`,
          citations: cite(URL_BANNER, URL_PLAIN),
        },
      ];
    case 'qc':
      return [
        {
          model: S1,
          entities: [],
          text: `최저가를 비교해 보세요. ${MENTION}`,
          citations: cite(URL_LINK, URL_IMAGE),
        },
        { model: S3, entities: [], text: SENTENCE.queen, citations: cite(URL_PLAIN) },
      ];
    case 'qd':
      return [
        { model: S1, entities: [], text: '오전이 조용합니다.', citations: cite(URL_BANNER) },
        { model: S2, entities: [], text: '창가 자리가 좋습니다.' },
        { model: S3, entities: [], text: '콘센트가 많습니다.', citations: cite(URL_NO_AUDIT) },
      ];
    default:
      return null;
  }
}

function previousAnswers(slug: string): AnswerSpec[] | null {
  switch (slug) {
    case 'qa':
      return [{ model: S1, entities: [], text: SENTENCE.foam, citations: cite(URL_PLAIN) }];
    case 'qb':
      return [{ model: S1, entities: [], text: SENTENCE.trial, citations: cite(URL_LABEL) }];
    case 'qd':
      return [
        { model: S1, entities: [], text: '오전이 조용합니다.', citations: cite(URL_NO_AUDIT) },
      ];
    default:
      return null;
  }
}

function spec(): StoreSpec {
  const entity = { id: 'ent-x', slug: 'x', name: '엑스', rank: 1 };
  return {
    weeks: [
      { week: PREVIOUS, version: '7.0' },
      { week: WEEK, version: '7.1' },
    ],
    surfaces: [
      { id: S1, name: 'GPT', weight: 0.4 },
      { id: S2, name: 'Claude', weight: 0.3 },
      { id: S3, name: 'Naver AI Tab', weight: 0.3 },
    ],
    categories: [
      // Listed second in the config, but a purchase category, so it leads the headline.
      {
        key: CAFES,
        questions: [{ slug: 'qd', text: '조용한 카페 알려줘', score: 50 }],
        rankings: [entity],
        total: 30,
      },
      {
        key: MATTRESS,
        questions: [
          { slug: 'qa', text: '가성비 매트리스 추천해줘', score: 90 },
          { slug: 'qb', text: '반품 쉬운 매트리스는?', score: 80 },
          { slug: 'qc', text: '퀸 사이즈 매트리스 크기는?', score: 70 },
        ],
        rankings: [entity],
        total: 30,
      },
    ],
    entities: [entity],
    answers: (week, slug) => (week === WEEK ? latestAnswers(slug) : previousAnswers(slug)),
  };
}

const LABEL: DisclosureItem = {
  rule: 'sponsored',
  class: 'label_text',
  quote: '업체로부터 제품을 협찬받아 작성했습니다.',
};
const BANNER: DisclosureItem = { rule: 'platform_revu', class: 'banner', quote: '레뷰 체험단' };
const LINK: DisclosureItem = {
  rule: 'affiliate_link',
  class: 'affiliate_link_only',
  quote: 'https://link.coupang.com/a/x1',
};

function pair(slug: string, surfaceId: string, key: keyof typeof SENTENCE): StoredCopiedPair {
  return {
    questionSlug: slug,
    surfaceId,
    answerSentenceIndex: 0,
    answerSentence: SENTENCE[key],
    pageSentence: PAGE_SENTENCE[key],
    jaccard: 0.7,
  };
}

function audit(week: string, url: string, fields: Partial<PageAudit> = {}): PageAudit {
  return {
    schemaVersion: 2,
    url,
    week,
    fetchedAt: `${week}T20:00:00Z`,
    outcome: 'fetched',
    httpStatus: 200,
    pageType: 'blog',
    textChars: 2000,
    scriptRendered: false,
    title: `제목 ${url.slice(-5)}`,
    contentHash: null,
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

function auditStore(week: string, audits: readonly PageAudit[]): PageAuditStore {
  const byUrl = new Map(audits.map((record) => [normalizeAuditUrl(record.url), record]));
  return { week, get: (url) => byUrl.get(normalizeAuditUrl(url)) ?? null, all: () => audits };
}

const CURRENT_AUDITS = [
  audit(WEEK, URL_LABEL, {
    disclosures: [LABEL],
    pairs: [pair('qa', S1, 'spring'), pair('qb', S1, 'trial')],
  }),
  audit(WEEK, URL_BANNER, { disclosures: [BANNER], publishDate: '2020-01-01', stale: true }),
  audit(WEEK, URL_PLAIN, { pairs: [pair('qa', S2, 'foam'), pair('qc', S3, 'queen')] }),
  audit(WEEK, URL_LINK, { disclosures: [LINK] }),
  audit(WEEK, URL_IMAGE, { bannerImageCandidate: true }),
];
const PREVIOUS_AUDITS = [
  audit(PREVIOUS, URL_PLAIN, { pairs: [pair('qa', S1, 'foam')] }),
  audit(PREVIOUS, URL_BANNER, { disclosures: [BANNER] }),
];
const CATEGORIES = [
  { key: CAFES, nameKo: '카페', coveredTopN: 1 },
  { key: MATTRESS, nameKo: '매트리스', coveredTopN: 1 },
];

let root: string;
let view: RawView;

function build(previous: PageAuditStore | null = auditStore(PREVIOUS, PREVIOUS_AUDITS)) {
  return buildSiteAudit({
    view,
    categories: CATEGORIES,
    current: auditStore(WEEK, CURRENT_AUDITS),
    previous,
    keeperOf: (id) => id,
  });
}

function label(site: SiteAudit, slug: string): QuestionLabel {
  const found = site.questions.find((question) => question.questionSlug === slug);
  if (found === undefined) throw new Error(`no label for ${slug}`);
  return found;
}

function answer(question: QuestionLabel, surfaceId: string) {
  const found = question.answers.find((view) => view.surfaceId === surfaceId);
  if (found === undefined) throw new Error(`no ${surfaceId} answer in ${question.questionSlug}`);
  return found;
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'bn-label-'));
  writeStore(root, spec());
  view = readRawView(loadRaw(root), [CAFES, MATTRESS]);
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('buildSiteAudit', () => {
  it('passes the SiteAudit schema, refinements included', () => {
    const site = build();
    expect(SiteAuditSchema.parse(site)).toEqual(site);
    expect(SiteAuditSchema.parse(build(null))).toBeTruthy();
  });

  it('strikes a sentence paired with a sentence on a disclosed page, and nothing else', () => {
    const qa = label(build(), 'qa');
    const gpt = answer(qa, S1);
    expect(gpt.strike).toBeNull();
    expect(gpt.sentences.map((sentence) => sentence.strike)).toEqual([
      null,
      'paired_with_disclosed_page',
    ]);
    const claude = answer(qa, S2);
    expect(claude.sentences).toEqual([
      { text: SENTENCE.foam, pairIds: [expect.any(String)], strike: null },
    ]);
    expect(qa.pairs.map((p) => [p.surfaceId, p.url, p.pageDisclosed])).toEqual([
      [S1, URL_LABEL, true],
      [S2, URL_PLAIN, false],
    ]);
    expect(qa.toggleEffect).toEqual({ sentences: 1, answers: 0, pages: 1 });
  });

  it('strikes a whole answer when every page it cited is disclosed', () => {
    const qb = label(build(), 'qb');
    expect(answer(qb, S1).strike).toEqual({ kind: 'all_cited_disclosed', pages: 2 });
    expect(answer(qb, S2).strike).toBeNull();
    // The struck sentence inside the struck answer is not counted a second time.
    expect(answer(qb, S1).sentences.at(-1)?.strike).toBe('paired_with_disclosed_page');
    expect(qb.toggleEffect).toEqual({ sentences: 0, answers: 1, pages: 2 });
    expect(qb.answers[0]?.surfaceId).toBe(S1);
  });

  it('hides nothing on a question with only affiliate links, image candidates and unlabelled pairs', () => {
    const qc = label(build(), 'qc');
    expect(qc.toggleEffect).toEqual({ sentences: 0, answers: 0, pages: 0 });
    expect(qc.copiedPairs).toBe(1);
    expect(qc.sources.map((source) => [source.url, source.labelClass])).toEqual([
      [URL_PLAIN, 'no_text_label'],
      [URL_IMAGE, 'no_text_label'],
      [URL_LINK, 'affiliate_link_only'],
    ]);
  });

  it('keeps pairs to their own question and surface', () => {
    const site = build();
    expect(label(site, 'qb').pairs.map((p) => p.answerSentence)).toEqual([SENTENCE.trial]);
    expect(label(site, 'qc').pairs.map((p) => p.surfaceId)).toEqual([S3]);
  });

  it('counts the headline over answers with at least one citation, purchase categories first', () => {
    const { headline, categories } = build();
    expect(headline.byCategory).toEqual([
      { categoryKey: MATTRESS, nameKo: '매트리스', purchase: true, count: { k: 3, n: 6 } },
      { categoryKey: CAFES, nameKo: '카페', purchase: false, count: { k: 1, n: 2 } },
    ]);
    expect(headline.answersCitingDisclosed).toEqual({ k: 4, n: 8 });
    expect(headline.copiedPairs).toEqual({
      total: 4,
      bySurface: [
        { surfaceId: S1, pairs: 2 },
        { surfaceId: S2, pairs: 1 },
        { surfaceId: S3, pairs: 1 },
      ],
    });
    expect(categories.map((category) => category.categoryKey)).toEqual([MATTRESS, CAFES]);
  });

  it('lists word mentions only on answers citing a disclosed page, and counts the silent ones', () => {
    const site = build();
    expect(answer(label(site, 'qb'), S2).disclosureWordMentions).toEqual([
      { sentenceIndex: 1, word: '파트너스', quote: MENTION },
    ]);
    expect(answer(label(site, 'qb'), S1).disclosureWordMentions).toEqual([]);
    expect(answer(label(site, 'qc'), S1).disclosureWordMentions).toBeNull();
    const { headline, categories } = site;
    expect(headline.answersSilentOnDisclosure).toEqual({ k: 3, n: 4 });
    expect(headline.answersSilentOnDisclosureBySurface).toEqual([
      { surfaceId: S1, count: { k: 3, n: 3 } },
      { surfaceId: S2, count: { k: 0, n: 1 } },
      { surfaceId: S3, count: { k: 0, n: 0 } },
    ]);
    expect(categories.map((category) => category.answersSilentOnDisclosure)).toEqual([
      { k: 2, n: 3 },
      { k: 1, n: 1 },
    ]);
  });

  it('gives category page shares over distinct pages with n', () => {
    const mattress = build().categories[0];
    expect(mattress?.pagesCited).toBe(5);
    expect(mattress?.rows.map((row) => row.pages)).toEqual([2, 0, 1, 2, 0, 0]);
    expect(mattress?.blogCommunityDisclosed).toEqual({ k: 2, n: 5 });
    expect(mattress?.copiedPairs).toBe(4);
    expect(mattress?.questions).toBe(3);
  });

  it('labels stale pages and pages without an audit', () => {
    const site = build();
    expect(label(site, 'qb').stalePages).toBe(1);
    const qd = label(site, 'qd');
    expect(qd.sources.find((source) => source.url === URL_NO_AUDIT)).toMatchObject({
      labelClass: 'not_checked',
      notCheckedReason: 'no_audit',
      title: '인용 페이지',
    });
  });

  it('adds the previous edition: headline deltas, new disclosed pages and per-question counts', () => {
    const site = build();
    expect(site.headline.previous).toEqual({
      week: PREVIOUS,
      answersCitingDisclosed: { k: 0, n: 3 },
      copiedPairs: 1,
      brandsAllNamingPagesDisclosed: { k: 0, n: 0 },
      pairsOnDisclosedPages: { k: 0, n: 1 },
    });
    expect(site.headline.pairsOnDisclosedPages).toEqual({ k: 2, n: 4 });
    expect(site.headline.nextEditionDate).toBe('2026-12-20');
    // URL_LABEL was cited the week before (without an audit); URL_BANNER was not cited then.
    expect(site.headline.newDisclosedPages).toBe(1);
    expect(label(site, 'qa').previous).toEqual({
      week: PREVIOUS,
      pagesCited: 1,
      rows: [
        { labelClass: 'disclosed', pages: 0 },
        { labelClass: 'brand_side', pages: 0 },
        { labelClass: 'affiliate_link_only', pages: 0 },
        { labelClass: 'no_text_label', pages: 1 },
        { labelClass: 'unreachable', pages: 0 },
        { labelClass: 'not_checked', pages: 0 },
      ],
      answersCitingDisclosed: { k: 0, n: 1 },
      pairs: { k: 0, n: 1 },
      disclosedPages: { k: 0, n: 1 },
    });
    expect(label(site, 'qa').counts).toEqual({
      answersCitingDisclosed: { k: 1, n: 2 },
      pairs: { k: 1, n: 2 },
      disclosedPages: { k: 1, n: 2 },
    });
    // Answered the week before, but none of its cited pages had an audit then.
    expect(label(site, 'qb').previous).toBeNull();
    expect(label(site, 'qd').previous).toBeNull();
    expect(label(site, 'qc').previous).toBeNull();
  });

  it('lists the questions whose counts changed, largest change first', () => {
    expect(build().changedQuestions).toEqual([
      {
        questionSlug: 'qa',
        categoryKey: MATTRESS,
        deltas: {
          answersCitingDisclosed: 1,
          pairs: 1,
          disclosedPages: 1,
          newDisclosedPages: { k: 1, n: 1 },
        },
      },
    ]);
  });

  it('lists a question whose disclosed page was swapped while its net counts stayed', () => {
    // qa cited only URL_PLAIN the week before; with a label there, that week had one disclosed
    // page and one pair on it, as this week has on URL_LABEL.
    const swapped = [
      audit(PREVIOUS, URL_PLAIN, { disclosures: [LABEL], pairs: [pair('qa', S1, 'foam')] }),
      audit(PREVIOUS, URL_BANNER, { disclosures: [BANNER] }),
    ];
    const site = build(auditStore(PREVIOUS, swapped));
    expect(SiteAuditSchema.parse(site)).toBeTruthy();
    const qa = label(site, 'qa');
    expect(qa.counts).toMatchObject({
      answersCitingDisclosed: { k: 1 },
      pairs: { k: 1 },
      disclosedPages: { k: 1 },
    });
    expect(qa.previous).toMatchObject({
      answersCitingDisclosed: { k: 1 },
      pairs: { k: 1 },
      disclosedPages: { k: 1 },
    });
    expect(site.changedQuestions).toEqual([
      {
        questionSlug: 'qa',
        categoryKey: MATTRESS,
        deltas: {
          answersCitingDisclosed: 0,
          pairs: 0,
          disclosedPages: 0,
          newDisclosedPages: { k: 1, n: 1 },
        },
      },
    ]);
  });

  it('leaves the previous edition out when it has no audits', () => {
    const site = build(auditStore(PREVIOUS, []));
    expect(site.headline.previous).toBeNull();
    expect(site.headline.newDisclosedPages).toBeNull();
    expect(site.questions.every((question) => question.previous === null)).toBe(true);
    expect(site.changedQuestions).toEqual([]);
  });

  it('leads with the closest long pair on a disclosed page, ties by question slug', () => {
    expect(build().headline.leadPair).toMatchObject({
      questionSlug: 'qa',
      categoryKey: MATTRESS,
      purchase: true,
      onDisclosedPage: true,
      pair: { surfaceId: S1, url: URL_LABEL, answerSentence: SENTENCE.spring, pageDisclosed: true },
      disclosures: [LABEL],
    });
  });

  it('shows each disclosure line of the lead page once', () => {
    const twice = CURRENT_AUDITS.map((record) =>
      record.url === URL_LABEL
        ? { ...record, disclosures: [LABEL, { ...LABEL, rule: 'manuscript_fee' }] }
        : record,
    );
    const site = buildSiteAudit({
      view,
      categories: CATEGORIES,
      current: auditStore(WEEK, twice),
      previous: null,
      keeperOf: (id) => id,
    });
    expect(site.headline.leadPair?.disclosures).toEqual([LABEL]);
  });

  it('falls back to a pair on any page, flagged for another heading', () => {
    const unlabelled = CURRENT_AUDITS.map((record) =>
      record.url === URL_LABEL ? { ...record, disclosures: [] } : record,
    );
    const site = buildSiteAudit({
      view,
      categories: CATEGORIES,
      current: auditStore(WEEK, unlabelled),
      previous: null,
      keeperOf: (id) => id,
    });
    expect(SiteAuditSchema.parse(site)).toBeTruthy();
    expect(site.headline.leadPair).toMatchObject({
      questionSlug: 'qa',
      onDisclosedPage: false,
      pair: { answerSentence: SENTENCE.spring, pageDisclosed: false },
      disclosures: [],
    });
  });

  it('gives a question without a disclosed page its most cited read pages', () => {
    const qc = label(build(), 'qc');
    expect(qc.beforePaying.map((item) => item.kind)).toEqual([
      'most_cited_pages',
      'copy_question',
      're_ask',
      'no_disclosure_sources',
    ]);
    expect(qc.beforePaying[0]).toEqual({
      kind: 'most_cited_pages',
      urls: [URL_PLAIN, URL_IMAGE],
      notRead: 0,
    });
    expect(qc.beforePaying.at(-1)).toEqual({
      kind: 'no_disclosure_sources',
      urls: [URL_PLAIN, URL_IMAGE, URL_LINK],
    });
  });

  it('gives a question with a disclosed pair the toggle and that pair', () => {
    const qa = label(build(), 'qa');
    const pairOnLabel = qa.pairs.find((p) => p.pageDisclosed);
    expect(qa.beforePaying.slice(0, 3)).toEqual([
      { kind: 'toggle', effect: qa.toggleEffect },
      { kind: 'disclosed_pair', pairId: pairOnLabel?.id, url: URL_LABEL },
      { kind: 'copy_question', text: qa.questionText },
    ]);
  });

  it('refuses a store for another week', () => {
    expect(() =>
      buildSiteAudit({
        view,
        categories: CATEGORIES,
        current: auditStore(PREVIOUS, []),
        previous: null,
        keeperOf: (id) => id,
      }),
    ).toThrow(/2026-12-06/);
  });

  it('carries no page text beyond the stored quotes, titles and paired sentences', () => {
    const site = build();
    const stored = new Set(
      [...CURRENT_AUDITS, ...PREVIOUS_AUDITS].flatMap((record) => [
        ...record.disclosures.map((item) => item.quote),
        ...record.pairs.map((p) => p.pageSentence),
      ]),
    );
    for (const question of site.questions) {
      for (const copied of question.pairs) expect(stored.has(copied.pageSentence)).toBe(true);
      for (const source of question.sources) {
        for (const item of source.disclosures) expect(stored.has(item.quote)).toBe(true);
      }
    }
  });
});
