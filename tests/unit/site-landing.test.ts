import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import type { AuditSource, QuestionLabel, SiteAudit } from '../../src/contracts/types.ts';
import { shortDate } from '../../src/components/label-copy.ts';
import {
  staleEditionLine,
  editionAgeDays,
  nextEditionToName,
} from '../../src/components/edition-age.ts';
import {
  bestDisclosedPair,
  categorySpread,
  changeLine,
  chipSaidLine,
  chipSaidText,
  defaultQuestion,
  disclosedSentenceCount,
  disclosureText,
  fallbackPages,
  landingChips,
  leadQuote,
  moreSummary,
  pairExcerpt,
  quotedScene,
  SWITCH_OFF_LINE,
  SWITCH_ON_LINE,
  questionPageEffectNote,
  questionPageStrikeLine,
  toDoSteps,
  watchChangeText,
} from '../../src/components/landing-result.ts';
import {
  buildQuestionIndex,
  QuestionSearchIndexSchema,
} from '../../src/components/question-search.ts';
import {
  IndexRequestError,
  fetchIndexJson,
  searchStateSaid,
  visibleBlock,
} from '../../src/components/search-state.ts';
import {
  clearBrandChoices,
  countBrandChoices,
  readBrandChoice,
  storeBrandChoice,
} from '../../src/components/brand-choice.ts';
import {
  addWatch,
  clearWatches,
  isWatching,
  openStorage,
  parseWatchKey,
  readWatches,
  removeWatch,
  idKey,
  watchKey,
  watchRows,
  type StorageLike,
  type WatchData,
  watchReason,
  type WatchNames,
} from '../../src/components/watch.ts';

const audit: SiteAudit = SITE_AUDIT_FIXTURE;

function memoryStorage(initial: Record<string, string> = {}): StorageLike & {
  entries: Map<string, string>;
} {
  const entries = new Map(Object.entries(initial));
  return {
    entries,
    get length() {
      return entries.size;
    },
    key: (index) => [...entries.keys()][index] ?? null,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      entries.set(key, value);
    },
    removeItem: (key) => {
      entries.delete(key);
    },
  };
}

function throwingStorage(): StorageLike {
  const fail = (): never => {
    throw new Error('blocked');
  };
  return { length: 1, key: fail, getItem: fail, setItem: fail, removeItem: fail };
}

describe('chip switch status', () => {
  it('names the category and the question each chip switches to', () => {
    for (const chip of landingChips(audit)) {
      expect(chipSaidLine(chip)).toBe(
        `${chip.nameKo} 질문의 결과를 보여 줘요: ${chip.question.questionText}`,
      );
    }
  });

  it('then reads the count line that leads the new result', () => {
    const chips = landingChips(audit);
    expect(chips.length).toBeGreaterThan(0);
    for (const chip of chips) {
      const { n, k } = chip.question.counts.disclosedPages;
      const count = k === 0 ? '0곳' : `최소 ${String(k)}곳`;
      expect(chipSaidText(chip)).toBe(
        `${chipSaidLine(chip)} 인용 페이지 ${String(n)}곳 중 ${count}에 표시가 있어요.`,
      );
    }
  });

  it('says 0곳 without a floor when no cited page carries a label', () => {
    const [chip] = landingChips(audit);
    if (chip === undefined) throw new Error('the fixture has no chip');
    const none = {
      ...chip,
      question: {
        ...chip.question,
        counts: { ...chip.question.counts, disclosedPages: { n: 7, k: 0 } },
      },
    };
    expect(chipSaidText(none)).toBe(
      `${chipSaidLine(none)} 인용 페이지 7곳 중 0곳에 표시가 있어요.`,
    );
  });
});

