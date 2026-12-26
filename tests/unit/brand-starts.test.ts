import { describe, expect, it } from 'vitest';
import type { QuestionResult } from '@contracts/index';
import type { BrandPageClass } from '@contracts/types.ts';
import { brandStarts, type BrandStartContext } from '../../src/analysis/brand-starts.ts';
import { citationIndex } from '../../src/analysis/cited-weeks.ts';
import { brandTerms } from '../../src/analysis/mention.ts';
import { weekAnswersFrom, type QuestionWeeks } from '../../src/analysis/missing.ts';
import { ownNamesLookup } from '../../src/analysis/own-names.ts';
import { NO_ALIASES } from './helpers.ts';

const WEEKS = [
  '2026-11-01',
  '2026-11-08',
  '2026-11-15',
  '2026-11-22',
  '2026-11-29',
  '2026-12-06',
  '2026-12-13',
  '2026-12-20',
] as const;
const EDITION = WEEKS[7];
const BRAND = 'b-yeobaek';
const BRAND_NAME = '여백 에센셜 매트리스';
const RIVAL = 'b-sealy';
const BRANDS = [
  brandTerms({ id: BRAND, name: BRAND_NAME }),
  brandTerms({ id: RIVAL, name: '씰리' }),
];
const PAGE = 'https://blog.example/own-post';
const TWIN = 'https://m.blog.example/own-post';
const OTHER = 'https://news.example/review';

interface Answer {
  listed?: boolean;
  text?: string;
  urls?: string[];
  status?: string;
  /** Other entities GenRank listed for the answer. */
  entities?: { id: string; name: string }[];
  /** The model that answered for the surface, when not the surface's current one. */
  model?: string;
}

/** Old model ids that answer for a current surface, as the surface-alias map has them. */
const SURFACE_MAP = { ...NO_ALIASES, aliases: { 's1-old': 's1' } };
/** Old entity id -> keeper. */
const ID_ALIAS: Record<string, string> = { 'b-yeobaek-old': BRAND };

/** One surface's answers over the eight weeks; an absent week was not answered. */
type Run = Partial<Record<(typeof WEEKS)[number], Answer>>;

function resultOf(week: string, bySurface: Record<string, Answer | undefined>): QuestionResult {
  return {
    question: { id: 'id-q', slug: 'q' },
    week_start: week,
    methodology_version: '7.1',
    responses: Object.entries(bySurface).flatMap(([model, answer]) =>
      answer === undefined
        ? []
        : [
            {
              model_id: answer.model ?? model,
              status: answer.status ?? 'ok',
              response_text: answer.text ?? '',
              entities: [
                ...(answer.listed === true ? [{ id: BRAND, name: BRAND_NAME }] : []),
                ...(answer.entities ?? []),
              ].map((entity) => ({ ...entity, slug: entity.id })),
              citations: (answer.urls ?? []).map((url) => ({ url })),
            },
          ],
    ),
  };
}

function questionOf(runs: Record<string, Run>): QuestionWeeks {
  return {
    slug: 'q',
    weeks: new Map(
      WEEKS.map((week) => [
        week,
        weekAnswersFrom(
          resultOf(
            week,
            Object.fromEntries(Object.entries(runs).map(([surface, run]) => [surface, run[week]])),
          ),
          SURFACE_MAP,
          ID_ALIAS,
        ),
      ]),
    ),
  };
}

const twinKey = (url: string): string => url.replace('://m.', '://');

function contextOf(
  question: QuestionWeeks,
  options: { brands?: typeof BRANDS; names?: Record<string, string> } = {},
): BrandStartContext {
  const names: Record<string, string> = { [BRAND]: BRAND_NAME, ...options.names };
  return {
    question,
    weeks: WEEKS,
    citations: citationIndex(question, WEEKS, ['s1', 's2'], twinKey),
    pageKeyOf: twinKey,
    brands: options.brands ?? BRANDS,
    ownNamesOf: ownNamesLookup({
      questions: [question],
      keeperOf: (id) => ID_ALIAS[id] ?? id,
      nameOf: (id) => names[id] ?? id,
      aliasesOf: () => [],
    }),
  };
}

