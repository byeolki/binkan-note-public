import { describe, expect, it } from 'vitest';
import {
  SEEN_INVITATION,
  SEEN_INVITATION_UNSAVED,
  brandSeenLine,
  clearSeen,
  countSeenQuestions,
  currentSeen,
  isSeenChange,
  questionSeenLine,
  readSeen,
  seenKey,
  storeSeen,
  tallySeen,
  toggleSeen,
  type SeenMarks,
} from '../../src/components/page-seen.ts';
import type { StorageLike } from '../../src/components/watch.ts';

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

const A = 'https://blog.example.com/a';
const B = 'https://cafe.example.com/b';
const C = 'https://news.example.com/c';
const D = 'https://blog.example.com/d';

function marks(entries: Record<string, 'saw' | 'none'>): SeenMarks {
  return new Map(Object.entries(entries));
}

describe('내 확인 기록', () => {
  it('stores the marks of one question under its own key and reads them back', () => {
    const storage = memoryStorage();
    expect(storeSeen(storage, 'q-one', marks({ [A]: 'saw', [B]: 'none' }))).toBe(true);
    expect(storeSeen(storage, 'q-two', marks({ [A]: 'none' }))).toBe(true);
    expect([...storage.entries.keys()]).toEqual(['hyeopchan:seen:q-one', 'hyeopchan:seen:q-two']);
    expect(seenKey('q-one')).toBe('hyeopchan:seen:q-one');
    expect(Object.fromEntries(readSeen(storage, 'q-one'))).toEqual({ [A]: 'saw', [B]: 'none' });
    expect(Object.fromEntries(readSeen(storage, 'q-two'))).toEqual({ [A]: 'none' });
    expect(readSeen(storage, 'q-three').size).toBe(0);
  });

  it('acts on the stored marks while writes succeed and keeps the in-memory ones once refused', () => {
    const storage = memoryStorage();
    storeSeen(storage, 'q-one', marks({ [B]: 'none' }));
    const inMemory = marks({ [A]: 'saw' });
    expect(Object.fromEntries(currentSeen(storage, 'q-one', inMemory, true))).toEqual({
      [B]: 'none',
    });
    storage.entries.clear();
    expect(currentSeen(storage, 'q-one', inMemory, true).size).toBe(0);
    expect(currentSeen(throwingStorage(), 'q-one', inMemory, false)).toBe(inMemory);
    expect(currentSeen(null, 'q-one', inMemory, false)).toBe(inMemory);
  });

  it("reacts to a storage event for this question's key or a full clear only", () => {
    expect(isSeenChange(seenKey('q-one'), 'q-one')).toBe(true);
    expect(isSeenChange(null, 'q-one')).toBe(true);
    expect(isSeenChange(seenKey('q-two'), 'q-one')).toBe(false);
    expect(isSeenChange('hyeopchan:watch:q-one', 'q-one')).toBe(false);
  });

  it('pressing the same mark again removes it and the other mark replaces it', () => {
    const start = marks({ [A]: 'saw' });
    const replaced = toggleSeen(start, A, 'none');
    expect(replaced.get(A)).toBe('none');
    const removed = toggleSeen(replaced, A, 'none');
    expect(removed.has(A)).toBe(false);
    expect(toggleSeen(removed, B, 'saw').get(B)).toBe('saw');
    // Pure: the map it was given is left as it was.
    expect(start.get(A)).toBe('saw');
  });

  it('removes the key when the last mark is taken back', () => {
    const storage = memoryStorage();
    const one = toggleSeen(new Map(), A, 'saw');
    storeSeen(storage, 'q-one', one);
    expect(storage.entries.has('hyeopchan:seen:q-one')).toBe(true);
    expect(storeSeen(storage, 'q-one', toggleSeen(one, A, 'saw'))).toBe(true);
    expect(storage.entries.size).toBe(0);
  });

  it('reads a broken, foreign or oversized value and blocked storage as no marks', () => {
    const key = seenKey('q-one');
    const tooMany = Object.fromEntries(
      Array.from({ length: 501 }, (_, index) => [`${A}/${String(index)}`, 'saw']),
    );
    for (const value of [
      '{broken',
      '"saw"',
      '[]',
      '[["https://a.example", "saw"]]',
      JSON.stringify({ [A]: 'yes' }),
      JSON.stringify({ [A]: 1 }),
      JSON.stringify({ '': 'saw' }),
      JSON.stringify({ [`https://a.example/${'x'.repeat(2048)}`]: 'saw' }),
      JSON.stringify(tooMany),
      'x'.repeat(2_000_000),
    ]) {
      expect(readSeen(memoryStorage({ [key]: value }), 'q-one').size, value.slice(0, 40)).toBe(0);
    }
    expect(readSeen(throwingStorage(), 'q-one').size).toBe(0);
    expect(readSeen(null, 'q-one').size).toBe(0);
  });

  it('returns false when storage refuses the write and leaves the given marks as they were', () => {
    const given = marks({ [A]: 'saw' });
    expect(storeSeen(throwingStorage(), 'q-one', given)).toBe(false);
    expect(storeSeen(null, 'q-one', given)).toBe(false);
    expect(Object.fromEntries(given)).toEqual({ [A]: 'saw' });
  });

  it('counts listed pages only: a mark for a page the edition no longer lists is left out', () => {
    const stored = marks({ [A]: 'saw', [B]: 'none', [D]: 'saw' });
    expect(tallySeen([A, B, C], stored)).toEqual({ marked: 2, saw: 1, none: 1 });
    // A page listed under two brands counts once.
    expect(tallySeen([A, A, C], stored)).toEqual({ marked: 1, saw: 1, none: 0 });
    expect(questionSeenLine([A, C], stored, true)).toContain('열어 본 페이지 1곳');
  });

  it('the brand line counts the open pages first, names folded ones apart and ends with 확인 끝', () => {
    const pages = { open: [A, B, C], folded: [D] };
    expect(brandSeenLine(pages, marks({ [A]: 'saw' }))).toEqual({
      text: '내 확인 · 먼저 볼 3곳 중 1곳 확인 · 표시 본 곳 1곳 · 못 본 곳 0곳',
      isDone: false,
    });
    expect(brandSeenLine(pages, marks({ [A]: 'saw', [D]: 'none' }))).toEqual({
      text: '내 확인 · 먼저 볼 3곳 중 1곳 확인 · 나머지 목록에서 1곳 더 · 표시 본 곳 1곳 · 못 본 곳 1곳',
      isDone: false,
    });
    expect(brandSeenLine(pages, marks({ [D]: 'saw' })).text).toBe(
      '내 확인 · 먼저 볼 3곳 중 0곳 확인 · 나머지 목록에서 1곳 더 · 표시 본 곳 1곳 · 못 본 곳 0곳',
    );
    expect(brandSeenLine(pages, marks({ [A]: 'saw', [B]: 'none', [C]: 'none' }))).toEqual({
      text: '내 확인 · 먼저 볼 3곳 확인 끝 · 표시 본 곳 1곳 · 못 본 곳 2곳',
      isDone: true,
    });
    expect(
      brandSeenLine(pages, marks({ [A]: 'saw', [B]: 'none', [C]: 'none', [D]: 'saw' })),
    ).toEqual({
      text: '내 확인 · 먼저 볼 3곳 확인 끝 · 나머지 목록에서 1곳 더 · 표시 본 곳 2곳 · 못 본 곳 2곳',
      isDone: true,
    });
  });

  it('the brand line writes a zero plain and holds for a brand with one page', () => {
    const pages = { open: [A], folded: [] };
    expect(brandSeenLine(pages, new Map())).toEqual({
      text: '내 확인 · 먼저 볼 1곳 중 0곳 확인',
      isDone: false,
    });
    expect(brandSeenLine(pages, marks({ [A]: 'none' }))).toEqual({
      text: '내 확인 · 먼저 볼 1곳 확인 끝 · 표시 본 곳 0곳 · 못 본 곳 1곳',
      isDone: true,
    });
    expect(brandSeenLine(pages, marks({ [B]: 'saw' })).text).toBe(
      '내 확인 · 먼저 볼 1곳 중 0곳 확인',
    );
  });

  it("the list line is the invitation at zero and says the numbers are the visitor's own", () => {
    expect(questionSeenLine([A, B], new Map(), true)).toBe(SEEN_INVITATION);
    expect(SEEN_INVITATION).toBe('내 확인 기록 · 아직 누른 곳이 없어요 · 이 기기에만 저장');
    expect(questionSeenLine([A], marks({ [B]: 'saw' }), true)).toBe(SEEN_INVITATION);
    expect(questionSeenLine([A, B, C], marks({ [A]: 'saw', [B]: 'none' }), true)).toBe(
      '내 확인 기록 · 이 질문에서 열어 본 페이지 2곳 · 표시 본 곳 1곳 · 못 본 곳 1곳 · 내가 누른 것만 센 수 · 이 기기에만 저장',
    );
  });

  it('the list line says the record is lost on close when storage refused', () => {
    expect(questionSeenLine([A], new Map(), false)).toBe(SEEN_INVITATION_UNSAVED);
    expect(SEEN_INVITATION_UNSAVED).toBe(
      '내 확인 기록 · 아직 누른 곳이 없어요 · 이 브라우저는 저장이 막혀 있어 화면을 닫으면 사라져요',
    );
    expect(questionSeenLine([A], marks({ [A]: 'saw' }), false)).toBe(
      '내 확인 기록 · 이 질문에서 열어 본 페이지 1곳 · 표시 본 곳 1곳 · 못 본 곳 0곳 · 내가 누른 것만 센 수 · 이 브라우저는 저장이 막혀 있어 화면을 닫으면 사라져요',
    );
  });

  it("counts and clears every question's marks and nothing else in storage", () => {
    const storage = memoryStorage({
      'hyeopchan:watch:q-one@2026-12-20': '1',
      'hyeopchan:brands:q-one': 'aaaa1111',
      'other-site': 'kept',
    });
    storeSeen(storage, 'q-one', marks({ [A]: 'saw' }));
    storeSeen(storage, 'q-two', marks({ [B]: 'none' }));
    expect(countSeenQuestions(storage)).toBe(2);
    expect(clearSeen(storage)).toBe(true);
    expect(countSeenQuestions(storage)).toBe(0);
    expect([...storage.entries.keys()]).toEqual([
      'hyeopchan:watch:q-one@2026-12-20',
      'hyeopchan:brands:q-one',
      'other-site',
    ]);
    expect(countSeenQuestions(throwingStorage())).toBe(0);
    expect(clearSeen(throwingStorage())).toBe(false);
    expect(clearSeen(null)).toBe(false);
  });
});
