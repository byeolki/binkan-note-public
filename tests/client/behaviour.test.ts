import { describe, expect, it, vi } from 'vitest';
import { REQUEST_TIMEOUT_MS, isKstSunday } from '../../src/genrank/index.ts';
import {
  FAKE_KEY,
  FIXED_NOW,
  errorReply,
  fixtureBody,
  jsonReply,
  makeClient,
  paramsOf,
} from './helpers.ts';

const RUNS = fixtureBody('raw/2026-12-13/runs.json');
const MODELS = fixtureBody('raw/2026-12-13/models.json');
const ENTITY_ID = '0931c0a3-e704-42fa-aebf-7c4d1cee0a5b';
const PACED_MS_AT_10 = 7_500;
const PACED_MS_AT_20 = 3_750;

describe('HTTP errors', () => {
  it('returns 404 WEEK_NOT_MEASURED as data null with the code, without throwing', async () => {
    const { client } = makeClient([errorReply(404, 'WEEK_NOT_MEASURED')]);

    const result = await client.getQuestionResultsWeek('cafes-best-general', '2026-10-18');

    expect(result.data).toBeNull();
    expect(result.meta.status).toBe(404);
    expect(result.meta.errorCode).toBe('WEEK_NOT_MEASURED');
  });

  it('keeps the 410 GONE code for a removed entity', async () => {
    const { client } = makeClient([errorReply(410, 'GONE')]);

    const result = await client.getEntity(ENTITY_ID);

    expect(result.data).toBeNull();
    expect(result.meta.status).toBe(410);
    expect(result.meta.errorCode).toBe('GONE');
  });

  it('falls back to HTTP_<status> when an error body has no code', async () => {
    const { client } = makeClient([new Response('oops', { status: 500 })]);

    const result = await client.getModels();

    expect(result.meta.errorCode).toBe('HTTP_500');
  });
});

describe('entity redirect', () => {
  it('returns the 301 body as data and does not follow it', async () => {
    const redirect = { redirected_to: { id: 'keeper-id', slug: 'keeper-slug' } };
    const { client, sent } = makeClient([
      jsonReply(301, redirect, { Location: '/api/v2/entities/keeper-id' }),
    ]);

    const result = await client.getEntity('old-id');

    expect(sent).toHaveLength(1);
    expect(sent[0]?.init?.redirect).toBe('manual');
    expect(result.meta.status).toBe(301);
    expect(result.meta.errorCode).toBeNull();
    expect(result.data).toEqual(redirect);
  });

  it('treats a 301 on a non-entity route as an unexpected status', async () => {
    const { client } = makeClient([jsonReply(301, {})]);

    const result = await client.getModels();

    expect(result.data).toBeNull();
    expect(result.meta.errorCode).toBe('UNEXPECTED_STATUS');
  });
});

describe('rate limiting and retries', () => {
  it('waits Retry-After on 429 RATE_LIMITED and retries', async () => {
    const { client, sent, sleeps } = makeClient([
      errorReply(429, 'RATE_LIMITED', { 'Retry-After': '12' }),
      jsonReply(200, RUNS),
    ]);

    const result = await client.getRuns({ weeks: 4 });

    expect(sent).toHaveLength(2);
    expect(sleeps).toContain(12_000);
    expect(result.meta.status).toBe(200);
    expect(result.data).not.toBeNull();
  });

  it('waits 60 s when Retry-After is not a number of seconds', async () => {
    const { client, sleeps } = makeClient([
      errorReply(429, 'RATE_LIMITED', { 'Retry-After': 'Fri, 18 Dec 2026 03:01:00 GMT' }),
      jsonReply(200, RUNS),
    ]);

    await client.getRuns({ weeks: 4 });

    expect(sleeps).toContain(60_000);
  });

  it('retries a 503 and returns the later success, honouring Retry-After', async () => {
    const { client, sent, sleeps } = makeClient([
      errorReply(503, 'UNAVAILABLE', { 'Retry-After': '3' }),
      jsonReply(200, MODELS),
    ]);

    const result = await client.getModels();

    expect(sent).toHaveLength(2);
    expect(sleeps).toContain(3_000);
    expect(result.meta.status).toBe(200);
  });

  it('gives up after three 503 retries with the UNAVAILABLE code', async () => {
    const { client, sent, sleeps } = makeClient([
      errorReply(503, 'UNAVAILABLE'),
      errorReply(503, 'UNAVAILABLE'),
      errorReply(503, 'UNAVAILABLE'),
      errorReply(503, 'UNAVAILABLE'),
    ]);

    const result = await client.getModels();

    expect(sent).toHaveLength(4);
    expect(sleeps.filter((ms) => ms !== PACED_MS_AT_10)).toEqual([5_000, 10_000, 20_000]);
    expect(result.meta.errorCode).toBe('UNAVAILABLE');
  });
});

