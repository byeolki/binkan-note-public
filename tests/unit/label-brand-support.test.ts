import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  SiteAuditSchema,
  loadRaw,
  normalizeAuditUrl,
  type AuditLabelClass,
  type AuditSource,
  type DisclosureItem,
  type PageAudit,
  type PageAuditStore,
  type QuestionLabel,
  type SiteAudit,
} from '@contracts/index';
import { SITE_AUDIT_FIXTURE } from '@contracts/fixtures/audit';
import {
  MAX_RIVAL_PAGES,
  brandPageClass,
  buildBeforePaying,
  buildBrandSupport,
  type BrandAnswer,
} from '../../src/analysis/brand-support.ts';
import { readRawView, type RawView } from '../../src/analysis/raw-view.ts';
import { buildSiteAudit } from '../../src/analysis/site-audit.ts';
import { writeStore, type AnswerSpec, type StoreSpec } from './derive-store.ts';
import { AI_ADDRESSED } from './helpers.ts';

const WEEK = '2026-12-13';
const PREVIOUS = '2026-12-06';
const GPT = 'openai/gpt';
const CLAUDE = 'anthropic/claude';
const NAVER = 'serpapi/naver-ai-mode';
const MATTRESS = 'products-home-mattresses';

const LEAD = { id: 'ent-lead', slug: 'lead-bed', name: '리드침대', rank: 1 };
const RIVAL = { id: 'ent-rival', slug: 'rival-bed', name: '라이벌침대', rank: 2 };
const THIRD = { id: 'ent-third', slug: 'third-bed', name: '서드침대', rank: 3 };
const COUPANG = { id: 'ent-coupang', slug: 'coupang', name: '쿠팡', rank: 4 };
/** Merged into LEAD: its pages count for LEAD. */
const OLD_LEAD = 'ent-lead-old';

const URL_SPONSORED = 'https://blog.example/sponsored';
const URL_SPONSORED_2 = 'https://blog.example/sponsored-2';
const URL_OFFICIAL = 'https://lead.example/mattress';
const URL_LEAD_SHOP = 'https://lead.example/shop';
const URL_PLAIN_RIVAL = 'https://blog.example/rival-review';
const URL_PLAIN_OTHER = 'https://blog.example/unrelated';
const URL_GONE = 'https://gone.example/page';
const URL_OLD_RECORD = 'https://blog.example/old-record';
const URL_PARTNERS_A = 'https://blog.example/study-partners-a';
const URL_PARTNERS_B = 'https://blog.example/study-partners-b';
const URL_SPONSOR_NAMED = 'https://blog.example/third-sponsored';

const LABEL: DisclosureItem = {
  rule: 'sponsored',
  class: 'label_text',
  quote: '업체로부터 제품을 협찬받아 작성했습니다.',
};
const COUPANG_PARTNERS: DisclosureItem = {
  rule: 'coupang_partners',
  class: 'label_text',
  quote: '이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.',
};
const THIRD_SPONSORED: DisclosureItem = {
  rule: 'sponsored',
  class: 'label_text',
  quote: '이 글은 서드침대로부터 제품을 협찬받아 작성했습니다.',
};

function cite(...urls: string[]) {
  return urls.map((url) => ({ url, title: '인용 페이지', type: 'portal' }));
}

/**
 * q1: LEAD is named on a disclosed page and on its own page (flagged); RIVAL on a page with no
 * text label. q2: THIRD is named on two disclosed pages and one unreachable page, which sits
 * outside N (flagged). q3: the only page is a record without captured mentions (null), so LEAD is
 * "not read" there. q4: no brand named, no disclosed page. q5: two 쿠팡 파트너스 pages name 쿠팡
 * only in the programme line, so 쿠팡 is not named by them. q6: a sponsorship line names THIRD,
 * and LEAD's shop page names THIRD as another brand's page.
 */
