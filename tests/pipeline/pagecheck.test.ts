import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  loadDerivedSite,
  loadPageChecks,
  PageCheckRecordSchema,
} from '../../src/contracts/index.ts';
import {
  HOST_DELAY_MS,
  PAGE_MAX_BYTES,
  PAGE_USER_AGENT,
  htmlToText,
  pageCheckFileName,
  pageTargetsFromSite,
  parseRobots,
  robotsAllows,
  runPageChecks,
  type PageTarget,
} from '../../src/pipeline/pagecheck.ts';
import type { BrandMatch, BrandTerms, MatchBrands } from '../../src/pipeline/ports.ts';
import { tempDir } from './helpers.ts';

const PAGES = 'fixtures/pages';
const BRAND_PAGE = readFileSync(join(PAGES, 'brand-review.html'), 'utf8');
const PLAIN_PAGE = readFileSync(join(PAGES, 'no-mention.html'), 'utf8');
const ROBOTS_DISALLOW = readFileSync(join(PAGES, 'robots-disallow-all.txt'), 'utf8');
const ROBOTS_ALLOW = readFileSync(join(PAGES, 'robots-allow-posts.txt'), 'utf8');
const START = Date.parse('2026-12-15T00:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;

const COMPOSE: BrandTerms = { id: 'compose', aliases: ['컴포즈커피'] };
const MEGA: BrandTerms = { id: 'mega', aliases: ['메가MGC커피', '메가커피'] };
const PAUL: BrandTerms = { id: 'paul', aliases: ['Paul Bassett', '폴바셋'] };
const STARBUCKS: BrandTerms = { id: 'starbucks', aliases: ['스타벅스'] };
const BRANDS = [COMPOSE, MEGA, PAUL, STARBUCKS];

/** Stand-in for src/analysis/mention.ts: spacing-insensitive substring counts. */
const fakeMatch: MatchBrands = (text, brands) => {
  const stripped = text.toLowerCase().replace(/\s+/g, '');
  const out: Record<string, BrandMatch> = {};
  for (const brand of brands) {
    let chars = 0;
    for (const alias of brand.aliases) {
      const needle = alias.toLowerCase().replace(/\s+/g, '');
      chars += (stripped.split(needle).length - 1) * needle.length;
    }
    out[brand.id] = { matchedChars: chars, ambiguous: false };
  }
  return out;
};

type Handler = () => Response | Promise<Response>;

function html(body: string, init: ResponseInit = {}): Response {
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
    ...init,
  });
}

function text(body: string, status = 200): Response {
  return new Response(body, { status, headers: { 'content-type': 'text/plain' } });
}

function setup(routes: Record<string, Handler>, startMs = START) {
  let clock = startMs;
  const requests: { url: string; userAgent: string | null; at: number }[] = [];
  const sleeps: number[] = [];
  const dir = tempDir('bn-pagecheck-');
  const fetchImpl = (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    requests.push({ url, userAgent: headers.get('user-agent'), at: clock });
    const handler = routes[url];
    return Promise.resolve(handler ? handler() : text('not found', 404));
  };
  const options = {
    dir,
    fetch: fetchImpl,
    match: fakeMatch,
    now: () => new Date(clock),
    sleep: (ms: number) => {
      sleeps.push(ms);
      clock += ms;
      return Promise.resolve();
    },
  };
  return {
    dir,
    requests,
    sleeps,
    options,
    advance: (ms: number) => {
      clock += ms;
    },
    run: (targets: PageTarget[]) => runPageChecks(targets, options),
    record: (url: string) => loadPageChecks(dir).get(url),
  };
}