describe('quota', () => {
  it('stops on 429 QUOTA_EXCEEDED and makes no request afterwards', async () => {
    const { client, sent, ledger } = makeClient([
      errorReply(429, 'QUOTA_EXCEEDED', { 'Retry-After': '40000', 'X-Quota-Remaining': '0' }),
    ]);

    const first = await client.getModels();
    const second = await client.getRuns({ weeks: 4 });

    expect(first.meta.status).toBe(429);
    expect(first.meta.errorCode).toBe('QUOTA_EXCEEDED');
    expect(client.isStopped()).toBe(true);
    expect(sent).toHaveLength(1);
    expect(ledger).toHaveLength(1);
    expect(second.data).toBeNull();
    expect(second.meta.status).toBe(0);
    expect(second.meta.errorCode).toBe('QUOTA_EXCEEDED');
  });

  it('reports the last quota headers', async () => {
    const { client } = makeClient([
      jsonReply(200, MODELS, { 'X-Quota-Remaining': '55', 'X-Quota-Month-Remaining': '555' }),
    ]);

    expect(client.quota()).toEqual({ remaining: null, monthRemaining: null });
    await client.getModels();

    expect(client.quota()).toEqual({ remaining: 55, monthRemaining: 555 });
  });

  it('gives null quota fields on a 304 and keeps the earlier reading', async () => {
    const { client } = makeClient([
      jsonReply(200, MODELS, { 'X-Quota-Remaining': '55' }),
      new Response(null, { status: 304, headers: { ETag: 'W/"abc"' } }),
    ]);

    await client.getModels();
    const result = await client.getModels();

    expect(result.meta.status).toBe(304);
    expect(result.meta.errorCode).toBeNull();
    expect(result.data).toBeNull();
    expect(result.meta.quotaRemaining).toBeNull();
    expect(result.meta.quotaMonthRemaining).toBeNull();
    expect(client.quota().remaining).toBe(55);
  });

  it('refuses a bulk read that would cut into the reserve, counting one unit per slug', async () => {
    const slugs = (count: number) => Array.from({ length: count }, (_, i) => `q-${String(i)}`);
    const { client, sent } = makeClient(
      [
        jsonReply(200, MODELS, { 'X-Quota-Remaining': '10', 'X-Quota-Month-Remaining': '500' }),
        jsonReply(200, { meta: null, results: [], missing: slugs(5), unchanged: [] }),
      ],
      { reserve: 5 },
    );

    await client.getModels();
    const refused = await client.getQuestionResultsBulk(slugs(6));
    const allowed = await client.getQuestionResultsBulk(slugs(5));

    expect(refused.data).toBeNull();
    expect(refused.meta.status).toBe(0);
    expect(refused.meta.errorCode).toBe('BUDGET_RESERVE');
    expect(allowed.meta.status).toBe(200);
    expect(sent).toHaveLength(2);
  });

  it('guards against the monthly quota as well as the daily one', async () => {
    const { client, sent } = makeClient([
      jsonReply(200, MODELS, { 'X-Quota-Remaining': '500', 'X-Quota-Month-Remaining': '0' }),
    ]);

    await client.getModels();
    const result = await client.getRuns({ weeks: 4 });

    expect(result.meta.errorCode).toBe('BUDGET_RESERVE');
    expect(sent).toHaveLength(1);
  });

  it('does not stop on QUOTA_EXCEEDED for an oversized bulk read while quota remains', async () => {
    const { client, sent } = makeClient([
      errorReply(429, 'QUOTA_EXCEEDED', { 'X-Quota-Remaining': '30' }),
      jsonReply(200, MODELS),
    ]);

    const bulk = await client.getQuestionResultsBulk(
      Array.from({ length: 50 }, (_, i) => `q-${String(i)}`),
    );
    const next = await client.getModels();

    expect(bulk.meta.errorCode).toBe('QUOTA_EXCEEDED');
    expect(client.isStopped()).toBe(false);
    expect(next.meta.status).toBe(200);
    expect(sent).toHaveLength(2);
  });

  it('stops on QUOTA_EXCEEDED for a bulk read when no quota remains', async () => {
    const { client } = makeClient([
      errorReply(429, 'QUOTA_EXCEEDED', { 'X-Quota-Remaining': '0' }),
    ]);

    await client.getQuestionResultsBulk(['a', 'b']);

    expect(client.isStopped()).toBe(true);
  });

  it.each([
    [401, 'UNAUTHORIZED'],
    [403, 'FORBIDDEN'],
  ])('stops on %i %s and makes no request afterwards', async (status, code) => {
    const { client, sent } = makeClient([errorReply(status, code)]);

    const first = await client.getModels();
    const second = await client.getRuns({ weeks: 4 });

    expect(first.meta.errorCode).toBe(code);
    expect(client.isStopped()).toBe(true);
    expect(sent).toHaveLength(1);
    expect(second.meta.status).toBe(0);
    expect(second.meta.errorCode).toBe(code);
  });

  it('refuses an empty slug list without a request', async () => {
    const { client, sent } = makeClient([]);

    const result = await client.getQuestionResultsBulk([]);

    expect(result.data).toBeNull();
    expect(result.meta.status).toBe(0);
    expect(result.meta.errorCode).toBe('NO_SLUGS');
    expect(sent).toHaveLength(0);
  });

  it('drops duplicate slugs before costing and sending', async () => {
    const { client, sent } = makeClient(
      [
        jsonReply(200, MODELS, { 'X-Quota-Remaining': '7' }),
        jsonReply(200, { meta: null, results: [], missing: ['a', 'b'], unchanged: [] }),
      ],
      { reserve: 5 },
    );

    await client.getModels();
    const result = await client.getQuestionResultsBulk(['a', 'b', 'a', 'b', 'a']);

    expect(result.meta.status).toBe(200);
    expect(paramsOf(sent[1]).slugs).toBe('a,b');
  });

  it('charges the planned cost for a bulk 200 whose body fails the schema', async () => {
    const { client, ledger } = makeClient([jsonReply(200, { unexpected: true })]);

    const result = await client.getQuestionResultsBulk(['a', 'b', 'c']);

    expect(result.meta.errorCode).toBe('SCHEMA_MISMATCH');
    expect(ledger[0]?.costEstimate).toBe(3);
  });

  it('refuses more than 50 slugs without a request', async () => {
    const { client, sent } = makeClient([]);

    const result = await client.getQuestionResultsBulk(
      Array.from({ length: 51 }, (_, i) => `q-${String(i)}`),
    );

    expect(result.meta.errorCode).toBe('TOO_MANY_SLUGS');
    expect(sent).toHaveLength(0);
  });
});

