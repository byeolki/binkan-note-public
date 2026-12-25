import { describe, expect, it } from 'vitest';
import {
  agreementQuestionSlug,
  agreementTotals,
  questionAgreement,
  registrableHost,
  type AgreementAnswer,
  type AgreementInputs,
} from '../../src/analysis/agreement.ts';
import type { AuditLabelClass, AuditSource } from '@contracts/types.ts';

const SURFACES = ['openai/gpt', 'naver/briefing', 'anthropic/claude', 'google/gemini'] as const;
const [GPT, BRIEFING, CLAUDE, GEMINI] = SURFACES;

const NAMES: Readonly<Record<string, string>> = {
  'ent-hyundai': '현대해상',
  'ent-db': 'DB손해보험',
  'ent-kb': 'KB손보',
  'ent-ace': '에이스침대',
  'ent-simmons': '시몬스',
  'ent-old-ace': '에이스침대',
};

/** An answer naming `brands` in that position order, citing `urls` with the given titles. */
function answer(
  surfaceId: string,
  brands: readonly string[],
  urls: readonly string[],
  titles: readonly (string | null)[] = [],
) {
  return {
    surfaceId,
    entities: brands.map((id, i) => ({ id, role: 'answer', rank: i + 1 })),
    citedUrls: urls,
    citationTitles: urls.map((_, i) => titles[i] ?? null),
  } satisfies AgreementAnswer;
}

function brand(id: string) {
  return {
    entityId: id,
    nameKo: NAMES[id] ?? id,
    genrankUrl: `https://www.genrank.com/ko-kr/e/${id}`,
  };
}

/** Sources for every URL the answers cite, in first-cited order, as site-audit builds them. */
function sourcesOf(
  answers: readonly AgreementAnswer[],
  classes: Readonly<Record<string, AuditLabelClass>> = {},
): Pick<AuditSource, 'url' | 'twinUrls' | 'title' | 'labelClass' | 'citedBy'>[] {
  const citedBy = new Map<string, string[]>();
  for (const { surfaceId, citedUrls } of answers) {
    for (const url of citedUrls) citedBy.set(url, [...(citedBy.get(url) ?? []), surfaceId]);
  }
  return [...citedBy].map(([url, surfaces]) => ({
    url,
    twinUrls: [],
    title: null,
    labelClass: classes[url] ?? 'no_text_label',
    citedBy: surfaces,
  }));
}

function inputs(
  answers: readonly AgreementAnswer[],
  options: {
    ranks?: Readonly<Record<string, number>>;
    classes?: Readonly<Record<string, AuditLabelClass>>;
    keepers?: Readonly<Record<string, string>>;
  } = {},
): AgreementInputs {
  return {
    answers,
    sources: sourcesOf(answers, options.classes),
    keeperOf: (id) => options.keepers?.[id] ?? id,
    rankOf: (id) => options.ranks?.[id] ?? null,
    brandRef: (id) => ({
      nameKo: NAMES[id] ?? id,
      genrankUrl: `https://www.genrank.com/ko-kr/e/${id}`,
    }),
  };
}