/** Named (listed) in the given week indexes, answered but silent in the rest. */
function runNamedIn(indexes: readonly number[], extra: Run = {}): Run {
  return Object.fromEntries(
    WEEKS.map((week, i) => [week, { listed: indexes.includes(i), ...extra[week] }]),
  );
}

const ROW = (pages: { url: string; pageClass: BrandPageClass }[] = []) => ({
  entityId: BRAND,
  namedBy: ['s1'],
  pages,
});

describe('brandStarts: the week a name first entered one service answer', () => {
  it('a run over all eight weeks is no start', () => {
    const [start] = brandStarts(
      contextOf(questionOf({ s1: runNamedIn([0, 1, 2, 3, 4, 5, 6, 7]) })),
      ROW(),
    );
    expect(start).toEqual({
      surfaceId: 's1',
      weeksNamed: 8,
      weeksAnswered: 8,
      startWeek: null,
      arrivalUrls: [],
    });
  });

  it('a run from week 5 with no earlier mention starts in week 5', () => {
    const [start] = brandStarts(contextOf(questionOf({ s1: runNamedIn([4, 5, 6, 7]) })), ROW());
    expect(start?.startWeek).toBe(WEEKS[4]);
    expect(start?.weeksNamed).toBe(4);
  });

  it('named in week 2, dropped, then named from week 6 is no claim', () => {
    const [start] = brandStarts(contextOf(questionOf({ s1: runNamedIn([1, 5, 6, 7]) })), ROW());
    expect(start?.startWeek).toBeNull();
    expect(start?.weeksNamed).toBe(4);
  });

  it('an earlier mention in the answer text alone blocks the start', () => {
    const run = runNamedIn([6, 7], { [WEEKS[2]]: { text: '여백 에센셜 매트리스도 괜찮아요.' } });
    const [start] = brandStarts(contextOf(questionOf({ s1: run })), ROW());
    expect(start?.startWeek).toBeNull();
    expect(start?.weeksNamed).toBe(3);
  });

  it('an earlier mention inside a longer rival name blocks the start', () => {
    const brands = [
      brandTerms({ id: BRAND, name: '바디프랜드' }),
      brandTerms({ id: RIVAL, name: '바디프랜드 라클라우드' }),
    ];
    const run = runNamedIn([2, 3, 4, 5, 6, 7], {
      [WEEKS[0]]: { text: '바디프랜드 라클라우드는 모션베드예요.' },
    });
    const context = contextOf(questionOf({ s1: run }), {
      brands,
      names: { [BRAND]: '바디프랜드' },
    });
    const [start] = brandStarts(context, ROW());
    expect(start?.startWeek).toBeNull();
    expect(start?.weeksNamed).toBe(6);
  });

  it('an earlier stoplist-only mention blocks the start but is no named week', () => {
    // 삼분의일 alone is on the common-word stoplist, so the text match is only ambiguous.
    const names = { [BRAND]: '삼분의일 (3boon1)' };
    const brands = [brandTerms({ id: BRAND, name: names[BRAND] }), BRANDS[1]].filter(
      (brand) => brand !== undefined,
    );
    const run = runNamedIn([7], { [WEEKS[1]]: { text: '삼분의일 매트리스도 있어요.' } });
    const [start] = brandStarts(contextOf(questionOf({ s1: run }), { brands, names }), ROW());
    expect(start?.startWeek).toBeNull();
    expect(start?.weeksNamed).toBe(1);
  });

  it('the same name under another entity id in an earlier list blocks the start', () => {
    const names = { [BRAND]: '삼분의일 (3boon1)', 'b-3boon1-dup': '삼분의일' };
    const run = runNamedIn([7], {
      [WEEKS[3]]: { entities: [{ id: 'b-3boon1-dup', name: '삼분의일' }] },
    });
    const [start] = brandStarts(contextOf(questionOf({ s1: run }), { names }), ROW());
    expect(start?.startWeek).toBeNull();
    expect(start?.weeksNamed).toBe(1);
  });

  it('an earlier name of an id merged into the brand blocks the start', () => {
    // Only the merged-away id's name ever reaches the earlier text; GenRank lists that id later.
    const run = runNamedIn([7], {
      [WEEKS[2]]: { text: '여백 매트리스 에센셜 라인이 있어요.' },
      [WEEKS[7]]: { entities: [{ id: 'b-yeobaek-old', name: '여백 매트리스 에센셜' }] },
    });
    const [start] = brandStarts(contextOf(questionOf({ s1: run })), ROW());
    expect(start?.weeksNamed).toBe(1);
    expect(start?.startWeek).toBeNull();
  });

  it.each([
    ['KURUA', 'KURUA 독립스프링 매트리스', 'KURUA 독립스프링 매트리스도 있어요.'],
    ['헬로렌탈', 'LG헬로렌탈', '- LG헬로렌탈: 정수기 렌탈'],
  ])('%s inside the rival name %s in an earlier answer blocks the start', (name, rival, text) => {
    const brands = [brandTerms({ id: BRAND, name }), brandTerms({ id: RIVAL, name: rival })];
    const run = runNamedIn([7], { [WEEKS[0]]: { text } });
    const context = contextOf(questionOf({ s1: run }), { brands, names: { [BRAND]: name } });
    expect(brandStarts(context, ROW())[0]?.startWeek).toBeNull();
  });

  it('the first week under a new model is no start', () => {
    // Gemini answered as an older model on 11-01 and 11-08 and as the current one from 11-15.
    const handover = runNamedIn([2, 3, 4, 5, 6, 7], {
      [WEEKS[0]]: { model: 's1-old' },
      [WEEKS[1]]: { model: 's1-old' },
    });
    const [start] = brandStarts(contextOf(questionOf({ s1: handover })), ROW());
    expect(start?.weeksAnswered).toBe(8);
    expect(start?.weeksNamed).toBe(6);
    expect(start?.startWeek).toBeNull();
    const later = runNamedIn([3, 4, 5, 6, 7], {
      [WEEKS[0]]: { model: 's1-old' },
      [WEEKS[1]]: { model: 's1-old' },
    });
    expect(brandStarts(contextOf(questionOf({ s1: later })), ROW())[0]?.startWeek).toBe(WEEKS[3]);
  });

  it('a service that missed one kept week makes no claim', () => {
    const run = runNamedIn([6, 7]);
    delete run[WEEKS[3]];
    expect(brandStarts(contextOf(questionOf({ s1: run })), ROW())).toEqual([]);
    const failed = runNamedIn([6, 7], { [WEEKS[3]]: { status: 'failed' } });
    expect(brandStarts(contextOf(questionOf({ s1: failed })), ROW())).toEqual([]);
  });

  it('keeps namedBy order and skips only the service that missed a week', () => {
    const missed = runNamedIn([7]);
    delete missed[WEEKS[0]];
    const starts = brandStarts(contextOf(questionOf({ s1: runNamedIn([7]), s2: missed })), {
      ...ROW(),
      namedBy: ['s1', 's2'],
    });
    expect(starts.map((start) => start.surfaceId)).toEqual(['s1']);
    expect(starts[0]?.startWeek).toBe(EDITION);
  });
});

