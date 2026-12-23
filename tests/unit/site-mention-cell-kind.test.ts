import { describe, expect, it } from 'vitest';
import type { MentionGridCell, MentionGridRow, Surface } from '../../src/contracts/types.ts';
import {
  blankQuestions,
  chipKind,
  chipKindsShown,
  rowChips,
  rowWeekTally,
  rowWindowCount,
} from '../../src/components/mention-cell-kind.ts';
import {
  bigNumberLine,
  chipLabel,
  rowWeekBrief,
  rowWeekLine,
  rowWindowLine,
} from '../../src/components/copy.ts';

const LATEST = '2026-12-20';
const EARLIER = '2026-12-13';

const surfaces: Surface[] = [
  { id: 'a', name: 'A', weight: 0.6 },
  { id: 'b', name: 'B', weight: 0.4 },
];

type Cell = Pick<MentionGridCell, 'state' | 'rivalNamed'>;

function cellAt(week: string, cell: Cell): MentionGridCell {
  return cell.rivalNamed === undefined
    ? { week, state: cell.state }
    : { week, state: cell.state, rivalNamed: cell.rivalNamed };
}

function row(slug: string, latest: [Cell, Cell], earlier?: [Cell, Cell]): MentionGridRow {
  const ids = ['a', 'b'] as const;
  return {
    questionSlug: slug,
    questionText: slug,
    genrankUrl: `https://example.test/${slug}`,
    questionState: 'active',
    bySurface: ids.map((id, index) => {
      const weeks: MentionGridCell[] = [
        cellAt(EARLIER, earlier?.[index] ?? notMeasured),
        cellAt(LATEST, latest[index] ?? notMeasured),
      ];
      const k = weeks.filter((w) => w.state === 'mentioned').length;
      const n = weeks.filter((w) => w.state === 'mentioned' || w.state === 'not_mentioned').length;
      return { surfaceId: id, weeks, count: { k, n } };
    }),
  };
}

const named: Cell = { state: 'mentioned', rivalNamed: false };
const rivals: Cell = { state: 'not_mentioned', rivalNamed: true };
const neither: Cell = { state: 'not_mentioned', rivalNamed: false };
const noAnswer: Cell = { state: 'no_answer' };
const notMeasured: Cell = { state: 'not_measured' };

describe('chipKind', () => {
  it('maps each cell state to one chip', () => {
    expect(chipKind(named)).toBe('named');
    expect(chipKind({ state: 'mentioned', rivalNamed: true })).toBe('named');
    expect(chipKind(rivals)).toBe('rivals');
    expect(chipKind(neither)).toBe('neither');
    expect(chipKind({ state: 'not_mentioned' })).toBe('neither');
    expect(chipKind(noAnswer)).toBe('no_answer');
    expect(chipKind(notMeasured)).toBe('not_measured');
  });
});

describe('rowChips', () => {
  it('gives one chip per site surface for the asked week, in surface order', () => {
    const chips = rowChips(row('q', [rivals, named], [named, named]), surfaces, LATEST);
    expect(chips.map((chip) => [chip.surface.id, chip.kind])).toEqual([
      ['a', 'rivals'],
      ['b', 'named'],
    ]);
  });

  it('reads a surface or week the row lacks as not measured', () => {
    const extra: Surface[] = [...surfaces, { id: 'c', name: 'C', weight: 0.1 }];
    const chips = rowChips(row('q', [rivals, named]), extra, '2026-12-27');
    expect(chips.map((chip) => chip.kind)).toEqual([
      'not_measured',
      'not_measured',
      'not_measured',
    ]);
  });
});

describe('rowWeekTally', () => {
  it('counts answered and naming surfaces in one week only', () => {
    expect(rowWeekTally(row('q', [named, noAnswer], [named, named]), LATEST)).toEqual({
      answered: 1,
      named: 1,
    });
    expect(rowWeekTally(row('q', [rivals, neither]), LATEST)).toEqual({ answered: 2, named: 0 });
  });
});