describe('questionAgreement', () => {
  it('counts no shared page when the agreeing answers cite different pages', () => {
    const answers = [
      answer(GPT, ['ent-ace'], ['https://a.example/1', 'https://a.example/2']),
      answer(BRIEFING, ['ent-ace', 'ent-simmons'], ['https://b.example/1']),
      answer(CLAUDE, ['ent-simmons'], []),
      answer(GEMINI, ['ent-ace'], ['https://c.example/1', 'https://c.example/2']),
    ];
    const agreement = questionAgreement(
      inputs(answers, { classes: { 'https://a.example/2': 'disclosed' } }),
    );
    expect(agreement).toEqual({
      brand: {
        entityId: 'ent-ace',
        nameKo: '에이스침대',
        genrankUrl: 'https://www.genrank.com/ko-kr/e/ent-ace',
      },
      surfaces: [GPT, BRIEFING, GEMINI],
      tiedBrands: [],
      rows: [
        {
          surfaceId: GPT,
          namesBrand: true,
          firstBrand: brand('ent-ace'),
          pages: [
            { url: 'https://a.example/1', labelClass: 'no_text_label' },
            { url: 'https://a.example/2', labelClass: 'disclosed' },
          ],
        },
        {
          surfaceId: BRIEFING,
          namesBrand: true,
          firstBrand: brand('ent-ace'),
          pages: [{ url: 'https://b.example/1', labelClass: 'no_text_label' }],
        },
        { surfaceId: CLAUDE, namesBrand: false, firstBrand: brand('ent-simmons'), pages: [] },
        {
          surfaceId: GEMINI,
          namesBrand: true,
          firstBrand: brand('ent-ace'),
          pages: [
            { url: 'https://c.example/1', labelClass: 'no_text_label' },
            { url: 'https://c.example/2', labelClass: 'no_text_label' },
          ],
        },
      ],
      pages: 5,
      sharedPages: { k: 0, n: 5 },
      possibleTwinPages: 0,
      disclosedPages: { k: 1, n: 5 },
    });
  });

  it('counts a page once and as shared when two surfaces cite it', () => {
    const shared = 'https://blog.example/shared';
    const answers = [
      answer(GPT, ['ent-ace'], [shared, 'https://a.example/1']),
      answer(CLAUDE, ['ent-ace'], ['https://b.example/1', shared]),
      answer(GEMINI, ['ent-ace'], [shared]),
    ];
    const agreement = questionAgreement(inputs(answers, { classes: { [shared]: 'disclosed' } }));
    expect(agreement?.pages).toBe(3);
    expect(agreement?.sharedPages).toEqual({ k: 1, n: 3 });
    expect(agreement?.disclosedPages).toEqual({ k: 1, n: 3 });
  });

  it('counts twin URLs of one page cited by two surfaces as one shared page', () => {
    // The 어린이보험 case: ChatGPT and 네이버 AI탭 cite one kbinsure page under two paths.
    const page = 'https://www.kbinsure.co.kr/CG302010001.ec';
    const twin = 'https://www.kbinsure.co.kr/ceo/CG302010001.ec';
    const answers = [
      answer(GPT, ['ent-kb'], [twin, 'https://a.example/1']),
      answer(BRIEFING, ['ent-kb'], [page]),
      answer(CLAUDE, ['ent-kb'], ['https://b.example/1']),
    ];
    const sources = [
      {
        url: twin,
        twinUrls: [page],
        title: null,
        labelClass: 'disclosed' as const,
        citedBy: [GPT, BRIEFING],
      },
      {
        url: 'https://a.example/1',
        twinUrls: [],
        title: null,
        labelClass: 'no_text_label' as const,
        citedBy: [GPT],
      },
      {
        url: 'https://b.example/1',
        twinUrls: [],
        title: null,
        labelClass: 'no_text_label' as const,
        citedBy: [CLAUDE],
      },
    ];
    const agreement = questionAgreement({ ...inputs(answers), sources });
    expect(agreement?.pages).toBe(3);
    expect(agreement?.sharedPages).toEqual({ k: 1, n: 3 });
    expect(agreement?.disclosedPages).toEqual({ k: 1, n: 3 });
    expect(agreement?.rows.map((row) => row.pages)).toEqual([
      [
        { url: twin, labelClass: 'disclosed' },
        { url: 'https://a.example/1', labelClass: 'no_text_label' },
      ],
      [{ url: page, labelClass: 'disclosed' }],
      [{ url: 'https://b.example/1', labelClass: 'no_text_label' }],
    ]);
  });

  it('carries every brand tied at the top surface count, in tie order', () => {
    const answers = [
      answer(GPT, ['ent-kb', 'ent-db', 'ent-hyundai'], []),
      answer(BRIEFING, ['ent-hyundai', 'ent-kb', 'ent-db', 'ent-ace'], []),
      answer(CLAUDE, ['ent-db', 'ent-hyundai', 'ent-kb'], []),
      answer(GEMINI, ['ent-ace'], []),
    ];
    const agreement = questionAgreement(
      inputs(answers, { ranks: { 'ent-hyundai': 1, 'ent-kb': 4, 'ent-db': 2 } }),
    );
    expect(agreement?.brand).toEqual(brand('ent-hyundai'));
    expect(agreement?.surfaces).toEqual([GPT, BRIEFING, CLAUDE]);
    expect(agreement?.tiedBrands).toEqual([
      { ...brand('ent-db'), surfaces: [GPT, BRIEFING, CLAUDE] },
      { ...brand('ent-kb'), surfaces: [GPT, BRIEFING, CLAUDE] },
    ]);
  });

  it('gives each row its first-named brand by position, even when it is not the agreed brand', () => {
    const answers: AgreementAnswer[] = [
      answer(GPT, ['ent-ace'], []),
      {
        surfaceId: CLAUDE,
        entities: [
          { id: 'ent-ace', role: 'answer', rank: 3 },
          { id: 'ent-db', role: 'observed', rank: 1 },
          { id: 'ent-old-simmons', role: 'answer', rank: 2 },
        ],
        citedUrls: [],
        citationTitles: [],
      },
      answer(GEMINI, ['ent-ace'], []),
      answer(BRIEFING, ['ent-db', 'ent-simmons'], []),
      answer('google/overview', [], []),
    ];
    const agreement = questionAgreement(
      inputs(answers, { keepers: { 'ent-old-simmons': 'ent-simmons' } }),
    );
    expect(agreement?.brand.entityId).toBe('ent-ace');
    expect(
      agreement?.rows.map((row) => [
        row.surfaceId,
        row.namesBrand,
        row.firstBrand?.entityId ?? null,
      ]),
    ).toEqual([
      [GPT, true, 'ent-ace'],
      [CLAUDE, true, 'ent-simmons'],
      [GEMINI, true, 'ent-ace'],
      [BRIEFING, false, 'ent-db'],
      ['google/overview', false, null],
    ]);
  });

  it('breaks a tie of brands named by every surface by GenRank rank, then by name', () => {
    // The 어린이보험 case: every answer names both 현대해상 and DB손해보험.
    const answers = SURFACES.map((surfaceId, i) =>
      answer(surfaceId, i % 2 === 0 ? ['ent-db', 'ent-hyundai'] : ['ent-hyundai', 'ent-db'], [
        `https://page.example/${String(i)}`,
      ]),
    );
    const ranked = questionAgreement(inputs(answers, { ranks: { 'ent-db': 3, 'ent-hyundai': 1 } }));
    expect(ranked?.brand.nameKo).toBe('현대해상');
    expect(ranked?.surfaces).toEqual([...SURFACES]);
    const flipped = questionAgreement(
      inputs(answers, { ranks: { 'ent-db': 1, 'ent-hyundai': 2 } }),
    );
    expect(flipped?.brand.nameKo).toBe('DB손해보험');
    const oneRanked = questionAgreement(inputs(answers, { ranks: { 'ent-hyundai': 9 } }));
    expect(oneRanked?.brand.nameKo).toBe('현대해상');
    const unranked = questionAgreement(inputs(answers));
    expect(unranked?.brand.nameKo).toBe('DB손해보험');
  });

  it('prefers the brand more surfaces name over a better-ranked one', () => {
    const answers = [
      answer(GPT, ['ent-kb', 'ent-hyundai'], []),
      answer(BRIEFING, ['ent-hyundai'], []),
      answer(CLAUDE, ['ent-kb', 'ent-hyundai'], []),
    ];
    const agreement = questionAgreement(
      inputs(answers, { ranks: { 'ent-kb': 1, 'ent-hyundai': 5 } }),
    );
    expect(agreement?.brand.entityId).toBe('ent-hyundai');
    expect(agreement?.surfaces).toEqual([GPT, BRIEFING, CLAUDE]);
  });

  it('merges ids to keepers and reads only the answer role', () => {
    const answers: AgreementAnswer[] = [
      answer(GPT, ['ent-old-ace'], []),
      answer(CLAUDE, ['ent-ace'], []),
      {
        surfaceId: GEMINI,
        entities: [{ id: 'ent-simmons', role: 'observed' }],
        citedUrls: [],
        citationTitles: [],
      },
      answer(BRIEFING, ['ent-simmons'], []),
    ];
    const agreement = questionAgreement(inputs(answers, { keepers: { 'ent-old-ace': 'ent-ace' } }));
    expect(agreement?.brand.entityId).toBe('ent-ace');
    expect(agreement?.surfaces).toEqual([GPT, CLAUDE]);
  });

  it('is null when no brand is named by two surfaces', () => {
    const answers = [
      answer(GPT, ['ent-ace'], ['https://a.example/1']),
      answer(CLAUDE, ['ent-simmons'], ['https://a.example/1']),
      answer(GEMINI, [], []),
    ];
    expect(questionAgreement(inputs(answers))).toBeNull();
  });

  it('counts a same-title pair on one site cited by different surfaces as a possible twin', () => {
    // The 자동차 보험 case: an unread permalink and the fetched slug URL of one post.
    const permalink = 'https://normen.co.kr/4030/';
    const slug = 'https://www.normen.co.kr/car-insurance-ranking/';
    const title = '자동차보험 순위, 회사 종류 10곳 종합 비교';
    const answers = [
      answer(CLAUDE, ['ent-hyundai'], [permalink, 'https://a.example/1'], [title, '다른 글']),
      answer(GEMINI, ['ent-hyundai'], [slug], [`  자동차보험 순위,  회사 종류 10곳 종합 비교 `]),
    ];
    const agreement = questionAgreement(inputs(answers));
    expect(agreement?.sharedPages).toEqual({ k: 0, n: 3 });
    expect(agreement?.possibleTwinPages).toBe(1);
  });

  it('matches a citation title to the stored title of a read page cited under the site name', () => {
    // As stored on 12-20: Gemini's citation of the slug URL is titled only "normen.co.kr".
    const permalink = 'https://normen.co.kr/4030/';
    const slug = 'https://normen.co.kr/car-insurance-ranking/';
    const title = '자동차보험 순위, 회사 종류 10곳 종합 비교';
    const answers = [
      answer(CLAUDE, ['ent-hyundai'], [permalink], [title]),
      answer(GEMINI, ['ent-hyundai'], [slug], ['normen.co.kr']),
    ];
    const base = inputs(answers);
    const sources = base.sources.map((source) =>
      source.url === slug ? { ...source, title } : source,
    );
    expect(questionAgreement({ ...base, sources })?.possibleTwinPages).toBe(1);
  });

  it('never pairs pages by a title that only names the site', () => {
    const answers = [
      answer(GPT, ['ent-ace'], ['https://www.normen.co.kr/1/'], ['www.normen.co.kr']),
      answer(CLAUDE, ['ent-ace'], ['https://normen.co.kr/2/'], ['Normen.co.kr']),
    ];
    expect(questionAgreement(inputs(answers))?.possibleTwinPages).toBe(0);
  });

  it('counts no possible twin for one surface, another site, another title or no title', () => {
    const title = '오사카 자유여행';
    const sameSurface = [
      answer(
        GPT,
        ['ent-ace'],
        ['https://palmtour.co.kr/1', 'https://palmtour.co.kr/2'],
        [title, title],
      ),
      answer(CLAUDE, ['ent-ace'], []),
    ];
    const otherSite = [
      answer(GPT, ['ent-ace'], ['https://palmtour.co.kr/1'], [title]),
      answer(CLAUDE, ['ent-ace'], ['https://blog.naver.com/x/1'], [title]),
    ];
    const otherTitle = [
      answer(GPT, ['ent-ace'], ['https://palmtour.co.kr/1'], [title]),
      answer(CLAUDE, ['ent-ace'], ['https://palmtour.co.kr/2'], ['후쿠오카 자유여행']),
    ];
    const noTitle = [
      answer(GPT, ['ent-ace'], ['https://palmtour.co.kr/1'], [null]),
      answer(CLAUDE, ['ent-ace'], ['https://palmtour.co.kr/2'], ['   ']),
    ];
    for (const answers of [sameSurface, otherSite, otherTitle, noTitle]) {
      expect(questionAgreement(inputs(answers))?.possibleTwinPages).toBe(0);
    }
  });

  it('pairs m. and www. hosts of one site as possible twins', () => {
    const title = '럭스나인 매트리스';
    const answers = [
      answer(GPT, ['ent-ace'], ['https://www.luxninemall.com/p?no=1'], [title]),
      answer(CLAUDE, ['ent-ace'], ['https://m.luxninemall.com/p?no=1'], [title]),
    ];
    expect(questionAgreement(inputs(answers))?.possibleTwinPages).toBe(1);
  });

  it('rejects a cited URL without a source', () => {
    const answers = [
      answer(GPT, ['ent-ace'], ['https://a.example/1']),
      answer(CLAUDE, ['ent-ace'], []),
    ];
    expect(() => questionAgreement({ ...inputs(answers), sources: [] })).toThrow(/no source/u);
  });
});