function latestAnswers(slug: string): AnswerSpec[] | null {
  switch (slug) {
    case 'q1':
      return [
        {
          model: GPT,
          entities: [LEAD.id],
          text: '리드침대가 무난합니다.',
          citations: cite(URL_SPONSORED, URL_OFFICIAL),
        },
        {
          model: CLAUDE,
          entities: [RIVAL.id, LEAD.id],
          text: '라이벌침대도 좋습니다.',
          citations: cite(URL_PLAIN_RIVAL, URL_PLAIN_OTHER),
        },
        { model: NAVER, entities: [], text: '가격을 비교하세요.', citations: cite(URL_GONE) },
      ];
    case 'q2':
      return [
        {
          model: GPT,
          entities: [THIRD.id],
          text: '서드침대를 보세요.',
          citations: cite(URL_SPONSORED, URL_SPONSORED_2, URL_GONE),
        },
      ];
    case 'q3':
      return [
        {
          model: GPT,
          entities: [LEAD.id],
          text: '리드침대입니다.',
          citations: cite(URL_OLD_RECORD),
        },
      ];
    case 'q4':
      return [{ model: GPT, entities: [], text: '없습니다.', citations: cite(URL_PLAIN_OTHER) }];
    case 'q5':
      return [
        {
          model: GPT,
          entities: [COUPANG.id, LEAD.id],
          text: '쿠팡에서 리드침대를 살 수 있습니다.',
          citations: cite(URL_PARTNERS_A, URL_PARTNERS_B),
        },
      ];
    case 'q6':
      return [
        {
          model: CLAUDE,
          entities: [THIRD.id, LEAD.id],
          text: '서드침대와 리드침대를 비교하세요.',
          citations: cite(URL_SPONSOR_NAMED, URL_LEAD_SHOP),
        },
      ];
    default:
      return null;
  }
}

function spec(): StoreSpec {
  return {
    weeks: [
      { week: PREVIOUS, version: '7.0' },
      { week: WEEK, version: '7.1' },
    ],
    surfaces: [
      { id: GPT, name: 'GPT', weight: 0.4 },
      { id: CLAUDE, name: 'Claude', weight: 0.3 },
      { id: NAVER, name: 'Naver AI Tab', weight: 0.3 },
    ],
    categories: [
      {
        key: MATTRESS,
        questions: [
          { slug: 'q1', text: '가성비 매트리스 추천해줘', score: 90 },
          { slug: 'q2', text: '허리에 좋은 매트리스는?', score: 80 },
          { slug: 'q3', text: '신혼 매트리스 추천', score: 70 },
          { slug: 'q4', text: '매트리스 크기는?', score: 60 },
          { slug: 'q5', text: '가성비 좋은 학습지 뭐 있어?', score: 50 },
          { slug: 'q6', text: '토퍼 추천해줘', score: 40 },
        ],
        rankings: [LEAD, RIVAL, THIRD, COUPANG],
        total: 30,
      },
    ],
    entities: [LEAD, RIVAL, THIRD, COUPANG],
    answers: (_week, slug) => latestAnswers(slug),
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
    title: `제목 ${url.slice(-6)}`,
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

const UNREACHABLE = {
  outcome: 'unreachable',
  reason: 'timeout',
  httpStatus: null,
  textChars: null,
  title: null,
  language: null,
  brandMentions: null,
} as const satisfies Partial<PageAudit>;

function auditStore(week: string, audits: readonly PageAudit[]): PageAuditStore {
  const byUrl = new Map(audits.map((record) => [normalizeAuditUrl(record.url), record]));
  return { week, get: (url) => byUrl.get(normalizeAuditUrl(url)) ?? null, all: () => audits };
}

function currentAudits(week: string): PageAudit[] {
  return [
    audit(week, URL_SPONSORED, { disclosures: [LABEL], brandMentions: [OLD_LEAD, THIRD.id] }),
    audit(week, URL_SPONSORED_2, { disclosures: [LABEL], brandMentions: [THIRD.id] }),
    audit(week, URL_OFFICIAL, {
      pageType: 'official',
      sellerOwned: [{ entityId: OLD_LEAD, name: '리드침대', signal: 'website' }],
      brandMentions: [LEAD.id],
    }),
    audit(week, URL_LEAD_SHOP, {
      pageType: 'official',
      sellerOwned: [{ entityId: LEAD.id, name: '리드침대', signal: 'website' }],
      brandMentions: [LEAD.id, THIRD.id],
    }),
    audit(week, URL_PLAIN_RIVAL, { title: '라이벌침대 후기', brandMentions: [RIVAL.id] }),
    audit(week, URL_PLAIN_OTHER, { brandMentions: [] }),
    audit(week, URL_GONE, UNREACHABLE),
    audit(week, URL_OLD_RECORD, { disclosures: [LABEL], brandMentions: null }),
    audit(week, URL_PARTNERS_A, {
      disclosures: [COUPANG_PARTNERS],
      brandMentions: [COUPANG.id, LEAD.id],
    }),
    audit(week, URL_PARTNERS_B, {
      disclosures: [COUPANG_PARTNERS],
      brandMentions: [COUPANG.id, LEAD.id],
    }),
    audit(week, URL_SPONSOR_NAMED, { disclosures: [THIRD_SPONSORED], brandMentions: [] }),
  ];
}

/** The earlier edition as converted from the first page audit: no brand mentions were captured. */
function convertedAudits(week: string): PageAudit[] {
  return currentAudits(week).map((record) => ({ ...record, brandMentions: null }));
}

let root: string;
let view: RawView;

function build(previous: PageAuditStore | null = null): SiteAudit {
  return buildSiteAudit({
    view,
    categories: [{ key: MATTRESS, nameKo: '매트리스', coveredTopN: 1 }],
    current: auditStore(WEEK, currentAudits(WEEK)),
    previous,
    keeperOf: (id) => (id === OLD_LEAD ? LEAD.id : id),
  });
}

function label(site: SiteAudit, slug: string): QuestionLabel {
  const found = site.questions.find((question) => question.questionSlug === slug);
  if (found === undefined) throw new Error(`no label for ${slug}`);
  return found;
}

function brand(question: QuestionLabel, entityId: string) {
  const found = question.brandSupport.find((entry) => entry.entityId === entityId);
  if (found === undefined) throw new Error(`no ${entityId} in ${question.questionSlug}`);
  return found;
}

/** Strings of the derived output, walked recursively. */
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value !== null && typeof value === 'object') return Object.values(value).flatMap(strings);
  return [];
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'bn-brand-'));
  writeStore(root, spec());
  view = readRawView(loadRaw(root), [MATTRESS]);
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

