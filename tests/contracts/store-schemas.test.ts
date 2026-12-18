import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BrandHostMapSchema,
  IdAliasFileSchema,
  RawRequestRecordSchema,
  RawResponseFileSchema,
  WeekStartSchema,
} from '@contracts/index';

const META = {
  route: '/runs',
  params: { language: 'ko' },
  fetchedAt: '2026-12-18T03:34:29.912Z',
  status: 200,
  errorCode: null,
  etag: null,
  staleAt: null,
  quotaRemaining: null,
  quotaMonthRemaining: null,
};

describe('WeekStartSchema', () => {
  it('accepts real Sundays only', () => {
    expect(WeekStartSchema.parse('2026-12-13')).toBe('2026-12-13');
    expect(() => WeekStartSchema.parse('2026-12-14')).toThrow(/Sunday/);
  });

  it('rejects impossible dates that would roll over onto a Sunday', () => {
    expect(() => WeekStartSchema.parse('2026-02-29')).toThrow(/real calendar date/);
    expect(() => WeekStartSchema.parse('2026-04-31')).toThrow(/real calendar date/);
    expect(() => WeekStartSchema.parse('2026-13-01')).toThrow();
  });
});

describe('RawRequestRecordSchema', () => {
  const base = { key: 'runs', meta: META };

  it('ties the outcome to the presence of a file', () => {
    for (const outcome of ['ok', 'not_modified']) {
      expect(() =>
        RawRequestRecordSchema.parse({ ...base, outcome, file: 'raw/x.json' }),
      ).not.toThrow();
      expect(() => RawRequestRecordSchema.parse({ ...base, outcome, file: null })).toThrow();
    }
    for (const outcome of ['missing', 'failed']) {
      expect(() => RawRequestRecordSchema.parse({ ...base, outcome, file: null })).not.toThrow();
      expect(() =>
        RawRequestRecordSchema.parse({ ...base, outcome, file: 'raw/x.json' }),
      ).toThrow();
    }
  });

  it('needs staleAt and a file on a stale record', () => {
    const stale = { ...base, outcome: 'stale', file: 'raw/x.json' };
    expect(() => RawRequestRecordSchema.parse(stale)).toThrow(/staleAt/);
    expect(() =>
      RawRequestRecordSchema.parse({
        ...stale,
        meta: { ...META, staleAt: '2026-12-14T06:30:00Z' },
      }),
    ).not.toThrow();
  });

  it('carries the API error code', () => {
    const failed = {
      ...base,
      outcome: 'failed',
      file: null,
      meta: { ...META, status: 429, errorCode: 'QUOTA_EXCEEDED' },
    };
    expect(RawRequestRecordSchema.parse(failed).meta.errorCode).toBe('QUOTA_EXCEEDED');
    expect(() =>
      RawRequestRecordSchema.parse({ ...failed, meta: { ...META, errorCode: undefined } }),
    ).toThrow();
  });
});

describe('RawResponseFileSchema', () => {
  it('takes an optional meta block', () => {
    const file = { schemaVersion: 2, key: 'runs', data: null };
    expect(() => RawResponseFileSchema.parse(file)).not.toThrow();
    expect(RawResponseFileSchema.parse({ ...file, meta: META }).meta?.route).toBe('/runs');
  });
});

describe('IdAliasFileSchema', () => {
  it('requires resolved alias chains', () => {
    expect(() =>
      IdAliasFileSchema.parse({ schemaVersion: 2, aliases: { a: 'c', b: 'c' } }),
    ).not.toThrow();
    expect(() =>
      IdAliasFileSchema.parse({ schemaVersion: 2, aliases: { a: 'b', b: 'c' } }),
    ).toThrow(/resolved/);
  });
});

describe('BrandHostMapSchema', () => {
  it('parses the fixture', () => {
    const map = BrandHostMapSchema.parse(
      JSON.parse(readFileSync('fixtures/raw/config/brand-hosts.json', 'utf8')),
    );
    expect(Object.keys(map.brands).length).toBeGreaterThan(0);
  });

  it('rejects hosts with a scheme or capitals and prefixes without a slash', () => {
    const entry = (hosts: string[], prefix = '/a') => ({
      schemaVersion: 2,
      brands: { e1: { hosts, pathPrefixes: [{ host: 'blog.naver.com', prefix }] } },
    });
    expect(() => BrandHostMapSchema.parse(entry(['brand.example']))).not.toThrow();
    expect(() => BrandHostMapSchema.parse(entry(['https://brand.example']))).toThrow();
    expect(() => BrandHostMapSchema.parse(entry(['Brand.example']))).toThrow();
    expect(() => BrandHostMapSchema.parse(entry(['brand.example'], 'a'))).toThrow();
  });
});