describe('brand choices on this device', () => {
  it('stores, reads and clears only the keys this site wrote', () => {
    const storage = memoryStorage({ unrelated: 'keep', 'hyeopchan:watch:a-q@2026-12-20': '1' });
    expect(storeBrandChoice(storage, 'a-q', ['aaaa1111', 'bbbb2222'])).toBe(true);
    expect(storeBrandChoice(storage, 'b-q', ['cccc3333'])).toBe(true);
    expect(readBrandChoice(storage, 'a-q')).toBe('aaaa1111,bbbb2222');
    expect(countBrandChoices(storage)).toBe(2);
    expect(storeBrandChoice(storage, 'b-q', [])).toBe(true);
    expect(countBrandChoices(storage)).toBe(1);
    expect(clearBrandChoices(storage)).toBe(true);
    expect(countBrandChoices(storage)).toBe(0);
    expect(storage.entries.get('unrelated')).toBe('keep');
    expect(readWatches(storage)).toEqual([{ slug: 'a-q', week: '2026-12-20' }]);
  });

  it('keeps working when storage is blocked', () => {
    expect(readBrandChoice(throwingStorage(), 'a-q')).toBe('');
    expect(storeBrandChoice(throwingStorage(), 'a-q', ['x'])).toBe(false);
    expect(countBrandChoices(throwingStorage())).toBe(0);
    expect(clearBrandChoices(throwingStorage())).toBe(false);
    expect(clearBrandChoices(null)).toBe(false);
  });
});

describe('search states', () => {
  it('shows nothing for an empty box whatever the phase', () => {
    expect(visibleBlock('failed', '  ', 0)).toBe('none');
    expect(visibleBlock('ready', '', 3)).toBe('none');
  });

  it('maps each phase of a typed query to its block', () => {
    expect(visibleBlock('idle', '토퍼', 0)).toBe('loading');
    expect(visibleBlock('loading', '토퍼', 0)).toBe('loading');
    expect(visibleBlock('slow', '토퍼', 0)).toBe('slow');
    expect(visibleBlock('failed', '토퍼', 0)).toBe('failed');
    expect(visibleBlock('ready', '토퍼', 2)).toBe('results');
    expect(visibleBlock('ready', '노트북', 0)).toBe('empty');
  });

  it('announces the same sentence each state block shows, next step included', () => {
    const shown = readFileSync('src/components/QuestionSearch.astro', 'utf8')
      .replace(/<[^>]+>/gu, '')
      .replace(/\s+/gu, ' ');
    for (const block of ['loading', 'slow', 'failed'] as const) {
      expect(shown).toContain(searchStateSaid(block));
    }
    expect(shown).toContain(searchStateSaid('empty'));
    expect(searchStateSaid('empty')).toBe(
      '낱말이 들어간 질문은 이번 에디션에 없어요. 낱말을 줄여 보거나 아래 질문 목록에서 골라 주세요.',
    );
  });

  it('returns the parsed body of a good response', async () => {
    const body = await fetchIndexJson('/i.json', {
      fetcher: () => Promise.resolve(new Response('{"questions":[]}')),
    });
    expect(body).toEqual({ questions: [] });
  });

  it('rejects an HTTP error, a network error and a bad body with one error type', async () => {
    await expect(
      fetchIndexJson('/i.json', {
        fetcher: () => Promise.resolve(new Response('', { status: 503 })),
      }),
    ).rejects.toThrow(IndexRequestError);
    await expect(
      fetchIndexJson('/i.json', { fetcher: () => Promise.reject(new TypeError('offline')) }),
    ).rejects.toThrow(/request failed/);
    await expect(
      fetchIndexJson('/i.json', { fetcher: () => Promise.resolve(new Response('not json')) }),
    ).rejects.toThrow(IndexRequestError);
  });

  it('gives up on a request that outlives the timeout', async () => {
    const hanging = (_: string, init: { signal: AbortSignal }): Promise<Response> =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          reject(new DOMException('aborted', 'AbortError'));
        });
      });
    await expect(fetchIndexJson('/i.json', { timeoutMs: 10, fetcher: hanging })).rejects.toThrow(
      /timed out/,
    );
  });
});

describe('search index', () => {
  it('carries per-question counts and the GenRank question page, and validates', () => {
    const index = buildQuestionIndex(audit);
    const first = audit.questions[0];
    expect(index.questions[0]).toMatchObject({
      answers: first?.counts.answersCitingDisclosed,
      genrankUrl: first?.genrankUrl,
    });
    expect(QuestionSearchIndexSchema.parse(index)).toEqual(index);
  });
});

