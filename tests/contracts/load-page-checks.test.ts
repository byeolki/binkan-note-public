import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PageCheckRecordSchema, loadPageChecks } from '@contracts/index';
import { RAW_FIXTURE } from './helpers.ts';

const BASE = {
  schemaVersion: 2,
  url: 'https://example.com/',
  checkedAt: '2026-12-18T05:00:00Z',
  matchedChars: {},
  ambiguous: {},
};

describe('loadPageChecks', () => {
  const store = loadPageChecks(join(RAW_FIXTURE, 'pagecheck'));

  it('loads every record and looks them up by the cited url', () => {
    expect(store.all()).toHaveLength(4);
    expect(store.get('https://cafe.naver.com/sample-bread-club/12345')).toMatchObject({
      status: 'not_checked',
      reason: 'policy',
    });
    expect(store.get('https://blog.naver.com/sample-blogger/223000000001')?.status).toBe('fetched');
    expect(store.get('https://unknown.example/')).toBeNull();
  });

  it('stores per-brand counts on a fetch-level record', () => {
    const record = store.get('https://jumpo.shop/franchise-ranking/coffee/');
    expect(record?.status).toBe('fetched');
    const counts = Object.values(record?.matchedChars ?? {});
    expect(counts).toContain(0);
    expect(counts.some((count) => count > 0)).toBe(true);
    expect(Object.values(record?.ambiguous ?? {})).toContain(true);
  });

  it('treats a missing folder as an empty store', () => {
    expect(loadPageChecks(join(RAW_FIXTURE, 'no-such-folder')).all()).toEqual([]);
  });

  it('rejects a record that carries page text', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bn-pc-'));
    try {
      writeFileSync(
        join(dir, 'a.json'),
        JSON.stringify({ ...BASE, status: 'fetched', text: 'page body' }),
      );
      expect(() => loadPageChecks(dir)).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('PageCheckRecordSchema', () => {
  it('requires a reason unless the page was fetched', () => {
    expect(() => PageCheckRecordSchema.parse({ ...BASE, status: 'not_checked' })).toThrow();
    expect(() =>
      PageCheckRecordSchema.parse({ ...BASE, status: 'fetched', reason: 'timeout' }),
    ).toThrow();
    expect(() =>
      PageCheckRecordSchema.parse({ ...BASE, status: 'not_checked', reason: 'policy' }),
    ).not.toThrow();
    expect(() =>
      PageCheckRecordSchema.parse({ ...BASE, status: 'unreachable', reason: 'policy' }),
    ).toThrow();
  });

  it('pairs not_checked with policy only and unreachable with fetch failures only', () => {
    for (const reason of ['http_error', 'timeout', 'not_html', 'too_large']) {
      expect(() => PageCheckRecordSchema.parse({ ...BASE, status: 'not_checked', reason })).toThrow(
        /reason pairs/,
      );
      expect(() =>
        PageCheckRecordSchema.parse({ ...BASE, status: 'unreachable', reason }),
      ).not.toThrow();
    }
    expect(() =>
      PageCheckRecordSchema.parse({ ...BASE, status: 'unreachable', reason: 'policy' }),
    ).toThrow(/reason pairs/);
    expect(() => PageCheckRecordSchema.parse({ ...BASE, status: 'unreachable' })).toThrow(
      /reason pairs/,
    );
  });

  it('has no not_run reason and no per-brand status', () => {
    expect(() =>
      PageCheckRecordSchema.parse({ ...BASE, status: 'not_checked', reason: 'not_run' }),
    ).toThrow();
    expect(() => PageCheckRecordSchema.parse({ ...BASE, status: 'mentioned' })).toThrow();
  });

  it('keeps matches on fetched pages only and ties ambiguous to matches', () => {
    const fetched = { ...BASE, status: 'fetched' };
    expect(() =>
      PageCheckRecordSchema.parse({ ...fetched, matchedChars: { e1: 4 }, ambiguous: { e1: true } }),
    ).not.toThrow();
    expect(() =>
      PageCheckRecordSchema.parse({ ...fetched, matchedChars: { e1: 0 }, ambiguous: { e1: true } }),
    ).toThrow();
    expect(() =>
      PageCheckRecordSchema.parse({ ...fetched, matchedChars: {}, ambiguous: { e1: false } }),
    ).toThrow();
    expect(() =>
      PageCheckRecordSchema.parse({
        ...BASE,
        status: 'unreachable',
        reason: 'timeout',
        matchedChars: { e1: 0 },
      }),
    ).toThrow();
  });

  it('accepts a cited url without a scheme', () => {
    expect(() =>
      PageCheckRecordSchema.parse({ ...BASE, url: 'example.com/page', status: 'fetched' }),
    ).not.toThrow();
    expect(() => PageCheckRecordSchema.parse({ ...BASE, url: '', status: 'fetched' })).toThrow();
  });
});
