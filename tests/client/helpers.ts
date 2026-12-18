import { readFileSync } from 'node:fs';
import { createGenRankClient } from '../../src/genrank/index.ts';
import type { GenRankClientOptions, LedgerEntry } from '../../src/genrank/index.ts';

export const FAKE_KEY = 'test-key-not-real';
export const BASE_URL = 'https://api.test/v2';
export const FIXED_NOW = new Date('2026-12-18T03:00:00.000Z');

/** The response body stored inside a raw-store envelope (`{ schemaVersion, key, meta?, data }`). */
export function fixtureBody(path: string): Record<string, unknown> {
  const envelope = JSON.parse(readFileSync(`fixtures/raw/${path}`, 'utf8')) as {
    data: Record<string, unknown>;
  };
  return envelope.data;
}

export function apiFixture(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(`fixtures/raw/api/${name}`, 'utf8')) as Record<string, unknown>;
}

export const DEFAULT_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
  'X-RateLimit-Limit': '10',
  'X-Quota-Remaining': '90',
  'X-Quota-Month-Remaining': '900',
};

export function jsonReply(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...DEFAULT_HEADERS, ...headers },
  });
}

export function errorReply(
  status: number,
  code: string,
  headers: Record<string, string> = {},
): Response {
  return jsonReply(status, { error: `fake ${code}`, code }, headers);
}

export interface SentRequest {
  url: URL;
  init: RequestInit | undefined;
}

type Reply = Response | (() => Response | Promise<Response>);

/**
 * A fetch stand-in that answers from a script, one reply per request, and records every request.
 * A request beyond the script fails the test, so no call can fall through to the network.
 */
export function scriptedFetch(replies: Reply[]): { fetchImpl: typeof fetch; sent: SentRequest[] } {
  const queue = [...replies];
  const sent: SentRequest[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    sent.push({ url: new URL(url), init });
    const reply = queue.shift();
    if (reply === undefined) throw new Error(`unscripted request: ${url}`);
    return typeof reply === 'function' ? reply() : reply;
  };
  return { fetchImpl, sent };
}

export interface Harness {
  client: ReturnType<typeof createGenRankClient>;
  sent: SentRequest[];
  sleeps: number[];
  ledger: LedgerEntry[];
}

export function makeClient(
  replies: Reply[],
  overrides: Partial<Omit<GenRankClientOptions, 'apiKey' | 'language'>> = {},
): Harness {
  const { fetchImpl, sent } = scriptedFetch(replies);
  const sleeps: number[] = [];
  const ledger: LedgerEntry[] = [];
  const client = createGenRankClient({
    apiKey: FAKE_KEY,
    baseUrl: BASE_URL,
    language: 'ko',
    fetchImpl,
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
    now: () => FIXED_NOW,
    ledger: (entry) => ledger.push(entry),
    ...overrides,
  });
  return { client, sent, sleeps, ledger };
}

export function paramsOf(request: SentRequest | undefined): Record<string, string> {
  if (request === undefined) throw new Error('no request was sent');
  return Object.fromEntries(request.url.searchParams);
}

export function authHeaderOf(request: SentRequest | undefined): string | null {
  return new Headers(request?.init?.headers).get('Authorization');
}
