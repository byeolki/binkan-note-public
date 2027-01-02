import { describe, expect, it } from 'vitest';
import {
  CHECK_OUTCOME_INVITATION,
  SEEN_INVITATION,
  SEEN_INVITATION_UNSAVED,
  brandSeenLine,
  checkOutcomeLine,
  checkStatusLine,
  clearSeen,
  countSeenQuestions,
  currentSeen,
  isSeenChange,
  questionSeenLine,
  readSeen,
  remainingAfterCheck,
  seenKey,
  seenSlugs,
  storeSeen,
  tallySeen,
  toggleSeen,
  type CheckBrand,
  type SeenMarks,
} from '../../src/components/page-seen.ts';
import type { StorageLike } from '../../src/components/watch.ts';

/** The expected record line: every space inside a part is a no-break space. */
function seenLine(plain: string): string {
  return plain
    .split(' · ')
    .map((part) => part.replaceAll(' ', '\u00a0'))
    .join(' · ');
}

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
    expect(questionSeenLine([A, C], stored, true)).toContain(seenLine('열어 본 페이지 1곳'));
  });

  it('the brand line counts the open pages first, names folded ones apart and ends with 확인 끝', () => {
    const pages = { open: [A, B, C], folded: [D] };
    expect(brandSeenLine(pages, marks({ [A]: 'saw' }))).toEqual({
      text: seenLine('내 확인 · 먼저 볼 3곳 중 1곳 확인 · 표시 본 곳 1곳 · 못 본 곳 0곳'),
      isDone: false,
    });
    expect(brandSeenLine(pages, marks({ [A]: 'saw', [D]: 'none' }))).toEqual({
      text: seenLine(
        '내 확인 · 먼저 볼 3곳 중 1곳 확인 · 나머지 목록에서 1곳 더 · 표시 본 곳 1곳 · 못 본 곳 1곳',
      ),
      isDone: false,
    });
    expect(brandSeenLine(pages, marks({ [D]: 'saw' })).text).toBe(
      seenLine(
        '내 확인 · 먼저 볼 3곳 중 0곳 확인 · 나머지 목록에서 1곳 더 · 표시 본 곳 1곳 · 못 본 곳 0곳',
      ),
    );
    expect(brandSeenLine(pages, marks({ [A]: 'saw', [B]: 'none', [C]: 'none' }))).toEqual({
      text: seenLine('내 확인 · 먼저 볼 3곳 확인 끝 · 표시 본 곳 1곳 · 못 본 곳 2곳'),
      isDone: true,
    });
    expect(
      brandSeenLine(pages, marks({ [A]: 'saw', [B]: 'none', [C]: 'none', [D]: 'saw' })),
    ).toEqual({
      text: seenLine(
        '내 확인 · 먼저 볼 3곳 확인 끝 · 나머지 목록에서 1곳 더 · 표시 본 곳 2곳 · 못 본 곳 2곳',
      ),
      isDone: true,
    });
  });

  it('the brand line writes a zero plain and holds for a brand with one page', () => {
    const pages = { open: [A], folded: [] };
    expect(brandSeenLine(pages, new Map())).toEqual({
      text: seenLine('내 확인 · 먼저 볼 1곳 중 0곳 확인'),
      isDone: false,
    });
    expect(brandSeenLine(pages, marks({ [A]: 'none' }))).toEqual({
      text: seenLine('내 확인 · 먼저 볼 1곳 확인 끝 · 표시 본 곳 0곳 · 못 본 곳 1곳'),
      isDone: true,
    });
    expect(brandSeenLine(pages, marks({ [B]: 'saw' })).text).toBe(
      seenLine('내 확인 · 먼저 볼 1곳 중 0곳 확인'),
    );
  });

  it("the list line is the invitation at zero and says the numbers are the visitor's own", () => {
    expect(questionSeenLine([A, B], new Map(), true)).toBe(SEEN_INVITATION);
    expect(SEEN_INVITATION).toBe(
      seenLine('내 확인 기록 · 아직 누른 곳이 없어요 · 이 기기에만 저장돼요'),
    );
    expect(questionSeenLine([A], marks({ [B]: 'saw' }), true)).toBe(SEEN_INVITATION);
    expect(questionSeenLine([A, B, C], marks({ [A]: 'saw', [B]: 'none' }), true)).toBe(
      seenLine(
        '내 확인 기록 · 이 질문에서 열어 본 페이지 2곳 · 표시 본 곳 1곳 · 못 본 곳 1곳 · 내가 누른 것만 센 수 · 이 기기에만 저장돼요',
      ),
    );
  });

  it('the list line says the record is lost on close when storage refused', () => {
    expect(questionSeenLine([A], new Map(), false)).toBe(SEEN_INVITATION_UNSAVED);
    expect(SEEN_INVITATION_UNSAVED).toBe(
      `${seenLine('내 확인 기록 · 아직 누른 곳이 없어요')}. 이 브라우저는 저장이 막혀 있어 화면을 닫으면 사라져요`,
    );
    expect(questionSeenLine([A], marks({ [A]: 'saw' }), false)).toBe(
      `${seenLine('내 확인 기록 · 이 질문에서 열어 본 페이지 1곳 · 표시 본 곳 1곳 · 못 본 곳 0곳 · 내가 누른 것만 센 수')} · 이 브라우저는 저장이 막혀 있어 화면을 닫으면 사라져요`,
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

/** The expected outcome line: plain spaces kept only inside brand names. */
const nb = (text: string): string => text.replaceAll(' ', '\u00a0');

function urls(prefix: string, count: number): string[] {
  return Array.from(
    { length: count },
    (_, index) => `https://${prefix}.example.com/${String(index)}`,
  );
}

describe('remainingAfterCheck', () => {
  const brand = { total: 2, urls: [A, B] };

  it('lowers M by the pages marked as showing a label and counts the unmarked ones', () => {
    expect(remainingAfterCheck(brand, marks({ [A]: 'saw' }))).toEqual({
      before: 2,
      after: 1,
      unmarked: 1,
    });
    expect(remainingAfterCheck(brand, new Map())).toEqual({ before: 2, after: 2, unmarked: 2 });
  });

  it('leaves M where it was for "표시 못 봤어요" and ignores marks on other pages', () => {
    expect(remainingAfterCheck(brand, marks({ [A]: 'none', [C]: 'saw' }))).toEqual({
      before: 2,
      after: 2,
      unmarked: 1,
    });
  });

  it('keeps a brand with no such page at zero', () => {
    expect(remainingAfterCheck({ total: 0, urls: [] }, marks({ [A]: 'saw' }))).toEqual({
      before: 0,
      after: 0,
      unmarked: 0,
    });
  });

  it('lowers both brands for one page they share', () => {
    const shared = marks({ [B]: 'saw' });
    expect(remainingAfterCheck({ total: 2, urls: [A, B] }, shared).after).toBe(1);
    expect(remainingAfterCheck({ total: 1, urls: [B] }, shared).after).toBe(0);
  });
});

describe('checkOutcomeLine and checkStatusLine', () => {
  const sealy: CheckBrand = { name: '씰리 (Sealy)', total: 2, urls: [A, B], listed: 2, note: null };
  const yeobaek: CheckBrand = {
    name: '여백 에센셜 매트리스',
    total: 0,
    urls: [],
    listed: 0,
    note: null,
  };
  const line = (...parts: string[]): string =>
    [nb('내 확인 뒤 남는 인용 페이지'), ...parts, nb('내가 누른 것만 반영한 수')].join(' · ');

  it('invites a press until a page of either brand has a mark', () => {
    expect(checkOutcomeLine([sealy, yeobaek], new Map())).toBe(CHECK_OUTCOME_INVITATION);
    expect(checkOutcomeLine([sealy, yeobaek], marks({ [C]: 'saw' }))).toBe(
      CHECK_OUTCOME_INVITATION,
    );
    expect(CHECK_OUTCOME_INVITATION).toBe('누르면 남는 인용 페이지를 여기서 다시 세어 줘요.');
  });

  it('writes the table of the agreed copy for one "봤어요", then both marks, then only "못 봤어요"', () => {
    const one = marks({ [A]: 'saw' });
    const recounted = line(
      `씰리 (Sealy) ${nb('2곳 → 1곳')}`,
      `여백 에센셜 매트리스 ${nb('0곳 그대로')}`,
    );
    expect(checkOutcomeLine([sealy, yeobaek], one)).toBe(recounted);
    expect(checkStatusLine([A, B], one, true)).toEqual({
      text: seenLine(
        '내 확인 · 먼저 볼 2곳 중 1곳 확인 · 표시 본 곳 1곳 · 못 본 곳 0곳 · 이 기기에만 저장돼요',
      ),
      isDone: false,
    });

    const both = marks({ [A]: 'saw', [B]: 'none' });
    expect(checkOutcomeLine([sealy, yeobaek], both)).toBe(recounted);
    expect(checkStatusLine([A, B], both, true)).toEqual({
      text: seenLine(
        '내 확인 · 먼저 볼 2곳 확인 끝 · 표시 본 곳 1곳 · 못 본 곳 1곳 · 이 기기에만 저장돼요',
      ),
      isDone: true,
    });

    expect(checkOutcomeLine([sealy, yeobaek], marks({ [A]: 'none' }))).toBe(
      line(`씰리 (Sealy) ${nb('2곳 그대로')}`, `여백 에센셜 매트리스 ${nb('0곳 그대로')}`),
    );
  });

  it('never calls the visitor-made line a site or GenRank.com figure', () => {
    const outputs = [
      checkOutcomeLine([sealy, yeobaek], new Map()),
      checkOutcomeLine([sealy, yeobaek], marks({ [A]: 'saw' })),
      checkOutcomeLine([sealy, yeobaek], marks({ [A]: 'none', [B]: 'saw' })),
    ];
    for (const output of outputs) expect(output).not.toMatch(/자체|GenRank/u);
  });

  it('starts at zero and says so when storage refuses', () => {
    expect(checkStatusLine([A, B], new Map(), true).text).toBe(
      seenLine('내 확인 · 먼저 볼 2곳 중 0곳 확인 · 이 기기에만 저장돼요'),
    );
    expect(checkStatusLine([A], marks({ [A]: 'saw' }), false).text).toBe(
      `${seenLine('내 확인 · 먼저 볼 1곳 확인 끝 · 표시 본 곳 1곳 · 못 본 곳 0곳')} · 이 브라우저는 저장이 막혀 있어 화면을 닫으면 사라져요`,
    );
  });

  it('adds the unmarked pages of a brand whose M is larger than its listed pages', () => {
    const mbest = urls('mbest', 16);
    const milk = urls('milk', 6);
    const brands: CheckBrand[] = [
      { name: '엠베스트', total: 16, urls: mbest, listed: 3, note: null },
      { name: '밀크T 중학', total: 6, urls: milk, listed: 3, note: null },
    ];
    const pressed = marks({
      [mbest[0] ?? '']: 'saw',
      [mbest[1] ?? '']: 'none',
      [mbest[2] ?? '']: 'none',
    });
    expect(checkOutcomeLine(brands, pressed)).toBe(
      line(
        `엠베스트 ${nb('16곳 → 15곳')} ${nb('(아직 안 누른 곳 13곳)')}`,
        `밀크T 중학 ${nb('6곳 그대로')} ${nb('(아직 안 누른 곳 6곳)')}`,
      ),
    );
    // A mark pressed on the question page under the fold counts here too.
    const folded = marks({ [mbest[10] ?? '']: 'saw' });
    expect(checkOutcomeLine(brands, folded)).toContain(
      `${nb('16곳 → 15곳')} ${nb('(아직 안 누른 곳 15곳)')}`,
    );
  });

  it('keeps the first-screen note of a brand no read page names', () => {
    const redPen: CheckBrand = {
      name: '빨간펜',
      total: 0,
      urls: [],
      listed: 0,
      note: '읽은 곳엔 이름 없음 · 못 읽은 곳 1',
    };
    const woongjin: CheckBrand = {
      name: '웅진씽크빅',
      total: 2,
      urls: [A, B],
      listed: 2,
      note: null,
    };
    expect(checkOutcomeLine([redPen, woongjin], marks({ [B]: 'saw' }))).toBe(
      line(
        `빨간펜 ${nb('읽은 곳엔 이름 없음')} ${nb('(못 읽은 곳 1)')}`,
        `웅진씽크빅 ${nb('2곳 → 1곳')}`,
      ),
    );
  });

  it('lowers both brands for a "봤어요" on the page they share', () => {
    const klook: CheckBrand = { name: '클룩', total: 4, urls: [A, B, C, D], listed: 3, note: null };
    const mrt: CheckBrand = {
      name: '마이리얼트립',
      total: 3,
      urls: [A, 'https://x.example.com/e', 'https://x.example.com/f'],
      listed: 3,
      note: null,
    };
    expect(checkOutcomeLine([klook, mrt], marks({ [A]: 'saw' }))).toBe(
      line(
        `클룩 ${nb('4곳 → 3곳')} ${nb('(아직 안 누른 곳 3곳)')}`,
        `마이리얼트립 ${nb('3곳 → 2곳')}`,
      ),
    );
  });
});

describe('seenSlugs', () => {
  it('lists the questions with a stored mark and ignores keys it did not write', () => {
    const storage = memoryStorage({
      [seenKey('marked')]: JSON.stringify({ [A]: 'saw', [B]: 'none' }),
      [seenKey('not-ours')]: JSON.stringify({ [A]: 'maybe' }),
      [seenKey('empty')]: '{}',
      'hyeopchan:found:other': JSON.stringify({ [A]: { w: '2026-12-27', f: true, s: null } }),
      'other-site:seen:x': JSON.stringify({ [A]: 'saw' }),
    });
    expect(seenSlugs(storage)).toEqual(['marked']);
  });

  it('returns none on blocked or throwing storage', () => {
    expect(seenSlugs(null)).toEqual([]);
    expect(seenSlugs(throwingStorage())).toEqual([]);
  });
});
