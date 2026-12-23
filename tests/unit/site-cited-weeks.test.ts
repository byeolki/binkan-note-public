import { describe, expect, it } from 'vitest';
import type { AuditSource, DisclosedPageFootprint } from '../../src/contracts/types.ts';
import {
  footprintLinkText,
  footprintNote,
  footprintRecord,
  footprintSentence,
  listNotesLine,
  recordNotesLine,
  recordWindow,
  sourceRecord,
  sourceRowPath,
  titleTopicParticle,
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
    expect(record?.countLine).toBe('8주 중 6주 인용 · 답변 7개');
    expect(record?.countLine).not.toContain('최소');
  });

  it('says in which edition the label was seen and that a mark is the citation of its week only', () => {
    const record = sourceRecord(sixWeeks, WEEK, STORED);
    expect(record?.note).toBe('표시는 12월 20일 에디션에서 확인 · 칸은 그 주 인용만 표시');
    expect(record?.isEditionWeekOnly).toBe(false);
  });

  it('writes a page cited in the edition week alone as one line', () => {
    const record = sourceRecord(
      {
        citedWeeks: [{ week: WEEK, answers: 2, surfaces: ['gpt-6-luna', 'claude-haiku-5.5'] }],
        citedWeeksNotes: ['panel_change'],
      },
      WEEK,
      STORED,
    );
    expect(record?.isEditionWeekOnly).toBe(true);
    expect(record?.countLine).toBe('8주 중 12월 20일 주에만 인용 · 답변 2개');
    expect(record?.countLine).not.toContain('최소');
  });

  it('keeps the row for a single cited week before the edition', () => {
    const record = sourceRecord(
      {
        citedWeeks: [{ week: '2026-12-13', answers: 1, surfaces: ['gpt-6-luna'] }],
        citedWeeksNotes: [],
      },
      WEEK,
      STORED,
    );
    expect(record?.isEditionWeekOnly).toBe(false);
    expect(record?.countLine).toBe('8주 중 1주 인용 · 답변 1개');
  });

  it('notes a kept week the store has no edition for, and only then', () => {
    const stored = STORED.filter((week) => week !== '2026-11-15');
    const record = sourceRecord(sixWeeks, WEEK, stored);
    expect(record?.marks.find((mark) => mark.week === '2026-11-15')?.isMeasured).toBe(false);
    expect(record?.unmeasuredLine).toBe('11월 15일에는 측정 기록이 없어요');
    expect(record?.note).toBe('표시는 12월 20일 에디션에서 확인 · 칸은 그 주 인용만 표시');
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

  it('states the panel changes once per list, joined over its records', () => {
    const first = { continuityNotes: ['entity_merge'] as const };
    const second = { continuityNotes: ['surface_model_change', 'panel_change'] as const };
    expect(listNotesLine([first, second, { continuityNotes: [] }])).toBe(
      '이 기록들의 기간에 측정 조건이 바뀐 점이 있어요: AI 서비스 구성, 브랜드 이름 묶기, AI 서비스 한 곳의 모델.',
    );
    expect(listNotesLine([{ continuityNotes: [] }])).toBeNull();
    expect(listNotesLine([first])).toBe(
      '이 기록의 기간에 측정 조건이 바뀐 점이 있어요: 브랜드 이름 묶기.',
    );
    expect(listNotesLine([])).toBeNull();
    expect(recordNotesLine(first)).toBe(
      '이 기록의 기간에 측정 조건이 바뀐 점이 있어요: 브랜드 이름 묶기.',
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

  it('names the questions, weeks and answers it was cited in', () => {
    const record = footprintRecord(footprint, WEEK, STORED);
    expect(footprintSentence(footprint, record)).toBe(
      '8주 중 8주 동안 질문 5개의 답변 16개에 인용됐어요.',
    );
    expect(footprintSentence(footprint, record)).not.toContain('이 분야');
    expect(record.note).toBe('표시는 12월 20일 에디션에서 확인 · 칸은 그 주 인용만 표시');
  });

  it('names the edition week of a page cited in that week alone', () => {
    const single = { ...footprint, weeks: [WEEK], questions: 1, answers: 3 };
    expect(footprintSentence(single, footprintRecord(single, WEEK, STORED))).toBe(
      '8주 중 12월 20일 주에만 질문 1개의 답변 3개에 인용됐어요.',
    );
  });
});

describe('footprintNote', () => {
  const footprint: DisclosedPageFootprint = {
    url: 'https://reviewpro.example/best-bed-mattress/',
    questionSlug: 'home-mattresses-best-spring',
    weeks: recordWindow(WEEK),
    questions: 5,
    answers: 16,
    surfaces: ['claude-haiku-5.5'],
    notes: [],
  };

  it('names the edition only, with no word about marks the category page does not draw', () => {
    const note = footprintNote(footprintRecord(footprint, WEEK, STORED), WEEK);
    expect(note).toBe('표시는 12월 20일 에디션에서 확인했어요.');
    expect(note).not.toContain('칸');
  });

  it('adds the unmeasured weeks and the panel changes as sentences of their own', () => {
    const stored = STORED.filter((week) => week !== '2026-11-15');
    const record = footprintRecord(
      {
        ...footprint,
        weeks: recordWindow(WEEK).filter((week) => week !== '2026-11-15'),
        notes: ['panel_change'],
      },
      WEEK,
      stored,
    );
    expect(footprintNote(record, WEEK)).toBe(
      '표시는 12월 20일 에디션에서 확인했어요. 11월 15일에는 측정 기록이 없어요. 이 기록의 기간에 측정 조건이 바뀐 점이 있어요: AI 서비스 구성.',
    );
  });
});

describe('footprintLinkText', () => {
  const question = '영화 많이 볼 수 있는 OTT 어디가 좋아?';

  it('promises a week record only when the target row has marks', () => {
    expect(footprintLinkText(question, { isEditionWeekOnly: false })).toBe(
      `‘${question}’ 질문에서 주별 기록 보기`,
    );
    expect(footprintLinkText(question, { isEditionWeekOnly: true })).toBe(
      `‘${question}’ 질문에서 이 페이지 보기`,
    );
    expect(footprintLinkText(question, null)).toBe(`‘${question}’ 질문에서 이 페이지 보기`);
  });

  it('drops the question when its text is unknown', () => {
    expect(footprintLinkText(null, { isEditionWeekOnly: false })).toBe('주별 기록 보기');
  });
});

describe('titleTopicParticle', () => {
  it('follows the last Hangul syllable of the title', () => {
    expect(titleTopicParticle('매트리스 추천')).toBe('은');
    expect(titleTopicParticle('침대 고르기 ')).toBe('는');
  });

  it('gives no particle after Latin letters, digits or symbols', () => {
    expect(titleTopicParticle('Best mattress')).toBeNull();
    expect(titleTopicParticle('TOP 7')).toBeNull();
    expect(titleTopicParticle('매트리스 추천…')).toBeNull();
  });
});

describe('sourceRowPath', () => {
  const url = 'https://reviewpro.example/best-bed-mattress/';

  it('points at the first answer list holding the page, in the shown order', () => {
    const answers = [
      { citedUrls: ['https://a.example/'] },
      { citedUrls: ['https://b.example/', url] },
      { citedUrls: [url] },
    ];
    expect(sourceRowPath('home-mattresses-best-spring', answers, url)).toBe(
      '/q/home-mattresses-best-spring/#answer-2-src-2',
    );
  });

  it('falls back to the question page when no list holds the page', () => {
    expect(sourceRowPath('home-mattresses-best-spring', [{ citedUrls: [] }], url)).toBe(
      '/q/home-mattresses-best-spring/',
    );
  });
});

describe('weeksCountLine', () => {
  it('writes exact counts', () => {
    expect(weeksCountLine(8, 3, 4)).toBe('8주 중 3주 인용 · 답변 4개');
  });
});
