import { describe, expect, it } from 'vitest';
import {
  editionAgeDays,
  isEditionOverdue,
  missingWeeks,
  parseLedger,
  summarizeLedger,
} from '../../src/components/data-status.ts';
import { STALE_AFTER_DAYS } from '../../src/components/edition-age.ts';

function line(status: number, time: string, stale = false): string {
  return JSON.stringify({
    route: '/runs',
    params: { language: 'ko' },
    status,
    errorCode: status === 200 ? null : 'ERR',
    costEstimate: 1,
    quotaRemaining: null,
    quotaMonthRemaining: null,
    rateLimitLimit: null,
    stale,
    time,
  });
}

describe('fetch record summary', () => {
  it('counts successes, 429 waits, 503 retries, other errors and stale answers', () => {
    const text = [
      line(200, '2026-12-21T07:00:00.000Z'),
      line(429, '2026-12-21T07:00:01.000Z'),
      line(200, '2026-12-21T07:00:05.000Z', true),
      line(503, '2026-12-21T06:59:00.000Z'),
      line(404, '2026-12-21T07:01:00.000Z'),
      line(0, '2026-12-21T07:02:00.000Z'),
      '',
    ].join('\n');
    expect(summarizeLedger(parseLedger(text))).toEqual({
      requests: 6,
      ok: 2,
      rateLimited: 1,
      unavailable: 1,
      otherErrors: 2,
      stale: 1,
      firstAt: '2026-12-21T06:59:00.000Z',
      lastAt: '2026-12-21T07:02:00.000Z',
    });
  });

  it('has no summary for an empty record and names a broken line', () => {
    expect(summarizeLedger(parseLedger('\n'))).toBeNull();
    expect(() => parseLedger(`${line(200, '2026-12-21T07:00:00.000Z')}\n{"route":1}`)).toThrow(
      /line 2/,
    );
  });
});

describe('weeks and edition age', () => {
  it('lists the weeks missing between the first and the latest recorded week', () => {
    expect(missingWeeks(['2026-12-20', '2026-11-29', '2026-12-06'])).toEqual(['2026-12-13']);
    expect(missingWeeks(['2026-12-13', '2026-12-20'])).toEqual([]);
    expect(missingWeeks([])).toEqual([]);
  });

  it('calls an edition overdue only past the threshold the browser band uses', () => {
    const week = '2026-12-06';
    const atLimit = new Date(`2026-12-${String(6 + STALE_AFTER_DAYS)}T12:00:00Z`);
    const pastLimit = new Date(`2026-12-${String(7 + STALE_AFTER_DAYS)}T00:00:00Z`);
    expect(editionAgeDays(week, atLimit)).toBe(STALE_AFTER_DAYS);
    expect(isEditionOverdue(week, atLimit)).toBe(false);
    expect(isEditionOverdue(week, pastLimit)).toBe(true);
  });
});
