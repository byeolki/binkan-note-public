import { describe, expect, it } from 'vitest';
import type { BrandSupport, OwnCitedRow, QuestionLabel } from '@contracts/types.ts';
import { graphemeCount } from '../../src/components/landing-result.ts';
import { LANDING_ONE_LIST_MAX_CHARS } from '../../src/components/one-list-view.ts';
import {
  aboutOwnCitedTotals,
  brandOwnCitedLine,
  chipOwnCited,
  landingOwnCitedDescriptions,
  landingOwnCitedLine,
  landingOwnCitedText,
  landingOwnCitedTitle,
  onlyWithOwnSite,
  type OwnCitedPick,
} from '../../src/components/own-cited-view.ts';

const MATTRESS = 'products-home-mattresses';
const BACK_PAIN = '허리가 안 좋은 사람에게 좋은 매트리스 브랜드는?';

/** The counts of the 12-20 edition's first-screen row. */
const ROW: OwnCitedRow = {
  entityId: 'e50b22c0-5ba5-41f6-95df-2b6fc8a141c7',
  host: '3boon1.com',
  both: 18,
  namedOnly: 0,
  citedOnly: 1,
  neither: 29,
  bothNow: 2,
  urlsNow: ['https://blog.3boon1.com/mattress-guide-for-back-pain'],
};

function brand(entityId: string, nameKo: string): BrandSupport {
  return {
    entityId,
    nameKo,
    genrankUrl: `https://www.genrank.com/ko-kr/e/${entityId}`,
    namedBy: ['openai/gpt'],
    counts: { named: 0, disclosed: 0, own: 0, otherBrand: 0, noTextLabel: 0, notRead: 0 },
    pages: [],
    allNamingPagesDisclosedOrOwn: false,
  };
}

function label(
  slug: string,
  text: string,
  rows: OwnCitedRow[],
  brands: BrandSupport[],
  categoryKey = MATTRESS,
): QuestionLabel {
  return {
    questionSlug: slug,
    questionText: text,
    categoryKey,
    brandSupport: brands,
    ownCited: { weeks: 8, rows },
  } as unknown as QuestionLabel;
}

function pick(
  overrides: Partial<OwnCitedRow> = {},
  name = '삼분의일',
  text = BACK_PAIN,
): OwnCitedPick {
  return {
    question: {
      questionSlug: 'mattress-brands-back-pain',
      questionText: text,
      brandSupport: [brand(ROW.entityId, name)],
    },
    row: { ...ROW, ...overrides },
    name,
    weeks: 8,
  };
}

describe('onlyWithOwnSite', () => {
  it('passes the first-screen row', () => {
    expect(onlyWithOwnSite(ROW)).toBe(true);
  });

  it.each([
    ['namedOnly = 1', { namedOnly: 1 }],
    ['both = 4', { both: 4 }],
    ['neither = 4', { neither: 4 }],
    ['bothNow = 0', { bothNow: 0 }],
  ])('fails for %s', (_name, overrides) => {
    expect(onlyWithOwnSite({ ...ROW, ...overrides })).toBe(false);
  });
});

