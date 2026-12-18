import { describe, expect, it } from 'vitest';
import type { ApiResult } from '@contracts/index';
import type { GenRankClient } from '../../src/genrank/index.ts';
import {
  BASE_URL,
  FAKE_KEY,
  apiFixture,
  authHeaderOf,
  fixtureBody,
  jsonReply,
  makeClient,
  paramsOf,
} from './helpers.ts';

const CAFES = 'raw/2026-12-13/places-cafes';
const ENTITY_ID = '0931c0a3-e704-42fa-aebf-7c4d1cee0a5b';

interface EndpointCase {
  name: string;
  body: Record<string, unknown>;
  call: (client: GenRankClient) => Promise<ApiResult<unknown>>;
  path: string;
  params: Record<string, string>;
}

const CASES: EndpointCase[] = [
  {
    name: 'getRuns',
    body: fixtureBody('raw/2026-12-13/runs.json'),
    call: (client) => client.getRuns({ weeks: 12 }),
    path: '/runs',
    params: { language: 'ko', weeks: '12' },
  },
  {
    name: 'getModels',
    body: fixtureBody('raw/2026-12-13/models.json'),
    call: (client) => client.getModels(),
    path: '/models',
    params: { language: 'ko' },
  },
  {
    name: 'getCategoryQuestions',
    body: fixtureBody(`${CAFES}/questions.json`),
    call: (client) => client.getCategoryQuestions('places-cafes'),
    path: '/categories/places-cafes/questions',
    params: { language: 'ko' },
  },
  {
    name: 'getRankings',
    body: fixtureBody(`${CAFES}/rankings.json`),
    call: (client) => client.getRankings('places-cafes', { limit: 100 }),
    path: '/categories/places-cafes/rankings',
    params: { language: 'ko', limit: '100' },
  },
  {
    name: 'getMatrix',
    body: apiFixture('categories-matrix.json'),
    call: (client) => client.getMatrix('places-cafes', { limit: 50 }),
    path: '/categories/places-cafes/matrix',
    params: { language: 'ko', limit: '50' },
  },
  {
    name: 'getCitations',
    body: apiFixture('categories-citations.json'),
    call: (client) => client.getCitations('places-cafes', { limit: 50, urls: 10 }),
    path: '/categories/places-cafes/citations',
    params: { language: 'ko', limit: '50', urls: '10' },
  },
  {
    name: 'getHistory',
    body: fixtureBody(`${CAFES}/history.json`),
    call: (client) => client.getHistory('places-cafes', { weeks: 26, top: 50 }),
    path: '/categories/places-cafes/history',
    params: { language: 'ko', weeks: '26', top: '50' },
  },
  {
    name: 'getHistory with entity',
    body: fixtureBody(`${CAFES}/history.json`),
    call: (client) => client.getHistory('places-cafes', { weeks: 26, top: 50, entity: ENTITY_ID }),
    path: '/categories/places-cafes/history',
    params: { language: 'ko', weeks: '26', top: '50', entity: ENTITY_ID },
  },
  {
    name: 'getGraph',
    body: fixtureBody(`${CAFES}/graph.json`),
    call: (client) => client.getGraph('places-cafes', { domains: 30 }),
    path: '/categories/places-cafes/graph',
    params: { language: 'ko', domains: '30' },
  },
  {
    name: 'getQuestionResultsBulk',
    body: fixtureBody('raw/2026-12-13/questions-results.json'),
    call: (client) => client.getQuestionResultsBulk(['cafes-best-general', 'cafes-best-general-2']),
    path: '/questions/results',
    params: { language: 'ko', slugs: 'cafes-best-general,cafes-best-general-2' },
  },
  {
    name: 'getQuestionResultsWeek',
    body: fixtureBody('raw/2026-11-15/questions/cafes-best-general-6.json'),
    call: (client) => client.getQuestionResultsWeek('cafes-best-general-6', '2026-11-15'),
    path: '/questions/cafes-best-general-6/results',
    params: { language: 'ko', week: '2026-11-15' },
  },
  {
    name: 'getEntity',
    body: fixtureBody(`raw/entities/${ENTITY_ID}.json`),
    call: (client) => client.getEntity(ENTITY_ID),
    path: `/entities/${ENTITY_ID}`,
    params: { language: 'ko' },
  },
];

