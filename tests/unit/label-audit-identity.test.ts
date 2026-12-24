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
import { readRawView, type RawView } from '../../src/analysis/raw-view.ts';
import { buildSiteAudit } from '../../src/analysis/site-audit.ts';
import { writeStore, type AnswerSpec, type StoreSpec } from './derive-store.ts';

const WEEK = '2026-12-13';
const PREVIOUS = '2026-12-06';
const S1 = 'openai/gpt';
const S2 = 'anthropic/claude';
const MATTRESS = 'products-home-mattresses';

const VIDEO = 'https://www.youtube.com/watch?v=7xgFk0TINA8';
const VIDEO_TIMED = 'https://www.youtube.com/watch?t=128&v=7xgFk0TINA8';
const POST = 'https://tilnote.io/pages/6ad39e9b';
const POST_EN = 'https://tilnote.io/en/pages/6ad39e9b';
const BROKER = 'https://www.ajd.co.kr/contents/basic-tip/detail/bidet-23511';
const PLAIN = 'https://blog.example/plain';
const SPLIT = 'https://blog.example/split';
const SPLIT_PC = 'https://blog.example/split?viewType=pc';

const ANSWER_SENTENCE = '독립 스프링 구조라 옆 사람이 뒤척여도 진동이 거의 전해지지 않습니다.';
const PAGE_SENTENCE = '독립 스프링 구조라서 옆 사람이 뒤척여도 진동이 거의 전해지지 않아요.';
const PARTNERS_LINE =
  '이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.';
const PARTNERS: DisclosureItem = {
  rule: 'coupang_partners',
  class: 'label_text',
  quote: PARTNERS_LINE,
};
const BANNER_LINK: DisclosureItem = {
  rule: 'affiliate_link',
  class: 'affiliate_link_only',
  quote: 'https://link.coupang.com/re/AFFSDP?lptag=AF3742148&amp;pageKey=9506356094',
};

function cite(...urls: string[]) {
  return urls.map((url) => ({ url, title: '인용 페이지', type: 'portal' }));
}

/**
 * S1 cites both video URLs, timed first, and only the /en/ twin of the post; S2 cites the plain
 * video, the broker page and the labelled twin of a page whose other twin has no label.
 */
function answers(week: string, slug: string): AnswerSpec[] | null {
  if (slug !== 'qa') return null;
  if (week === PREVIOUS)
    return [{ model: S1, entities: [], text: '지난주 답변입니다.', citations: cite(VIDEO_TIMED) }];
  return [
    {
      model: S1,
      entities: [],
      text: `하이브리드가 무난합니다. ${ANSWER_SENTENCE}`,
      citations: cite(VIDEO_TIMED, VIDEO, POST_EN),
    },
    {
      model: S2,
      entities: [],
      text: '렌탈 조건을 먼저 확인하세요.',
      citations: cite(VIDEO, BROKER, PLAIN, SPLIT),
    },
  ];
}

function spec(): StoreSpec {
  const entity = { id: 'ent-x', slug: 'x', name: '엑스', rank: 1 };
  return {
    weeks: [
      { week: PREVIOUS, version: '7.1' },
      { week: WEEK, version: '7.1' },
    ],
    surfaces: [
      { id: S1, name: 'GPT', weight: 0.5 },
      { id: S2, name: 'Claude', weight: 0.5 },
    ],
    categories: [
      {
        key: MATTRESS,
        questions: [{ slug: 'qa', text: '가성비 매트리스 추천해줘', score: 90 }],
        rankings: [entity],
        total: 30,
      },
    ],
    entities: [entity],
    answers,
  };
}

