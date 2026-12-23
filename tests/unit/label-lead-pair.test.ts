import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  LEAD_PAIR_MIN_ANSWER_CHARS,
  SiteAuditSchema,
  loadRaw,
  normalizeAuditUrl,
  type DisclosureItem,
  type PageAudit,
  type PageAuditStore,
  type SiteAudit,
} from '@contracts/index';
import { readRawView, type RawView } from '../../src/analysis/raw-view.ts';
import { buildSiteAudit } from '../../src/analysis/site-audit.ts';
import { writeStore, type AnswerSpec, type StoreSpec } from './derive-store.ts';

const WEEK = '2026-12-13';
const GPT = 'openai/gpt';
const MATTRESS = 'products-home-mattresses';
const CAFES = 'places-cafes';

const LABEL: DisclosureItem = {
  rule: 'sponsored',
  class: 'label_text',
  quote: '업체로부터 제품을 협찬받아 작성했습니다.',
};

/**
 * One answer per question, each citing one page that holds one pair with that answer sentence.
 * Every key of the lead order loses for some candidate: the cafe pair has the highest similarity
 * of the disclosed pairs but is not a purchase category; the short pair has the highest similarity
 * of all but its answer sentence is under the minimum; the plain pair sits on a page without a
 * label; the two mattress pairs on disclosed pages tie on similarity, and the slug decides.
 */
interface Candidate {
  slug: string;
  category: string;
  sentence: string;
  jaccard: number;
  disclosed: boolean;
}

const CANDIDATES: readonly Candidate[] = [
  {
    slug: 'a-cafe',
    category: CAFES,
    sentence: '창가 자리는 오전에 햇빛이 잘 들어서 책을 읽기에 아주 좋은 편입니다.',
    jaccard: 0.95,
    disclosed: true,
  },
  {
    slug: 'm-short',
    category: MATTRESS,
    sentence: '스프링이 단단합니다.',
    jaccard: 0.99,
    disclosed: true,
  },
  {
    slug: 'm-plain',
    category: MATTRESS,
    sentence: '라텍스 매트리스는 통풍이 잘 되고 오래 써도 형태가 쉽게 무너지지 않습니다.',
    jaccard: 0.98,
    disclosed: false,
  },
  {
    slug: 'm-tie-b',
    category: MATTRESS,
    sentence: '독립 스프링 구조라 옆 사람이 뒤척여도 진동이 거의 전해지지 않습니다.',
    jaccard: 0.8,
    disclosed: true,
  },
  {
    slug: 'm-tie-a',
    category: MATTRESS,
    sentence: '메모리폼 상단층이 몸의 굴곡을 따라 눌려 허리 부담을 줄여 줍니다.',
    jaccard: 0.8,
    disclosed: true,
  },
];

const pageUrl = (slug: string) => `https://blog.example/${slug}`;

function candidate(slug: string): Candidate {
  const found = CANDIDATES.find((item) => item.slug === slug);
  if (found === undefined) throw new Error(`no candidate ${slug}`);
  return found;
}

function answers(slug: string): AnswerSpec[] | null {
  const found = CANDIDATES.find((item) => item.slug === slug);
  if (found === undefined) return null;
  return [
    {
      model: GPT,
      entities: [],
      text: found.sentence,
      citations: [{ url: pageUrl(slug), title: '인용 페이지', type: 'portal' }],
    },
  ];
}

function spec(): StoreSpec {
  const entity = { id: 'ent-x', slug: 'x', name: '엑스', rank: 1 };
  const questionsOf = (key: string) =>
    CANDIDATES.filter((item) => item.category === key).map((item, index) => ({
      slug: item.slug,
      text: `질문 ${item.slug}`,
      score: 90 - index,
    }));
  return {
    weeks: [{ week: WEEK, version: '7.1' }],
    surfaces: [{ id: GPT, name: 'GPT', weight: 1 }],
    categories: [
      { key: CAFES, questions: questionsOf(CAFES), rankings: [entity], total: 30 },
      { key: MATTRESS, questions: questionsOf(MATTRESS), rankings: [entity], total: 30 },
    ],
    entities: [entity],
    answers: (_week, slug) => answers(slug),
  };
}

function audit(item: Candidate, labelled: boolean): PageAudit {
  const url = pageUrl(item.slug);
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
    title: `제목 ${item.slug}`,
    contentHash: null,
    language: 'ko',
    publishDate: null,
    stale: false,
    disclosures: labelled && item.disclosed ? [LABEL] : [],
    sellerOwned: [],
    businessBlog: null,
    brandMentions: [],
    bannerImageCandidate: false,
    pairs: [
      {
        questionSlug: item.slug,
        surfaceId: GPT,
        answerSentenceIndex: 0,
        answerSentence: item.sentence,
        pageSentence: item.sentence,
        jaccard: item.jaccard,
      },
    ],
  };
}

let root: string;
let view: RawView;

function build(labelled: boolean): SiteAudit {
  const audits = CANDIDATES.map((item) => audit(item, labelled));
  const byUrl = new Map(audits.map((record) => [normalizeAuditUrl(record.url), record]));
  const current: PageAuditStore = {
    week: WEEK,
    get: (url) => byUrl.get(normalizeAuditUrl(url)) ?? null,
    all: () => audits,
  };
  return buildSiteAudit({
    view,
    categories: [
      { key: CAFES, nameKo: '카페', coveredTopN: 1 },
      { key: MATTRESS, nameKo: '매트리스', coveredTopN: 1 },
    ],
    current,
    previous: null,
    keeperOf: (id) => id,
  });
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'bn-lead-'));
  writeStore(root, spec());
  view = readRawView(loadRaw(root), [CAFES, MATTRESS]);
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('the lead pair order', () => {
  it('sets up candidates that each lose on one key', () => {
    expect(candidate('m-short').sentence.length).toBeLessThan(LEAD_PAIR_MIN_ANSWER_CHARS);
    for (const slug of ['a-cafe', 'm-plain', 'm-tie-a', 'm-tie-b']) {
      expect(candidate(slug).sentence.length).toBeGreaterThanOrEqual(LEAD_PAIR_MIN_ANSWER_CHARS);
    }
    const site = build(true);
    expect(site.questions.flatMap((question) => question.pairs)).toHaveLength(CANDIDATES.length);
  });

  it('takes a disclosed page, then a purchase category, then similarity, then the slug', () => {
    const site = build(true);
    expect(SiteAuditSchema.parse(site)).toBeTruthy();
    expect(site.headline.leadPair).toMatchObject({
      questionSlug: 'm-tie-a',
      categoryKey: MATTRESS,
      purchase: true,
      onDisclosedPage: true,
      pair: { answerSentence: candidate('m-tie-a').sentence, jaccard: 0.8, pageDisclosed: true },
      disclosures: [LABEL],
    });
  });

  it('falls back to the best pair on any page and flags it when no page is disclosed', () => {
    const site = build(false);
    expect(SiteAuditSchema.parse(site)).toBeTruthy();
    expect(site.headline.leadPair).toMatchObject({
      questionSlug: 'm-plain',
      purchase: true,
      onDisclosedPage: false,
      pair: { pageDisclosed: false },
      disclosures: [],
    });
  });
});
