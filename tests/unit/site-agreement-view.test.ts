import { describe, expect, it } from 'vitest';
import type {
  AgreementRow,
  AuditLabelClass,
  AuditSource,
  QuestionAgreement,
  QuestionLabel,
} from '../../src/contracts/types.ts';
import {
  AGREE_JOIN_LIMIT,
  agreeFigure,
  agreeKey,
  agreeListHeading,
  agreementCardLines,
  agreementTitle,
  agreementLine,
  agreementSentence,
  agreementShortLine,
  brandClause,
  editionAgreementLine,
  groupedCount,
  servicesCount,
  sharedClause,
  sharedState,
} from '../../src/components/agreement-view.ts';
import { ZERO_CHECKS, hasZeroCheck } from '../../src/components/shared-zero-checks.ts';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import {
  askedName,
  assertChipsMatch,
  chipAgreement,
  chipAgreements,
  chipQuestion,
  firstChipAgreement,
  landingAgreement,
  landingChips,
  leadAgreement,
  matchesChip,
  namedAgreementLine,
} from '../../src/components/landing-result.ts';

const SURFACES = ['s/a', 's/b', 's/c', 's/d', 's/e', 's/f'];
const brand = (id: string, nameKo: string) => ({
  entityId: id,
  nameKo,
  genrankUrl: `https://www.genrank.com/ko-kr/e/${id}`,
});
const ACE = brand('ace', '에이스침대');
const ZINUS = brand('zinus', '지누스');

type RowSpec = { pages: string[]; names?: boolean; first?: ReturnType<typeof brand> | null };

/** A question with one row per spec in panel order; `d:` URLs are disclosed pages. */
function question(
  specs: RowSpec[],
  overrides: Partial<QuestionAgreement> = {},
): Pick<QuestionLabel, 'sources' | 'week' | 'questionSlug'> & { agreement: QuestionAgreement } {
  const classOf = (url: string): AuditLabelClass =>
    url.startsWith('d:') ? 'disclosed' : 'no_text_label';
  const rows: AgreementRow[] = specs.map((spec, index) => ({
    surfaceId: SURFACES[index] ?? `s/${String(index)}`,
    namesBrand: spec.names ?? true,
    firstBrand: spec.first === undefined ? ACE : spec.first,
    pages: spec.pages.map((url) => ({ url, labelClass: classOf(url) })),
  }));
  const urls = [...new Set(specs.flatMap((spec) => spec.pages))];
  const sources = urls.map(
    (url) =>
      ({
        url,
        twinUrls: [],
        domain: 'example.com',
        title: `제목 ${url}`,
        labelClass: classOf(url),
        citedBy: rows.filter((row) => row.pages.some((p) => p.url === url)).map((r) => r.surfaceId),
      }) as unknown as AuditSource,
  );
  const shared = sources.filter((source) => source.citedBy.length > 1).length;
  return {
    week: '2026-12-20',
    questionSlug: 'q-test',
    sources,
    agreement: {
      brand: ACE,
      surfaces: rows.filter((row) => row.namesBrand).map((row) => row.surfaceId),
      tiedBrands: [],
      rows,
      pages: urls.length,
      sharedPages: { k: shared, n: urls.length },
      possibleTwinPages: 0,
      disclosedPages: { k: urls.filter((u) => u.startsWith('d:')).length, n: urls.length },
      ...overrides,
    },
  };
}