function audit(url: string, fields: Partial<PageAudit> = {}): PageAudit {
  return {
    schemaVersion: 2,
    url,
    week: WEEK,
    fetchedAt: `${WEEK}T20:00:00Z`,
    outcome: 'fetched',
    httpStatus: 200,
    pageType: 'blog',
    textChars: 2000,
    scriptRendered: false,
    title: `제목 ${url}`,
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

function pairOn(surfaceId: string) {
  return {
    questionSlug: 'qa',
    surfaceId,
    answerSentenceIndex: 1,
    answerSentence: ANSWER_SENTENCE,
    pageSentence: PAGE_SENTENCE,
    jaccard: 0.7,
  };
}

const FEE: DisclosureItem = {
  rule: 'manuscript_fee',
  class: 'label_text',
  quote: '소정의 원고료를 지원받아 작성했습니다.',
};
const VIDEO_LABEL: DisclosureItem = { ...PARTNERS, quote: `${PARTNERS_LINE} (영상 설명)` };
const AUDITS: readonly PageAudit[] = [
  audit(VIDEO, { pageType: 'video', disclosures: [VIDEO_LABEL], pairs: [pairOn(S1)] }),
  audit(VIDEO_TIMED, { pageType: 'video', disclosures: [VIDEO_LABEL], pairs: [pairOn(S1)] }),
  audit(POST, { title: '보험회사 순위', disclosures: [PARTNERS, BANNER_LINK] }),
  audit(POST_EN, { title: '보험회사 순위', disclosures: [PARTNERS, BANNER_LINK] }),
  audit(BROKER, { disclosures: [PARTNERS] }),
  audit(PLAIN),
  audit(SPLIT, { title: '같은 글', contentHash: 'c'.repeat(40), disclosures: [FEE] }),
  audit(SPLIT_PC, { title: '같은 글', contentHash: 'c'.repeat(40) }),
];

function auditStore(week: string, audits: readonly PageAudit[]): PageAuditStore {
  const byUrl = new Map(audits.map((record) => [normalizeAuditUrl(record.url), record]));
  return { week, get: (url) => byUrl.get(normalizeAuditUrl(url)) ?? null, all: () => audits };
}

let root: string;
let view: RawView;

function build(audits: readonly PageAudit[] = AUDITS): SiteAudit {
  return buildSiteAudit({
    view,
    categories: [{ key: MATTRESS, nameKo: '매트리스', coveredTopN: 1 }],
    current: auditStore(WEEK, audits),
    previous: auditStore(PREVIOUS, [
      audit(VIDEO_TIMED, { week: PREVIOUS, pageType: 'video', disclosures: [VIDEO_LABEL] }),
    ]),
    keeperOf: (id) => id,
  });
}

function question(site: SiteAudit): QuestionLabel {
  const found = site.questions.find((label) => label.questionSlug === 'qa');
  if (found === undefined) throw new Error('no label for qa');
  return found;
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'bn-identity-'));
  writeStore(root, spec());
  view = readRawView(loadRaw(root), [MATTRESS]);
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('buildSiteAudit with twin URLs and out-of-scope disclosure lines', () => {
  it('counts twin URLs of one document as one page, shown as the first answer cited it', () => {
    const qa = question(build());
    expect(qa.sources.map((source) => [source.url, source.labelClass])).toEqual([
      [BROKER, 'no_text_label'],
      [PLAIN, 'no_text_label'],
      [SPLIT, 'no_text_label'],
      [VIDEO_TIMED, 'disclosed'],
      [POST_EN, 'affiliate_link_only'],
    ]);
    expect(qa.pagesCited).toBe(5);
    expect(qa.counts.disclosedPages).toEqual({ k: 1, n: 5 });
    const video = qa.sources.find((source) => source.url === VIDEO_TIMED);
    expect(video?.twinUrls).toEqual([VIDEO]);
    expect(video?.citedBy).toEqual([S1, S2]);
  });

  it("lists each answer's own cited URLs, one per document", () => {
    const qa = question(build());
    const cited = qa.answers.map((answer) => [answer.surfaceId, answer.citedUrls]);
    expect(cited).toEqual(
      expect.arrayContaining([
        [S1, [VIDEO_TIMED, POST_EN]],
        [S2, [VIDEO, BROKER, PLAIN, SPLIT]],
      ]),
    );
  });

  it('shows a twin cited by only one answer as cited, not the twin that keys the page', () => {
    const qa = question(build());
    const post = qa.sources.find((source) => source.url === POST_EN);
    expect(post?.twinUrls).toEqual([]);
    expect(qa.sources.some((source) => source.url === POST)).toBe(false);
  });

  it('labels twins as disclosed only when every twin record is', () => {
    const qa = question(build());
    const split = qa.sources.find((source) => source.url === SPLIT);
    expect(split?.labelClass).toBe('no_text_label');
    expect(split?.disclosures).toEqual([]);
  });

  it('keeps a pair stored on both twins once', () => {
    const qa = question(build());
    expect(qa.pairs.map((pair) => [pair.surfaceId, pair.url, pair.pageDisclosed])).toEqual([
      [S1, VIDEO_TIMED, true],
    ]);
    expect(qa.counts.pairs).toEqual({ k: 1, n: 1 });
  });

  it("links a pair to the twin its own answer cited, not the page's shown URL", () => {
    const pairOnPlainVideo = AUDITS.map((record) =>
      record.url === VIDEO || record.url === VIDEO_TIMED
        ? { ...record, pairs: record.url === VIDEO ? [pairOn(S2)] : [] }
        : record,
    );
    const qa = question(build(pairOnPlainVideo));
    expect(qa.sources.find((source) => source.twinUrls.includes(VIDEO))?.url).toBe(VIDEO_TIMED);
    expect(qa.pairs.map((pair) => [pair.surfaceId, pair.url])).toEqual([[S2, VIDEO]]);
  });

  it('reads the footer and banner lines as no label of the page, and says why', () => {
    const site = build();
    const qa = question(site);
    expect(qa.counts.answersCitingDisclosed).toEqual({ k: 2, n: 2 });
    const broker = qa.sources.find((source) => source.url === BROKER);
    expect(broker?.disclosures).toEqual([]);
    expect(broker?.uncountedDisclosure).toBe('site_footer');
    const post = qa.sources.find((source) => source.url === POST_EN);
    expect(post?.disclosures).toEqual([BANNER_LINK]);
    expect(post?.uncountedDisclosure).toBe('unrelated_banner');
    expect(qa.sources.find((source) => source.url === PLAIN)?.uncountedDisclosure).toBeNull();
    expect(site.headline.leadPair?.pair.url).toBe(VIDEO_TIMED);
  });

  it('merges the twins in the cited-week record and against the previous edition', () => {
    const site = build();
    const video = question(site).sources.find((source) => source.url === VIDEO_TIMED);
    expect(video?.citedWeeks).toEqual([
      { week: PREVIOUS, answers: 1, surfaces: [S1] },
      { week: WEEK, answers: 2, surfaces: [S1, S2] },
    ]);
    expect(site.headline.newDisclosedPages).toBe(0);
  });

  it('passes the audit schema', () => {
    expect(() => SiteAuditSchema.parse(build())).not.toThrow();
  });
});
