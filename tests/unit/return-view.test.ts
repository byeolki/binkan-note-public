import { describe, expect, it } from 'vitest';
import {
  RETURN_FINAL_ACTION,
  hasRecord,
  recordRowText,
  returnLine,
} from '../../src/components/return-view.ts';

const DASHES = /[\u2013\u2014]/u;

describe('returnLine', () => {
  it('names the next edition while collection goes on', () => {
    const line = returnLine({
      week: '2026-12-27',
      nextEdition: '2027-01-03',
      finalWeek: null,
      isStorageOpen: true,
    });
    expect(line).toEqual({
      mode: 'watch',
      text: '지켜보면 1월 3일 에디션에서 바뀌었는지 성분표 아래에 보여 줘요',
      noscriptText: '다음 에디션 1월 3일',
    });
  });

  it('keeps the watch line on an edition before the final one, never naming a later date', () => {
    const line = returnLine({
      week: '2026-12-27',
      nextEdition: '2027-01-10',
      finalWeek: '2027-01-03',
      isStorageOpen: true,
    });
    expect(line.mode).toBe('watch');
    expect(line.text).toContain('1월 3일');
    expect(line.text).not.toContain('1월 10일');
  });

  it('on the final edition names no date but the final one and no watch', () => {
    const line = returnLine({
      week: '2027-01-03',
      nextEdition: '2027-01-10',
      finalWeek: '2027-01-03',
      isStorageOpen: true,
    });
    expect(line).toEqual({
      mode: 'final',
      text: '1월 3일 에디션이 마지막이에요. 찾아본 질문은 이 브라우저에 남아 다시 열면 성분표 아래에 보여요.',
      noscriptText: '1월 3일 에디션이 마지막이에요',
    });
    for (const text of [line.text, line.noscriptText]) {
      expect(text).not.toContain('지켜');
      expect(text).not.toContain('1월 10일');
      expect(text).not.toContain('다음 에디션');
      expect(text.match(/\d{1,2}월 \d{1,2}일/gu)).toEqual(['1월 3일']);
    }
  });

  it('promises no save where storage refuses', () => {
    const line = returnLine({
      week: '2027-01-03',
      nextEdition: '2027-01-10',
      finalWeek: '2027-01-03',
      isStorageOpen: false,
    });
    expect(line.text).toBe(
      '1월 3일 에디션이 마지막이에요. 이 브라우저는 저장이 막혀 있어 기록이 남지 않아요.',
    );
    expect(line.text).not.toContain('남아요');
  });

  it('holds no dashes in any line', () => {
    for (const finalWeek of [null, '2027-01-03']) {
      for (const isStorageOpen of [true, false]) {
        const line = returnLine({
          week: '2027-01-03',
          nextEdition: '2027-01-10',
          finalWeek,
          isStorageOpen,
        });
        expect(line.text).not.toMatch(DASHES);
        expect(line.noscriptText).not.toMatch(DASHES);
        // The strip sits under the plate, not at the top of the page.
        expect(line.text).not.toContain('맨 위');
      }
    }
    expect(RETURN_FINAL_ACTION).toBe('다른 질문 찾기');
  });
});

describe('recordRowText', () => {
  it('lists the presses with zero parts left out', () => {
    expect(recordRowText({ found: 2, notFound: 1, seenSaw: 0, seenNone: 0 })).toBe(
      '내 기록 · 찾은 표시 2곳 · 못 찾은 표시 1곳',
    );
    expect(recordRowText({ found: 0, notFound: 0, seenSaw: 1, seenNone: 3 })).toBe(
      '내 기록 · 표시 본 곳 1곳 · 표시 못 본 곳 3곳',
    );
    expect(recordRowText({ found: 1, notFound: 0, seenSaw: 0, seenNone: 2 })).toBe(
      '내 기록 · 찾은 표시 1곳 · 표시 못 본 곳 2곳',
    );
  });

  it('says nothing that reads as a score or a streak', () => {
    const text = recordRowText({ found: 5, notFound: 5, seenSaw: 5, seenNone: 5 });
    for (const word of ['%', '완료', '연속', '일째', '축하', '잘했']) {
      expect(text).not.toContain(word);
    }
  });

  it('has a record only with at least one press', () => {
    expect(hasRecord({ found: 0, notFound: 0, seenSaw: 0, seenNone: 0 })).toBe(false);
    expect(hasRecord({ found: 0, notFound: 0, seenSaw: 0, seenNone: 1 })).toBe(true);
  });
});