describe('pacing', () => {
  it('waits 60 / (0.8 x limit) s between calls, 10 per minute until a header says otherwise', async () => {
    const { client, sleeps } = makeClient([
      jsonReply(200, MODELS, { 'X-RateLimit-Limit': '20' }),
      jsonReply(200, MODELS, { 'X-RateLimit-Limit': '20' }),
    ]);

    await client.getModels();
    await client.getModels();

    expect(sleeps).toEqual([PACED_MS_AT_20]);
  });

  it('uses 10 per minute before any header is seen', async () => {
    const { client, sleeps } = makeClient([
      new Response(JSON.stringify(MODELS), { status: 200 }),
      new Response(JSON.stringify(MODELS), { status: 200 }),
    ]);

    await client.getModels();
    await client.getModels();

    expect(sleeps).toEqual([PACED_MS_AT_10]);
  });

  it('subtracts the time already passed since the previous request', async () => {
    let clock = FIXED_NOW.getTime();
    const { client, sleeps } = makeClient(
      [
        () => {
          clock += 5_000;
          return jsonReply(200, MODELS);
        },
        jsonReply(200, MODELS),
      ],
      { now: () => new Date(clock) },
    );

    await client.getModels();
    await client.getModels();

    expect(sleeps).toEqual([PACED_MS_AT_10 - 5_000]);
  });
});