describe('agreement copy', () => {
  it('names services with native numerals and all of them with 모두', () => {
    expect(servicesCount(5)).toBe('다섯 곳');
    expect(servicesCount(12)).toBe('12 곳');
    const five = question([
      { pages: ['a'] },
      { pages: ['b'] },
      { pages: ['c'], names: false, first: ZINUS },
      { pages: ['d'] },
      { pages: ['e'] },
      { pages: ['f'] },
    ]);
    expect(brandClause(five.agreement)).toBe('AI 다섯 곳이 에이스침대를 말했어요.');
    const six = question(SURFACES.map((_, i) => ({ pages: [`p${String(i)}`] })));
    expect(brandClause(six.agreement)).toBe('AI 여섯 곳이 모두 에이스침대를 말했어요.');
  });

  it('names every tied brand, and says 각각 when other services name them', () => {
    const base = question(SURFACES.map((_, i) => ({ pages: [`p${String(i)}`] })));
    const same = {
      ...base.agreement,
      tiedBrands: [
        { ...brand('cp', '쿠팡이츠'), surfaces: base.agreement.surfaces },
        { ...brand('yo', '요기요'), surfaces: base.agreement.surfaces },
      ],
    };
    expect(brandClause(same)).toBe('AI 여섯 곳이 모두 에이스침대·쿠팡이츠·요기요를 말했어요.');
    const five = { ...same, surfaces: SURFACES.slice(0, 5) };
    const other = {
      ...five,
      tiedBrands: [{ ...brand('sm', '시몬스'), surfaces: SURFACES.slice(1, 6) }],
    };
    expect(brandClause(other)).toBe('에이스침대·시몬스를 각각 AI 다섯 곳이 말했어요.');
  });

  it('prints a flat zero only with a hand check for the edition, slug and page count', () => {
    const label = question([{ pages: ['a', 'b'] }, { pages: ['c'] }]);
    const checks = [{ week: '2026-12-20', questionSlug: 'q-test', pages: 3 }];
    expect(sharedState(label, checks)).toEqual({ kind: 'checked_zero' });
    expect(sharedState(label, [])).toEqual({ kind: 'not_found' });
    expect(sharedState(label, [{ ...checks[0]!, pages: 4 }])).toEqual({ kind: 'not_found' });
    expect(sharedState(label, [{ ...checks[0]!, week: '2026-12-13' }])).toEqual({
      kind: 'not_found',
    });
    const twinned = { ...label, agreement: { ...label.agreement, possibleTwinPages: 1 } };
    expect(sharedState(twinned, checks)).toEqual({ kind: 'not_found' });
    expect(sharedClause({ kind: 'checked_zero' })).toBe(
      'AI 두 곳 이상이 함께 인용한 페이지는 0곳이에요.',
    );
    expect(sharedClause({ kind: 'not_found' })).toBe(
      'AI 두 곳 이상이 함께 인용한 페이지는 찾지 못했어요.',
    );
  });

  it('states a shared count above zero as a lower bound', () => {
    const label = question([{ pages: ['a', 'b'] }, { pages: ['a', 'c'] }]);
    const state = sharedState(label, ZERO_CHECKS);
    expect(state).toEqual({ kind: 'some', pages: 1 });
    expect(agreementSentence(label.agreement, state)).toEqual({
      brand: 'AI 두 곳이 모두 에이스침대를 말했어요.',
      pages: '인용한 페이지 3곳 중 AI 두 곳 이상이 함께 인용한 페이지는 최소 1곳이에요.',
    });
    expect(agreementLine(label.agreement, state)).toContain('말했어요. 인용한 페이지 3곳 중');
    expect(agreementCardLines(label.agreement, state)).toEqual([
      'AI 두 곳이 모두 에이스침대를 말했어요',
      '인용한 페이지 3곳 중 AI 두 곳 이상이 함께 인용한 페이지 최소 1곳',
    ]);
    expect(agreementCardLines(label.agreement, { kind: 'not_found' })[1]).toBe(
      '인용한 페이지 3곳 중 AI 두 곳 이상이 함께 인용한 페이지는 찾지 못함',
    );
  });

  it('writes the landing sentence short, with 지만 for no shared page and 고 for some', () => {
    const none = question([{ pages: ['a'] }, { pages: ['b'] }]);
    expect(agreementShortLine(none.agreement, { kind: 'checked_zero' })).toBe(
      'AI 두 곳이 모두 에이스침대를 말했지만, 두 곳 이상이 함께 인용한 페이지는 0곳이에요.',
    );
    expect(agreementShortLine(none.agreement, { kind: 'not_found' })).toBe(
      'AI 두 곳이 모두 에이스침대를 말했지만, 두 곳 이상이 함께 인용한 페이지는 찾지 못했어요.',
    );
    const some = question([{ pages: ['a', 'b'] }, { pages: ['a'] }]);
    expect(agreementShortLine(some.agreement, sharedState(some, []))).toBe(
      'AI 두 곳이 모두 에이스침대를 말했고, 두 곳 이상이 함께 인용한 페이지는 최소 1곳이에요.',
    );
    const empty = { ...none.agreement, pages: 0 };
    expect(agreementShortLine(empty, { kind: 'not_found' })).toBe(
      'AI 두 곳이 모두 에이스침대를 말했지만, 인용한 페이지는 없어요.',
    );
  });

  it('never prints a conclusion', () => {
    const label = question([{ pages: ['a'] }, { pages: ['a'] }]);
    const text = agreementLine(label.agreement, sharedState(label, []));
    for (const word of ['그래서', '믿을 만', '독립', '상관없']) expect(text).not.toContain(word);
  });

  it('writes the edition base rate with grouped digits and 최소', () => {
    expect(groupedCount(2463)).toBe('2,463');
    expect(editionAgreementLine(86, { pages: 2463, sharedPages: { k: 107, n: 2463 } })).toBe(
      '질문 86개에서 각각 센 인용한 페이지를 모두 더하면 2,463곳이고, 그중 같은 질문에서 AI 두 곳 이상이 함께 인용한 페이지가 최소 107곳이에요.',
    );
    expect(editionAgreementLine(2, { pages: 5, sharedPages: { k: 0, n: 5 } })).toContain(
      '찾지 못했어요',
    );
  });

  it('keys the disclosed count beside its tick and never as 0곳', () => {
    const label = question([{ pages: ['d:a', 'b'] }, { pages: ['d:a'] }]);
    expect(agreeKey(label.agreement, true).map((part) => part.text)).toEqual([
      '페이지 한 곳',
      '협찬·제휴 표시 최소 1곳',
      '함께 인용한 페이지',
    ]);
    const none = question([{ pages: ['a'] }, { pages: ['b'] }]);
    expect(agreeKey(none.agreement, false).map((part) => part.text)).toEqual([
      '페이지 한 곳',
      '협찬·제휴 표시 찾지 못함',
    ]);
    const many = { ...label.agreement, sharedPages: { k: 9, n: 20 } };
    expect(agreeKey(many, false).at(-1)?.text).toBe('함께 인용한 페이지 최소 9곳');
  });

  it('drops only the words before the tick unit on narrow phones', () => {
    const label = question([{ pages: ['d:a', 'b'] }, { pages: ['d:a'] }]);
    const parts = agreeKey(label.agreement, true);
    expect(parts.map((part) => [part.lead, part.text].filter(Boolean).join(' '))).toEqual([
      '눈금 하나는 페이지 한 곳',
      '협찬·제휴 표시 최소 1곳',
      '함께 인용한 페이지',
    ]);
    expect(parts.filter((part) => part.lead !== null).map((part) => part.kind)).toEqual(['tick']);
  });
});

