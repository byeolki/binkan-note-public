import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  SiteAuditSchema,
  loadRaw,
  type PageAuditStore,
  type QuestionLabel,
  type SiteAudit,
} from '@contracts/index';
import { readRawView } from '../../src/analysis/raw-view.ts';
import { buildSiteAudit } from '../../src/analysis/site-audit.ts';
import { watchNames } from '../../src/components/kept-names-view.ts';
import { brandState } from '../../src/components/watch.ts';
import { writeStore, type AnswerSpec, type StoreSpec } from './derive-store.ts';

const TWO_BACK = '2026-11-29';
const PREVIOUS = '2026-12-06';
const WEEK = '2026-12-13';
const GPT = 'openai/gpt';
const CLAUDE = 'anthropic/claude';
const MATTRESS = 'products-home-mattresses';

const LEAD = { id: 'ent-lead', slug: 'lead-bed', name: '리드침대', rank: 1 };
/** GenRank's other id for the same name as LEAD. */
const LEAD_TWIN = { id: 'ent-lead-twin', slug: 'lead-bed-2', name: '리드침대' };
/** Merged into LEAD. */
const OLD_LEAD = { id: 'ent-lead-old', slug: 'lead-bed-old', name: '리드침대 구판' };
/** Listed two kept weeks back only, then written in the edition's text. */
const CLOUD = { id: 'ent-cloud', slug: 'cloud-bed', name: '구름매트', rank: 2 };
/** A name the text matcher has no term for, so its absence could never be tested. */
const BLANK = { id: 'ent-blank', slug: 'blank', name: '홈' };

function answers(week: string, slug: string): AnswerSpec[] | null {
  if (slug !== 'q1') return null;
  if (week === TWO_BACK) {
    return [{ model: GPT, entities: [CLOUD.id], text: '구름매트를 보세요.' }];
  }
  if (week === PREVIOUS) {
    return [
      { model: GPT, entities: [LEAD.id, BLANK.id], text: '리드침대가 무난합니다.' },
      { model: CLAUDE, entities: [LEAD_TWIN.id], text: '리드침대입니다.' },
    ];
  }
  return [
    { model: GPT, entities: [LEAD.id], text: '리드침대도 좋고 구름매트도 있어요.' },
    { model: CLAUDE, entities: [], text: '가격을 비교하세요.' },
  ];
}

function spec(): StoreSpec {
  return {
    weeks: [
      { week: TWO_BACK, version: '7.1' },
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
        questions: [{ slug: 'q1', text: '가성비 매트리스 추천해줘', score: 90 }],
        rankings: [LEAD, CLOUD],
      },
    ],
    entities: [LEAD, LEAD_TWIN, OLD_LEAD, CLOUD, BLANK],
    answers,
    idAlias: { [OLD_LEAD.id]: LEAD.id },
  };
}

const emptyStore = (week: string): PageAuditStore => ({ week, get: () => null, all: () => [] });

let root: string;
let site: SiteAudit;
let question: QuestionLabel;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'bn-kept-'));
  writeStore(root, spec());
  site = buildSiteAudit({
    view: readRawView(loadRaw(root), [MATTRESS]),
    categories: [{ key: MATTRESS, nameKo: '매트리스', coveredTopN: 1 }],
    current: emptyStore(WEEK),
    previous: null,
    keeperOf: (id) => (id === OLD_LEAD.id ? LEAD.id : id),
  });
  const found = site.questions.find((label) => label.questionSlug === 'q1');
  if (found === undefined) throw new Error('no label for q1');
  question = found;
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('kept names through the site audit', () => {
  it('parses under the contract', () => {
    expect(() => SiteAuditSchema.parse(site)).not.toThrow();
  });

  it('marks a name listed two kept weeks back and only written now as text only', () => {
    expect(question.namesInTextOnly).toEqual([CLOUD.id]);
  });

  it('leaves a name with no searchable term out of the count', () => {
    // From 12-06: LEAD (GPT) and LEAD_TWIN (Claude) count, BLANK does not; both are listed now.
    expect(question.keptNames?.count).toEqual({ n: 2, k: 2 });
  });

  it('keys the merged and same-name ids of a listed brand to that brand', () => {
    expect(question.otherListIds).toEqual({ [LEAD.id]: [OLD_LEAD.id, LEAD_TWIN.id].sort() });
    const names = watchNames([question])['q1'];
    if (names === undefined) throw new Error('no names for q1');
    for (const id of [LEAD.id, OLD_LEAD.id, LEAD_TWIN.id]) {
      expect(brandState({ entityId: id, name: '리드침대' }, names)).toEqual({
        name: '리드침대',
        state: 'listed',
        services: 1,
      });
    }
    expect(brandState({ entityId: CLOUD.id, name: CLOUD.name }, names).state).toBe('text');
  });
});