describe('overlapping calls', () => {
  it('runs overlapping calls one at a time, pacing each one', async () => {
    // The clock only moves when the client sleeps, so unpaced requests would share a timestamp.
    let elapsedMs = 0;
    const sleeps: number[] = [];
    const { client, sent, ledger } = makeClient(
      [jsonReply(200, MODELS), jsonReply(200, MODELS), jsonReply(200, MODELS)],
      {
        now: () => new Date(FIXED_NOW.getTime() + elapsedMs),
        sleep: (ms) => {
          sleeps.push(ms);
          elapsedMs += ms;
          return Promise.resolve();
        },
      },
    );

    const results = await Promise.all([client.getModels(), client.getModels(), client.getModels()]);

    expect(results.map((result) => result.meta.status)).toEqual([200, 200, 200]);
    expect(sent).toHaveLength(3);
    expect(sleeps).toEqual([PACED_MS_AT_10, PACED_MS_AT_10]);
    expect(ledger.map((entry) => Date.parse(entry.time) - FIXED_NOW.getTime())).toEqual([
      0,
      PACED_MS_AT_10,
      2 * PACED_MS_AT_10,
    ]);
  });

  it('sends nothing for queued calls once the first one answers QUOTA_EXCEEDED', async () => {
    const { client, sent } = makeClient([
      errorReply(429, 'QUOTA_EXCEEDED', { 'X-Quota-Remaining': '0' }),
    ]);

    const [first, second, third] = await Promise.all([
      client.getModels(),
      client.getRuns({ weeks: 4 }),
      client.getModels(),
    ]);

    expect(first.meta.status).toBe(429);
    expect(sent).toHaveLength(1);
    expect([second.meta.status, third.meta.status]).toEqual([0, 0]);
    expect([second.meta.errorCode, third.meta.errorCode]).toEqual([
      'QUOTA_EXCEEDED',
      'QUOTA_EXCEEDED',
    ]);
  });

  it('keeps serving calls after an earlier call rejects', async () => {
    let shouldFail = true;
    const { client, sent } = makeClient([jsonReply(200, MODELS), jsonReply(200, MODELS)], {
      sleep: () => {
        if (!shouldFail) return Promise.resolve();
        shouldFail = false;
        return Promise.reject(new Error('sleep failed'));
      },
    });

    await client.getModels();
    const failed = client.getModels();
    const next = client.getModels();

    await expect(failed).rejects.toThrow('sleep failed');
    expect((await next).meta.status).toBe(200);
    expect(sent).toHaveLength(2);
  });
});

