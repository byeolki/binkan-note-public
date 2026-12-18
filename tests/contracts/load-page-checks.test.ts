import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PageCheckRecordSchema, loadPageChecks } from '@contracts/index';
import { RAW_FIXTURE } from './helpers.ts';

describe('loadPageChecks', () => {
  const store = loadPageChecks(join(RAW_FIXTURE, 'pagecheck'));

  it('loads every record and looks them up by url', () => {
    expect(store.all()).toHaveLength(4);
    expect(store.get('https://cafe.naver.com/sample-bread-club/12345')).toMatchObject({
      status: 'not_checked',
      reason: 'policy',
    });
    expect(store.get('https://unknown.example/')).toBeNull();
  });

  it('treats a missing folder as an empty store', () => {
    expect(loadPageChecks(join(RAW_FIXTURE, 'no-such-folder')).all()).toEqual([]);
  });

  it('rejects a record that carries page text', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bn-pc-'));
    try {
      writeFileSync(
        join(dir, 'a.json'),
        JSON.stringify({
          schemaVersion: 2,
          url: 'https://example.com/',
          status: 'mentioned',
          checkedAt: '2026-12-15T00:00:00Z',
          matchedChars: { e1: 3 },
          ambiguous: { e1: false },
          text: 'page body',
        }),
      );
      expect(() => loadPageChecks(dir)).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('requires a reason exactly when there is no verdict', () => {
    const base = {
      schemaVersion: 2,
      url: 'https://example.com/',
      checkedAt: null,
      matchedChars: {},
      ambiguous: {},
    };
    expect(() => PageCheckRecordSchema.parse({ ...base, status: 'not_checked' })).toThrow();
    expect(() =>
      PageCheckRecordSchema.parse({ ...base, status: 'mentioned', reason: 'policy' }),
    ).toThrow();
    expect(() =>
      PageCheckRecordSchema.parse({ ...base, status: 'not_checked', reason: 'policy' }),
    ).not.toThrow();
  });
});