describe('blankQuestions', () => {
  it('counts rows where no surface named the brand in the latest week', () => {
    const grid = [
      row('blank-1', [rivals, neither], [named, named]),
      row('hit', [rivals, named]),
      row('blank-2', [rivals, noAnswer]),
    ];
    expect(blankQuestions({ grid }, LATEST)).toEqual({
      blank: 2,
      total: 3,
      rows: [true, false, true],
    });
  });

  it('leaves rows with no answered cell that week out of count and total', () => {
    const grid = [
      row('blank', [rivals, rivals]),
      row('new', [notMeasured, noAnswer], [named, named]),
      row('hit', [named, neither]),
    ];
    expect(blankQuestions({ grid }, LATEST)).toEqual({ blank: 1, total: 2, rows: [true, false] });
  });

  it('reads the earlier weeks as unrelated', () => {
    const grid = [row('q', [rivals, rivals], [named, named])];
    expect(blankQuestions({ grid }, EARLIER)).toEqual({ blank: 0, total: 1, rows: [false] });
    expect(blankQuestions({ grid }, LATEST)).toEqual({ blank: 1, total: 1, rows: [true] });
  });

  it('is zero of zero for an empty grid', () => {
    expect(blankQuestions({ grid: [] }, LATEST)).toEqual({ blank: 0, total: 0, rows: [] });
  });
});

describe('chipKindsShown', () => {
  it('lists the kinds the rows show in the given weeks, gap state first', () => {
    const rows = [row('q1', [named, noAnswer], [rivals, notMeasured]), row('q2', [neither, named])];
    expect(chipKindsShown(rows, surfaces, [LATEST])).toEqual(['named', 'neither', 'no_answer']);
    expect(chipKindsShown(rows, surfaces, [EARLIER, LATEST])).toEqual([
      'rivals',
      'named',
      'neither',
      'no_answer',
      'not_measured',
    ]);
  });
});

describe('rowWindowCount', () => {
  it('sums the per-surface window counts', () => {
    expect(rowWindowCount(row('q', [named, rivals], [named, noAnswer]))).toEqual({ k: 2, n: 3 });
  });
});

describe('bright copy', () => {
  it('names the week in the big number so it cannot read as the 4-week verdict', () => {
    expect(bigNumberLine({ blank: 4, total: 6, brand: 'Spaces' })).toBe(
      '이번 주 질문 6개 중 4개에서 어느 AI도 Spaces를 말하지 않았어요',
    );
    expect(bigNumberLine({ blank: 0, total: 3, brand: '구름다방' })).toBe(
      '이번 주 질문 3개 모두 AI 한 곳 이상이 구름다방을 말했어요',
    );
  });

  it('words one question for all, some or no answering AIs', () => {
    const join = (line: { lead: string; strong: string; tail: string }): string =>
      `${line.lead}${line.strong}${line.tail}`;
    expect(join(rowWeekLine({ answered: 6, named: 0, surfaceCount: 6, brand: 'Spaces' }))).toBe(
      'AI 6곳 모두 Spaces를 말하지 않았어요',
    );
    expect(join(rowWeekLine({ answered: 5, named: 0, surfaceCount: 6, brand: 'Spaces' }))).toBe(
      '답한 AI 5곳 모두 Spaces를 말하지 않았어요',
    );
    expect(join(rowWeekLine({ answered: 6, named: 1, surfaceCount: 6, brand: 'Spaces' }))).toBe(
      'AI 6곳 중 1곳이 Spaces를 말했어요',
    );
    expect(join(rowWeekLine({ answered: 0, named: 0, surfaceCount: 6, brand: 'Spaces' }))).toBe(
      '이번 주 답변 없음',
    );
  });

  it('gives a short chip summary for the card name', () => {
    expect(rowWeekBrief({ answered: 6, named: 0, surfaceCount: 6 })).toBe('AI 6곳 중 0곳 언급');
    expect(rowWeekBrief({ answered: 5, named: 2, surfaceCount: 6 })).toBe(
      '답한 AI 5곳 중 2곳 언급',
    );
    expect(rowWeekBrief({ answered: 0, named: 0, surfaceCount: 6 })).toBe('이번 주 답변 없음');
  });

  it('adds the comparison median only for a gap question', () => {
    expect(rowWindowLine({ brand: 'Spaces', brandCount: { k: 2, n: 24 } })).toBe(
      '최근 4주 답변 24개 중 Spaces 2개',
    );
    expect(
      rowWindowLine({ brand: 'Spaces', brandCount: { k: 2, n: 24 }, benchmark: { k: 7 } }),
    ).toBe('최근 4주 답변 24개 중 Spaces 2개 · 비교 브랜드 가운데 값 7개');
  });

  it('labels every chip state in words', () => {
    expect(chipLabel('named', 'Spaces')).toBe('Spaces 언급');
    expect(chipLabel('rivals', 'Spaces')).toBe('경쟁사만 언급');
    expect(chipLabel('neither', 'Spaces')).toBe('둘 다 없음');
    expect(chipLabel('no_answer', 'Spaces')).toBe('답변 없음');
    expect(chipLabel('not_measured', 'Spaces')).toBe('측정 전');
  });
});