describe('agreementTitle', () => {
  it('names the chip subject, the brand and the shared count with its lower bound', () => {
    const label = question([{ pages: ['a', 'b'] }, { pages: ['a'] }]);
    expect(agreementTitle('매트리스', label.agreement, sharedState(label, []))).toBe(
      '매트리스 질문에서 AI 두 곳이 모두 에이스침대를 말했어요 · 인용한 페이지 2곳 중 함께 인용한 페이지 최소 1곳',
    );
    expect(agreementTitle('매트리스', label.agreement, { kind: 'checked_zero' })).toMatch(
      /함께 인용한 페이지 0곳$/u,
    );
  });
});

describe('agreeListHeading', () => {
  it('prints the first brand once, whether or not the row names the agreed brand', () => {
    const label = question([
      { pages: ['a'], names: true, first: ZINUS },
      { pages: ['a', 'b'], names: false, first: ZINUS },
      { pages: [], names: false, first: null },
      { pages: ['c'] },
    ]);
    const headings = agreeFigure(label, []).rows.map((row) => {
      const heading = agreeListHeading(row);
      return [heading.pages, heading.firstBrand].filter(Boolean).join(' · ');
    });
    for (const text of headings) {
      expect(text.split('먼저 말한 브랜드').length, text).toBeLessThanOrEqual(2);
    }
    expect(headings[0]).toContain('먼저 말한 브랜드 지누스');
    expect(headings[1]).toContain('먼저 말한 브랜드 지누스');
    expect(headings[2]).not.toContain('먼저 말한 브랜드');
    expect(headings[3]).not.toContain('먼저 말한 브랜드');
  });
});

