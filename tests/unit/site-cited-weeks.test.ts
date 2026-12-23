import { describe, expect, it } from 'vitest';
import type { AuditSource, DisclosedPageFootprint } from '../../src/contracts/types.ts';
import {
  footprintRecord,
  footprintSentence,
  notesLine,
  recordWindow,
  sourceRecord,
  weeksCountLine,
} from '../../src/components/cited-weeks-view.ts';

const WEEK = '2026-12-20';
const STORED = recordWindow(WEEK);

type RecordSource = Pick<AuditSource, 'citedWeeks' | 'citedWeeksNotes'>;

const sixWeeks: RecordSource = {
  citedWeeks: [
    { week: '2026-11-01', answers: 1, surfaces: ['claude-haiku-5.5'] },
    { week: '2026-11-08', answers: 1, surfaces: ['claude-haiku-5.5'] },
    { week: '2026-11-22', answers: 2, surfaces: ['claude-haiku-5.5', 'gpt-6-luna'] },
    { week: '2026-11-29', answers: 1, surfaces: ['claude-haiku-5.5'] },
    { week: '2026-12-13', answers: 1, surfaces: ['claude-haiku-5.5'] },
    { week: WEEK, answers: 1, surfaces: ['claude-haiku-5.5'] },
  ],
  citedWeeksNotes: ['panel_change', 'entity_merge'],
};

describe('recordWindow', () => {
  it('is the eight kept weeks ending at the edition, oldest first', () => {
    expect(recordWindow(WEEK)).toEqual([
      '2026-11-01',
      '2026-11-08',
      '2026-11-15',
      '2026-11-22',
      '2026-11-29',
      '2026-12-06',
      '2026-12-13',
      WEEK,
    ]);
  });
});

describe('sourceRecord', () => {
  it('is null for a source without a record', () => {
    expect(sourceRecord({ citedWeeks: null, citedWeeksNotes: null }, WEEK, STORED)).toBeNull();
  });

  it('fills one mark per cited week and sums the answers', () => {
    const record = sourceRecord(sixWeeks, WEEK, STORED);
    expect(record?.marks.map((mark) => mark.isCited)).toEqual([
      true,
      true,
      false,
      true,
      true,
      false,
      true,
      true,
    ]);
    expect(record?.marks.map((mark) => mark.date).at(0)).toBe('11월 1일');
    expect(record?.marks.map((mark) => mark.date).at(-1)).toBe('12월 20일');
    expect(record?.countLine).toBe('8주 중 6주 · 답변 7개');
    expect(record?.countLine).not.toContain('최소');
  });

  it('says when the label was read and that earlier weeks show the citation only', () => {
    const record = sourceRecord(sixWeeks, WEEK, STORED);
    expect(record?.readLine).toBe(
      '12월 20일에 읽었을 때 표시가 있던 페이지예요. 그 전 주에는 인용만 확인했어요.',
    );
  });

  it('leaves the earlier-weeks line out of a record of the read week alone', () => {
    const record = sourceRecord(
      {
        citedWeeks: [{ week: WEEK, answers: 1, surfaces: ['gpt-6-luna'] }],
        citedWeeksNotes: [],
      },
      WEEK,
      STORED,
    );
    expect(record?.readLine).toBe('12월 20일에 읽었을 때 표시가 있던 페이지예요.');
    expect(record?.countLine).toBe('8주 중 1주 · 답변 1개');
    expect(record?.notesLine).toBeNull();
  });

  it('notes a kept week the store has no edition for, and only then', () => {
    const stored = STORED.filter((week) => week !== '2026-11-15');
    const record = sourceRecord(sixWeeks, WEEK, stored);
    expect(record?.marks.find((mark) => mark.week === '2026-11-15')?.isMeasured).toBe(false);
    expect(record?.unmeasuredLine).toBe('11월 15일에는 측정 기록이 없어요.');
    expect(record?.marksText).toContain('11월 15일 측정 없음');
    expect(sourceRecord(sixWeeks, WEEK, STORED)?.unmeasuredLine).toBeNull();
  });

  it('counts a cited week and the read week as measured whatever the week list says', () => {
    const record = sourceRecord(sixWeeks, WEEK, []);
    const measured = record?.marks.filter((mark) => mark.isMeasured).map((mark) => mark.week);
    expect(measured).toEqual(sixWeeks.citedWeeks?.map((entry) => entry.week));
  });

  it('gives screen readers every week as text', () => {
    const record = sourceRecord(sixWeeks, WEEK, STORED);
    expect(record?.marksText).toBe(
      '주별 기록: 11월 1일 인용, 11월 8일 인용, 11월 15일 인용 없음, 11월 22일 인용, 11월 29일 인용, 12월 6일 인용 없음, 12월 13일 인용, 12월 20일 인용',
    );
  });

  it('words continuity notes as changes to the AI panel', () => {
    expect(sourceRecord(sixWeeks, WEEK, STORED)?.notesLine).toBe(
      '이 기간에 AI 패널이 바뀐 점이 있어요: AI 서비스 구성, 브랜드 이름 묶기.',
    );
    expect(notesLine(['surface_model_change'])).toBe(
      '이 기간에 AI 패널이 바뀐 점이 있어요: AI 서비스 한 곳의 모델.',
    );
  });
});

describe('footprintRecord and footprintSentence', () => {
  const footprint: DisclosedPageFootprint = {
    url: 'https://reviewpro.example/best-bed-mattress/',
    questionSlug: 'home-mattresses-best-spring',
    weeks: recordWindow(WEEK),
    questions: 5,
    answers: 16,
    surfaces: ['claude-haiku-5.5'],
    notes: ['panel_change'],
  };

  it('names the questions, weeks and answers of the whole category', () => {
    const record = footprintRecord(footprint, WEEK, STORED);
    expect(footprintSentence(footprint, record)).toBe(
      '이 분야 질문 5개에서 8주 중 8주, 답변 16개가 인용한 표시 페이지',
    );
    expect(record.readLine).toContain('그 전 주에는 인용만 확인했어요.');
  });
});

describe('weeksCountLine', () => {
  it('writes exact counts', () => {
    expect(weeksCountLine(8, 3, 4)).toBe('8주 중 3주 · 답변 4개');
  });
});
