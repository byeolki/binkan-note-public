import { describe, expect, it } from 'vitest';
import type { QuestionResult } from '@contracts/index';
import { weekAnswersFrom, type QuestionWeeks } from '../../src/analysis/missing.ts';
import {
  answeredWeeks,
  companyHostLookup,
  isOnHost,
  ownCited,
  ownCitedCells,
} from '../../src/analysis/own-cited.ts';
import { ownNamesLookup } from '../../src/analysis/own-names.ts';
import { NO_ALIASES } from './helpers.ts';

const WEEKS = ['2026-12-06', '2026-12-13', '2026-12-20'] as const;
type Week = (typeof WEEKS)[number];
const NAMES: Record<string, string> = {
  'b-sambun': '삼분의일',
  /** GenRank's other id for 삼분의일, with no website on its record. */
  'b-sambun-twin': '삼분의일',
  'b-simmons': '시몬스',
  'b-nosite': '구름 매트리스',
  'b-homelearn': '홈런',
};
const HOSTS: Record<string, string> = {
  'b-sambun': '3boon1.com',
  'b-simmons': 'simmons.co.kr',
  'b-homelearn': 'home-learn.co.kr',
};
const PANEL = new Set(['s1', 's2', 's3']);

interface Answer {
  ids?: string[];
  text?: string;
  urls?: string[];
}

function resultOf(week: string, bySurface: Record<string, Answer | undefined>): QuestionResult {
  return {
    question: { id: 'id-q', slug: 'q' },
    week_start: week,
    methodology_version: '7.2',
    responses: Object.entries(bySurface).flatMap(([model, answer]) =>
      answer === undefined
        ? []
        : [
            {
              model_id: model,
              status: 'ok',
              response_text: answer.text ?? '',
              entities: (answer.ids ?? []).map((id) => ({ id, name: NAMES[id] ?? id, slug: id })),
              citations: (answer.urls ?? []).map((url) => ({ url })),
            },
          ],
    ),
  };
}

function questionOf(runs: Record<string, Partial<Record<Week, Answer>>>): QuestionWeeks {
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
          NO_ALIASES,
          {},
        ),
      ]),
    ),
  };
}

function run(question: QuestionWeeks, panel: ReadonlySet<string> = PANEL) {
  return ownCited(
    question,
    WEEKS,
    panel,
    ownNamesLookup({
      questions: [question],
      keeperOf: (id) => id,
      nameOf: (id) => NAMES[id] ?? id,
      aliasesOf: () => [],
    }),
    (id) => HOSTS[id] ?? null,
  );
}

const OWN_PAGE = 'https://blog.3boon1.com/back-pain';
const OTHER_PAGE = 'https://example.com/review';

