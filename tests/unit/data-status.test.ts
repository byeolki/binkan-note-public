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
  staleEditionLine,
} from '../../src/components/edition-age.ts';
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
    expect(editionNotice(manifest)).toBe('stale');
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