describe('the next edition a page names', () => {
  it('names it while collection goes on and before the final edition', () => {
    expect(nextEditionToName('2027-01-03', '2027-01-10', null)).toBe('2027-01-10');
    expect(nextEditionToName('2026-12-27', '2027-01-03', '2027-01-03')).toBe('2027-01-03');
  });

  it('names none on the final edition, after which no edition comes', () => {
    expect(nextEditionToName('2027-01-03', '2027-01-10', '2027-01-03')).toBeNull();
  });
});

describe('edition age line', () => {
  it('counts days from the edition Sunday at KST midnight', () => {
    expect(editionAgeDays('2026-12-20', new Date('2026-12-29T15:00:00Z'))).toBe(10);
    expect(editionAgeDays('not a date', new Date())).toBeNull();
  });

  it('stays silent up to nine days, then says the refresh is late or failed', () => {
    expect(staleEditionLine('2026-12-20', new Date('2026-12-29T14:59:00Z'))).toBeNull();
    expect(staleEditionLine('2026-12-20', new Date('2026-12-30T00:00:00Z'))).toBe(
      '새 에디션 수집이 늦어지거나 실패했어요. 마지막으로 성공한 12월 20일 에디션(10일 전)을 보여 주고 있어요.',
    );
    expect(staleEditionLine('2027-01-03', new Date('2027-01-20T00:00:00Z'))).toContain(
      '1월 3일 에디션',
    );
  });
});

