import { describe, expect, it } from 'vitest';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import { keptNotesLine } from '../../src/components/cited-weeks-view.ts';
import {
  KEPT_ANCHOR,
  KEPT_HREF,
  brandStateText,
  brandsRowText,
  keptLine,
  offersWatch,
  questionWatchOnLine,
  waitingBrandsRowText,
  watchBrandsAttr,
  watchNames,
  watchOnLine,
  watchSourceLine,
} from '../../src/components/kept-names-view.ts';
import { ABOUT_PATH } from '../../src/components/site-data.ts';
import { CHANGE_TEST_WEEKS } from '../../src/analysis/constants.ts';
import {
  NAMES_WINDOW_WEEKS,
  WatchBrandsSchema,
  brandState,
  idKey,
} from '../../src/components/watch.ts';

const kept = (n: number, k: number) => ({ previousWeek: '2026-12-13', count: { n, k } });

describe('the count line under the landing buttons', () => {
  it('says how many of last edition names are not found again', () => {
    expect(keptLine(kept(34, 18))).toBe('12월 13일에 꼽힌 이름 34개 중 16개가 이번엔 없어요');
  });

  it('says every name is found again when none is missing', () => {
    expect(keptLine(kept(12, 12))).toBe('12월 13일에 꼽힌 이름 12개가 이번에도 모두 나와요');
  });

  it('is left out without a previous edition or without names', () => {
    expect(keptLine(null)).toBeNull();
    expect(keptLine(undefined)).toBeNull();
    expect(keptLine(kept(0, 0))).toBeNull();
  });

  it('links its derived note to the rule on /about', () => {
    expect(KEPT_HREF).toBe(`${ABOUT_PATH}#${KEPT_ANCHOR}`);
  });

  it('names the panel changes between the two editions', () => {
    expect(keptNotesLine([])).toBeNull();
    expect(keptNotesLine(['surface_model_change'])).toBe(
      '이 비교의 기간에 측정 조건이 바뀐 점이 있어요: AI 서비스 한 곳의 모델.',
    );
  });
});

describe('what watching promises and confirms', () => {
  it('names the brands it stored after a press, with the particle of the last one', () => {
    const on = (names: string[]): string => watchOnLine(names, '2027-01-03');
    expect(on(['지누스 그린티 하이브리드 매트리스', '웰퍼니쳐 (가구 브랜드)'])).toBe(
      '지켜보는 중이에요. 지누스 그린티 하이브리드 매트리스, 웰퍼니쳐 (가구 브랜드)가 다음 에디션에도 꼽히는지 성분표 아래에 보여 줘요. 이 기기에만 저장돼요.',
    );
    expect(on(['시몬스'])).toContain('시몬스가 다음 에디션에도');
    expect(on(['하나투어', '노랑풍선'])).toContain('하나투어, 노랑풍선이 다음 에디션에도');
  });

  it('says the page shows the news and sends no notice', () => {
    for (const line of [
      watchOnLine(['씰리 (Sealy)'], '2027-01-03'),
      watchOnLine([], '2027-01-03'),
      questionWatchOnLine(['씰리 (Sealy)'], '2027-01-03'),
      questionWatchOnLine([], '2027-01-03'),
      waitingBrandsRowText(['씰리 (Sealy)']),
    ]) {
      expect(line).toContain('보여 줘요');
      expect(line).not.toContain('알려');
    }
  });

  it('names both brands with the particle of the last one', () => {
    expect(watchOnLine(['씰리 (Sealy)', '여백 에센셜 매트리스'], '2026-12-27')).toBe(
      '지켜보는 중이에요. 씰리 (Sealy), 여백 에센셜 매트리스가 다음 에디션에도 꼽히는지 성분표 아래에 보여 줘요. 이 기기에만 저장돼요.',
    );
    expect(watchOnLine(['여백 에센셜 매트리스', '시몬스 침대'], '2026-12-27')).toContain(
      '시몬스 침대가 다음',
    );
    expect(watchOnLine(['슬립랩'], '2026-12-27')).toContain('중이에요. 슬립랩이 다음 에디션에도');
    expect(watchOnLine([], '2026-12-27')).toBe(
      '지켜보는 중이에요. 12월 27일 에디션에서 바뀌면 성분표 아래에 보여 줘요. 이 기기에만 저장돼요.',
    );
  });

  it('puts the same names into the question page sentence', () => {
    expect(questionWatchOnLine(['씰리 (Sealy)', '포근침대'], '2026-12-27')).toBe(
      '지켜보는 중이에요. 씰리 (Sealy), 포근침대가 다음 에디션에도 꼽히는지 첫 화면 성분표 아래에 보여 줘요. 이 기기에만 저장돼요.',
    );
    expect(questionWatchOnLine(['꿀잠매트'], '2026-12-27')).toContain('꿀잠매트가 다음');
    expect(questionWatchOnLine(['슬립랩'], '2026-12-27')).toContain('슬립랩이 다음');
  });

  it('carries the brands on the button in a form the click reads back', () => {
    const attr = watchBrandsAttr([
      { entityId: 'a', name: '가'.repeat(90) },
      { entityId: 'b', name: 'B' },
      { entityId: 'c', name: 'C' },
    ]);
    expect(WatchBrandsSchema.parse(JSON.parse(attr))).toEqual([
      { entityId: 'a', name: '가'.repeat(80) },
      { entityId: 'b', name: 'B' },
    ]);
  });
});

