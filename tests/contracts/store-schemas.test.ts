import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BrandHostMapSchema,
  EntityFileSchema,
  IdAliasFileSchema,
  ManifestSchema,
  QuoteSpanSchema,
  RawRequestRecordSchema,
  RawResponseFileSchema,
  RawWeekBundleSchema,
  TERMINAL_ERROR_CODES,
  WeekStartSchema,
} from '@contracts/index';
import { RAW_FIXTURE, readJsonFile } from './helpers.ts';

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

describe('RawWeekBundleSchema sealing', () => {
  const sealed = readJsonFile(`${RAW_FIXTURE}/raw/2026-12-13/bundle.json`) as {
    questions: Record<string, unknown>;
  };
  const withFailure = (errorCode: string | null, status: number) => ({
    ...sealed,
    questions: {
      ...sealed.questions,
      'cafes-best-general-5': {
        key: 'questions/cafes-best-general-5/results?week=2026-12-13',
        file: null,
        outcome: 'failed',
        meta: { ...META, route: '/questions/cafes-best-general-5/results', status, errorCode },
      },
    },
  });

  it('lists the terminal error codes', () => {
    expect(TERMINAL_ERROR_CODES).toEqual(['WEEK_NOT_MEASURED', 'NOT_FOUND', 'GONE']);
  });

  it('accepts a sealed week whose failures are all terminal', () => {
    expect(() => RawWeekBundleSchema.parse(sealed)).not.toThrow();
    for (const code of TERMINAL_ERROR_CODES) {
      expect(() => RawWeekBundleSchema.parse(withFailure(code, 404))).not.toThrow();
    }
  });

  it('rejects a sealed week holding a retryable failure', () => {
    expect(() => RawWeekBundleSchema.parse(withFailure('UNAVAILABLE', 503))).toThrow(/terminal/);
    expect(() => RawWeekBundleSchema.parse(withFailure(null, 500))).toThrow(/terminal/);
    expect(() =>
      RawWeekBundleSchema.parse({
        ...withFailure('UNAVAILABLE', 503),
        sealed: false,
        sealedAt: null,
      }),
    ).not.toThrow();
  });
});

describe('EntityFileSchema', () => {
  const file = (status: number, data: unknown, errorCode: string | null = null) => ({
    schemaVersion: 2,
    key: 'entities/e1',
    meta: { ...META, route: '/entities/e1', status, errorCode },
    data,
  });

  it('stores 200, 301 and 410 reads only, with no body exactly on a 410', () => {
    expect(() => EntityFileSchema.parse(file(200, { entity: {} }))).not.toThrow();
    expect(() => EntityFileSchema.parse(file(301, { redirected_to: {} }))).not.toThrow();
    expect(() => EntityFileSchema.parse(file(410, null, 'GONE'))).not.toThrow();
    expect(() => EntityFileSchema.parse(file(404, null))).toThrow(/200, 301 and 410/);
    expect(() => EntityFileSchema.parse(file(410, { entity: {} }, 'GONE'))).toThrow(/410/);
    expect(() => EntityFileSchema.parse(file(200, null))).toThrow(/410/);
  });

  it('requires errorCode GONE on a 410', () => {
    expect(() => EntityFileSchema.parse(file(410, null))).toThrow(/errorCode GONE/);
    expect(() => EntityFileSchema.parse(file(410, null, 'NOT_FOUND'))).toThrow(/errorCode GONE/);
  });
});

describe('ManifestSchema', () => {
  it('needs a methodology version for every listed week', () => {
    const manifest = readJsonFile(`${RAW_FIXTURE}/manifest.json`) as {
      methodologyVersions: Record<string, string>;
    };
    expect(() => ManifestSchema.parse(manifest)).not.toThrow();
    const { ['2026-11-15']: dropped, ...rest } = manifest.methodologyVersions;
    expect(dropped).toBeDefined();
    expect(() => ManifestSchema.parse({ ...manifest, methodologyVersions: rest })).toThrow(
      /methodologyVersions/,
    );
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

describe('QuoteSpanSchema', () => {
  const quote = {
    surfaceId: 'openai/gpt',
    week: '2026-12-13',
    rival: {
      id: 'ent-lead',
      slug: 'lead-coffee',
      name: '리드커피',
      genrankUrl: 'https://www.genrank.com/ko-kr/e/lead-coffee',
    },
    text: '리드커피: 원두가 좋습니다',
    start: 10,
    end: 27,
    attributeTags: [],
    genrankUrl: 'https://www.genrank.com/ko-kr/q/q-best',
  };

  it('accepts cleaned text shorter than the raw span and verbatim text of its length', () => {
    expect(QuoteSpanSchema.safeParse(quote).success).toBe(true);
    expect(QuoteSpanSchema.safeParse({ ...quote, end: 10 + quote.text.length }).success).toBe(true);
  });

  it('rejects empty text, an empty or reversed span and text longer than the span', () => {
    expect(QuoteSpanSchema.safeParse({ ...quote, text: '' }).success).toBe(false);
    expect(QuoteSpanSchema.safeParse({ ...quote, end: quote.start }).success).toBe(false);
    expect(QuoteSpanSchema.safeParse({ ...quote, start: 30 }).success).toBe(false);
    expect(QuoteSpanSchema.safeParse({ ...quote, end: 12 }).success).toBe(false);
  });
});