describe('watched questions in storage', () => {
  it('writes keys that carry the slug and the edition', () => {
    const key = watchKey({ slug: 'mattress-best-value', week: '2026-12-20' });
    expect(key).toContain('mattress-best-value');
    expect(key).toContain('2026-12-20');
    expect(parseWatchKey(key)).toEqual({ slug: 'mattress-best-value', week: '2026-12-20' });
    expect(parseWatchKey('other:key')).toBeNull();
    expect(parseWatchKey(`${key}@x`)).toBeNull();
  });

  it('adds, replaces an older edition, removes and clears only its own keys', () => {
    const storage = memoryStorage({ unrelated: 'keep' });
    expect(addWatch(storage, { slug: 'a-q', week: '2026-12-13' })).toBe(true);
    expect(addWatch(storage, { slug: 'a-q', week: '2026-12-20' })).toBe(true);
    expect(addWatch(storage, { slug: 'b-q', week: '2026-12-20' })).toBe(true);
    expect(readWatches(storage)).toEqual([
      { slug: 'a-q', week: '2026-12-20' },
      { slug: 'b-q', week: '2026-12-20' },
    ]);
    expect(removeWatch(storage, 'a-q')).toBe(true);
    expect(isWatching(storage, 'a-q')).toBe(false);
    expect(clearWatches(storage)).toBe(true);
    expect(readWatches(storage)).toEqual([]);
    expect(storage.entries.get('unrelated')).toBe('keep');
  });

  it('keeps the page working when storage is blocked', () => {
    expect(openStorage(() => throwingStorage())).not.toBeNull();
    expect(
      openStorage(() => {
        throw new Error('SecurityError');
      }),
    ).toBeNull();
    expect(readWatches(throwingStorage())).toEqual([]);
    expect(addWatch(throwingStorage(), { slug: 'a', week: '2026-12-20' })).toBe(false);
    expect(clearWatches(null)).toBe(false);
  });

  it('reads a row as changed, the same or waiting from the edition it was watched in', () => {
    const data: WatchData = {
      week: '2026-12-20',
      nextEdition: '2026-12-27',
      questions: {
        moved: {
          text: '움직인 질문',
          path: '/q/moved/',
          change: '표시 페이지 최소 1개 → 최소 2개',
        },
        still: { text: '그대로인 질문', path: '/q/still/', change: null },
      },
    };
    expect(
      watchRows(
        [
          { slug: 'moved', week: '2026-12-13' },
          { slug: 'still', week: '2026-12-13' },
          { slug: 'gone', week: '2026-12-13' },
          { slug: 'moved-now', week: '2026-12-20' },
        ],
        data,
      ).map((row) => row.status),
    ).toEqual(['changed', 'same']);
    expect(
      watchRows(
        [
          { slug: 'still', week: '2026-12-13' },
          { slug: 'moved', week: '2026-12-13' },
        ],
        data,
      ).map((row) => row.slug),
    ).toEqual(['moved', 'still']);
    expect(watchRows([{ slug: 'still', week: '2026-12-20' }], data)[0]?.status).toBe('watching');
  });

  const SEALY = { entityId: 'b-sealy', name: '씰리 (Sealy)' };
  const YEOBAEK = { entityId: 'b-yeobaek', name: '여백 에센셜 매트리스' };

  it('stores the brands on screen and reads them back', () => {
    const storage = memoryStorage();
    expect(addWatch(storage, { slug: 'a-q', week: '2026-12-20', brands: [SEALY, YEOBAEK] })).toBe(
      true,
    );
    expect(storage.entries.get('hyeopchan:watch:a-q@2026-12-20')).toBe(
      '{"v":2,"b":[["b-sealy","씰리 (Sealy)"],["b-yeobaek","여백 에센셜 매트리스"]]}',
    );
    expect(readWatches(storage)).toEqual([
      { slug: 'a-q', week: '2026-12-20', brands: [SEALY, YEOBAEK] },
    ]);
  });

  it('cuts a third brand and a long name before storing', () => {
    const storage = memoryStorage();
    const long = { entityId: 'b-long', name: '가'.repeat(100) };
    addWatch(storage, { slug: 'a-q', week: '2026-12-20', brands: [long, SEALY, YEOBAEK] });
    expect(readWatches(storage)[0]?.brands).toEqual([
      { entityId: 'b-long', name: '가'.repeat(80) },
      SEALY,
    ]);
  });

  it("reads '1' as a watch without brands", () => {
    const storage = memoryStorage({ 'hyeopchan:watch:a-q@2026-12-13': '1' });
    expect(readWatches(storage)).toEqual([{ slug: 'a-q', week: '2026-12-13' }]);
  });

  it('reads a value with a third brand, a long name or an unknown key as no watch', () => {
    const three = JSON.stringify({
      v: 2,
      b: [
        ['a', 'A'],
        ['b', 'B'],
        ['c', 'C'],
      ],
    });
    const long = JSON.stringify({ v: 2, b: [['a', '가'.repeat(81)]] });
    const unknown = JSON.stringify({ v: 2, b: [], x: 1 });
    for (const value of [three, long, unknown, '{', '2']) {
      const storage = memoryStorage({ 'hyeopchan:watch:a-q@2026-12-13': value });
      expect(readWatches(storage)).toEqual([]);
    }
  });

  it('reads each watched brand as named again, only in the text or gone, rows with states first', () => {
    const data: WatchData = {
      week: '2026-12-27',
      nextEdition: '2027-01-03',
      questions: {
        mattress: {
          text: '매트리스 질문',
          path: '/q/mattress/',
          change: '표시 페이지 최소 1개 → 최소 2개',
        },
        pillow: { text: '베개 질문', path: '/q/pillow/', change: null },
      },
    };
    const names: WatchNames = {
      mattress: { l: { [idKey(SEALY.entityId)]: 2 }, t: [idKey('b-text')] },
      pillow: { l: {}, t: [] },
    };
    const text = { entityId: 'b-text', name: '구름 베개' };
    const rows = watchRows(
      [
        { slug: 'pillow', week: '2026-12-20' },
        { slug: 'mattress', week: '2026-12-20', brands: [SEALY, YEOBAEK, text].slice(0, 2) },
      ],
      data,
      names,
    );
    expect(rows.map((row) => row.status)).toEqual(['brands', 'same']);
    expect(rows[0]?.states).toEqual([
      { name: SEALY.name, state: 'listed', services: 2 },
      { name: YEOBAEK.name, state: 'missing' },
    ]);
    expect(
      watchRows([{ slug: 'mattress', week: '2026-12-20', brands: [text] }], data, names)[0]?.states,
    ).toEqual([{ name: '구름 베개', state: 'text' }]);
    expect(
      watchRows([{ slug: 'mattress', week: '2026-12-20', brands: [SEALY] }], data, null)[0]?.status,
    ).toBe('changed');
    expect(
      watchRows([{ slug: 'mattress', week: '2026-12-27', brands: [SEALY] }], data, names)[0],
    ).toMatchObject({ status: 'watching', states: null, brands: [SEALY] });
    // Watched before the kept weeks the text-only names come from: no brand state is claimed.
    expect(
      watchRows([{ slug: 'mattress', week: '2026-11-01', brands: [SEALY] }], data, names)[0]
        ?.status,
    ).toBe('changed');
    expect(
      watchRows([{ slug: 'mattress', week: '2026-11-08', brands: [SEALY] }], data, names)[0]
        ?.status,
    ).toBe('brands');
  });
});