describe('whether the landing offers watching', () => {
  it('offers it while collection goes on', () => {
    expect(offersWatch('2027-01-03', null)).toBe(true);
  });

  it('offers it on an edition before the final one', () => {
    expect(offersWatch('2026-12-27', '2027-01-03')).toBe(true);
  });

  it('offers none on the final edition, which has no later edition to tell about', () => {
    expect(offersWatch('2027-01-03', '2027-01-03')).toBe(false);
  });
});

describe('the watch strip after a new edition', () => {
  it('writes each brand state on its own, closing with the derived note', () => {
    expect(
      brandsRowText('2026-12-27', [
        { name: '씰리 (Sealy)', state: 'listed', services: 2 },
        { name: '여백 에센셜 매트리스', state: 'missing' },
      ]),
    ).toBe(
      '지켜보는 질문 · 12월 27일 에디션 · 씰리 (Sealy) 이번에도 꼽힘 (AI 2곳) · 여백 에센셜 매트리스 이 이름으로는 없음 · 자체 계산',
    );
    expect(brandStateText({ name: '포근침대', state: 'text' })).toBe('포근침대 답변 글에만 나옴');
  });

  it('names the brands while waiting and closes with the source line', () => {
    expect(waitingBrandsRowText(['씰리 (Sealy)', '여백 에센셜 매트리스'])).toBe(
      '지켜보는 질문 · 씰리 (Sealy), 여백 에센셜 매트리스 · 다음 에디션에 다시 보여 줘요',
    );
    expect(watchSourceLine('2026-12-27')).toBe('출처: GenRank.com · 2026년 12월 27일 에디션');
  });
});

describe('watchNames', () => {
  it('keys every listed and text-only id of each question with the services listing it', () => {
    const names = watchNames(SITE_AUDIT_FIXTURE.questions);
    for (const label of SITE_AUDIT_FIXTURE.questions) {
      const question = names[label.questionSlug];
      expect(question).toBeDefined();
      for (const brand of label.brandSupport) {
        expect(question?.l[idKey(brand.entityId)]).toBe(brand.namedBy.length);
      }
      expect(question?.t).toEqual((label.namesInTextOnly ?? []).map(idKey));
    }
  });

  it('reads a stored merged or same-name id of a listed brand as listed', () => {
    const label = SITE_AUDIT_FIXTURE.questions.find((item) => item.brandSupport.length > 0);
    const brand = label?.brandSupport[0];
    if (label === undefined || brand === undefined) throw new Error('the fixture names no brand');
    const names = watchNames([
      {
        questionSlug: 'q',
        brandSupport: [brand],
        namesInTextOnly: ['ent-twin'],
        otherListIds: { [brand.entityId]: ['ent-merged', 'ent-twin'] },
      },
    ])['q'];
    if (names === undefined) throw new Error('no names for q');
    for (const entityId of ['ent-merged', 'ent-twin']) {
      expect(brandState({ entityId, name: brand.nameKo }, names)).toEqual({
        name: brand.nameKo,
        state: 'listed',
        services: brand.namedBy.length,
      });
    }
    expect(names.t).toEqual([]);
  });

  it('gives an id standing for two listed brands the larger count', () => {
    const label = SITE_AUDIT_FIXTURE.questions.find((item) => item.brandSupport.length > 0);
    const brand = label?.brandSupport[0];
    if (label === undefined || brand === undefined) throw new Error('the fixture names no brand');
    const one = { ...brand, entityId: 'ent-one', namedBy: ['s1'] };
    const two = { ...brand, entityId: 'ent-two', namedBy: ['s1', 's2'] };
    const names = watchNames([
      {
        questionSlug: 'q',
        brandSupport: [one, two],
        otherListIds: { 'ent-one': ['ent-shared'], 'ent-two': ['ent-shared'] },
      },
    ])['q'];
    expect(names?.l[idKey('ent-shared')]).toBe(2);
  });

  it('refuses a question where two ids share one key', () => {
    const label = SITE_AUDIT_FIXTURE.questions.find((item) => item.brandSupport.length > 0);
    const brand = label?.brandSupport[0];
    if (label === undefined || brand === undefined) throw new Error('the fixture names no brand');
    // Two ids with the same FNV-1a hash, found by search.
    expect(idKey('id-149599')).toBe(idKey('id-312382'));
    const clash = {
      ...label,
      brandSupport: [{ ...brand, entityId: 'id-149599' }],
      namesInTextOnly: ['id-312382'],
    };
    expect(() => watchNames([clash])).toThrow(/share one watch key/u);
  });

  it('reads brand states only over the kept weeks the derive searched', () => {
    expect(NAMES_WINDOW_WEEKS).toBe(CHANGE_TEST_WEEKS);
  });

  it('keeps the key to eight hex characters', () => {
    expect(idKey('5057aec4-7b7a-4e2e-a721-2ee0282d6ee7')).toMatch(/^[0-9a-f]{8}$/u);
    expect(idKey('a')).not.toBe(idKey('b'));
  });
});