describe('ownCited: names that came with the company site', () => {
  it('puts a named answer citing the company host in both, and counts the other cells', () => {
    const rows = run(
      questionOf({
        s1: {
          '2026-12-06': { ids: ['b-sambun'], urls: ['https://3boon1.com/'] },
          '2026-12-13': { urls: [OTHER_PAGE] },
          '2026-12-20': { ids: ['b-sambun'], urls: [OWN_PAGE, OTHER_PAGE] },
        },
        s2: {
          '2026-12-06': { ids: ['b-simmons'], urls: [OTHER_PAGE] },
          '2026-12-20': { urls: ['https://3boon1.com/topper'] },
        },
      }),
    );
    expect(rows).toEqual([
      {
        entityId: 'b-sambun',
        host: '3boon1.com',
        both: 2,
        namedOnly: 0,
        citedOnly: 1,
        neither: 2,
        bothNow: 1,
        urlsNow: [OWN_PAGE],
      },
    ]);
  });

  it('counts a name only in the answer text as named', () => {
    const rows = run(
      questionOf({
        s1: {
          '2026-12-13': { ids: ['b-sambun'], urls: [OWN_PAGE] },
          '2026-12-20': { text: '삼분의일 매트리스가 단단해요.', urls: [OTHER_PAGE] },
        },
      }),
    );
    expect(rows[0]).toMatchObject({ both: 1, namedOnly: 1, neither: 0, bothNow: 0 });
  });

  it('counts an answer that writes the host label as a word as named, but not a short label', () => {
    const rows = run(
      questionOf({
        s1: {
          '2026-12-13': { ids: ['b-sambun'], urls: [OWN_PAGE] },
          '2026-12-20': { text: '3BOON1 매트리스는 단단해요.', urls: [OTHER_PAGE] },
        },
        s2: { '2026-12-20': { text: '3boo 매트리스.' } },
        s3: { '2026-12-20': { text: 'my3boon1s 리뷰.' } },
      }),
    );
    expect(rows[0]).toMatchObject({ both: 1, namedOnly: 1, neither: 2 });
  });

  it('reads a hyphenated host label as one word', () => {
    const rows = run(
      questionOf({
        s1: { '2026-12-13': { ids: ['b-homelearn'], urls: ['https://home-learn.co.kr/'] } },
        s2: { '2026-12-20': { text: 'Home-Learn 앱도 있어요.' } },
      }),
    );
    expect(rows[0]).toMatchObject({ entityId: 'b-homelearn', both: 1, namedOnly: 1 });
  });

  it('does not take the host label inside a link the answer writes as its name', () => {
    const rows = run(
      questionOf({
        s1: {
          '2026-12-13': { ids: ['b-sambun'], urls: [OWN_PAGE] },
          '2026-12-20': {
            text: '단단해요 ([3boon1.com](https://3boon1.com/a)).',
            urls: [OWN_PAGE],
          },
        },
        s2: { '2026-12-20': { text: '자세히는 https://blog.3boon1.com/b 참고.' } },
      }),
    );
    expect(rows[0]).toMatchObject({ both: 1, citedOnly: 1, neither: 1 });
  });

  it('counts per question only the kept weeks a current service answered', () => {
    const question = questionOf({
      s1: { '2026-12-13': { text: '답' }, '2026-12-20': { text: '답' } },
      s4: { '2026-12-06': { text: '답' } },
    });
    expect(answeredWeeks(question, WEEKS, PANEL)).toBe(2);
    expect(answeredWeeks(question, WEEKS, new Set(['s1', 's4']))).toBe(3);
  });

  it('takes a subdomain of the host as the company site and a look-alike host as not', () => {
    expect(isOnHost('blog.3boon1.com', '3boon1.com')).toBe(true);
    expect(isOnHost('3boon1.com', '3boon1.com')).toBe(true);
    expect(isOnHost('my3boon1.com', '3boon1.com')).toBe(false);
    expect(isOnHost('3boon1.com.example.net', '3boon1.com')).toBe(false);
    const rows = run(
      questionOf({
        s1: {
          '2026-12-13': { ids: ['b-sambun'], urls: [OWN_PAGE] },
          '2026-12-20': { ids: ['b-sambun'], urls: ['https://my3boon1.com/review'] },
        },
      }),
    );
    expect(rows[0]).toMatchObject({ both: 1, namedOnly: 1 });
  });

  it('adds nothing for a service outside the current panel', () => {
    const question = questionOf({
      s1: { '2026-12-20': { ids: ['b-sambun'], urls: [OWN_PAGE] } },
      s4: { '2026-12-20': { ids: ['b-sambun'] }, '2026-12-13': { urls: [OTHER_PAGE] } },
    });
    expect(run(question)[0]).toMatchObject({ both: 1, namedOnly: 0, neither: 0 });
    expect(run(question, new Set(['s1', 's4']))[0]).toMatchObject({ namedOnly: 1, neither: 1 });
  });

  it('counts same-name ids once, with the host of either record', () => {
    const rows = run(
      questionOf({
        s1: { '2026-12-13': { ids: ['b-sambun-twin'], urls: [OWN_PAGE] } },
        s2: { '2026-12-20': { ids: ['b-sambun'], urls: [OWN_PAGE] } },
      }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ entityId: 'b-sambun', host: '3boon1.com', both: 2 });
  });

  it('keys a company to the id the edition week lists, so its brand row is found', () => {
    const rows = run(
      questionOf({
        s1: { '2026-12-13': { ids: ['b-sambun'], urls: [OWN_PAGE] } },
        s2: { '2026-12-20': { ids: ['b-sambun-twin'], urls: [OWN_PAGE] } },
      }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ entityId: 'b-sambun-twin', host: '3boon1.com', both: 2 });
  });

  it('gives no row for a brand without a host, nor for one never seen with its site', () => {
    const rows = run(
      questionOf({
        s1: { '2026-12-20': { ids: ['b-nosite', 'b-simmons'], urls: [OWN_PAGE] } },
      }),
    );
    expect(rows).toEqual([]);
  });

  it('sums the cells over rows', () => {
    const row = {
      entityId: 'x',
      host: 'x.com',
      both: 2,
      namedOnly: 1,
      citedOnly: 0,
      neither: 3,
      bothNow: 1,
      urlsNow: [],
    };
    expect(ownCitedCells([row, { ...row, entityId: 'y', citedOnly: 4 }])).toEqual({
      both: 4,
      namedOnly: 2,
      citedOnly: 4,
      neither: 6,
    });
  });
});

describe('companyHostLookup: which website hosts count as a company site', () => {
  const ids = ['a', 'a-twin', 'b', 'c', 'd', 'e'];
  const websites: Record<string, string> = {
    a: 'brand.co.kr',
    'a-twin': 'brand.co.kr',
    b: 'shared.com',
    c: 'shared.com',
    d: 'blog.naver.com',
    e: 'shop.imweb.me',
  };
  const nameKeys: Record<string, string> = { a: '브랜드', 'a-twin': '브랜드', b: '비', c: '씨' };
  const lookup = companyHostLookup(
    ids,
    (id) => websites[id] ?? null,
    (id) => nameKeys[id] ?? id,
  );

  it('keeps a host given for ids of one name', () => {
    expect(lookup('a')).toBe('brand.co.kr');
    expect(lookup('a-twin')).toBe('brand.co.kr');
  });

  it('skips a host given for brands of different names', () => {
    expect(lookup('b')).toBeNull();
    expect(lookup('c')).toBeNull();
  });

  it('skips a portal host but keeps a site a builder hands one owner', () => {
    expect(lookup('d')).toBeNull();
    expect(lookup('e')).toBe('shop.imweb.me');
  });

  it('gives null for a brand with no website', () => {
    expect(lookup('zzz')).toBeNull();
  });
});
