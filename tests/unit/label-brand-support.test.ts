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
} from '@contracts/index';
import { brandPageClass } from '../../src/analysis/brand-support.ts';
import { readRawView, type RawView } from '../../src/analysis/raw-view.ts';
import { buildSiteAudit } from '../../src/analysis/site-audit.ts';
import { writeStore, type AnswerSpec, type StoreSpec } from './derive-store.ts';

const WEEK = '2026-12-13';
const PREVIOUS = '2026-12-06';
const GPT = 'openai/gpt';
const CLAUDE = 'anthropic/claude';
const NAVER = 'serpapi/naver-ai-mode';
const MATTRESS = 'products-home-mattresses';

const LEAD = { id: 'ent-lead', slug: 'lead-bed', name: '리드침대', rank: 1 };
const RIVAL = { id: 'ent-rival', slug: 'rival-bed', name: '라이벌침대', rank: 2 };
const THIRD = { id: 'ent-third', slug: 'third-bed', name: '서드침대', rank: 3 };
/** Merged into LEAD: its pages count for LEAD. */
const OLD_LEAD = 'ent-lead-old';

const URL_SPONSORED = 'https://blog.example/sponsored';
const URL_OFFICIAL = 'https://lead.example/mattress';
const URL_PLAIN_RIVAL = 'https://blog.example/rival-review';
const URL_PLAIN_OTHER = 'https://blog.example/unrelated';
const URL_GONE = 'https://gone.example/page';
const URL_OLD_RECORD = 'https://blog.example/old-record';

const LABEL: DisclosureItem = {
  rule: 'sponsored',
  class: 'label_text',
  quote: '업체로부터 제품을 협찬받아 작성했습니다.',
};

function cite(...urls: string[]) {
  return urls.map((url) => ({ url, title: '인용 페이지', type: 'portal' }));
}

/**
 * q1: LEAD rests on a disclosed page and its own page; RIVAL on a page with no text label.
 * q2: THIRD's answer cites an unreachable page, so THIRD does not rest only on disclosed pages.
 * q3: the only page is a record without captured mentions (null), so LEAD is "not read" there.
 * q4: no brand named.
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
          citations: cite(URL_SPONSORED, URL_GONE),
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
        ],
        rankings: [LEAD, RIVAL, THIRD],
        total: 30,
      },
    ],
    entities: [LEAD, RIVAL, THIRD],
    answers: (week, slug) => (week === WEEK ? latestAnswers(slug) : latestAnswers(slug)),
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
    audit(week, URL_OFFICIAL, {
      pageType: 'official',
      sellerOwned: [{ entityId: OLD_LEAD, name: '리드침대', signal: 'website' }],
      brandMentions: [LEAD.id],
    }),
    audit(week, URL_PLAIN_RIVAL, { title: '라이벌침대 후기', brandMentions: [RIVAL.id] }),
    audit(week, URL_PLAIN_OTHER, { brandMentions: [] }),
    audit(week, URL_GONE, UNREACHABLE),
    audit(week, URL_OLD_RECORD, { disclosures: [LABEL], brandMentions: null }),
  ];
}

/** The earlier edition as converted from the kill test: no brand mentions were captured. */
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

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'bn-brand-'));
  writeStore(root, spec());
  view = readRawView(loadRaw(root), [MATTRESS]);
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('brandPageClass', () => {
  const read = audit(WEEK, URL_PLAIN_RIVAL, { brandMentions: [RIVAL.id] });

  it('treats a missing audit, unread page or uncaptured mentions as not read', () => {
    expect(brandPageClass(null, 'not_checked', RIVAL.id)).toBe('not_read');
    expect(brandPageClass(audit(WEEK, URL_GONE, UNREACHABLE), 'unreachable', RIVAL.id)).toBe(
      'not_read',
    );
    expect(brandPageClass({ ...read, brandMentions: null }, 'no_text_label', RIVAL.id)).toBe(
      'not_read',
    );
    expect(
      brandPageClass({ ...read, disclosures: [LABEL], brandMentions: null }, 'disclosed', RIVAL.id),
    ).toBe('not_read');
    expect(brandPageClass({ ...read, scriptRendered: true }, 'not_checked', RIVAL.id)).toBe(
      'not_read',
    );
  });

  it('returns null for a read page that does not name the brand', () => {
    expect(brandPageClass(read, 'no_text_label', LEAD.id)).toBeNull();
    expect(brandPageClass({ ...read, disclosures: [LABEL] }, 'disclosed', LEAD.id)).toBeNull();
  });

  it('classes a mentioning page by its label and the brand own page as brand side', () => {
    expect(brandPageClass(read, 'no_text_label', RIVAL.id)).toBe('no_text_label');
    expect(brandPageClass({ ...read, disclosures: [LABEL] }, 'disclosed', RIVAL.id)).toBe(
      'disclosed',
    );
    const own = { ...read, sellerOwned: [{ entityId: LEAD.id, name: 'x', signal: 'website' }] };
    expect(brandPageClass(own as PageAudit, 'brand_side', LEAD.id)).toBe('brand_side');
    expect(brandPageClass(own as PageAudit, 'disclosed', LEAD.id)).toBe('disclosed');
  });
});