describe('registrableHost', () => {
  it('keeps three labels under a shared second level and two otherwise', () => {
    expect(registrableHost('https://m.luxninemall.com/a')).toBe('luxninemall.com');
    expect(registrableHost('https://www.normen.co.kr/4030/')).toBe('normen.co.kr');
    expect(registrableHost('https://blog.naver.com/x')).toBe('naver.com');
    expect(registrableHost('https://example.io/')).toBe('example.io');
    expect(registrableHost('not a url')).toBe('');
  });
});

describe('agreementTotals', () => {
  it('sums cited and shared pages over every question, agreeing or not', () => {
    const labels = [
      {
        pagesCited: 3,
        sources: [{ citedBy: [GPT, CLAUDE] }, { citedBy: [GPT] }, { citedBy: [GEMINI] }],
      },
      {
        pagesCited: 2,
        sources: [{ citedBy: [CLAUDE, GEMINI, GPT] }, { citedBy: [GEMINI, CLAUDE] }],
      },
      { pagesCited: 0, sources: [] },
    ];
    expect(agreementTotals(labels)).toEqual({ pages: 5, sharedPages: { k: 3, n: 5 } });
  });
});

describe('agreementQuestionSlug', () => {
  type Featured = Parameters<typeof agreementQuestionSlug>[0][number];

  function label(
    slug: string,
    agreement: { surfaces: number; shared: number; twins?: number } | null,
    landing: { jaccard?: number; disclosed?: number } = {},
  ): Featured {
    return {
      questionSlug: slug,
      agreement:
        agreement === null
          ? null
          : {
              brand: {
                entityId: 'ent-ace',
                nameKo: '에이스침대',
                genrankUrl: 'https://x.example/',
              },
              surfaces: SURFACES.slice(0, agreement.surfaces),
              tiedBrands: [],
              rows: [],
              pages: 10,
              sharedPages: { k: agreement.shared, n: 10 },
              possibleTwinPages: agreement.twins ?? 0,
              disclosedPages: { k: landing.disclosed ?? 0, n: 10 },
            },
      pairs:
        landing.jaccard === undefined
          ? []
          : [
              {
                id: 'p1',
                surfaceId: GPT,
                url: 'https://a.example/1',
                answerSentence: '문장',
                pageSentence: '문장',
                jaccard: landing.jaccard,
                pageDisclosed: true,
              },
            ],
      counts: {
        answersCitingDisclosed: { k: 0, n: 0 },
        pairs: { k: 0, n: 0 },
        disclosedPages: { k: landing.disclosed ?? 0, n: 10 },
      },
    };
  }

  it('picks most surfaces, then fewest shared pages', () => {
    expect(
      agreementQuestionSlug([
        label('a-five-none', { surfaces: 3, shared: 0 }),
        label('b-six-two', { surfaces: 4, shared: 2 }),
        label('c-six-one', { surfaces: 4, shared: 1 }),
        label('d-none', null),
      ]),
    ).toBe('c-six-one');
  });

  it('then follows the landing order: closest disclosed pair, most disclosed pages, slug', () => {
    const tied = { surfaces: 4, shared: 0 };
    expect(
      agreementQuestionSlug([
        label('a', tied, { disclosed: 5 }),
        label('b', tied, { jaccard: 0.6, disclosed: 1 }),
        label('c', tied, { jaccard: 0.8, disclosed: 1 }),
      ]),
    ).toBe('c');
    expect(
      agreementQuestionSlug([
        label('b', tied, { disclosed: 2 }),
        label('a', tied, { disclosed: 3 }),
      ]),
    ).toBe('a');
    expect(agreementQuestionSlug([label('b', tied), label('a', tied)])).toBe('a');
  });

  it('skips a question with possible twin pages, even with fewer shared pages', () => {
    expect(
      agreementQuestionSlug([
        label('a-twin', { surfaces: 4, shared: 0, twins: 1 }),
        label('b-clear', { surfaces: 4, shared: 1 }),
        label('c-fewer', { surfaces: 3, shared: 0 }),
      ]),
    ).toBe('b-clear');
    expect(
      agreementQuestionSlug([label('a-twin', { surfaces: 4, shared: 0, twins: 2 })]),
    ).toBeNull();
  });

  it('is null when no question agrees', () => {
    expect(agreementQuestionSlug([label('a', null)])).toBeNull();
    expect(agreementQuestionSlug([])).toBeNull();
  });
});
