import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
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
  decodeHtml,
  PAGE_USER_AGENT,
  htmlToText,
  pageCheckFileName,
  pageTargetsFromSite,
  parseRobots,
  robotsAllows,
  runPageChecks,
  type PageTarget,
} from '../../src/pipeline/pagecheck.ts';
import { brandTerms, type BrandTerms } from '../../src/analysis/mention.ts';
import { tempDir } from './helpers.ts';

const PAGES = 'fixtures/pages';
const BRAND_PAGE = readFileSync(join(PAGES, 'brand-review.html'), 'utf8');
const PLAIN_PAGE = readFileSync(join(PAGES, 'no-mention.html'), 'utf8');
const ROBOTS_DISALLOW = readFileSync(join(PAGES, 'robots-disallow-all.txt'), 'utf8');
const ROBOTS_ALLOW = readFileSync(join(PAGES, 'robots-allow-posts.txt'), 'utf8');
/** The same review saved as EUC-KR bytes, with an http-equiv charset declaration. */
const EUC_KR_PAGE = readFileSync(join(PAGES, 'euc-kr-review.bin'));
const START = Date.parse('2026-12-15T00:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;

const COMPOSE: BrandTerms = brandTerms({ id: 'compose', name: '컴포즈커피' });
const MEGA: BrandTerms = brandTerms({ id: 'mega', name: '메가MGC커피', aliases: ['메가커피'] });
const PAUL: BrandTerms = brandTerms({ id: 'paul', name: 'Paul Bassett', aliases: ['폴바셋'] });
const STARBUCKS: BrandTerms = brandTerms({ id: 'starbucks', name: '스타벅스' });
const BRANDS = [COMPOSE, MEGA, PAUL, STARBUCKS];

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

  it('stores nothing behind a 429 robots.txt and treats a 404 robots.txt as allow', async () => {
    const limited = 'https://busy.example.com/p';
    const open = 'https://open.example.com/p';
    const env = setup({
      'https://busy.example.com/robots.txt': () => text('slow down', 429),
      [limited]: () => html(BRAND_PAGE),
      [open]: () => html(PLAIN_PAGE),
    });
    const summary = await env.run([
      { url: limited, brands: BRANDS },
      { url: open, brands: BRANDS },
    ]);
    expect(env.record(limited)).toBeNull();
    expect(summary.deferred).toBe(1);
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
        const entry = site.brands.find((candidate) => candidate.id === brand.id);
        expect(entry && brandTerms(entry)).toEqual(brand);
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

function redirect(location: string, status = 301): Response {
  return new Response(null, { status, headers: { location } });
}

function htmlBytes(body: Uint8Array, contentType: string): Response {
  return new Response(new Uint8Array(body), {
    status: 200,
    headers: { 'content-type': contentType },
  });
}

describe('page check robustness (item 7)', () => {
  it('reads out-of-range numeric entities as a space and decodes hex entities', () => {
    expect(() => htmlToText('<p>a &#99999999; b</p>')).not.toThrow();
    expect(htmlToText('<p>a &#99999999; b &#x110000; c</p>')).toBe(' a   b   c ');
    expect(htmlToText('<p>&#xCEF4;&#xD3EC;&#xC988;&#52964;&#54588;</p>')).toBe(' 컴포즈커피 ');
  });

  it('stores http_error for a page whose check throws and goes on with the next page', async () => {
    const base = 'https://odd.example.com';
    const env = setup({
      [`${base}/robots.txt`]: () => text('', 404),
      [`${base}/bad-location`]: () => redirect('http://['),
      [`${base}/boom`]: () => html(BRAND_PAGE),
      [`${base}/fine`]: () => html(PLAIN_PAGE),
    });
    // A stored record the contract schema refuses makes the check throw before any request.
    writeFileSync(join(env.dir, pageCheckFileName(`${base}/boom`)), '{"schemaVersion": 2}');
    const summary = await env.run(
      ['bad-location', 'boom', 'fine'].map((path) => ({ url: `${base}/${path}`, brands: BRANDS })),
    );
    expect(env.record(`${base}/bad-location`)).toMatchObject({
      status: 'unreachable',
      reason: 'http_error',
    });
    expect(env.record(`${base}/boom`)).toMatchObject({
      status: 'unreachable',
      reason: 'http_error',
    });
    expect(env.record(`${base}/fine`)?.status).toBe('fetched');
    expect(summary.checked).toBe(3);
  });

  it('follows robots.txt redirects, waiting per host, and applies the answer to the origin', async () => {
    const url = 'http://apex.example.com/post/1';
    const env = setup({
      'http://apex.example.com/robots.txt': () => redirect('https://apex.example.com/robots.txt'),
      'https://apex.example.com/robots.txt': () =>
        redirect('https://www.apex.example.com/robots.txt'),
      'https://www.apex.example.com/robots.txt': () => text(ROBOTS_ALLOW),
      [url]: () => html(BRAND_PAGE),
      'http://apex.example.com/admin/x': () => html(BRAND_PAGE),
    });
    await env.run([
      { url, brands: BRANDS },
      { url: 'http://apex.example.com/admin/x', brands: BRANDS },
    ]);
    expect(env.record(url)?.status).toBe('fetched');
    expect(env.record('http://apex.example.com/admin/x')).toMatchObject({
      status: 'not_checked',
      reason: 'policy',
    });
    const [first, second] = env.requests;
    // http and https on apex.example.com share a host, so the second hop waits.
    expect((second?.at ?? 0) - (first?.at ?? 0)).toBeGreaterThanOrEqual(HOST_DELAY_MS);
    expect(env.requests.filter((request) => request.url.endsWith('robots.txt'))).toHaveLength(3);
  });

  it('treats a robots.txt with more than five redirects as absent (allow)', async () => {
    const routes: Record<string, () => Response> = {
      'https://loop.example.com/page': () => html(PLAIN_PAGE),
    };
    for (let hop = 0; hop <= 6; hop += 1) {
      const from = hop === 0 ? '/robots.txt' : `/r${String(hop)}`;
      routes[`https://loop.example.com${from}`] = () =>
        redirect(`https://loop.example.com/r${String(hop + 1)}`);
    }
    const env = setup(routes);
    await env.run([{ url: 'https://loop.example.com/page', brands: BRANDS }]);
    expect(env.record('https://loop.example.com/page')?.status).toBe('fetched');
  });

  it('stores no record when robots.txt is unavailable and checks again on the next pass', async () => {
    const url = 'https://flaky.example.com/post/1';
    let robots: () => Response = () => text('down', 503);
    const env = setup({
      'https://flaky.example.com/robots.txt': () => robots(),
      [url]: () => html(BRAND_PAGE),
    });
    const first = await env.run([{ url, brands: BRANDS }]);
    expect(first.deferred).toBe(1);
    expect(env.record(url)).toBeNull();
    robots = () => {
      throw new DOMException('timed out', 'TimeoutError');
    };
    expect((await env.run([{ url, brands: BRANDS }])).deferred).toBe(1);
    robots = () => text(ROBOTS_ALLOW);
    await env.run([{ url, brands: BRANDS }]);
    expect(env.record(url)?.status).toBe('fetched');
  });

  it('retries timeouts and HTTP errors after 2 days, other failures after 28', async () => {
    const base = 'https://retry.example.com';
    const env = setup({
      [`${base}/robots.txt`]: () => text('', 404),
      [`${base}/error`]: () => html('oops', { status: 500 }),
      [`${base}/file.pdf`]: () =>
        new Response('%PDF', { status: 200, headers: { 'content-type': 'application/pdf' } }),
    });
    const targets = ['error', 'file.pdf'].map((path) => ({
      url: `${base}/${path}`,
      brands: BRANDS,
    }));
    await env.run(targets);
    env.advance(DAY_MS);
    expect((await env.run(targets)).cached).toBe(2);
    env.advance(DAY_MS);
    const later = await env.run(targets);
    expect(later.checked).toBe(1);
    expect(later.cached).toBe(1);
  });

  it('drops brand entries of an expired record on a recheck', async () => {
    const url = 'https://expire.example.com/post';
    const env = setup({
      'https://expire.example.com/robots.txt': () => text('', 404),
      [url]: () => html(BRAND_PAGE),
    });
    await env.run([{ url, brands: [COMPOSE] }]);
    env.advance(29 * DAY_MS);
    await env.run([{ url, brands: [MEGA] }]);
    expect(env.record(url)?.matchedChars).toEqual({ mega: 7 });
  });

  it('rewrites a redirect into blog.naver.com to the mobile blog', async () => {
    const url = 'https://naver.me/abc';
    const env = setup({
      'https://naver.me/robots.txt': () => text('', 404),
      [url]: () => redirect('https://blog.naver.com/writer/223000000003'),
      'https://m.blog.naver.com/robots.txt': () => text(ROBOTS_ALLOW),
      'https://m.blog.naver.com/writer/223000000003': () => html(BRAND_PAGE),
    });
    await env.run([{ url, brands: BRANDS }]);
    expect(env.requests.map((request) => request.url)).not.toContain(
      'https://blog.naver.com/writer/223000000003',
    );
    expect(env.record(url)?.status).toBe('fetched');
  });
});

describe('page decoding (item 7)', () => {
  const withoutMeta = new Uint8Array(
    Buffer.from(
      Buffer.from(EUC_KR_PAGE)
        .toString('latin1')
        .replace(/<meta[^>]*>/i, ''),
      'latin1',
    ),
  );

  it('decodes EUC-KR from the meta tag or the Content-Type header', () => {
    expect(decodeHtml(EUC_KR_PAGE, 'text/html')).toContain('컴포즈커피');
    expect(decodeHtml(withoutMeta, 'text/html; charset=EUC-KR')).toContain('메가커피');
  });

  it('refuses a body that decodes to mostly replacement characters', () => {
    expect(decodeHtml(withoutMeta, 'text/html')).toBeNull();
    expect(decodeHtml(withoutMeta, 'text/html; charset=x-no-such-charset')).toBeNull();
    expect(decodeHtml(new TextEncoder().encode('<p>컴포즈커피</p>'), 'text/html')).toBe(
      '<p>컴포즈커피</p>',
    );
  });

  it('matches brands on an EUC-KR page and stores not_html for an undecodable one', async () => {
    const base = 'https://old.example.co.kr';
    const env = setup({
      [`${base}/robots.txt`]: () => text('', 404),
      [`${base}/review`]: () => htmlBytes(EUC_KR_PAGE, 'text/html'),
      [`${base}/garbled`]: () => htmlBytes(withoutMeta, 'text/html'),
    });
    await env.run([
      { url: `${base}/review`, brands: BRANDS },
      { url: `${base}/garbled`, brands: BRANDS },
    ]);
    expect(env.record(`${base}/review`)?.matchedChars).toMatchObject({ compose: 5, mega: 4 });
    expect(env.record(`${base}/garbled`)).toMatchObject({
      status: 'unreachable',
      reason: 'not_html',
    });
  });
});

describe('page check matcher wiring (round 2, item 7)', () => {
  it('leaves brands without usable terms out of the targets, and pages with none at all', () => {
    const site = loadDerivedSite('fixtures/snapshot/site.json');
    const [first, ...rest] = site.brands;
    if (!first) throw new Error('fixture has no brands');
    const short = { ...first, id: 'short', name: '합', aliases: ['합'] };
    const withShort = { ...site, brands: [short, ...rest, first] };
    const targets = pageTargetsFromSite(withShort);
    expect(targets.flatMap((target) => target.brands.map((brand) => brand.id))).not.toContain(
      'short',
    );
    const onlyShort = { ...site, brands: [short] };
    expect(pageTargetsFromSite(onlyShort)).toEqual([]);
  });

  it('matches with the shared matcher: stoplisted terms alone count as ambiguous', async () => {
    const url = 'https://tea.example.com/post';
    const env = setup({
      'https://tea.example.com/robots.txt': () => text('', 404),
      [url]: () => html('<p>오늘은 공차에서 밀크티를 마셨다.</p>'),
    });
    const gongcha = brandTerms({ id: 'gongcha', name: '공차' });
    await env.run([{ url, brands: [gongcha, COMPOSE] }]);
    expect(env.record(url)).toMatchObject({
      status: 'fetched',
      matchedChars: { gongcha: 2, compose: 0 },
      ambiguous: { gongcha: true, compose: false },
    });
  });
});

describe('page check schemes (round 2, item 8)', () => {
  it('fetches only http and https URLs and stores others as not_checked/policy', async () => {
    const env = setup({});
    const urls = ['ftp://files.example.com/a.html', 'file:///etc/hosts', 'data:text/html,hi'];
    await env.run(urls.map((url) => ({ url, brands: BRANDS })));
    for (const url of urls) {
      expect(env.record(url)).toMatchObject({ status: 'not_checked', reason: 'policy' });
    }
    expect(env.requests).toHaveLength(0);
  });

  it('checks the scheme on every redirect hop', async () => {
    const url = 'https://hop.example.com/start';
    const env = setup({
      'https://hop.example.com/robots.txt': () => text('', 404),
      [url]: () => redirect('file:///etc/passwd'),
    });
    await env.run([{ url, brands: BRANDS }]);
    expect(env.record(url)).toMatchObject({ status: 'not_checked', reason: 'policy' });
    expect(env.requests.map((request) => request.url)).toEqual([
      'https://hop.example.com/robots.txt',
      url,
    ]);
  });

  it('does not follow a robots.txt redirect to another scheme', async () => {
    const url = 'https://odd-robots.example.com/post';
    const env = setup({
      'https://odd-robots.example.com/robots.txt': () => redirect('ftp://odd-robots.example.com/r'),
      [url]: () => html(BRAND_PAGE),
    });
    const summary = await env.run([{ url, brands: BRANDS }]);
    expect(summary.deferred).toBe(1);
    expect(env.requests.map((request) => request.url)).toEqual([
      'https://odd-robots.example.com/robots.txt',
    ]);
  });
});