describe('agreeFigure', () => {
  it('puts shared pages in reserved slots so no join crosses a tick of a row between', () => {
    const label = question([
      { pages: ['x', 'a1', 'a2'] },
      { pages: ['b1', 'b2', 'b3'] },
      { pages: ['x', 'y'] },
      { pages: [], names: false, first: null },
      { pages: ['y', 'd:e1'] },
    ]);
    const figure = agreeFigure(label, []);
    expect(figure.drawsJoins).toBe(true);
    expect(figure.sharedPages).toBe(label.agreement.sharedPages.k);
    expect(figure.joins).toEqual([
      { col: 0, fromRow: 0, toRow: 2 },
      { col: 1, fromRow: 2, toRow: 4 },
    ]);
    for (const join of figure.joins) {
      for (let row = join.fromRow + 1; row < join.toRow; row += 1) {
        expect(figure.ticks.some((t) => t.row === row && t.col === join.col)).toBe(false);
      }
    }
    expect(figure.ticks.filter((t) => t.row === 1).map((t) => t.col)).toEqual([2, 3, 4]);
    expect(figure.ticks.find((t) => t.row === 4 && t.col === 2)?.isDisclosed).toBe(true);
    expect(figure.rows.map((row) => row.pages.length)).toEqual([3, 3, 2, 0, 2]);
    expect(figure.rows[3]?.brand).toBeNull();
    expect(figure.rows[3]?.spoken).toBe('에이스침대를 말하지 않음. 인용한 페이지 없음.');
    expect(figure.columns).toBe(5);
  });

  it('draws no joins above the limit and packs every row', () => {
    const shared = Array.from({ length: AGREE_JOIN_LIMIT + 1 }, (_, i) => `s${String(i)}`);
    const label = question([{ pages: shared }, { pages: [...shared, 'z'] }]);
    const figure = agreeFigure(label, []);
    expect(figure.drawsJoins).toBe(false);
    expect(figure.joins).toEqual([]);
    expect(figure.sharedPages).toBe(AGREE_JOIN_LIMIT + 1);
    expect(figure.ticks.filter((t) => t.row === 1).map((t) => t.col)).toEqual(
      Array.from({ length: AGREE_JOIN_LIMIT + 2 }, (_, i) => i),
    );
  });

  it('counts a twin URL as its source page', () => {
    const label = question([{ pages: ['a'] }, { pages: ['a-twin'] }]);
    const sources = [{ ...label.sources[0]!, twinUrls: ['a-twin'], citedBy: SURFACES.slice(0, 2) }];
    const figure = agreeFigure({ ...label, sources }, []);
    expect(figure.sharedPages).toBe(1);
    expect(figure.joins).toEqual([{ col: 0, fromRow: 0, toRow: 1 }]);
  });

  it('reads each row aloud with its first brand, pages, disclosed and shared counts', () => {
    const label = question([
      { pages: ['d:a', 'x'], first: ZINUS },
      { pages: ['x'], names: false, first: ZINUS },
    ]);
    const [first, second] = agreeFigure(label, []).rows;
    expect(first?.firstBrand).toBe('지누스');
    expect(first?.spoken).toBe(
      '에이스침대를 말함, 먼저 말한 브랜드 지누스. 인용한 페이지 2곳, 최소 1곳에 협찬·제휴 표시, 다른 AI와 함께 인용한 페이지 최소 1곳.',
    );
    expect(second?.brand).toBe('지누스');
    expect(second?.namesBrand).toBe(false);
  });

  it('shows the tied brands a row names beside the agreed brand, as the sentence names them', () => {
    const HACKERS = brand('hk', '해커스공무원');
    const label = question([
      { pages: ['a'], first: HACKERS },
      { pages: ['b'], first: HACKERS },
      { pages: ['c'], names: false, first: ZINUS },
    ]);
    const tied = {
      ...label,
      agreement: {
        ...label.agreement,
        tiedBrands: [{ ...HACKERS, surfaces: SURFACES.slice(0, 1) }],
      },
    };
    const [first, second, third] = agreeFigure(tied, []).rows;
    expect(first?.brand).toBe('에이스침대·해커스공무원');
    expect(first?.firstBrand).toBeNull();
    expect(first?.spoken).toBe('에이스침대·해커스공무원을 말함. 인용한 페이지 1곳.');
    expect(second?.brand).toBe('에이스침대');
    expect(second?.firstBrand).toBe('해커스공무원');
    expect(third?.brand).toBe('지누스');
  });
});