describe('landing result', () => {
  const first = audit.questions[0] as QuestionLabel;

  it('picks the question with the closest pair on a disclosed page, ties by slug', () => {
    const pairOf = (jaccard: number, pageDisclosed: boolean) => ({
      id: 'p1',
      surfaceId: 's',
      url: 'https://example.com/',
      answerSentence: 'a',
      pageSentence: 'b',
      jaccard,
      pageDisclosed,
    });
    const candidates = [
      {
        ...first,
        questionSlug: 'many',
        pairs: [],
        counts: { ...first.counts, disclosedPages: { k: 9, n: 9 } },
      },
      { ...first, questionSlug: 'loose', pairs: [pairOf(0.55, true)] },
      { ...first, questionSlug: 'close-b', pairs: [pairOf(0.9, true), pairOf(0.95, false)] },
      { ...first, questionSlug: 'close-a', pairs: [pairOf(0.9, true)] },
      { ...first, questionSlug: 'undisclosed', pairs: [pairOf(0.99, false)] },
    ];
    expect(defaultQuestion({ questions: candidates }, first.categoryKey)?.questionSlug).toBe(
      'close-a',
    );
  });

  it('without a disclosed pair picks the most disclosed pages per purchase category, ties by slug', () => {
    const chips = landingChips(audit);
    expect(chips.map((chip) => chip.categoryKey)).toEqual(
      audit.categories.filter((c) => c.purchase).map((c) => c.categoryKey),
    );
    const tied = [
      {
        ...first,
        questionSlug: 'b',
        pairs: [],
        counts: { ...first.counts, disclosedPages: { k: 3, n: 9 } },
      },
      {
        ...first,
        questionSlug: 'a',
        pairs: [],
        counts: { ...first.counts, disclosedPages: { k: 3, n: 9 } },
      },
      {
        ...first,
        questionSlug: 'c',
        pairs: [],
        counts: { ...first.counts, disclosedPages: { k: 1, n: 9 } },
      },
    ];
    expect(defaultQuestion({ questions: tied }, first.categoryKey)?.questionSlug).toBe('a');
  });

  it('shortens the five purchase chip names', () => {
    const chips = landingChips({
      ...audit,
      categories: audit.categories.map((c) =>
        c.purchase ? { ...c, categoryKey: 'services-food' } : c,
      ),
      questions: audit.questions.map((q) =>
        q.categoryKey === 'products-home-mattresses'
          ? { ...q, categoryKey: 'services-food', questionText: '가성비 좋은 밀키트 추천해 줘' }
          : q,
      ),
      headline: {
        ...audit.headline,
        byCategory: audit.headline.byCategory.map((entry) =>
          entry.purchase ? { ...entry, categoryKey: 'services-food' } : entry,
        ),
      },
    });
    expect(chips[0]?.name).toBe('밀키트');
  });

  it('finds the closest pair on a disclosed page and its sentence inside the answer', () => {
    const label = audit.questions.find((q) => q.pairs.some((pair) => pair.pageDisclosed));
    if (label === undefined) throw new Error('fixture has no disclosed pair');
    const pair = bestDisclosedPair(label);
    expect(pair?.pageDisclosed).toBe(true);
    const disclosedJaccards = label.pairs.filter((p) => p.pageDisclosed).map((p) => p.jaccard);
    expect(pair?.jaccard).toBe(Math.max(...disclosedJaccards));
    const excerpt = pair === undefined ? undefined : pairExcerpt(label, pair);
    expect(excerpt?.answer.surfaceId).toBe(pair?.surfaceId);
    expect(excerpt?.answer.sentences.some((s) => s.text === excerpt.sentence)).toBe(true);
    expect(excerpt?.evidence.disclosed).toBeGreaterThan(0);
    expect(disclosedSentenceCount(label)).toBeGreaterThan(0);
  });

  it('has no pair for a question without a disclosed page pair', () => {
    expect(
      bestDisclosedPair({ pairs: first.pairs.map((p) => ({ ...p, pageDisclosed: false })) }),
    ).toBeUndefined();
    expect(disclosedSentenceCount({ answers: first.answers, pairs: [] })).toBe(0);
  });

  it('falls back to the most cited disclosed pages, else the most cited read pages', () => {
    const base = first.sources[0] as AuditSource;
    const page = (
      url: string,
      labelClass: AuditSource['labelClass'],
      cites: number,
    ): AuditSource => ({
      ...base,
      url,
      labelClass,
      notCheckedReason: labelClass === 'not_checked' ? 'robots' : null,
      citedBy: Array.from({ length: cites }, (_, i) => `s${String(i)}`),
    });
    const withDisclosed = fallbackPages({
      sources: [
        page('a', 'no_text_label', 5),
        page('b', 'disclosed', 1),
        page('c', 'disclosed', 3),
        page('d', 'disclosed', 2),
      ],
    });
    expect(withDisclosed.kind).toBe('disclosed');
    expect(withDisclosed.sources.map((s) => s.url)).toEqual(['c', 'd']);
    const without = fallbackPages({
      sources: [
        page('a', 'no_text_label', 1),
        page('b', 'not_checked', 9),
        page('c', 'brand_side', 2),
      ],
    });
    expect(without).toMatchObject({ kind: 'most_cited', notRead: 1 });
    expect(without.sources.map((s) => s.url)).toEqual(['c', 'a']);
  });

  it('quotes the most cited disclosed page, passing over the one the struck sentence quotes', () => {
    const base = SITE_AUDIT_FIXTURE.questions[0]?.sources[0];
    if (base === undefined) throw new Error('the fixture has no cited page');
    const page = (url: string, cites: number, quote: string | null): AuditSource => ({
      ...base,
      url,
      domain: `${url}.example`,
      labelClass: quote === null ? 'no_text_label' : 'disclosed',
      citedBy: Array.from({ length: cites }, (_, i) => `s${String(i)}`),
      disclosures: quote === null ? [] : [{ class: 'label_text', rule: 'r', quote }],
    });
    const sources = [page('a', 9, null), page('b', 1, '제휴 링크'), page('c', 3, '소정의 수수료')];
    expect(leadQuote({ sources }, null)).toEqual({
      url: 'c',
      domain: 'c.example',
      text: '소정의 수수료',
    });
    expect(leadQuote({ sources }, { url: 'c', text: '소정의 수수료' })).toEqual({
      url: 'b',
      domain: 'b.example',
      text: '제휴 링크',
    });
    const sameLine = [page('b', 1, '소정의 수수료'), page('c', 3, '소정의  수수료')];
    expect(leadQuote({ sources: sameLine }, { url: 'x', text: '소정의 수수료' })).toBeUndefined();
    expect(leadQuote({ sources: sameLine }, null)?.domain).toBe('c.example');
    const spacing = [
      page('b', 1, '제휴 링크'),
      page('c', 3, '이 포스팅은 쿠팡파트너스 활동의 일환'),
    ];
    expect(
      leadQuote({ sources: spacing }, { url: 'x', text: '이 포스팅은 쿠팡 파트너스 활동의  일환' })
        ?.domain,
    ).toBe('b.example');
    const marked = [
      page('b', 1, '제휴 링크'),
      page('c', 3, '💁 "이 포스팅은 쿠팡 파트너스 활동의 일환으로 수수료를 받아요'),
    ];
    expect(
      leadQuote({ sources: marked }, { url: 'x', text: '※ 이 포스팅은 쿠팡 파트너스 활동의' })
        ?.domain,
    ).toBe('b.example');
    expect(leadQuote({ sources: [page('a', 2, null)] }, null)).toBeUndefined();
  });

  it('has no lead quote when every disclosed page repeats the scene caption', () => {
    const base = SITE_AUDIT_FIXTURE.questions[0]?.sources[0];
    if (base === undefined) throw new Error('the fixture has no cited page');
    const page = (url: string, cites: number, quote: string): AuditSource => ({
      ...base,
      url,
      domain: `${url}.example`,
      labelClass: 'disclosed',
      citedBy: Array.from({ length: cites }, (_, i) => `s${String(i)}`),
      disclosures: [{ class: 'label_text', rule: 'r', quote }],
    });
    const coupang =
      '이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.';
    const sources = [
      page('scene', 5, coupang),
      page('b', 3, `"${coupang}"`),
      page('c', 2, `💁 ${coupang.replace('쿠팡 파트너스', '쿠팡파트너스')}`),
    ];
    expect(leadQuote({ sources }, { url: 'scene', text: coupang })).toBeUndefined();
    expect(
      leadQuote({ sources: [page('scene', 5, '제휴 링크')] }, { url: 'scene', text: null }),
    ).toBeUndefined();
    expect(leadQuote({ sources }, null)?.domain).toBe('scene.example');
  });

  it('reads the scene the caption quotes from the excerpt', () => {
    expect(quotedScene(undefined)).toBeNull();
    const question = SITE_AUDIT_FIXTURE.questions.find((q) => bestDisclosedPair(q) !== undefined);
    const pair = question === undefined ? undefined : bestDisclosedPair(question);
    if (question === undefined || pair === undefined) throw new Error('the fixture has a pair');
    const excerpt = pairExcerpt(question, pair);
    if (excerpt === undefined) throw new Error('the fixture pair has an excerpt');
    expect(quotedScene(excerpt)).toEqual({
      url: pair.url,
      text: excerpt.disclosure === undefined ? null : disclosureText(excerpt.disclosure),
    });
  });

  it('counts the to-do steps as the brand step, lead items and the closing group', () => {
    const beforePaying: QuestionLabel['beforePaying'] = [
      { kind: 'toggle', effect: { sentences: 1, answers: 0, pages: 1 } },
      { kind: 'copy_question', text: 'q' },
      { kind: 're_ask', surfaceId: 's', label: 'l', url: 'https://x.example/' },
    ];
    expect(toDoSteps({ beforePaying, brandSupport: [] })).toBe(2);
    expect(
      toDoSteps({ beforePaying: [{ kind: 'copy_question', text: 'q' }], brandSupport: [] }),
    ).toBe(1);
    const withPage = SITE_AUDIT_FIXTURE.questions
      .flatMap((label) => label.brandSupport)
      .find((brand) => brand.counts.noTextLabel > 0);
    if (withPage === undefined)
      throw new Error('the fixture has no brand page without a text label');
    const withoutPage = { ...withPage, counts: { ...withPage.counts, noTextLabel: 0 } };
    expect(toDoSteps({ beforePaying, brandSupport: [withPage] })).toBe(3);
    expect(toDoSteps({ beforePaying, brandSupport: [withoutPage] })).toBe(2);
  });

  it('says the landing switch strikes the one sentence it shows', () => {
    expect(SWITCH_OFF_LINE).toContain('답변 속에서도 이 문장에 줄을 그어요');
    expect(SWITCH_ON_LINE).toContain('이 문장에 줄을 그었어요');
  });

  it('states the question-page strike on one basis when a lead pair sits in an answer struck whole', () => {
    // One answer cites only disclosed pages and holds the pair; one sentence elsewhere is struck.
    const effect = { answers: 1, sentences: 1, pages: 2 };
    expect(questionPageStrikeLine(effect)).toBe(
      '질문 페이지에서는 답변 1개 전체와 다른 답변의 문장 1개에 줄을 그어요.',
    );
    expect(questionPageStrikeLine({ answers: 1, sentences: 0, pages: 0 })).toBe(
      '질문 페이지에서는 답변 1개 전체에 줄을 그어요.',
    );
    expect(questionPageStrikeLine({ answers: 0, sentences: 3, pages: 0 })).toBe(
      '질문 페이지에서는 답변 문장 3개에 줄을 그어요.',
    );
    expect(questionPageStrikeLine({ answers: 0, sentences: 0, pages: 4 })).toBeNull();
    expect(questionPageEffectNote(effect)).toBe(
      "질문 페이지에서 '협찬 빼고 보기'를 켜면 답변 1개 전체와 다른 답변의 문장 1개에 줄을 긋고 인용 페이지 2곳을 접어요.",
    );
    expect(questionPageEffectNote({ answers: 2, sentences: 0, pages: 0 })).toBe(
      "질문 페이지에서 '협찬 빼고 보기'를 켜면 답변 2개 전체에 줄을 그어요.",
    );
    expect(questionPageEffectNote({ answers: 0, sentences: 0, pages: 0 })).toContain(
      '가릴 것이 없어요',
    );
  });

  it('states both editions only when a previous one exists', () => {
    const line = changeLine(first, '2026-12-20');
    expect(line.current.disclosedPages).toBe(first.counts.disclosedPages.k);
    expect(changeLine({ ...first, previous: null }, '2026-12-20').previous).toBeNull();
  });

  it('names the highest and lowest category with n', () => {
    const spread = categorySpread({
      byCategory: [
        { categoryKey: 'a', nameKo: 'A', purchase: true, count: { k: 1, n: 10 } },
        { categoryKey: 'b', nameKo: 'B', purchase: true, count: { k: 5, n: 10 } },
        { categoryKey: 'c', nameKo: 'C', purchase: false, count: { k: 0, n: 0 } },
      ],
    });
    expect(spread?.highest.categoryKey).toBe('b');
    expect(spread?.lowest).toEqual({ categoryKey: 'a', nameKo: 'A', count: { k: 1, n: 10 } });
  });

  it('writes a watch change only for questions changed by the shared rule', () => {
    const changed = audit.changedQuestions[0];
    const label = audit.questions.find((q) => q.questionSlug === changed?.questionSlug);
    if (label === undefined) throw new Error('fixture has no changed question');
    const text = watchChangeText(audit, label) ?? '';
    expect(text).toMatch(/최소 \d+(곳|개|쌍)/);
    if (audit.headline.previous !== null) {
      expect(text).toContain(shortDate(audit.headline.previous.week));
      expect(text).toContain(shortDate(audit.week));
    }
    const unchanged = audit.questions.find(
      (q) => !audit.changedQuestions.some((c) => c.questionSlug === q.questionSlug),
    );
    if (unchanged !== undefined) expect(watchChangeText(audit, unchanged)).toBeNull();
  });
});

describe('watchReason', () => {
  it('says what watching does before a press and confirms in the same place after it', () => {
    expect(watchReason('2026-12-27', false)).toBe(
      '지켜보면 12월 27일 에디션에서 바뀔 때 첫 화면에 보여 줘요',
    );
    expect(watchReason('2026-12-27', true)).toBe(
      '지켜보는 중이에요. 12월 27일 에디션에서 바뀌면 성분표 아래에 보여 줘요. 이 기기에만 저장돼요.',
    );
  });
});

describe('moreSummary', () => {
  it('names the to-do steps it holds, never the brands that sit under the action bar', () => {
    expect(moreSummary(3, true)).toBe('할 일 3가지 더 보기');
  });

  it('leaves the to-do steps out when they stay outside as the primary button', () => {
    expect(moreSummary(4, false)).toBe('자세히 보기');
  });
});