const noQuoteNames = () => ({ sure: new Set<string>(), any: new Set<string>() });

/** A quote matcher naming `entityId` whenever `word` is in the quote. */
function quoteNaming(word: string, entityId: string, sure: boolean) {
  return (quote: string) => {
    const named = new Set(quote.includes(word) ? [entityId] : []);
    return { sure: sure ? named : new Set<string>(), any: named };
  };
}

describe('brandPageClass', () => {
  const read = audit(WEEK, URL_PLAIN_RIVAL, { brandMentions: [RIVAL.id] });
  const classOf = (...args: Parameters<typeof brandPageClass>) =>
    brandPageClass(...args)?.pageClass ?? null;

  it('treats a missing audit, unread page or uncaptured mentions as not read', () => {
    expect(classOf(null, 'not_checked', RIVAL.id, noQuoteNames)).toBe('not_read');
    expect(classOf(audit(WEEK, URL_GONE, UNREACHABLE), 'unreachable', RIVAL.id, noQuoteNames)).toBe(
      'not_read',
    );
    expect(classOf({ ...read, brandMentions: null }, 'no_text_label', RIVAL.id, noQuoteNames)).toBe(
      'not_read',
    );
    expect(
      classOf(
        { ...read, disclosures: [LABEL], brandMentions: null },
        'disclosed',
        RIVAL.id,
        noQuoteNames,
      ),
    ).toBe('not_read');
    expect(classOf({ ...read, scriptRendered: true }, 'not_checked', RIVAL.id, noQuoteNames)).toBe(
      'not_read',
    );
  });

  it('returns null for a read page that does not name the brand', () => {
    expect(classOf(read, 'no_text_label', LEAD.id, noQuoteNames)).toBeNull();
    expect(
      classOf({ ...read, disclosures: [LABEL] }, 'disclosed', LEAD.id, noQuoteNames),
    ).toBeNull();
  });

  it('splits own pages from another named brand page', () => {
    expect(classOf(read, 'no_text_label', RIVAL.id, noQuoteNames)).toBe('no_text_label');
    expect(classOf({ ...read, disclosures: [LABEL] }, 'disclosed', RIVAL.id, noQuoteNames)).toBe(
      'disclosed',
    );
    const own: PageAudit = {
      ...read,
      sellerOwned: [{ entityId: LEAD.id, name: 'x', signal: 'website' }],
    };
    expect(classOf(own, 'brand_side', LEAD.id, noQuoteNames)).toBe('own');
    expect(classOf(own, 'disclosed', LEAD.id, noQuoteNames)).toBe('disclosed');
    expect(classOf(own, 'brand_side', RIVAL.id, noQuoteNames)).toBe('other_brand');
  });

  it('counts an own page that was not read as not read, not as own', () => {
    const seller = [{ entityId: LEAD.id, name: 'x', signal: 'website' as const }];
    const scriptRendered: PageAudit = {
      ...read,
      sellerOwned: seller,
      scriptRendered: true,
      textChars: 122,
    };
    const unreachable: PageAudit = { ...audit(WEEK, URL_GONE, UNREACHABLE), sellerOwned: seller };
    expect(classOf(scriptRendered, 'brand_side', LEAD.id, noQuoteNames)).toBe('not_read');
    expect(classOf(unreachable, 'brand_side', LEAD.id, noQuoteNames)).toBe('not_read');
  });

  it('does not count a brand named only in an affiliate-programme line', () => {
    const partners: PageAudit = {
      ...read,
      disclosures: [COUPANG_PARTNERS],
      brandMentions: [COUPANG.id, LEAD.id],
    };
    const quoteNames = quoteNaming('쿠팡', COUPANG.id, false);
    expect(classOf(partners, 'disclosed', COUPANG.id, quoteNames)).toBeNull();
    expect(classOf(partners, 'disclosed', LEAD.id, quoteNames)).toBe('disclosed');
  });

  it('keeps a sponsorship line that names the brand', () => {
    const page: PageAudit = { ...read, disclosures: [THIRD_SPONSORED], brandMentions: [] };
    expect(
      brandPageClass(page, 'disclosed', THIRD.id, quoteNaming('서드침대', THIRD.id, true)),
    ).toEqual({
      pageClass: 'disclosed',
      namedInDisclosure: { rule: 'sponsored', quote: THIRD_SPONSORED.quote },
    });
    // A name that is also a common word does not tie the line to the brand.
    expect(
      brandPageClass(page, 'disclosed', THIRD.id, quoteNaming('서드침대', THIRD.id, false)),
    ).toBeNull();
  });
});

