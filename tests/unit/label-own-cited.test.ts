import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SiteAuditSchema, loadRaw, type PageAuditStore, type SiteAudit } from '@contracts/index';
import { readRawView } from '../../src/analysis/raw-view.ts';
import { buildSiteAudit, type SiteAuditInputs } from '../../src/analysis/site-audit.ts';
import { writeStore, type AnswerSpec, type StoreSpec } from './derive-store.ts';

const PREVIOUS = '2026-12-06';
const WEEK = '2026-12-13';
const GPT = 'openai/gpt';
const CLAUDE = 'anthropic/claude';
const MATTRESS = 'products-home-mattresses';

const SAMBUN = { id: 'ent-sambun', slug: 'sambun', name: '삼분의일', rank: 1 };
const SIMMONS = { id: 'ent-simmons', slug: 'simmons', name: '시몬스', rank: 2 };
const WEBSITES: Record<string, string> = {
  [SAMBUN.id]: 'https://www.3boon1.com/',
  [SIMMONS.id]: 'https://simmons.co.kr',
};
const OWN_PAGE = 'https://blog.3boon1.com/back-pain';

function answers(week: string, slug: string): AnswerSpec[] | null {
  if (slug === 'q1') {
    return [
      {
        model: GPT,
        entities: [SAMBUN.id],
        text: '삼분의일이 단단해요.',
        citations: [{ url: OWN_PAGE }],
      },
      { model: CLAUDE, entities: [SIMMONS.id], text: `시몬스를 보세요. (${week})` },
    ];
  }
  if (slug === 'q2' && week === WEEK) {
    return [
      {
        model: GPT,
        entities: [SIMMONS.id],
        text: '시몬스입니다.',
        citations: [{ url: 'https://simmons.co.kr/beds' }],
      },
    ];
  }
  return null;
}

function spec(): StoreSpec {
  return {
    weeks: [
      { week: PREVIOUS, version: '7.1' },
      { week: WEEK, version: '7.1' },
    ],
    surfaces: [
      { id: GPT, name: 'GPT', weight: 0.5 },
      { id: CLAUDE, name: 'Claude', weight: 0.5 },
    ],
    categories: [
      {
        key: MATTRESS,
        questions: [
          { slug: 'q1', text: '허리에 좋은 매트리스는?', score: 90 },
          { slug: 'q2', text: '스프링 매트리스 추천해줘', score: 80 },
        ],
        rankings: [SAMBUN, SIMMONS],
      },
    ],
    entities: [SAMBUN, SIMMONS],
    answers,
  };
}

const emptyStore = (week: string): PageAuditStore => ({ week, get: () => null, all: () => [] });

let root: string;
let inputs: SiteAuditInputs;
let site: SiteAudit;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'bn-own-cited-'));
  writeStore(root, spec());
  inputs = {
    view: readRawView(loadRaw(root), [MATTRESS]),
    categories: [{ key: MATTRESS, nameKo: '매트리스', coveredTopN: 1 }],
    current: emptyStore(WEEK),
    previous: null,
    keeperOf: (id) => id,
    websiteOf: (id) => WEBSITES[id] ?? null,
  };
  site = buildSiteAudit(inputs);
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('own-cited rows through the site audit', () => {
  it('parses under the contract', () => {
    expect(() => SiteAuditSchema.parse(site)).not.toThrow();
  });

  it('attaches the rows per question over the kept weeks', () => {
    const q1 = site.questions.find((label) => label.questionSlug === 'q1');
    expect(q1?.ownCited).toEqual({
      weeks: 2,
      rows: [
        {
          entityId: SAMBUN.id,
          host: '3boon1.com',
          both: 2,
          namedOnly: 0,
          citedOnly: 0,
          neither: 2,
          bothNow: 1,
          urlsNow: [OWN_PAGE],
        },
      ],
    });
  });

  it('counts the weeks per question, so a question answered in one week reads one', () => {
    const q2 = site.questions.find((label) => label.questionSlug === 'q2');
    expect(q2?.ownCited?.weeks).toBe(1);
  });

  it('sums every row on the headline', () => {
    expect(site.headline.ownCited).toEqual({
      weeks: 2,
      both: 3,
      namedOnly: 0,
      citedOnly: 0,
      neither: 2,
    });
  });

  it('leaves both fields out when no websites are given', () => {
    const plain = buildSiteAudit({
      view: inputs.view,
      categories: inputs.categories,
      current: inputs.current,
      previous: null,
      keeperOf: inputs.keeperOf,
    });
    expect(plain.headline.ownCited).toBeUndefined();
    expect(plain.questions.every((label) => label.ownCited === undefined)).toBe(true);
  });

  it('rejects totals that do not sum the rows', () => {
    const broken = {
      ...site,
      headline: { ...site.headline, ownCited: { ...site.headline.ownCited, both: 99 } },
    };
    expect(SiteAuditSchema.safeParse(broken).success).toBe(false);
  });
});