describe('hand-check record', () => {
  it('covers the five hand-checked zeros of the 2026-12-20 edition', () => {
    expect(ZERO_CHECKS.filter((check) => check.week === '2026-12-20')).toHaveLength(5);
    expect(
      hasZeroCheck(ZERO_CHECKS, {
        week: '2026-12-20',
        questionSlug: 'home-mattresses-best-spring',
        pages: 41,
      }),
    ).toBe(true);
  });
});

describe('chip questions', () => {
  it('matches a question to its chip name and leaves full category names alone', () => {
    expect(matchesChip('services-food', '가장 좋은 음식 배달 서비스는?')).toBe(false);
    expect(matchesChip('services-food', '가성비 좋은 밀키트 서비스는?')).toBe(true);
    expect(matchesChip('places-cafes', '아무 질문')).toBe(true);
  });

  it('picks the chip question with a disclosed page, a pair first, never only for an agreement', () => {
    const base = SITE_AUDIT_FIXTURE.questions[0]!;
    const pair = SITE_AUDIT_FIXTURE.questions.flatMap((label) => label.pairs)[0]!;
    const make = (slug: string, text: string, disclosed: number, pairJaccard: number | null) => ({
      ...base,
      categoryKey: 'services-food',
      questionSlug: slug,
      questionText: text,
      counts: { ...base.counts, disclosedPages: { k: disclosed, n: 30 } },
      pairs:
        pairJaccard === null
          ? []
          : [
              {
                ...pair,
                pageDisclosed: true,
                jaccard: pairJaccard,
              },
            ],
    });
    const delivery = make('delivery', '가장 좋은 음식 배달 서비스는?', 9, 0.9);
    const kitNone = make('kit-none', '밀키트 추천해 줘', 0, null);
    const kitMany = make('kit-many', '밀키트 어디가 좋아?', 7, null);
    const kitPair = make('kit-pair', '가성비 좋은 밀키트 서비스는?', 2, 0.6);
    const pick = (questions: QuestionLabel[]) =>
      chipQuestion({ questions }, 'services-food')?.questionSlug;
    expect(pick([delivery, kitNone, kitMany, kitPair])).toBe('kit-pair');
    expect(pick([delivery, kitNone, kitMany])).toBe('kit-many');
    // A question without any disclosed page never stands for a chip, agreement or not.
    expect(pick([delivery, kitNone])).toBeUndefined();
  });

  it('shows an agreement on the landing only without possible twin pages', () => {
    const label = question([{ pages: ['a'] }, { pages: ['b'] }]);
    expect(landingAgreement(label)).toBe(label.agreement);
    const twinned = { ...label.agreement, possibleTwinPages: 1 };
    expect(landingAgreement({ agreement: twinned })).toBeNull();
    expect(landingAgreement({ agreement: null })).toBeNull();
  });

  it("leads the landing's title with the first chip category's agreement question", () => {
    const chip = landingChips(SITE_AUDIT_FIXTURE)[0];
    const lead = leadAgreement(SITE_AUDIT_FIXTURE);
    const category = SITE_AUDIT_FIXTURE.categories.find(
      (item) => item.categoryKey === chip?.categoryKey,
    );
    expect(lead?.chip.categoryKey).toBe(chip?.categoryKey);
    expect(lead?.label.questionSlug).toBe(category?.agreementQuestionSlug);
  });

  it('leaves a chip off when no question of its category is about its name', () => {
    const offTopic = {
      ...SITE_AUDIT_FIXTURE,
      questions: SITE_AUDIT_FIXTURE.questions.map((label) =>
        label.categoryKey === 'products-home-mattresses'
          ? { ...label, questionText: '가장 좋은 침구 브랜드는?' }
          : label,
      ),
    };
    expect(
      SITE_AUDIT_FIXTURE.questions.some((q) => q.categoryKey === 'products-home-mattresses'),
    ).toBe(true);
    expect(chipQuestion(offTopic, 'products-home-mattresses')).toBeUndefined();
    const chips = landingChips(offTopic);
    expect(chips.map((chip) => chip.categoryKey)).not.toContain('products-home-mattresses');
    expect(chips.map((chip) => chip.categoryKey)).toEqual(
      landingChips(SITE_AUDIT_FIXTURE)
        .map((chip) => chip.categoryKey)
        .filter((key) => key !== 'products-home-mattresses'),
    );
  });

  it('fails the build when a chip shows a question about something else', () => {
    const chips = landingChips(SITE_AUDIT_FIXTURE);
    expect(() => {
      assertChipsMatch(chips);
    }).not.toThrow();
    const wrong = chips.map((chip) => ({
      ...chip,
      categoryKey: 'services-food',
      question: { ...chip.question, questionText: '가장 좋은 음식 배달 서비스는?' },
    }));
    expect(() => {
      assertChipsMatch(wrong);
    }).toThrow(/does not match its chip name/);
  });
});