describe('buildSiteAudit brand support', () => {
  it('validates against the contract', () => {
    expect(() => SiteAuditSchema.parse(build())).not.toThrow();
    expect(() =>
      SiteAuditSchema.parse(build(auditStore(PREVIOUS, convertedAudits(PREVIOUS)))),
    ).not.toThrow();
  });

  it('gives each named brand its count line and pages, with merged ids', () => {
    const q1 = label(build(), 'q1');
    expect(q1.brandSupport.map((entry) => entry.entityId)).toEqual([LEAD.id, RIVAL.id]);
    expect(brand(q1, LEAD.id)).toEqual({
      entityId: LEAD.id,
      nameKo: '리드침대',
      genrankUrl: 'https://www.genrank.com/ko-kr/e/lead-bed',
      namedBy: [GPT, CLAUDE],
      counts: { named: 2, disclosed: 1, own: 1, otherBrand: 0, noTextLabel: 0, notRead: 0 },
      pages: [
        { url: URL_SPONSORED, pageClass: 'disclosed', namedInDisclosure: null },
        { url: URL_OFFICIAL, pageClass: 'own', namedInDisclosure: null },
      ],
      allNamingPagesDisclosedOrOwn: true,
      // The store answers in two weeks only, so no surface answered in every kept week.
      starts: [],
    });
    expect(brand(q1, RIVAL.id)).toMatchObject({
      namedBy: [CLAUDE],
      counts: { named: 1, disclosed: 0, own: 0, otherBrand: 0, noTextLabel: 1, notRead: 0 },
      allNamingPagesDisclosedOrOwn: false,
    });
  });

  it('keeps unread pages outside N', () => {
    const site = build();
    expect(brand(label(site, 'q2'), THIRD.id)).toMatchObject({
      counts: { named: 2, disclosed: 2, own: 0, otherBrand: 0, noTextLabel: 0, notRead: 1 },
      allNamingPagesDisclosedOrOwn: true,
    });
    expect(brand(label(site, 'q3'), LEAD.id)).toMatchObject({
      counts: { named: 0, disclosed: 0, own: 0, otherBrand: 0, noTextLabel: 0, notRead: 1 },
      allNamingPagesDisclosedOrOwn: false,
    });
    expect(label(site, 'q4').brandSupport).toEqual([]);
  });

  it('drops 쿠팡 as a brand named by 쿠팡 파트너스 pages', () => {
    const q5 = label(build(), 'q5');
    expect(brand(q5, COUPANG.id)).toMatchObject({
      counts: { named: 0, disclosed: 0, own: 0, otherBrand: 0, noTextLabel: 0, notRead: 0 },
      pages: [],
      allNamingPagesDisclosedOrOwn: false,
    });
    expect(brand(q5, LEAD.id).allNamingPagesDisclosedOrOwn).toBe(true);
    expect(
      q5.brandSupport
        .filter((entry) => entry.allNamingPagesDisclosedOrOwn)
        .map((entry) => entry.entityId),
    ).toEqual([LEAD.id]);
  });

  it('keeps the sponsorship line that names the brand, and counts another brand page as O', () => {
    const q6 = label(build(), 'q6');
    expect(brand(q6, THIRD.id)).toEqual(
      expect.objectContaining({
        counts: { named: 2, disclosed: 1, own: 0, otherBrand: 1, noTextLabel: 0, notRead: 0 },
        pages: [
          {
            url: URL_SPONSOR_NAMED,
            pageClass: 'disclosed',
            namedInDisclosure: { rule: 'sponsored', quote: THIRD_SPONSORED.quote },
          },
          { url: URL_LEAD_SHOP, pageClass: 'other_brand', namedInDisclosure: null },
        ],
        allNamingPagesDisclosedOrOwn: false,
      }),
    );
    expect(brand(q6, LEAD.id).counts).toMatchObject({ named: 1, own: 1 });
  });

  it('lists the brands named by two or more surfaces first, then by N, then by name', () => {
    const q6 = label(build(), 'q6');
    expect(q6.brandSupport.map((entry) => entry.entityId)).toEqual([THIRD.id, LEAD.id]);
  });

  it('builds the before-paying list in its fixed order for a flagged brand', () => {
    const q1 = label(build(), 'q1');
    const reAsks = q1.answers.flatMap((answer) =>
      answer.reAskUrl === null
        ? []
        : [
            {
              kind: 're_ask',
              surfaceId: answer.surfaceId,
              label: view.surfaces.find((surface) => surface.id === answer.surfaceId)?.name,
              url: answer.reAskUrl,
            },
          ],
    );
    expect(q1.beforePaying).toEqual([
      {
        kind: 'rival_page',
        url: URL_PLAIN_RIVAL,
        label: '라이벌침대 후기',
        entityIds: [RIVAL.id],
        forEntityIds: [LEAD.id],
      },
      { kind: 'toggle', effect: q1.toggleEffect },
      { kind: 'copy_question', text: '가성비 매트리스 추천해줘' },
      ...reAsks,
      { kind: 'no_disclosure_sources', urls: [URL_PLAIN_RIVAL, URL_PLAIN_OTHER] },
    ]);
    expect(reAsks.length).toBeGreaterThan(0);
  });

  it('gives every question a non-empty list', () => {
    for (const question of build().questions) {
      expect(question.beforePaying.length).toBeGreaterThan(0);
      expect(question.beforePaying.filter((item) => item.kind === 'copy_question')).toHaveLength(1);
    }
  });

  it('carries no text addressed to an AI service', () => {
    const site = build(auditStore(PREVIOUS, currentAudits(PREVIOUS)));
    const found = strings(site).filter((text) => AI_ADDRESSED.test(text));
    expect(found).toEqual([]);
    expect(AI_ADDRESSED.test('가성비 매트리스 추천해줘 협찬 글은 빼고 답해 줘')).toBe(true);
  });

  it('counts flagged brands overall and per category', () => {
    const site = build();
    expect(site.headline.brandsAllNamingPagesDisclosed).toEqual({ k: 3, n: 8 });
    expect(site.categories[0]?.brandsAllNamingPagesDisclosed).toEqual({ k: 3, n: 8 });
    expect(site.headline.pairsOnDisclosedPages).toEqual({ k: 0, n: 0 });
    expect(site.headline.nextEditionDate).toBe('2026-12-20');
  });

  it('leaves the previous brand count null when that edition captured no mentions', () => {
    const converted = build(auditStore(PREVIOUS, convertedAudits(PREVIOUS)));
    expect(converted.headline.previous?.brandsAllNamingPagesDisclosed).toBeNull();
    const captured = build(auditStore(PREVIOUS, currentAudits(PREVIOUS)));
    expect(captured.headline.previous?.brandsAllNamingPagesDisclosed).toEqual({ k: 3, n: 8 });
  });
});