describe('freshness and transport', () => {
  it('copies X-GenRank-Stale into meta.staleAt and the ledger', async () => {
    const { client, ledger } = makeClient([
      jsonReply(200, RUNS, { 'X-GenRank-Stale': '2026-12-17T20:00:00Z' }),
    ]);

    const result = await client.getRuns({ weeks: 4 });

    expect(result.meta.staleAt).toBe('2026-12-17T20:00:00Z');
    expect(result.data).not.toBeNull();
    expect(ledger[0]?.stale).toBe(true);
  });

  it('marks a malformed X-GenRank-Stale with the response time instead of the raw header', async () => {
    const { client, ledger } = makeClient([
      jsonReply(200, RUNS, { 'X-GenRank-Stale': 'yesterday-ish' }),
    ]);

    const result = await client.getRuns({ weeks: 4 });

    expect(result.meta.staleAt).toBe(FIXED_NOW.toISOString());
    expect(JSON.stringify(result.meta)).not.toContain('yesterday-ish');
    expect(ledger[0]?.stale).toBe(true);
  });

  it('sends no If-None-Match', async () => {
    const { client, sent } = makeClient([jsonReply(200, MODELS)]);

    await client.getModels();

    expect(new Headers(sent[0]?.init?.headers).has('If-None-Match')).toBe(false);
  });

  it('puts a timeout signal on every request and reports a timeout as TIMEOUT', async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
    const { client, sent, ledger } = makeClient([
      errorReply(503, 'UNAVAILABLE'),
      () => {
        throw new DOMException('The operation timed out.', 'TimeoutError');
      },
    ]);

    const result = await client.getModels();

    expect(REQUEST_TIMEOUT_MS).toBe(20_000);
    expect(sent).toHaveLength(2);
    expect(timeoutSpy.mock.calls).toEqual([[REQUEST_TIMEOUT_MS], [REQUEST_TIMEOUT_MS]]);
    expect(sent.every((request) => request.init?.signal instanceof AbortSignal)).toBe(true);
    timeoutSpy.mockRestore();
    expect(result.data).toBeNull();
    expect(result.meta.status).toBe(0);
    expect(result.meta.errorCode).toBe('TIMEOUT');
    expect(ledger[1]?.errorCode).toBe('TIMEOUT');
  });

  it('reports a timeout while reading the body as TIMEOUT instead of throwing', async () => {
    const stalledBody = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new DOMException('The operation timed out.', 'TimeoutError'));
      },
    });
    const { client } = makeClient([new Response(stalledBody, { status: 200 })]);

    const result = await client.getModels();

    expect(result.data).toBeNull();
    expect(result.meta.errorCode).toBe('TIMEOUT');
  });

  it('reports other transport failures as NETWORK_ERROR', async () => {
    const { client } = makeClient([
      () => {
        throw new TypeError('fetch failed');
      },
    ]);

    const result = await client.getModels();

    expect(result.meta.errorCode).toBe('NETWORK_ERROR');
  });
});

describe('ledger and key handling', () => {
  it('writes one ledger entry per request sent, retries included', async () => {
    const { client, ledger } = makeClient([
      errorReply(503, 'UNAVAILABLE', { 'Retry-After': '1' }),
      jsonReply(200, RUNS, { 'X-Quota-Remaining': '77', 'X-Quota-Month-Remaining': '777' }),
    ]);

    await client.getRuns({ weeks: 12 });

    expect(ledger).toEqual([
      expect.objectContaining({ route: '/runs', status: 503, errorCode: 'UNAVAILABLE' }),
      {
        route: '/runs',
        params: { language: 'ko', weeks: '12' },
        status: 200,
        errorCode: null,
        costEstimate: 1,
        quotaRemaining: 77,
        quotaMonthRemaining: 777,
        rateLimitLimit: 10,
        stale: false,
        time: '2026-12-18T03:00:00.000Z',
      },
    ]);
  });

  it('never puts the key in a URL, a result or the ledger', async () => {
    const { client, sent, ledger } = makeClient([
      jsonReply(200, RUNS),
      errorReply(404, 'NOT_FOUND'),
      jsonReply(301, { redirected_to: { id: 'a', slug: 'b' } }),
      errorReply(503, 'UNAVAILABLE'),
      jsonReply(200, MODELS),
      errorReply(429, 'QUOTA_EXCEEDED'),
    ]);

    const results = [
      await client.getRuns({ weeks: 4 }),
      await client.getCategoryQuestions('places-cafes'),
      await client.getEntity('old'),
      await client.getModels(),
      await client.getQuestionResultsBulk(['x']),
      await client.getQuestionResultsWeek('x', '2026-12-13'),
    ];

    const serialized = JSON.stringify({ results, ledger, urls: sent.map((r) => r.url.href) });
    expect(serialized).not.toContain(FAKE_KEY);
    expect(
      sent.every((r) => new Headers(r.init?.headers).get('Authorization') === `Bearer ${FAKE_KEY}`),
    ).toBe(true);
  });
});

describe('isKstSunday', () => {
  it.each([
    ['2026-12-19T14:59:59Z', false],
    ['2026-12-19T15:00:00Z', true],
    ['2026-12-20T14:59:59Z', true],
    ['2026-12-20T15:00:00Z', false],
  ])('%s is a KST Sunday: %s', (iso, expected) => {
    expect(isKstSunday(new Date(iso))).toBe(expected);
  });
});