describe('GenRank client endpoints', () => {
  it.each(CASES)(
    '$name sends the route with language and auth, and parses its fixture',
    async ({ body, call, path, params }) => {
      const { client, sent } = makeClient([
        jsonReply(200, body, { ETag: 'W/"abc"', 'X-Quota-Remaining': '42' }),
      ]);

      const result = await call(client);

      expect(sent).toHaveLength(1);
      expect(`${String(sent[0]?.url.origin)}${String(sent[0]?.url.pathname)}`).toBe(
        `${BASE_URL}${path}`,
      );
      expect(paramsOf(sent[0])).toEqual(params);
      expect(authHeaderOf(sent[0])).toBe(`Bearer ${FAKE_KEY}`);
      expect(result.data).not.toBeNull();
      expect(result.meta).toEqual({
        route: path,
        params,
        fetchedAt: '2026-12-18T03:00:00.000Z',
        status: 200,
        errorCode: null,
        etag: 'W/"abc"',
        staleAt: null,
        quotaRemaining: 42,
        quotaMonthRemaining: 900,
      });
    },
  );

  it.each(CASES)('$name keeps fields the schema does not declare', async ({ body, call }) => {
    const { client } = makeClient([jsonReply(200, { ...body, added_in_a_later_api: { a: 1 } })]);

    const result = await call(client);

    expect(result.data).toMatchObject({ added_in_a_later_api: { a: 1 } });
  });

  it('gives SCHEMA_MISMATCH with the status kept when a required field is missing', async () => {
    const { client } = makeClient([
      jsonReply(200, { meta: null, runs: [{ status: 'completed' }] }),
    ]);

    const result = await client.getRuns({ weeks: 4 });

    expect(result.data).toBeNull();
    expect(result.meta.status).toBe(200);
    expect(result.meta.errorCode).toBe('SCHEMA_MISMATCH');
  });

  it('gives SCHEMA_MISMATCH when a 200 body is not JSON', async () => {
    const { client } = makeClient([new Response('<html>', { status: 200 })]);

    const result = await client.getModels();

    expect(result.data).toBeNull();
    expect(result.meta.errorCode).toBe('SCHEMA_MISMATCH');
  });

  it('sends updated_since and parses an all-unchanged bulk answer charged as one unit', async () => {
    const slugs = ['restaurant-brands-best-general', 'restaurant-brands-best-general-3'];
    const { client, sent, ledger } = makeClient([
      jsonReply(200, apiFixture('questions-results-unchanged.json')),
    ]);

    const result = await client.getQuestionResultsBulk(slugs, {
      updatedSince: '2026-12-13T00:00:00Z',
    });

    expect(paramsOf(sent[0])).toEqual({
      language: 'ko',
      slugs: slugs.join(','),
      updated_since: '2026-12-13T00:00:00Z',
    });
    expect(result.data?.unchanged).toEqual(slugs);
    expect(result.data?.results).toEqual([]);
    expect(ledger[0]?.costEstimate).toBe(1);
  });

  it('charges a bulk read one unit per question returned', async () => {
    const body = fixtureBody('raw/2026-12-13/questions-results.json');
    const returned = (body['results'] as unknown[]).length;
    const { client, ledger } = makeClient([jsonReply(200, body)]);

    await client.getQuestionResultsBulk(['cafes-best-general']);

    expect(returned).toBeGreaterThan(1);
    expect(ledger[0]?.costEstimate).toBe(returned);
  });
});