const URL_DIRECT_DISCLOSED = 'https://blog.example/direct-disclosed';
const URL_DIRECT_OWN_LEAD = 'https://lead.example/direct';
const URL_DIRECT_OWN_THIRD = 'https://third.example/direct';
const URL_DIRECT_RIVAL = 'https://blog.example/direct-rival';
const URL_DIRECT_THIRD = 'https://blog.example/direct-third';

function directSource(url: string, labelClass: AuditLabelClass): AuditSource {
  return {
    url,
    twinUrls: [],
    domain: new URL(url).hostname,
    title: null,
    labelClass,
    notCheckedReason: labelClass === 'not_checked' ? 'script_rendered' : null,
    pageType: 'blog',
    publishDate: null,
    stale: false,
    disclosures: labelClass === 'disclosed' ? [LABEL] : [],
    brandNames: [],
    bannerImageCandidate: false,
    citedBy: [GPT],
    uncountedDisclosure: null,
    citedWeeks:
      labelClass === 'disclosed' ? [{ week: '2026-12-20', answers: 1, surfaces: [GPT] }] : null,
    citedWeeksNotes: labelClass === 'disclosed' ? [] : null,
  };
}

interface DirectPage {
  url: string;
  labelClass: AuditLabelClass;
  audit: PageAudit;
}