describe('brandStarts: arrival pages', () => {
  const read = (url: string): { url: string; pageClass: BrandPageClass } => ({
    url,
    pageClass: 'own',
  });

  it('a page first cited in the start week and cited in the edition week arrives', () => {
    const run = runNamedIn([6, 7], {
      [WEEKS[6]]: { urls: [PAGE] },
      [WEEKS[7]]: { urls: [PAGE] },
    });
    const [start] = brandStarts(contextOf(questionOf({ s1: run })), ROW([read(PAGE)]));
    expect(start?.startWeek).toBe(WEEKS[6]);
    expect(start?.arrivalUrls).toEqual([PAGE]);
  });

  it('a page first cited one week before or after the start does not', () => {
    const before = runNamedIn([6, 7], {
      [WEEKS[5]]: { urls: [PAGE] },
      [WEEKS[7]]: { urls: [PAGE] },
    });
    expect(
      brandStarts(contextOf(questionOf({ s1: before })), ROW([read(PAGE)]))[0]?.arrivalUrls,
    ).toEqual([]);
    const after = runNamedIn([6, 7], { [WEEKS[7]]: { urls: [PAGE] } });
    expect(
      brandStarts(contextOf(questionOf({ s1: after })), ROW([read(PAGE)]))[0]?.arrivalUrls,
    ).toEqual([]);
  });

  it('only the citations of the same service count', () => {
    const s1 = runNamedIn([7], { [WEEKS[7]]: { urls: [PAGE] } });
    const s2 = runNamedIn([], { [WEEKS[3]]: { urls: [PAGE] } });
    const [start] = brandStarts(contextOf(questionOf({ s1, s2 })), ROW([read(PAGE)]));
    expect(start?.arrivalUrls).toEqual([PAGE]);
  });

  it('a page that was not read never arrives', () => {
    const run = runNamedIn([7], { [WEEKS[7]]: { urls: [PAGE] } });
    const [start] = brandStarts(
      contextOf(questionOf({ s1: run })),
      ROW([{ url: PAGE, pageClass: 'not_read' }]),
    );
    expect(start?.startWeek).toBe(EDITION);
    expect(start?.arrivalUrls).toEqual([]);
  });

  it('twin addresses of one page count once', () => {
    const run = runNamedIn([7], { [WEEKS[7]]: { urls: [PAGE, TWIN, OTHER] } });
    const [start] = brandStarts(
      contextOf(questionOf({ s1: run })),
      ROW([read(PAGE), read(TWIN), { url: OTHER, pageClass: 'no_text_label' }]),
    );
    expect(start?.arrivalUrls).toEqual([PAGE, OTHER]);
  });

  it('an address with the same host and path cited in an earlier week is no arrival', () => {
    const arrival = 'https://event.ssg.com/eventDetail.ssg?domainSiteNo=6005&nevntId=1000000000522';
    const earlier = 'https://event.ssg.com/eventDetail.ssg?nevntId=1000000000522';
    const run = runNamedIn([7], {
      [WEEKS[1]]: { urls: [earlier] },
      [WEEKS[7]]: { urls: [arrival, OTHER] },
    });
    const [start] = brandStarts(
      contextOf(questionOf({ s1: run })),
      ROW([read(arrival), { url: OTHER, pageClass: 'no_text_label' }]),
    );
    expect(start?.startWeek).toBe(EDITION);
    expect(start?.arrivalUrls).toEqual([OTHER]);
  });

  it.each([
    ['https://www.youtube.com/watch?v=uoWMy4fPyPY', 'https://www.youtube.com/watch?v=FaA4sevBsTQ'],
    [
      'https://www.insjournal.co.kr/news/articleView.html?idxno=34239',
      'https://www.insjournal.co.kr/news/articleView.html?idxno=29707',
    ],
  ])('%s is no twin of %s cited earlier', (arrival, earlier) => {
    const run = runNamedIn([7], {
      [WEEKS[2]]: { urls: [earlier] },
      [WEEKS[7]]: { urls: [arrival] },
    });
    const [start] = brandStarts(contextOf(questionOf({ s1: run })), ROW([read(arrival)]));
    expect(start?.arrivalUrls).toEqual([arrival]);
  });

  it('the earlier address of another service does not block an arrival', () => {
    const arrival = 'https://www.shop.example/event?id=1';
    const s1 = runNamedIn([7], { [WEEKS[7]]: { urls: [arrival] } });
    const s2 = runNamedIn([], { [WEEKS[2]]: { urls: ['https://m.shop.example/event?id=2'] } });
    const [start] = brandStarts(contextOf(questionOf({ s1, s2 })), ROW([read(arrival)]));
    expect(start?.arrivalUrls).toEqual([arrival]);
  });

  it('a name with no start lists no arrival page', () => {
    const run = runNamedIn([0, 1, 2, 3, 4, 5, 6, 7], { [WEEKS[7]]: { urls: [PAGE] } });
    const [start] = brandStarts(contextOf(questionOf({ s1: run })), ROW([read(PAGE)]));
    expect(start?.arrivalUrls).toEqual([]);
  });
});
