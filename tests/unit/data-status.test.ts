import { describe, expect, it } from 'vitest';
import { editionStateLine, overdueBanner, staleBanner } from '../../src/components/copy.ts';
import {
  editionAgeDays,
  editionNotice,
  editionState,
  isEditionOverdue,
  missingWeeks,
  parseLedger,
  summarizeLedger,
} from '../../src/components/data-status.ts';
import {
  COLLECTION_LATE,
  STALE_AFTER_DAYS,
  collectionEndedLine,
  staleEditionLine,
} from '../../src/components/edition-age.ts';
import { FINAL_EDITION_WEEK } from '../../src/config/collection.ts';
import { loadDerivedSite } from '../../src/contracts/load-derived-site.ts';
import { STALE_SITE_FIXTURE } from '../contracts/helpers.ts';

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

describe('one notice about a late edition', () => {
  const current = {
    latestWeek: '2026-12-20',
    generatedAt: '2026-12-21T02:00:00Z',
    newerRunAtBuild: null,
  } as const;

  it('leaves a current build to the browser band', () => {
    expect(editionNotice(current)).toBe('band');
  });

  it('prints the stale banner, and no band, for the stale snapshot', () => {
    const { manifest } = loadDerivedSite(STALE_SITE_FIXTURE);
    expect(manifest.newerRunAtBuild).not.toBeNull();
    expect(editionNotice(manifest, null)).toBe('stale');
  });

  it('prints the overdue banner, and no band, for data made past the threshold', () => {
    const late = new Date(Date.parse('2026-12-20T00:00:00Z') + (STALE_AFTER_DAYS + 1) * 86_400_000);
    expect(editionNotice({ ...current, generatedAt: late.toISOString() })).toBe('overdue');
    expect(
      editionNotice({ ...current, generatedAt: late.toISOString(), newerRunAtBuild: '2026-12-27' }),
    ).toBe('stale');
  });

  it('words every notice as a late or failed collection with the last good edition', () => {
    const label = '2026년 12월 20일 에디션';
    for (const text of [
      staleBanner(label),
      overdueBanner(label, STALE_AFTER_DAYS + 1),
      staleEditionLine('2026-12-20', new Date('2027-01-02T00:00:00Z')) ?? '',
    ]) {
      expect(text.startsWith(COLLECTION_LATE)).toBe(true);
      expect(text).toMatch(/마지막으로 성공한 (2026년 )?12월 20일 에디션/);
    }
  });

  it('gives the /status state line its own wording, not the banner sentence', () => {
    const label = '2026년 12월 20일 에디션';
    const days = STALE_AFTER_DAYS + 1;
    for (const [line, banner] of [
      [editionStateLine('stale', label, days), staleBanner(label)],
      [editionStateLine('overdue', label, days), overdueBanner(label, days)],
    ] as const) {
      expect(line).not.toContain(COLLECTION_LATE);
      expect(line).not.toBe(banner);
      expect(line).toContain(label);
    }
    expect(editionStateLine('overdue', label, days)).toContain(`${String(days)}일`);
  });

  describe('/status edition state', () => {
    const label = '2026년 12월 20일 에디션';
    const current = {
      dataMode: 'live',
      latestWeek: '2026-12-20',
      generatedAt: '2026-12-22T20:40:00Z',
      newerRunAtBuild: null,
    } as const;
    const cases = [
      ['sample', { ...current, dataMode: 'sample', newerRunAtBuild: '2026-12-27' }],
      ['stale', { ...current, newerRunAtBuild: '2026-12-27' }],
      ['overdue', { ...current, generatedAt: '2027-01-05T20:40:00Z' }],
      ['current', current],
    ] as const;

    it.each(cases)('maps the manifest to %s, following the page notice', (expected, manifest) => {
      expect(editionState(manifest)).toBe(expected);
    });

    it.each(cases)('never repeats the banner opening in the %s state line', (_, manifest) => {
      const days = editionAgeDays(manifest.latestWeek, new Date(manifest.generatedAt));
      expect(editionStateLine(editionState(manifest), label, days)).not.toContain(COLLECTION_LATE);
    });
  });
});