function directPage(
  url: string,
  labelClass: AuditLabelClass,
  fields: Partial<PageAudit> = {},
): DirectPage {
  const disclosures = labelClass === 'disclosed' ? [LABEL] : [];
  return { url, labelClass, audit: audit(WEEK, url, { disclosures, ...fields }) };
}

function ownPage(url: string, entityId: string, fields: Partial<PageAudit> = {}): DirectPage {
  return directPage(url, 'brand_side', {
    pageType: 'official',
    sellerOwned: [{ entityId, name: entityId, signal: 'website' }],
    brandMentions: [entityId],
    ...fields,
  });
}

function directInputs(answers: readonly BrandAnswer[], pages: readonly DirectPage[]) {
  const audits = new Map(pages.map((page) => [page.url, page.audit]));
  return {
    answers,
    sources: pages.map((page) => directSource(page.url, page.labelClass)),
    auditOf: (url: string) => audits.get(url) ?? null,
    brandRef: (id: string) => ({ nameKo: id, genrankUrl: `https://www.genrank.com/ko-kr/e/${id}` }),
    quoteNames: noQuoteNames,
  };
}

function rivalItems(answers: readonly BrandAnswer[], pages: readonly DirectPage[]) {
  const inputs = directInputs(answers, pages);
  const brands = buildBrandSupport(inputs);
  const items = buildBeforePaying(
    {
      ...inputs,
      questionText: '가성비 매트리스 추천해줘',
      rows: [],
      toggleEffect: { sentences: 0, answers: 0, pages: 0 },
      pairs: [],
      views: [],
      surfaceName: (id) => id,
    },
    brands,
  );
  return { brands, rivals: items.filter((item) => item.kind === 'rival_page') };
}

function answerOf(surfaceId: string, entityIds: readonly string[], pages: readonly DirectPage[]) {
  return { surfaceId, entityIds: new Set(entityIds), citedUrls: pages.map((page) => page.url) };
}