describe('buildSiteAudit brand support', () => {
  it('validates against the contract', () => {
    expect(() => SiteAuditSchema.parse(build())).not.toThrow();
    expect(() =>
      SiteAuditSchema.parse(build(auditStore(PREVIOUS, convertedAudits(PREVIOUS)))),
    ).not.toThrow();
  });

  it('splits the pages behind each named brand, with merged ids', () => {
    const q1 = label(build(), 'q1');
    expect(q1.brandSupport.map((entry) => entry.entityId)).toEqual([LEAD.id, RIVAL.id]);
    expect(brand(q1, LEAD.id)).toEqual({
      entityId: LEAD.id,
      nameKo: '리드침대',
      genrankUrl: 'https://www.genrank.com/ko-kr/e/lead-bed',
      recommendedBy: [GPT, CLAUDE],
      pages: { disclosed: 1, brandSide: 1, noTextLabel: 0, notRead: 0 },
      restsOnlyOnDisclosedOrBrandSide: true,
    });
    expect(brand(q1, RIVAL.id)).toMatchObject({
      recommendedBy: [CLAUDE],
      pages: { disclosed: 0, brandSide: 0, noTextLabel: 1, notRead: 0 },
      restsOnlyOnDisclosedOrBrandSide: false,
    });
  });

  it('never reads an unread page as no mention', () => {
    const site = build();
    expect(brand(label(site, 'q2'), THIRD.id)).toMatchObject({
      pages: { disclosed: 1, brandSide: 0, noTextLabel: 0, notRead: 1 },
      restsOnlyOnDisclosedOrBrandSide: false,
    });
    expect(brand(label(site, 'q3'), LEAD.id)).toMatchObject({
      pages: { disclosed: 0, brandSide: 0, noTextLabel: 0, notRead: 1 },
      restsOnlyOnDisclosedOrBrandSide: false,
    });
    expect(label(site, 'q2').beforePaying).toEqual([]);
    expect(label(site, 'q4').brandSupport).toEqual([]);
  });

  it('lists rival pages, the brand page and the re-ask links before paying', () => {
    const q1 = label(build(), 'q1');
    expect(q1.beforePaying).toEqual([
      {
        kind: 'rival_page',
        label: '라이벌침대 후기',
        url: URL_PLAIN_RIVAL,
        entityIds: [RIVAL.id],
        surfaceId: null,
      },
      {
        kind: 'genrank_brand_page',
        label: '리드침대',
        url: 'https://www.genrank.com/ko-kr/e/lead-bed',
        entityIds: [LEAD.id],
        surfaceId: null,
      },
      ...q1.answers.flatMap((answer) =>
        answer.reAskUrl === null
          ? []
          : [
              {
                kind: 're_ask',
                label: view.surfaces.find((surface) => surface.id === answer.surfaceId)?.name,
                url: answer.reAskUrl,
                entityIds: [],
                surfaceId: answer.surfaceId,
              },
            ],
      ),
    ]);
    expect(q1.beforePaying.filter((item) => item.kind === 're_ask')).toHaveLength(2);
  });

  it('counts brands resting only overall and per category, and the pairs on disclosed pages', () => {
    const site = build();
    expect(site.headline.brandsRestingOnly).toEqual({ k: 1, n: 4 });
    expect(site.categories[0]?.brandsRestingOnly).toEqual({ k: 1, n: 4 });
    expect(site.headline.pairsOnDisclosedPages).toEqual({ k: 0, n: 0 });
    expect(site.headline.nextEditionDate).toBe('2026-12-20');
  });

  it('leaves the previous brand count null when that edition captured no mentions', () => {
    const converted = build(auditStore(PREVIOUS, convertedAudits(PREVIOUS)));
    expect(converted.headline.previous?.brandsRestingOnly).toBeNull();
    const captured = build(auditStore(PREVIOUS, currentAudits(PREVIOUS)));
    expect(captured.headline.previous?.brandsRestingOnly).toEqual({ k: 1, n: 4 });
  });
});