describe('page check fetch rules', () => {
  it('stores matched characters per brand and never the page text', async () => {
    const url = 'https://reviews.example.com/post/1';
    const env = setup({
      'https://reviews.example.com/robots.txt': () => text(ROBOTS_ALLOW),
      [url]: () => html(BRAND_PAGE),
    });
    await env.run([{ url, brands: BRANDS }]);
    const record = env.record(url);
    expect(record?.status).toBe('fetched');
    expect(record?.matchedChars).toEqual({ compose: 5, mega: 7, paul: 11, starbucks: 0 });
    expect(record?.ambiguous).toEqual({
      compose: false,
      mega: false,
      paul: false,
      starbucks: false,
    });
    const stored = readdirSync(env.dir)
      .map((name) => readFileSync(join(env.dir, name), 'utf8'))
      .join('\n');
    expect(stored).not.toContain('모래알');
    expect(stored).not.toContain('아메리카노');
    expect(stored).not.toContain('<p>');
    expect(env.requests.every((request) => request.userAgent === PAGE_USER_AGENT)).toBe(true);
  });

  it('skips a host whose robots.txt disallows us as not_checked/policy', async () => {
    const url = 'https://news.example.com/a/1';
    const env = setup({
      'https://news.example.com/robots.txt': () => text(ROBOTS_DISALLOW),
      [url]: () => html(BRAND_PAGE),
    });
    await env.run([{ url, brands: BRANDS }]);
    expect(env.record(url)).toMatchObject({
      status: 'not_checked',
      reason: 'policy',
      matchedChars: {},
    });
    expect(env.requests.map((request) => request.url)).toEqual([
      'https://news.example.com/robots.txt',
    ]);
  });

  it('treats a 429 robots.txt as disallow and a 404 robots.txt as allow', async () => {
    const limited = 'https://busy.example.com/p';
    const open = 'https://open.example.com/p';
    const env = setup({
      'https://busy.example.com/robots.txt': () => text('slow down', 429),
      [limited]: () => html(BRAND_PAGE),
      [open]: () => html(PLAIN_PAGE),
    });
    await env.run([
      { url: limited, brands: BRANDS },
      { url: open, brands: BRANDS },
    ]);
    expect(env.record(limited)).toMatchObject({ status: 'not_checked', reason: 'policy' });
    expect(env.record(open)?.status).toBe('fetched');
  });

  it('skips cafe.naver.com and instagram.com without any request', async () => {
    const env = setup({});
    const urls = [
      'https://cafe.naver.com/somecafe/123',
      'https://m.cafe.naver.com/somecafe/123',
      'https://www.instagram.com/p/abc/',
    ];
    await env.run(urls.map((url) => ({ url, brands: BRANDS })));
    for (const url of urls) {
      expect(env.record(url)).toMatchObject({ status: 'not_checked', reason: 'policy' });
    }
    expect(env.requests).toHaveLength(0);
  });

  it('rewrites blog.naver.com to m.blog.naver.com when its robots allows, keeping the cited URL', async () => {
    const url = 'https://blog.naver.com/writer/223000000001';
    const env = setup({
      'https://m.blog.naver.com/robots.txt': () => text(ROBOTS_ALLOW),
      'https://m.blog.naver.com/writer/223000000001': () => html(BRAND_PAGE),
    });
    await env.run([{ url, brands: BRANDS }]);
    expect(env.requests.map((request) => request.url)).toEqual([
      'https://m.blog.naver.com/robots.txt',
      'https://m.blog.naver.com/writer/223000000001',
    ]);
    const record = env.record(url);
    expect(record?.url).toBe(url);
    expect(record?.status).toBe('fetched');
  });

  it('does not fetch a Naver blog post when m.blog robots disallows it', async () => {
    const url = 'https://blog.naver.com/writer/223000000002';
    const env = setup({
      'https://m.blog.naver.com/robots.txt': () => text(ROBOTS_DISALLOW),
      'https://m.blog.naver.com/writer/223000000002': () => html(BRAND_PAGE),
      'https://blog.naver.com/writer/223000000002': () => html(BRAND_PAGE),
    });
    await env.run([{ url, brands: BRANDS }]);
    expect(env.record(url)).toMatchObject({ status: 'not_checked', reason: 'policy' });
    expect(env.requests.map((request) => request.url)).toEqual([
      'https://m.blog.naver.com/robots.txt',
    ]);
  });

  it('classifies unreachable pages by reason', async () => {
    const base = 'https://site.example.com';
    const env = setup({
      [`${base}/robots.txt`]: () => text('', 404),
      [`${base}/gone`]: () => html('gone', { status: 500 }),
      [`${base}/file.pdf`]: () =>
        new Response('%PDF', { status: 200, headers: { 'content-type': 'application/pdf' } }),
      [`${base}/huge`]: () => html('a'.repeat(PAGE_MAX_BYTES + 1)),
      [`${base}/slow`]: () => {
        throw new DOMException('timed out', 'TimeoutError');
      },
    });
    const paths = ['gone', 'file.pdf', 'huge', 'slow'];
    await env.run(paths.map((path) => ({ url: `${base}/${path}`, brands: BRANDS })));
    expect(paths.map((path) => env.record(`${base}/${path}`)?.reason)).toEqual([
      'http_error',
      'not_html',
      'too_large',
      'timeout',
    ]);
    for (const path of paths) expect(env.record(`${base}/${path}`)?.status).toBe('unreachable');
  });

  it('follows a redirect and checks robots on the new host', async () => {
    const url = 'https://short.example.com/x';
    const env = setup({
      'https://short.example.com/robots.txt': () => text('', 404),
      [url]: () =>
        new Response(null, { status: 301, headers: { location: 'https://blocked.example.com/y' } }),
      'https://blocked.example.com/robots.txt': () => text(ROBOTS_DISALLOW),
    });
    await env.run([{ url, brands: BRANDS }]);
    expect(env.record(url)).toMatchObject({ status: 'not_checked', reason: 'policy' });
  });

  it('waits 3 s between requests to the same host', async () => {
    const env = setup({
      'https://one.example.com/robots.txt': () => text('', 404),
      'https://one.example.com/a': () => html(PLAIN_PAGE),
      'https://one.example.com/b': () => html(PLAIN_PAGE),
    });
    await env.run([
      { url: 'https://one.example.com/a', brands: BRANDS },
      { url: 'https://one.example.com/b', brands: BRANDS },
    ]);
    const times = env.requests.map((request) => request.at);
    for (let index = 1; index < times.length; index += 1) {
      expect((times[index] ?? 0) - (times[index - 1] ?? 0)).toBeGreaterThanOrEqual(HOST_DELAY_MS);
    }
    expect(env.requests).toHaveLength(3);
  });
});