describe('collection ended on purpose', () => {
  const FINAL = '2027-01-03';
  const OLDER = '2026-12-27';
  const DAY_MS = 86_400_000;
  // Noon KST on the given day after the week start, so the day count is exact.
  const daysAfter = (week: string, days: number): Date =>
    new Date(Date.parse(`${week}T12:00:00+09:00`) + days * DAY_MS);
  const ENDED_LINE =
    '이 사이트의 주간 수집은 1월 3일 에디션을 끝으로 마쳤어요. 화면의 숫자는 모두 이 에디션에서 나와요.';

  it('ships the final week as null or an ISO date that is a Sunday', () => {
    if (FINAL_EDITION_WEEK === null) return;
    expect(FINAL_EDITION_WEEK).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(new Date(`${FINAL_EDITION_WEEK}T00:00:00Z`).getUTCDay()).toBe(0);
  });

  it.each([8, 9, 10, 30])('with no final week, the band at %i days is unchanged', (days) => {
    const now = daysAfter(FINAL, days);
    expect(staleEditionLine(FINAL, now, null)).toBe(staleEditionLine(FINAL, now));
    const expected =
      days > STALE_AFTER_DAYS
        ? `${COLLECTION_LATE} 마지막으로 성공한 1월 3일 에디션(${String(days)}일 전)을 보여 주고 있어요.`
        : null;
    expect(staleEditionLine(FINAL, now)).toBe(expected);
  });

  it.each([8, 9, 10, 30])(
    'on the final edition, the band at %i days says collection ended',
    (days) => {
      const line = staleEditionLine(FINAL, daysAfter(FINAL, days), FINAL);
      if (days <= STALE_AFTER_DAYS) {
        expect(line).toBeNull();
        return;
      }
      expect(line).toBe(ENDED_LINE);
      expect(line).not.toContain(COLLECTION_LATE);
    },
  );

  it.each([8, 9, 10, 30])(
    'on an edition older than the final one, %i days still reads late',
    (days) => {
      const line = staleEditionLine(OLDER, daysAfter(OLDER, days), FINAL);
      expect(line).toBe(staleEditionLine(OLDER, daysAfter(OLDER, days)));
      if (days > STALE_AFTER_DAYS) expect(line?.startsWith(COLLECTION_LATE)).toBe(true);
    },
  );

  it('keeps the ended line free of source and freshness claims', () => {
    expect(collectionEndedLine(FINAL)).toBe(ENDED_LINE);
    for (const word of ['GenRank', '최신']) {
      expect(ENDED_LINE).not.toContain(word);
    }
  });

  describe('build-time notice and /status state', () => {
    const live = { dataMode: 'live', newerRunAtBuild: null } as const;
    const madeAfter = (week: string, days: number) => ({
      ...live,
      latestWeek: week,
      generatedAt: daysAfter(week, days).toISOString(),
    });

    it.each([8, 9, 10, 30])('with no final week, data made at %i days keeps its notice', (days) => {
      const manifest = madeAfter(FINAL, days);
      const late = days > STALE_AFTER_DAYS;
      expect(editionNotice(manifest, null)).toBe(late ? 'overdue' : 'band');
      expect(editionState(manifest, null)).toBe(late ? 'overdue' : 'current');
      const stale = { ...manifest, newerRunAtBuild: '2027-01-10' };
      expect(editionNotice(stale, null)).toBe('stale');
    });

    it.each([8, 9, 10, 30])('on the final edition, data made at %i days says ended', (days) => {
      const manifest = madeAfter(FINAL, days);
      const late = days > STALE_AFTER_DAYS;
      expect(editionNotice(manifest, FINAL)).toBe(late ? 'ended' : 'band');
      expect(editionState(manifest, FINAL)).toBe('ended');
      expect(editionNotice({ ...manifest, newerRunAtBuild: '2027-01-10' }, FINAL)).toBe('ended');
    });

    it.each([8, 9, 10, 30])(
      'on an older edition, data made at %i days still reads late',
      (days) => {
        const manifest = madeAfter(OLDER, days);
        const late = days > STALE_AFTER_DAYS;
        expect(editionNotice(manifest, FINAL)).toBe(late ? 'overdue' : 'band');
        expect(editionNotice({ ...manifest, newerRunAtBuild: FINAL }, FINAL)).toBe('stale');
      },
    );

    it('says ended on /status for the final edition from the first day', () => {
      expect(editionState(madeAfter(FINAL, 1), FINAL)).toBe('ended');
      expect(editionNotice(madeAfter(FINAL, 1), FINAL)).toBe('band');
      expect(editionState({ ...madeAfter(FINAL, 1), dataMode: 'sample' }, FINAL)).toBe('sample');
      expect(editionState(madeAfter(OLDER, 1), FINAL)).toBe('current');
    });

    it('words the ended /status line exactly', () => {
      const line = editionStateLine('ended', '2027년 1월 3일 에디션', 10);
      expect(line).toBe(
        '수집 종료: 이 사이트의 주간 수집은 2027년 1월 3일 에디션이 마지막이에요. 화면의 숫자는 모두 이 에디션에서 나와요.',
      );
      expect(line).not.toContain(COLLECTION_LATE);
      expect(line).not.toBe(collectionEndedLine(FINAL));
    });
  });
});