describe('chip agreement', () => {
  const base = SITE_AUDIT_FIXTURE.questions[0]!;
  const agreement = question([{ pages: ['a', 'd:b'] }, { pages: ['a'] }]).agreement;
  const make = (
    slug: string,
    text: string,
    shown: QuestionAgreement | null = agreement,
  ): QuestionLabel => ({
    ...base,
    categoryKey: 'products-home-mattresses',
    questionSlug: slug,
    questionText: text,
    agreement: shown,
  });
  const withDisclosed = (label: QuestionLabel, k: number): QuestionLabel => ({
    ...label,
    counts: { ...label.counts, disclosedPages: { ...label.counts.disclosedPages, k } },
  });
  const chosen = make('affordable', '가성비 좋은 매트리스는?');
  const spring = make('spring', '스프링 매트리스 좋은 브랜드 추천해 줘');
  const bedding = make('bedding', '가장 좋은 침구 브랜드는?');
  const auditWith = (agreementSlug: string | null, questions: QuestionLabel[]) => ({
    questions,
    categories: [
      {
        ...SITE_AUDIT_FIXTURE.categories[0]!,
        categoryKey: 'products-home-mattresses',
        agreementQuestionSlug: agreementSlug,
      },
    ],
  });
  const chip = { categoryKey: 'products-home-mattresses', question: chosen };

  it("uses the category's agreement question on the first chip when it differs from the chip's", () => {
    const shown = firstChipAgreement(auditWith('spring', [chosen, spring]), chip);
    expect(shown?.label.questionSlug).toBe('spring');
    expect(shown?.asked).toBe('스프링 매트리스');
  });

  it("keeps the chip's own question when the category's is the same, missing or off the chip", () => {
    for (const audit of [
      auditWith('affordable', [chosen, spring]),
      auditWith(null, [chosen, spring]),
      auditWith('gone', [chosen, spring]),
      auditWith('bedding', [chosen, bedding]),
    ]) {
      const shown = firstChipAgreement(audit, chip);
      expect(shown?.label.questionSlug).toBe('affordable');
      expect(shown?.asked).toBeNull();
    }
  });

  it("falls back to the chip's own question when the category's cannot be shown", () => {
    const twinned = make('spring', spring.questionText, { ...agreement, possibleTwinPages: 1 });
    expect(firstChipAgreement(auditWith('spring', [chosen, twinned]), chip)?.asked).toBeNull();
    const silent = { ...chip, question: make('affordable', chosen.questionText, null) };
    expect(
      firstChipAgreement(auditWith('affordable', [silent.question, spring]), silent),
    ).toBeNull();
  });

  it("falls back to the chip's own question when the category's cites no disclosed page", () => {
    const undisclosed = withDisclosed(spring, 0);
    const shown = firstChipAgreement(auditWith('spring', [chosen, undisclosed]), chip);
    expect(shown?.label.questionSlug).toBe('affordable');
    expect(shown?.asked).toBeNull();
  });

  it("shows every chip after the first its own question's agreement", () => {
    const audit = auditWith('spring', [chosen, spring]);
    const chips = [
      { ...chip, name: '매트리스', nameKo: '매트리스' },
      { ...chip, name: '매트리스', nameKo: '매트리스' },
    ];
    const [first, second] = chipAgreements(audit, chips);
    expect(first?.label.questionSlug).toBe('spring');
    expect(second?.label.questionSlug).toBe('affordable');
    expect(second?.asked).toBeNull();
    expect(chipAgreement(chip)?.label.questionSlug).toBe('affordable');
  });

  it("leads the title with the agreement the first chip's result shows, whichever it is", () => {
    const fixtureChip = landingChips(SITE_AUDIT_FIXTURE)[0];
    if (fixtureChip === undefined) throw new Error('the fixture has a chip');
    const other = {
      ...withDisclosed(fixtureChip.question, 3),
      questionSlug: 'zz-spring',
      questionText: '스프링 매트리스 좋은 브랜드 추천해 줘',
      pairs: [],
    };
    const withCategoryQuestion = (featured: QuestionLabel) => ({
      ...SITE_AUDIT_FIXTURE,
      questions: [...SITE_AUDIT_FIXTURE.questions, featured],
      categories: SITE_AUDIT_FIXTURE.categories.map((category) =>
        category.categoryKey === fixtureChip.categoryKey
          ? { ...category, agreementQuestionSlug: featured.questionSlug }
          : category,
      ),
    });
    for (const [featured, expected] of [
      [other, 'zz-spring'],
      [withDisclosed(other, 0), fixtureChip.question.questionSlug],
    ] as const) {
      const audit = withCategoryQuestion(featured);
      const chips = landingChips(audit);
      expect(chips[0]?.question.questionSlug).toBe(fixtureChip.question.questionSlug);
      const shown = chipAgreements(audit, chips)[0];
      expect(shown?.label.questionSlug).toBe(expected);
      expect(leadAgreement(audit)?.label.questionSlug).toBe(shown?.label.questionSlug);
    }
  });

  it('names the question by its words up to the chip subject', () => {
    expect(askedName('products-home-mattresses', '스프링 매트리스 좋은 브랜드 추천해 줘')).toBe(
      '스프링 매트리스',
    );
    expect(
      askedName('services-education-home-learning', '중학생 스마트 학습 프로그램 추천해 줘'),
    ).toBe('중학생 스마트 학습');
    expect(askedName('services-education-online', '공무원 인강 어디가 좋아?')).toBe('공무원 인강');
    expect(askedName('products-home-mattresses', '매트리스')).toBe('매트리스');
    expect(askedName('places-cafes', '분위기 좋은 카페 추천해 줘')).toBe(
      '분위기 좋은 카페 추천해 줘',
    );
  });

  it('drops a particle and the question mark after the subject word', () => {
    expect(askedName('services-education-online', '인강은 뭐가 좋아?')).toBe('인강');
    expect(askedName('products-home-mattresses', '가성비 좋은 매트리스는?')).toBe(
      '가성비 좋은 매트리스',
    );
    expect(askedName('services-education-home-learning', '유아 학습지 추천해 줘')).toBe(
      '유아 학습지',
    );
    expect(askedName('services-education-online', '온라인 강의')).toBe('온라인 강의');
    expect(askedName('places-cafes', '분위기 좋은 카페는?')).toBe('분위기 좋은 카페는');
    for (const text of ['인강은 뭐가 좋아?', '가성비 좋은 매트리스는?', '매트리스?']) {
      expect(askedName('products-home-mattresses', text)).not.toContain('?');
    }
  });

  it("leads the agreement sentence with the question only when it is not the chip's", () => {
    const line = 'AI 다섯 곳이 에이스침대를 말했지만, 두 곳 이상이 함께 인용한 페이지는 0곳이에요.';
    expect(namedAgreementLine('스프링 매트리스', line)).toBe(
      '스프링 매트리스 질문에서는 AI 다섯 곳이 에이스침대를 말했지만, 두 곳 이상이 함께 인용한 페이지는 0곳이에요.',
    );
    expect(namedAgreementLine(null, line)).toBe(line);
  });
});