describe('page check cache', () => {
  const url = 'https://cache.example.com/post';
  const routes = {
    'https://cache.example.com/robots.txt': () => text('', 404),
    [url]: () => html(BRAND_PAGE),
  };

  it('reuses a record for 28 days, then fetches again', async () => {
    const env = setup(routes);
    await env.run([{ url, brands: [COMPOSE] }]);
    const firstCount = env.requests.length;
    env.advance(27 * DAY_MS);
    const cached = await env.run([{ url, brands: [COMPOSE] }]);
    expect(cached.cached).toBe(1);
    expect(env.requests).toHaveLength(firstCount);
    env.advance(2 * DAY_MS);
    await env.run([{ url, brands: [COMPOSE] }]);
    expect(env.requests.length).toBeGreaterThan(firstCount);
  });

  it('refetches for a newly covered brand and keeps earlier entries', async () => {
    const env = setup(routes);
    await env.run([{ url, brands: [COMPOSE] }]);
    env.advance(DAY_MS);
    await env.run([{ url, brands: [MEGA] }]);
    expect(env.record(url)?.matchedChars).toEqual({ compose: 5, mega: 7 });
  });

  it('writes one file per URL named by its sha1, valid under the contract schema', async () => {
    const env = setup(routes);
    await env.run([{ url, brands: BRANDS }]);
    const files = readdirSync(env.dir);
    expect(files).toEqual([pageCheckFileName(url)]);
    const value: unknown = JSON.parse(readFileSync(join(env.dir, files[0] ?? ''), 'utf8'));
    expect(() => PageCheckRecordSchema.parse(value)).not.toThrow();
  });
});

describe('page check helpers', () => {
  it('lists every panel URL with the brands of the citing categories', () => {
    const site = loadDerivedSite('fixtures/snapshot/site.json');
    const targets = pageTargetsFromSite(site);
    const panelUrls = new Set(
      site.worklists.flatMap((w) =>
        w.gaps.flatMap((g) => g.sources.groups.flatMap((group) => group.pages.map((p) => p.url))),
      ),
    );
    expect(new Set(targets.map((target) => target.url))).toEqual(panelUrls);
    for (const target of targets) {
      expect(target.brands.length).toBeGreaterThan(0);
      for (const brand of target.brands) {
        expect(site.brands.find((entry) => entry.id === brand.id)?.aliases).toEqual(brand.aliases);
      }
    }
  });

  it('parses robots groups for our token before the wildcard', () => {
    const rules = parseRobots(
      'User-agent: binkan-note\nDisallow: /private\n\nUser-agent: *\nDisallow: /\n',
    );
    expect(robotsAllows(rules, '/post/1')).toBe(true);
    expect(robotsAllows(rules, '/private/1')).toBe(false);
    expect(robotsAllows(parseRobots(ROBOTS_ALLOW), '/admin/x')).toBe(false);
    expect(robotsAllows(parseRobots(ROBOTS_ALLOW), '/post')).toBe(true);
  });

  it('drops scripts and styles from page text', () => {
    const pageText = htmlToText(BRAND_PAGE);
    expect(pageText).not.toContain('스크립트안의브랜드');
    expect(pageText).not.toContain('font-family');
    expect(pageText).toContain('컴포즈 커피');
  });
});
