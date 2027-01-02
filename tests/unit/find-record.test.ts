import { describe, expect, it } from 'vitest';
import {
  FIND_START_KEY,
  MAX_AWAY_MS,
  MIN_AWAY_MS,
  UNSAVED_NOTE,
  allDoneLine,
  awayClass,
  awayHeading,
  awaySeconds,
  clearFind,
  countFindQuestions,
  findDescription,
  findKey,
  findSlugs,
  foundSentence,
  nextLabel,
  notFoundNote,
  notFoundSentence,
  parseFindResults,
  parseFindStart,
  readAllFindResults,
  readFindResults,
  readFindStart,
  sharedText,
  storeFindResults,
  storeFindStart,
  tallyFind,
  tallyLine,
  targetNote,
  timeText,
  withResult,
  withoutResult,
} from '../../src/components/find-record.ts';
import type { StorageLike } from '../../src/components/watch.ts';

const WEEK = '2026-12-27';
const URL_A = 'https://a.example/post';
const URL_B = 'https://b.example/post';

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

const refusing: StorageLike = {
  length: 0,
  key: () => null,
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
  removeItem: () => {
    throw new Error('blocked');
  },
};

describe('time away', () => {
  it('says nothing under 3 seconds, states the time up to 10 minutes, and drops it after', () => {
    expect(awayClass(0)).toBe('too_soon');
    expect(awayClass(MIN_AWAY_MS - 1)).toBe('too_soon');
    expect(awayClass(MIN_AWAY_MS)).toBe('timed');
    expect(awayClass(MAX_AWAY_MS)).toBe('timed');
    expect(awayClass(MAX_AWAY_MS + 1)).toBe('too_long');
    expect(awaySeconds(MIN_AWAY_MS)).toBe(3);
    expect(awaySeconds(48_400)).toBe(48);
    expect(awaySeconds(MAX_AWAY_MS)).toBe(600);
    expect(awaySeconds(MAX_AWAY_MS + 1)).toBeNull();
    expect(awaySeconds(1_000)).toBeNull();
  });

  it('writes times in words, never as a clock', () => {
    expect(timeText(3)).toBe('3초');
    expect(timeText(59)).toBe('59초');
    expect(timeText(60)).toBe('1분');
    expect(timeText(72)).toBe('1분 12초');
    expect(timeText(600)).toBe('10분');
    for (const seconds of [3, 59, 60, 72, 600]) expect(timeText(seconds)).not.toContain(':');
  });

  it('heads the panel with the time away, or without it past 10 minutes', () => {
    expect(awayHeading(48)).toBe('다녀오는 데 48초 걸렸어요');
    expect(awayHeading(72)).toBe('다녀오는 데 1분 12초 걸렸어요');
    expect(awayHeading(null)).toBe('10분 넘게 다녀오셨어요');
  });

  it('writes the found and not-found sentences with and without a time', () => {
    expect(foundSentence(48)).toBe('48초 만에 찾았어요.');
    expect(foundSentence(null)).toBe('찾았어요.');
    expect(notFoundSentence(48)).toBe('48초 동안 찾지 못했어요.');
    expect(notFoundSentence(null)).toBe('찾지 못했어요.');
    expect(notFoundNote('12월 27일')).toBe(
      '12월 27일 에디션에 읽었을 때는 이 문장이 글에 있었어요. 그 뒤에 글이 바뀌었거나 접힌 부분에 있을 수 있어요.',
    );
  });

  it('counts the next target and the end of the list', () => {
    expect(nextLabel(7, 2)).toBe('다음 글 찾아보기 (7곳 중 2번째)');
    expect(allDoneLine(3)).toBe('3곳을 모두 찾아봤어요');
    expect(findDescription('pricepick.shop')).toBe(
      '새 탭에서 pricepick.shop 글이 열려요. 돌아오면 다녀오는 데 걸린 시간을 알려 드려요.',
    );
    expect(targetNote('pricepick.shop', '12월 27일')).toBe(
      'pricepick.shop · 12월 27일 에디션에 읽은 문장',
    );
  });
});

describe('the stored start', () => {
  const start = { slug: 'q1', url: URL_A, week: WEEK, startedAt: 1_000 };

  it('reads back what it stored', () => {
    const storage = memoryStorage();
    expect(storeFindStart(storage, start)).toBe(true);
    expect(readFindStart(storage)).toEqual(start);
  });

  it('rejects anything it did not write', () => {
    expect(parseFindStart(null)).toBeNull();
    expect(parseFindStart({ ...start, week: '12월 27일' })).toBeNull();
    expect(parseFindStart({ ...start, startedAt: -1 })).toBeNull();
    expect(parseFindStart({ ...start, url: '' })).toBeNull();
    expect(readFindStart(memoryStorage({ [FIND_START_KEY]: '{not json' }))).toBeNull();
  });

  it('works without storage', () => {
    expect(storeFindStart(null, start)).toBe(false);
    expect(storeFindStart(refusing, start)).toBe(false);
    expect(readFindStart(refusing)).toBeNull();
  });
});

