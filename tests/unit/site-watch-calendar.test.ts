import { describe, expect, it } from 'vitest';
import {
  escapeCalendarText,
  foldCalendarLine,
  watchCalendarDay,
  watchCalendarFile,
  watchCalendarFileName,
  watchCalendarLinkText,
} from '../../src/components/watch-calendar.ts';

const encoder = new TextEncoder();
const FIXTURE = {
  question: '퀸 매트리스 추천',
  slug: 'queen-mattress',
  brands: ['씰리', '시몬스'],
  nextEdition: '2026-12-27',
  origin: 'https://example.org',
  now: new Date('2026-12-20T03:04:05.678Z'),
};

/** Undoes RFC 5545 folding, then splits the content lines. */
function unfolded(file: string): string[] {
  return file.replaceAll('\r\n ', '').split('\r\n');
}

function description(file: string): string {
  return unfolded(file).find((line) => line.startsWith('DESCRIPTION:')) ?? '';
}

describe('the watch calendar file', () => {
  it('is the exact iCalendar text for a two-brand watch', () => {
    expect(watchCalendarFile(FIXTURE)).toBe(
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//binkan-note//watch calendar//KO',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'BEGIN:VEVENT',
        'UID:watch-queen-mattress-20261227@binkan-note',
        'DTSTAMP:20261220T030405Z',
        'DTSTART;VALUE=DATE:20261228',
        'DTEND;VALUE=DATE:20261229',
        "SUMMARY:협찬 성분표: '퀸 매트리스 추천' 새 에디션 확인",
        'URL:https://example.org/q/queen-mattress/',
        'DESCRIPTION:퀸 매트리스 추천\\nhttps://example.org/q/queen-mattress/',
        ' \\n지켜보는 브랜드: 씰리\\, 시몬스\\n12월 27일 에디션이 올',
        ' 라오면 첫 화면 성분표 아래에 두 브랜드가 또 꼽혔는지',
        '  적혀요. 출처: GenRank.com 데이터.',
        'TRANSP:TRANSPARENT',
        'END:VEVENT',
        'END:VCALENDAR',
        '',
      ].join('\r\n'),
    );
  });

  it('ends every line with CRLF and no line goes past 75 octets', () => {
    const file = watchCalendarFile({ ...FIXTURE, question: '가'.repeat(120) });
    expect(file.endsWith('\r\n')).toBe(true);
    expect(file.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/u);
    for (const line of file.split('\r\n')) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    }
  });

  it('keeps the UID stable for one question and edition, whatever the clock says', () => {
    const uid = (file: string): string | undefined =>
      unfolded(file).find((line) => line.startsWith('UID:'));
    const later = watchCalendarFile({ ...FIXTURE, now: new Date('2027-01-05T00:00:00Z') });
    expect(uid(later)).toBe(uid(watchCalendarFile(FIXTURE)));
    expect(uid(watchCalendarFile({ ...FIXTURE, nextEdition: '2027-01-03' }))).not.toBe(
      uid(watchCalendarFile(FIXTURE)),
    );
  });

  it('names the brands and says what the edition will tell in the three brand forms', () => {
    expect(description(watchCalendarFile(FIXTURE))).toContain(
      '지켜보는 브랜드: 씰리\\, 시몬스\\n12월 27일 에디션이 올라오면 첫 화면 성분표 아래에 두 브랜드가 또 꼽혔는지 적혀요. 출처: GenRank.com 데이터.',
    );
    expect(description(watchCalendarFile({ ...FIXTURE, brands: ['씰리'] }))).toContain(
      '지켜보는 브랜드: 씰리\\n12월 27일 에디션이 올라오면 첫 화면 성분표 아래에 이 브랜드가 또 꼽혔는지 적혀요. 출처: GenRank.com 데이터.',
    );
    const none = description(watchCalendarFile({ ...FIXTURE, brands: [] }));
    expect(none).not.toContain('지켜보는 브랜드');
    expect(none).toBe(
      'DESCRIPTION:퀸 매트리스 추천\\nhttps://example.org/q/queen-mattress/\\n12월 27일 에디션이 올라오면 첫 화면 성분표 아래에 이 질문이 바뀌었는지 적혀요. 출처: GenRank.com 데이터.',
    );
  });

  it('escapes backslashes, semicolons, commas and newlines in the question', () => {
    const file = watchCalendarFile({ ...FIXTURE, question: 'a\\b;c,d\ne\r\nf' });
    const summary = unfolded(file).find((line) => line.startsWith('SUMMARY:'));
    expect(summary).toBe("SUMMARY:협찬 성분표: 'a\\\\b\\;c\\,d\\ne\\nf' 새 에디션 확인");
    expect(description(file).startsWith('DESCRIPTION:a\\\\b\\;c\\,d\\ne\\nf\\n')).toBe(true);
  });
});

describe('escaping and folding', () => {
  it('escapes each special character once', () => {
    expect(escapeCalendarText('\\;,\n')).toBe('\\\\\\;\\,\\n');
    expect(escapeCalendarText('plain 한글')).toBe('plain 한글');
  });

  it('folds Korean text at 75 octets without splitting a character', () => {
    // 'DESCRIPTION:' is 12 octets and each Hangul syllable 3, so 21 fit on the first line.
    const line = `DESCRIPTION:${'가'.repeat(50)}`;
    const folded = foldCalendarLine(line).split('\r\n');
    expect(folded).toEqual([
      `DESCRIPTION:${'가'.repeat(21)}`,
      ` ${'가'.repeat(24)}`,
      ` ${'가'.repeat(5)}`,
    ]);
    for (const part of folded) expect(encoder.encode(part).length).toBeLessThanOrEqual(75);
    expect(folded.map((part, index) => (index === 0 ? part : part.slice(1))).join('')).toBe(line);
  });

  it('keeps a line of 75 octets whole and never cuts an escape pair', () => {
    expect(foldCalendarLine('x'.repeat(75))).toBe('x'.repeat(75));
    const folded = foldCalendarLine(`${'x'.repeat(74)}\\n`);
    expect(folded).toBe(`${'x'.repeat(74)}\r\n \\n`);
  });
});

describe('the event day', () => {
  it('is the day after the edition week start, across a month and a year end', () => {
    expect(watchCalendarDay('2026-12-27')).toBe('2026-12-28');
    expect(watchCalendarDay('2026-12-31')).toBe('2027-01-01');
    expect(watchCalendarDay('2027-01-31')).toBe('2027-02-01');
    expect(watchCalendarDay('2028-02-28')).toBe('2028-02-29');
  });

  it('ends the all-day event on the day after it, across a year end', () => {
    const lines = unfolded(watchCalendarFile({ ...FIXTURE, nextEdition: '2026-12-30' }));
    expect(lines).toContain('DTSTART;VALUE=DATE:20261231');
    expect(lines).toContain('DTEND;VALUE=DATE:20270101');
  });

  it('refuses a date that is not YYYY-MM-DD', () => {
    expect(() => watchCalendarDay('2026-12-7')).toThrow(/YYYY-MM-DD/u);
  });

  it('names the event day in the link and the slug in the file name', () => {
    expect(watchCalendarLinkText('2026-12-27')).toBe('달력에 넣기 (12월 28일)');
    expect(watchCalendarLinkText('2027-01-31')).toBe('달력에 넣기 (2월 1일)');
    expect(watchCalendarFileName('queen-mattress')).toBe('binkan-note-queen-mattress.ics');
  });
});