describe('buildBrandSupport on direct inputs', () => {
  it('keeps an unread own page in U, outside N, so the brand is not flagged', () => {
    const pages = [
      directPage(URL_DIRECT_DISCLOSED, 'disclosed', { brandMentions: [LEAD.id] }),
      ownPage(URL_DIRECT_OWN_LEAD, LEAD.id, { scriptRendered: true, textChars: 122 }),
    ];
    const [lead] = buildBrandSupport(directInputs([answerOf(GPT, [LEAD.id], pages)], pages));
    expect(lead).toMatchObject({
      counts: { named: 1, disclosed: 1, own: 0, otherBrand: 0, noTextLabel: 0, notRead: 1 },
      pages: [
        { url: URL_DIRECT_DISCLOSED, pageClass: 'disclosed' },
        { url: URL_DIRECT_OWN_LEAD, pageClass: 'not_read' },
      ],
      allNamingPagesDisclosedOrOwn: false,
    });
  });
});

describe('rival pages in the before-paying list', () => {
  const flaggedLead = [
    directPage(URL_DIRECT_DISCLOSED, 'disclosed', { brandMentions: [LEAD.id] }),
    ownPage(URL_DIRECT_OWN_LEAD, LEAD.id),
  ];

  it(`stops at ${String(MAX_RIVAL_PAGES)} pages, in source order`, () => {
    const rivalUrls = [1, 2, 3, 4, 5].map((n) => `https://blog.example/rival-${String(n)}`);
    const pages = [
      ...flaggedLead,
      ...rivalUrls.map((url) => directPage(url, 'no_text_label', { brandMentions: [RIVAL.id] })),
    ];
    const { brands, rivals } = rivalItems([answerOf(GPT, [LEAD.id, RIVAL.id], pages)], pages);
    expect(brands.find((entry) => entry.entityId === LEAD.id)?.allNamingPagesDisclosedOrOwn).toBe(
      true,
    );
    expect(MAX_RIVAL_PAGES).toBe(3);
    expect(rivals.map((item) => item.url)).toEqual(rivalUrls.slice(0, MAX_RIVAL_PAGES));
  });

  it('lists one page for two flagged brands, and drops a page naming only those brands', () => {
    const pages = [
      directPage(URL_DIRECT_DISCLOSED, 'disclosed', { brandMentions: [LEAD.id, THIRD.id] }),
      ownPage(URL_DIRECT_OWN_LEAD, LEAD.id),
      ownPage(URL_DIRECT_OWN_THIRD, THIRD.id),
      directPage(URL_DIRECT_RIVAL, 'no_text_label', { brandMentions: [RIVAL.id] }),
      directPage(URL_DIRECT_THIRD, 'no_text_label', { brandMentions: [LEAD.id, THIRD.id] }),
    ];
    const [disclosed, ownLead, ownThird, rival, both] = pages;
    if (
      disclosed === undefined ||
      ownLead === undefined ||
      ownThird === undefined ||
      rival === undefined ||
      both === undefined
    ) {
      throw new Error('scenario pages missing');
    }
    // The page naming LEAD and THIRD is cited only by an answer that names neither, so both stay
    // flagged; it names nothing but the two flagged brands, so it is no cross-check for them.
    const answers = [
      answerOf(GPT, [LEAD.id, THIRD.id, RIVAL.id], [disclosed, ownLead, ownThird, rival]),
      answerOf(CLAUDE, [RIVAL.id], [both]),
    ];
    const { brands, rivals } = rivalItems(answers, pages);
    expect(
      brands.filter((entry) => entry.allNamingPagesDisclosedOrOwn).map((entry) => entry.entityId),
    ).toEqual([LEAD.id, THIRD.id]);
    expect(rivals).toEqual([
      {
        kind: 'rival_page',
        url: URL_DIRECT_RIVAL,
        label: 'blog.example',
        entityIds: [RIVAL.id],
        forEntityIds: [LEAD.id, THIRD.id],
      },
    ]);
  });
});

describe('derived fixtures', () => {
  it('carry no text addressed to an AI service', () => {
    const snapshot: unknown = JSON.parse(
      readFileSync(join(import.meta.dirname, '../../fixtures/snapshot/site-derived.json'), 'utf8'),
    );
    expect(strings(snapshot).filter((text) => AI_ADDRESSED.test(text))).toEqual([]);
    expect(strings(SITE_AUDIT_FIXTURE).filter((text) => AI_ADDRESSED.test(text))).toEqual([]);
  });
});