describe('the find record', () => {
  it('keeps one entry per page and reads back only the entries of this edition', () => {
    const storage = memoryStorage();
    const results = withResult(withResult(new Map(), URL_A, { found: true, seconds: 48 }), URL_B, {
      found: false,
      seconds: null,
    });
    expect(storeFindResults(storage, 'q1', WEEK, results)).toBe(true);
    expect(readFindResults(storage, 'q1', WEEK)).toEqual(results);
    expect(readFindResults(storage, 'q1', '2026-12-20').size).toBe(0);
  });

  it('rejects malformed records and drops the entries of another edition', () => {
    expect(parseFindResults({ [URL_A]: { w: WEEK, f: 'yes', s: 1 } }, WEEK).size).toBe(0);
    expect(parseFindResults({ [URL_A]: { w: WEEK, f: true, s: 601 } }, WEEK).size).toBe(0);
    expect(parseFindResults([], WEEK).size).toBe(0);
    const mixed = parseFindResults(
      { [URL_A]: { w: WEEK, f: true, s: 3 }, [URL_B]: { w: '2026-12-20', f: true, s: 9 } },
      WEEK,
    );
    expect([...mixed.keys()]).toEqual([URL_A]);
  });

  it('removes the key when the last entry goes, which a retry does', () => {
    const storage = memoryStorage();
    const results = withResult(new Map(), URL_A, { found: false, seconds: 12 });
    storeFindResults(storage, 'q1', WEEK, results);
    storeFindResults(storage, 'q1', WEEK, withoutResult(results, URL_A));
    expect(storage.entries.has(findKey('q1'))).toBe(false);
  });

  it('counts, reads and clears every question, and leaves other keys alone', () => {
    const storage = memoryStorage({ 'hyeopchan:seen:q1': '{}' });
    storeFindResults(storage, 'q1', WEEK, new Map([[URL_A, { found: true, seconds: 48 }]]));
    storeFindResults(storage, 'q2', WEEK, new Map([[URL_B, { found: false, seconds: 90 }]]));
    storeFindStart(storage, { slug: 'q1', url: URL_A, week: WEEK, startedAt: 0 });
    expect(countFindQuestions(storage)).toBe(2);
    expect(readAllFindResults(storage, WEEK)).toHaveLength(2);
    expect(clearFind(storage)).toBe(true);
    expect([...storage.entries.keys()]).toEqual(['hyeopchan:seen:q1']);
    expect(clearFind(refusing)).toBe(false);
    expect(countFindQuestions(null)).toBe(0);
  });
});

describe('the tally', () => {
  it('leaves zero parts out', () => {
    expect(tallyLine(tallyFind([{ found: true, seconds: 48 }]))).toBe(
      '내 기록 · 찾은 표시 1곳 · 가장 오래 걸린 글 48초',
    );
    expect(
      tallyLine(
        tallyFind([
          { found: true, seconds: 48 },
          { found: false, seconds: 72 },
        ]),
      ),
    ).toBe('내 기록 · 찾은 표시 1곳 · 못 찾은 표시 1곳 · 가장 오래 걸린 글 1분 12초');
    expect(tallyLine(tallyFind([{ found: false, seconds: null }]))).toBe(
      '내 기록 · 못 찾은 표시 1곳',
    );
  });

  it('says plainly when the record cannot be kept', () => {
    expect(UNSAVED_NOTE).toBe('이 브라우저에서는 기록을 저장할 수 없어, 화면을 닫으면 사라져요.');
  });
});

describe('the shared text', () => {
  it('states the visitor time, the source and the edition', () => {
    expect(
      sharedText({
        question: '매트리스 추천해 줘',
        seconds: 48,
        editionLabel: '2026년 12월 27일 에디션',
      }),
    ).toBe(
      '「매트리스 추천해 줘」에 AI 답변이 출처로 단 글에서 협찬·제휴 표시를 찾는 데 48초 걸렸어요. 출처: GenRank.com, 2026년 12월 27일 에디션',
    );
    expect(
      sharedText({ question: '질문', seconds: null, editionLabel: '2026년 12월 27일 에디션' }),
    ).toContain('협찬·제휴 표시를 찾았어요. 출처: GenRank.com');
  });
});

describe('findSlugs', () => {
  const entry = (week: string, found: boolean): string =>
    JSON.stringify({ [URL_A]: { w: week, f: found, s: null } });

  it('keeps only the questions with an entry of the given edition', () => {
    const storage = memoryStorage({
      [findKey('this-week')]: entry(WEEK, true),
      [findKey('older')]: entry('2026-12-20', false),
      [findKey('broken')]: '{not json',
      'hyeopchan:seen:other': JSON.stringify({ [URL_A]: 'saw' }),
      unrelated: entry(WEEK, true),
    });
    expect(findSlugs(storage, WEEK)).toEqual(['this-week']);
  });

  it('returns none on blocked or throwing storage', () => {
    const fail = (): never => {
      throw new Error('blocked');
    };
    expect(findSlugs(null, WEEK)).toEqual([]);
    expect(
      findSlugs({ length: 1, key: fail, getItem: fail, setItem: fail, removeItem: fail }, WEEK),
    ).toEqual([]);
  });
});