describe('landingOwnCitedLine', () => {
  it('writes the full sentence within the one-list line length', () => {
    const line = landingOwnCitedLine(pick());
    expect(line).not.toBeNull();
    if (line === null) return;
    const text = landingOwnCitedText(line);
    expect(text).toBe(
      "'허리가 안 좋은 사람에게 좋은 매트리스 브랜드는?'에 8주간 삼분의일이 나온 답변 18개 모두 삼분의일 사이트를 인용했고 인용 안 한 29개엔 없었어요 (보기) 자체 계산",
    );
    expect(graphemeCount(text)).toBeLessThanOrEqual(LANDING_ONE_LIST_MAX_CHARS);
    expect(line.href).toBe('/q/mattress-brands-back-pain/#b=e50b22c0');
  });

  it('takes 가 after a name ending in a vowel', () => {
    const line = landingOwnCitedLine(pick({}, '룸핏매트', '퀸 사이즈 매트리스 크기 알려줘'));
    expect(line?.lead).toContain('8주간 룸핏매트가 나온 답변 18개 모두 룸핏매트 사이트를 인용했고');
  });

  it('drops the count of answers not citing the site when the full sentence is too long', () => {
    const text = '허리가 안 좋고 옆으로 누워 자는 사람에게 좋은 매트리스 브랜드는?';
    const line = landingOwnCitedLine(pick({}, '삼분의일', text));
    expect(line?.lead).toBe(
      `'${text}'에 8주간 삼분의일이 나온 답변 18개 모두 삼분의일 사이트를 인용했어요`,
    );
    expect(graphemeCount(landingOwnCitedText(line ?? { lead: '' }))).toBeLessThanOrEqual(
      LANDING_ONE_LIST_MAX_CHARS,
    );
  });

  it('gives no line when even the short sentence is too long', () => {
    const text =
      '허리가 안 좋고 옆으로 누워 자는 데다 더위도 많이 타는 사람에게 좋은 매트리스 브랜드는 어디인가요?';
    expect(landingOwnCitedLine(pick({}, '삼분의일', text))).toBeNull();
  });

  it('gives no line without a pick', () => {
    expect(landingOwnCitedLine(undefined)).toBeNull();
  });

  it('writes the title and the descriptions from the same counts', () => {
    expect(landingOwnCitedTitle(pick())).toBe(
      '한 질문에 8주간 삼분의일이 나온 AI 답변 18개, 모두 삼분의일 사이트를 인용했어요',
    );
    const [long, short] = landingOwnCitedDescriptions(pick());
    expect(long).toContain('인용 안 한 29개엔 없었어요(자체 계산). 출처: GenRank.com');
    expect(short).toContain('사이트를 인용했어요(자체 계산). 출처: GenRank.com');
  });
});

describe('chipOwnCited', () => {
  const sambun = brand(ROW.entityId, '삼분의일');
  const other = { ...ROW, entityId: 'other-id', both: 30 };

  it('picks the passing row with the most answers citing the site', () => {
    const questions = [
      label('a-question', '토퍼 매트리스 추천해 줘', [{ ...ROW, both: 6 }], [sambun]),
      label('mattress-brands-back-pain', BACK_PAIN, [ROW], [sambun]),
    ];
    expect(chipOwnCited(questions, MATTRESS)?.question.questionSlug).toBe(
      'mattress-brands-back-pain',
    );
  });

  it('skips a question not about the chip name, another category and a failing row', () => {
    const questions = [
      label('bed-frame', '침대 프레임 추천해 줘', [other], [brand('other-id', '다른곳')]),
      label('q-other-category', '매트리스 렌탈', [other], [brand('other-id', '다른곳')], 'x'),
      label(
        'failing',
        '매트리스 추천',
        [{ ...other, namedOnly: 1 }],
        [brand('other-id', '다른곳')],
      ),
      label('mattress-brands-back-pain', BACK_PAIN, [ROW], [sambun]),
    ];
    expect(chipOwnCited(questions, MATTRESS)?.row.entityId).toBe(ROW.entityId);
  });

  it('skips a row whose company has no brand row on the question', () => {
    expect(chipOwnCited([label('m', BACK_PAIN, [ROW], [])], MATTRESS)).toBeUndefined();
  });

  it('breaks a tie by question slug', () => {
    const questions = [
      label('b-slug', BACK_PAIN, [ROW], [sambun]),
      label('a-slug', BACK_PAIN, [ROW], [sambun]),
    ];
    expect(chipOwnCited(questions, MATTRESS)?.question.questionSlug).toBe('a-slug');
  });
});

describe('brandOwnCitedLine and the method totals', () => {
  it('writes the brand row line with the company host', () => {
    expect(brandOwnCitedLine(pick())).toBe(
      '8주간 삼분의일이 나온 답변 18개 모두 삼분의일 사이트(3boon1.com)를 인용 · 인용 안 한 답변 29개엔 없음',
    );
  });

  it('writes no brand row line for a failing row', () => {
    expect(brandOwnCitedLine(pick({ namedOnly: 1 }))).toBeNull();
  });

  it('writes the edition totals with grouped counts', () => {
    expect(
      aboutOwnCitedTotals(
        { weeks: 8, both: 1265, namedOnly: 4907, citedOnly: 130, neither: 5188 },
        '12월 20일',
      ),
    ).toBe(
      '12월 20일 에디션까지 8주: 회사 사이트를 인용한 답변 1,395개 중 1,265개에 그 회사 이름이 나왔고, 인용하지 않은 답변 10,095개 중에서는 4,907개였어요 (자체 계산).',
    );
  });
});
