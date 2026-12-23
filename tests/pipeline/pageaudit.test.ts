import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PageAuditSchema,
  loadPageAudits,
  loadRaw,
  normalizeAuditUrl,
  pageAuditPath,
  type PageAudit,
  type StoredCopiedPair,
} from '../../src/contracts/index.ts';
import { HOST_DELAY_MS, PAGE_MAX_BYTES } from '../../src/pipeline/pagecheck.ts';
import {
  auditEdition,
  auditTargetsForWeek,
  capPairs,
  countPageAudits,
  pageAuditUserAgent,
  runPageAudit,
  selectAuditTargets,
  type AuditTarget,
  type FetchedFindings,
  type FetchedPage,
  type PageAuditDetectors,
} from '../../src/pipeline/pageaudit.ts';
import { readUrlList } from '../../scripts/pageaudit.ts';
import { readJson, tempDir } from './helpers.ts';

const WEEK = '2026-12-20';
const SITE_URL = 'https://site.example';
const USER_AGENT = pageAuditUserAgent(SITE_URL);
const START = Date.parse('2026-12-21T00:00:00.000Z');
const ANSWER = {
  questionSlug: 'mattress-best-value',
  categories: ['products-home-mattresses'],
  surfaceId: 'openai/gpt-5.5',
  responseText: '독립 스프링 구조라 옆 사람이 뒤척여도 진동이 거의 전해지지 않습니다.',
  entities: [],
};
const ROBOTS_ALLOW_ALL = 'User-agent: *\nAllow: /\n';
const PAGE_HTML = '<html><head><title>후기</title></head><body><p>본문</p></body></html>';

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

function redirect(location: string, status = 301): Response {
  return new Response(null, { status, headers: { location } });
}

function timeoutError(): Error {
  const error = new Error('timed out');
  error.name = 'TimeoutError';
  return error;
}

function target(url: string, overrides: Partial<AuditTarget> = {}): AuditTarget {
  return { url, genrankType: 'blog', citedBy: [ANSWER], ...overrides };
}

const BASE_FINDINGS: FetchedFindings = {
  pageType: 'blog',
  textChars: 2,
  scriptRendered: false,
  title: '후기',
  contentHash: 'a'.repeat(40),
  language: 'ko',
  publishDate: null,
  disclosures: [],
  sellerOwned: [],
  businessBlog: null,
  brandMentions: [],
  bannerImageCandidate: false,
  pairs: [],
};

/** Stand-in detectors: they record every page they were shown and return fixed findings. */
function fakeDetectors(findings: (page: FetchedPage) => FetchedFindings = () => BASE_FINDINGS) {
  const seen: FetchedPage[] = [];
  const detectors: PageAuditDetectors = {
    inspectFetched: (page) => {
      seen.push(page);
      return findings(page);
    },
    inspectUnfetched: () => ({ pageType: 'blog', sellerOwned: [] }),
  };
  return { detectors, seen };
}

function setup(routes: Record<string, Handler | Handler[]>) {
  let clock = START;
  const requests: { url: string; userAgent: string | null; at: number }[] = [];
  const sleeps: number[] = [];
  const dir = tempDir('bn-pageaudit-');
  const calls = new Map<string, number>();
  const fetchImpl = (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    requests.push({ url, userAgent: new Headers(init?.headers).get('user-agent'), at: clock });
    const count = calls.get(url) ?? 0;
    calls.set(url, count + 1);
    const route = routes[url];
    const handler = Array.isArray(route) ? route[Math.min(count, route.length - 1)] : route;
    try {
      return Promise.resolve(handler ? handler() : text('not found', 404));
    } catch (error) {
      return Promise.reject(error as Error);
    }
  };
  const options = {
    dir,
    week: WEEK,
    fetch: fetchImpl,
    now: () => new Date(clock),
    sleep: (ms: number) => {
      sleeps.push(ms);
      clock += ms;
      return Promise.resolve();
    },
    userAgent: USER_AGENT,
    hostWorkers: 1,
  };
  const { detectors, seen } = fakeDetectors();
  return {
    dir,
    requests,
    sleeps,
    seen,
    options: { ...options, detectors },
    requested: (url: string) => requests.filter((request) => request.url === url).length,
    record: (url: string) => loadPageAudits(dir, WEEK).get(url),
  };
}

describe('page audit fetch rules', () => {
  it('skips genrank.com and its subdomains by policy without sending a request', async () => {
    const env = setup({});
    const urls = ['https://genrank.com/questions/x', 'https://www.genrank.com/c/y'];
    await runPageAudit(
      urls.map((url) => target(url)),
      env.options,
    );
    expect(env.requests).toEqual([]);
    for (const url of urls) {
      expect(env.record(url)).toMatchObject({ outcome: 'not_checked', reason: 'policy' });
    }
  });

  it('stops at a redirect into a skipped host before requesting it', async () => {
    const env = setup({
      'https://a.example/robots.txt': () => text(ROBOTS_ALLOW_ALL),
      'https://a.example/go': () => redirect('https://genrank.com/questions/x'),
      'https://a.example/cafe': () => redirect('https://cafe.naver.com/club/1', 302),
    });
    await runPageAudit(
      [target('https://a.example/go'), target('https://a.example/cafe')],
      env.options,
    );
    expect(env.requests.some((request) => /genrank|cafe\.naver/.test(request.url))).toBe(false);
    expect(env.record('https://a.example/go')).toMatchObject({
      outcome: 'not_checked',
      reason: 'policy',
      httpStatus: 301,
    });
    expect(env.record('https://a.example/cafe')).toMatchObject({ reason: 'policy' });
  });

  it('checks robots.txt again on a redirect hop into another host', async () => {
    const env = setup({
      'https://a.example/robots.txt': () => text(ROBOTS_ALLOW_ALL),
      'https://a.example/go': () => redirect('https://b.example/private/page'),
      'https://b.example/robots.txt': () => text('User-agent: *\nDisallow: /private\n'),
    });
    await runPageAudit([target('https://a.example/go')], env.options);
    expect(env.requested('https://b.example/robots.txt')).toBe(1);
    expect(env.requested('https://b.example/private/page')).toBe(0);
    expect(env.record('https://a.example/go')).toMatchObject({
      outcome: 'not_checked',
      reason: 'robots',
    });
  });

  it('follows at most five redirects', async () => {
    const routes: Record<string, Handler> = {
      'https://a.example/robots.txt': () => text(ROBOTS_ALLOW_ALL),
    };
    for (let hop = 0; hop < 7; hop += 1) {
      routes[`https://a.example/${String(hop)}`] = () => redirect(`/${String(hop + 1)}`);
    }
    const env = setup(routes);
    await runPageAudit([target('https://a.example/0')], { ...env.options });
    // Six page requests on the first pass and six on the retry: the start plus five redirects.
    expect(env.requests.filter((request) => !request.url.endsWith('robots.txt'))).toHaveLength(12);
    expect(env.requested('https://a.example/6')).toBe(0);
    expect(env.record('https://a.example/0')).toMatchObject({
      outcome: 'unreachable',
      reason: 'http_error',
    });
  });

  it("sends a user agent naming the site's /about page and obeys its robots.txt group", async () => {
    expect(USER_AGENT).toBe('binkan-note-pagecheck/1.0 (+https://site.example/about)');
    const env = setup({
      'https://a.example/robots.txt': () =>
        text('User-agent: binkan-note-pagecheck\nDisallow: /\n\nUser-agent: *\nAllow: /\n'),
    });
    await runPageAudit([target('https://a.example/post')], env.options);
    expect(env.requests.map((request) => request.userAgent)).toEqual([USER_AGENT]);
    expect(env.record('https://a.example/post')).toMatchObject({ reason: 'robots' });
  });

  it('reads the Naver mobile page and hands the whole document to the detectors', async () => {
    const header = '<div class="se-module-oglink-line-banner">쇼핑 커넥트 활동의 일환으로</div>';
    const env = setup({
      'https://m.blog.naver.com/robots.txt': () => text(ROBOTS_ALLOW_ALL),
      'https://m.blog.naver.com/someone/224000000001': () =>
        html(`<html><body>${header}<div class="se-main-container">본문</div></body></html>`),
    });
    await runPageAudit([target('https://blog.naver.com/someone/224000000001')], env.options);
    expect(env.requests.some((request) => request.url.startsWith('https://blog.naver.com'))).toBe(
      false,
    );
    expect(env.seen).toHaveLength(1);
    expect(env.seen[0]).toMatchObject({
      url: 'https://blog.naver.com/someone/224000000001',
      finalUrl: 'https://m.blog.naver.com/someone/224000000001',
    });
    expect(env.seen[0]?.html).toContain(header);
  });

  it('waits three seconds between requests to one host', async () => {
    const env = setup({
      'https://a.example/robots.txt': () => text(ROBOTS_ALLOW_ALL),
      'https://a.example/1': () => html(PAGE_HTML),
      'https://a.example/2': () => html(PAGE_HTML),
    });
    await runPageAudit([target('https://a.example/1'), target('https://a.example/2')], env.options);
    const times = env.requests.map((request) => request.at);
    expect(times).toEqual([START, START + HOST_DELAY_MS, START + 2 * HOST_DELAY_MS]);
  });

  it('sends one request per host at a time across workers', async () => {
    const inFlight = new Map<string, number>();
    let maxOnB = 0;
    const slow =
      (host: string, response: () => Response): Handler =>
      async () => {
        inFlight.set(host, (inFlight.get(host) ?? 0) + 1);
        if (host === 'b') maxOnB = Math.max(maxOnB, inFlight.get(host) ?? 0);
        for (let tick = 0; tick < 5; tick += 1) await Promise.resolve();
        inFlight.set(host, (inFlight.get(host) ?? 1) - 1);
        return response();
      };
    const env = setup({
      'https://a.example/robots.txt': slow('a', () => text(ROBOTS_ALLOW_ALL)),
      'https://a.example/go': slow('a', () => redirect('https://b.example/x')),
      'https://b.example/robots.txt': slow('b', () => text(ROBOTS_ALLOW_ALL)),
      'https://b.example/x': slow('b', () => html(PAGE_HTML)),
      'https://b.example/y': slow('b', () => html(PAGE_HTML)),
      'https://b.example/z': slow('b', () => html(PAGE_HTML)),
    });
    await runPageAudit(
      [
        target('https://a.example/go'),
        target('https://b.example/y'),
        target('https://b.example/z'),
      ],
      { ...env.options, hostWorkers: 4 },
    );
    expect(maxOnB).toBe(1);
    expect(env.record('https://a.example/go')).toMatchObject({ outcome: 'fetched' });
  });

  it('stores refusals by rule as not checked, with the HTTP status', async () => {
    const env = setup({
      'https://a.example/robots.txt': () => text(ROBOTS_ALLOW_ALL),
      'https://a.example/file.pdf': () =>
        new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }),
      'https://a.example/big': () => html('x'.repeat(PAGE_MAX_BYTES + 1)),
    });
    await runPageAudit(
      [target('https://a.example/file.pdf'), target('https://a.example/big')],
      env.options,
    );
    expect(env.record('https://a.example/file.pdf')).toMatchObject({
      outcome: 'not_checked',
      reason: 'not_html',
      httpStatus: 200,
    });
    expect(env.record('https://a.example/big')).toMatchObject({
      outcome: 'not_checked',
      reason: 'too_large',
    });
  });
});

describe('page audit runs', () => {
  it('retries a timeout and an HTTP error once at the end of the run', async () => {
    const env = setup({
      'https://a.example/robots.txt': () => text(ROBOTS_ALLOW_ALL),
      'https://a.example/slow': [
        () => {
          throw timeoutError();
        },
        () => html(PAGE_HTML),
      ],
      'https://a.example/gone': () => text('gone', 410),
    });
    const summary = await runPageAudit(
      [target('https://a.example/slow'), target('https://a.example/gone')],
      env.options,
    );
    expect(summary).toMatchObject({ targets: 2, written: 2, retried: 2, failed: [] });
    expect(env.requested('https://a.example/slow')).toBe(2);
    expect(env.requested('https://a.example/gone')).toBe(2);
    expect(env.record('https://a.example/slow')).toMatchObject({ outcome: 'fetched' });
    expect(env.record('https://a.example/gone')).toMatchObject({
      outcome: 'unreachable',
      reason: 'http_error',
      httpStatus: 410,
    });
  });

  it('stores an empty 2xx body as unreachable and retries it once at the end', async () => {
    const env = setup({
      'https://a.example/robots.txt': () => text(ROBOTS_ALLOW_ALL),
      'https://a.example/accepted': [() => html('', { status: 202 }), () => html(PAGE_HTML)],
      'https://a.example/blank': () => html(' \n\t'),
      'https://a.example/no-type': () => new Response(null, { status: 204 }),
    });
    const summary = await runPageAudit(
      [
        target('https://a.example/accepted'),
        target('https://a.example/blank'),
        target('https://a.example/no-type'),
      ],
      env.options,
    );
    expect(summary).toMatchObject({ targets: 3, written: 3, retried: 3, failed: [] });
    expect(env.requested('https://a.example/accepted')).toBe(2);
    expect(env.requested('https://a.example/blank')).toBe(2);
    expect(env.requested('https://a.example/no-type')).toBe(2);
    expect(env.record('https://a.example/accepted')).toMatchObject({
      outcome: 'fetched',
      httpStatus: 200,
    });
    expect(env.record('https://a.example/blank')).toMatchObject({
      outcome: 'unreachable',
      reason: 'http_error',
      httpStatus: 200,
    });
    expect(env.record('https://a.example/no-type')).toMatchObject({
      outcome: 'unreachable',
      reason: 'http_error',
      httpStatus: 204,
    });
    expect(env.seen.map((page) => page.url)).toEqual(['https://a.example/accepted']);
  });

  it('stores a 2xx other than 200 without visible text as unreachable, but not a 200', async () => {
    const env = setup({
      'https://a.example/robots.txt': () => text(ROBOTS_ALLOW_ALL),
      'https://a.example/challenge': () =>
        html('<html><script>challenge()</script></html>', { status: 202 }),
      'https://a.example/app': () => html('<html><script>render()</script></html>'),
    });
    const { detectors } = fakeDetectors((page) => ({
      ...BASE_FINDINGS,
      textChars: 0,
      scriptRendered: page.url.endsWith('/app'),
    }));
    const summary = await runPageAudit(
      [target('https://a.example/challenge'), target('https://a.example/app')],
      { ...env.options, detectors },
    );
    expect(summary).toMatchObject({ written: 2, retried: 1 });
    expect(env.requested('https://a.example/challenge')).toBe(2);
    expect(env.record('https://a.example/challenge')).toMatchObject({
      outcome: 'unreachable',
      reason: 'http_error',
      httpStatus: 202,
      textChars: null,
      pairs: [],
    });
    expect(env.record('https://a.example/app')).toMatchObject({
      outcome: 'fetched',
      httpStatus: 200,
      scriptRendered: true,
    });
  });

  it('reads a 2xx other than 200 with a body as fetched, without a retry', async () => {
    const env = setup({
      'https://a.example/robots.txt': () => text(ROBOTS_ALLOW_ALL),
      'https://a.example/accepted': () => html(PAGE_HTML, { status: 202 }),
    });
    const summary = await runPageAudit([target('https://a.example/accepted')], env.options);
    expect(summary).toMatchObject({ written: 1, retried: 0 });
    expect(env.requested('https://a.example/accepted')).toBe(1);
    expect(env.record('https://a.example/accepted')).toMatchObject({
      outcome: 'fetched',
      httpStatus: 202,
    });
  });

  it('asks an unreachable robots.txt again on the retry pass', async () => {
    const env = setup({
      'https://a.example/robots.txt': () => text('busy', 503),
    });
    await runPageAudit([target('https://a.example/post')], env.options);
    expect(env.requested('https://a.example/robots.txt')).toBe(2);
    expect(env.requested('https://a.example/post')).toBe(0);
    expect(env.record('https://a.example/post')).toMatchObject({
      outcome: 'unreachable',
      reason: 'network_error',
      httpStatus: null,
    });
  });

  it('writes per-edition records named by the normalized URL, without page text', async () => {
    const env = setup({
      'https://a.example/robots.txt': () => text(ROBOTS_ALLOW_ALL),
      'https://a.example/post': () => html(PAGE_HTML),
    });
    const url = 'HTTPS://A.example:443/post#top';
    await runPageAudit([target(url)], env.options);
    const path = join(env.dir, pageAuditPath(WEEK, url));
    expect(path).toBe(join(env.dir, pageAuditPath(WEEK, 'https://a.example/post')));
    const stored = readJson(path) as PageAudit;
    expect(PageAuditSchema.parse(stored)).toMatchObject({
      url,
      week: WEEK,
      fetchedAt: new Date(START + HOST_DELAY_MS).toISOString(),
      outcome: 'fetched',
      httpStatus: 200,
    });
    expect(JSON.stringify(stored)).not.toContain('본문');
  });

  it('resumes within an edition and never reads another edition', async () => {
    const env = setup({
      'https://a.example/robots.txt': () => text(ROBOTS_ALLOW_ALL),
      'https://a.example/1': () => html(PAGE_HTML),
      'https://a.example/2': () => html(PAGE_HTML),
    });
    await runPageAudit([target('https://a.example/1')], env.options);
    const earlierWeek = join(env.dir, pageAuditPath('2026-12-13', 'https://a.example/2'));
    mkdirSync(dirname(earlierWeek), { recursive: true });
    writeFileSync(earlierWeek, '{}');
    const before = env.requests.length;
    const summary = await runPageAudit(
      [target('https://a.example/1'), target('https://a.example/2')],
      env.options,
    );
    expect(summary).toMatchObject({ targets: 2, kept: 1, written: 1 });
    expect(env.requests.slice(before).map((request) => request.url)).toEqual([
      'https://a.example/robots.txt',
      'https://a.example/2',
    ]);
  });

  it('derives stale from the edition and caps pairs per citing answer', async () => {
    const pair = (index: number, jaccard: number): StoredCopiedPair => ({
      questionSlug: ANSWER.questionSlug,
      surfaceId: ANSWER.surfaceId,
      answerSentenceIndex: index,
      answerSentence: `답변 문장 ${String(index)}`,
      pageSentence: `페이지 문장 ${String(index)}`,
      jaccard,
    });
    const pairs = [pair(0, 0.6), pair(1, 0.9), pair(2, 0.5), pair(3, 0.8)];
    const env = setup({
      'https://a.example/robots.txt': () => text(ROBOTS_ALLOW_ALL),
      'https://a.example/old': () => html(PAGE_HTML),
    });
    const { detectors } = fakeDetectors(() => ({
      ...BASE_FINDINGS,
      publishDate: '2024-12-19',
      pairs,
    }));
    await runPageAudit([target('https://a.example/old')], { ...env.options, detectors });
    const stored = env.record('https://a.example/old');
    expect(stored?.stale).toBe(true);
    expect(stored?.pairs.map((kept) => kept.answerSentenceIndex)).toEqual([0, 1, 3]);
    expect(capPairs(pairs)).toEqual(stored?.pairs);
  });

  it('leaves a page without a record when its detectors throw, and carries on', async () => {
    const env = setup({
      'https://a.example/robots.txt': () => text(ROBOTS_ALLOW_ALL),
      'https://a.example/bad': () => html(PAGE_HTML),
      'https://a.example/good': () => html(PAGE_HTML),
    });
    const lines: string[] = [];
    const { detectors } = fakeDetectors((page) => {
      if (page.url.endsWith('/bad')) throw new Error('detector failed');
      return BASE_FINDINGS;
    });
    const summary = await runPageAudit(
      [target('https://a.example/bad'), target('https://a.example/good')],
      { ...env.options, detectors, log: (line) => lines.push(line) },
    );
    expect(summary.failed).toEqual(['https://a.example/bad']);
    expect(existsSync(join(env.dir, pageAuditPath(WEEK, 'https://a.example/bad')))).toBe(false);
    expect(env.record('https://a.example/good')).toMatchObject({ outcome: 'fetched' });
    expect(lines.join('\n')).toContain('detector failed');
  });
});

describe('page audit targets and counts', () => {
  const store = loadRaw('fixtures/raw');

  it('lists every cited page of the edition once, with every answer citing it', () => {
    const targets = auditTargetsForWeek(store, '2026-12-13');
    expect(targets.length).toBeGreaterThan(0);
    const keys = targets.map((item) => normalizeAuditUrl(item.url));
    expect(new Set(keys).size).toBe(keys.length);
    const citations = targets.flatMap((item) =>
      item.citedBy.map((answer) => `${answer.questionSlug} ${answer.surfaceId} ${item.url}`),
    );
    expect(new Set(citations).size).toBe(citations.length);
    for (const item of targets) {
      for (const answer of item.citedBy) {
        expect(answer.categories).toContain('places-cafes');
        expect(answer.responseText.length).toBeGreaterThan(0);
      }
    }
  });

  it('keys and requests a page by its cleaned cited URL, without tracking or share tokens', () => {
    const root = tempDir('bn-pageaudit-store-');
    cpSync('fixtures/raw', root, { recursive: true });
    const file = join(root, 'raw/2026-12-13/questions-results.json');
    const original = readFileSync(file, 'utf8');
    expect(original).toContain('"https://jumpo.shop/franchise-ranking/"');
    // Assembled at run time so the source tree holds no JWT-shaped literal for the token scan.
    const shareToken = [
      ['eyJ', 'hbGciOiJIUzI1NiJ9'].join(''),
      ['eyJ', 'zdWIiOiIxMjM0NSJ9'].join(''),
      'x',
    ].join('.');
    writeFileSync(
      file,
      original.replace(
        '"https://jumpo.shop/franchise-ranking/"',
        `"https://jumpo.shop/franchise-ranking/?utm_source=openai&art=${shareToken}"`,
      ),
    );
    const urls = auditTargetsForWeek(loadRaw(root), '2026-12-13').map((item) => item.url);
    expect(urls).toContain('https://jumpo.shop/franchise-ranking/');
    expect(urls.some((url) => url.includes('utm_') || url.includes('art='))).toBe(false);
  });

  it('audits the latest sealed week of a store into pageaudit/{week}/', async () => {
    const dataDir = tempDir('bn-pageaudit-edition-');
    const { detectors } = fakeDetectors();
    const result = await auditEdition({
      store,
      dataDir,
      siteUrl: SITE_URL,
      detectors,
      fetch: () => Promise.resolve(text('not found', 404)),
      now: () => new Date(START),
      sleep: () => Promise.resolve(),
    });
    expect(result.week).toBe('2026-12-13');
    const targets = auditTargetsForWeek(store, '2026-12-13').length;
    expect(result.run).toMatchObject({ targets, written: targets, failed: [] });
    expect(result.counts.pages).toBe(targets);
    expect(loadPageAudits(join(dataDir, 'pageaudit'), '2026-12-13').all()).toHaveLength(targets);
  });

  it('fetches only the listed URLs again and replaces their records', async () => {
    const dataDir = tempDir('bn-pageaudit-subset-');
    const week = '2026-12-13';
    const all = auditTargetsForWeek(store, week);
    const [first, second] = all;
    if (first === undefined || second === undefined) throw new Error('fixture needs two pages');
    const base = {
      store,
      dataDir,
      siteUrl: SITE_URL,
      now: () => new Date(START),
      sleep: () => Promise.resolve(),
    };
    await auditEdition({
      ...base,
      detectors: fakeDetectors().detectors,
      fetch: () => Promise.resolve(text('not found', 404)),
    });
    const requested: string[] = [];
    const result = await auditEdition({
      ...base,
      detectors: fakeDetectors().detectors,
      urls: [first.url],
      fetch: (input) => {
        requested.push(String(input));
        return Promise.resolve(
          String(input).endsWith('/robots.txt') ? text('', 404) : html(PAGE_HTML),
        );
      },
    });
    expect(result.run).toMatchObject({ targets: 1, written: 1, kept: 0 });
    expect(requested.filter((url) => !url.endsWith('/robots.txt'))).toEqual([first.url]);
    const audits = loadPageAudits(join(dataDir, 'pageaudit'), week);
    expect(audits.get(first.url)?.outcome).toBe('fetched');
    expect(audits.get(second.url)?.outcome).toBe('unreachable');
    expect(result.counts.pages).toBe(all.length);
  });

  it('reads the URL list file of the CLI, one URL per line', () => {
    const file = join(tempDir('bn-pageaudit-urls-'), 'urls.txt');
    writeFileSync(file, '# pages to fetch again\nhttps://a.example/1\n\n  https://b.example/2  \n');
    expect(readUrlList(file)).toEqual(['https://a.example/1', 'https://b.example/2']);
    writeFileSync(file, '\n# nothing\n');
    expect(() => readUrlList(file)).toThrow(/no URL/);
  });

  it('refuses a listed URL the edition does not cite', () => {
    const targets = auditTargetsForWeek(store, '2026-12-13');
    expect(() => selectAuditTargets(targets, ['https://not-cited.example/'], '2026-12-13')).toThrow(
      /not cited/,
    );
  });

  it('refuses a week that is not sealed in the store', async () => {
    const { detectors } = fakeDetectors();
    await expect(
      auditEdition({
        store,
        dataDir: tempDir(),
        siteUrl: SITE_URL,
        detectors,
        week: '2026-12-20',
        fetch: () => Promise.reject(new Error('no request expected')),
        now: () => new Date(START),
        sleep: () => Promise.resolve(),
      }),
    ).rejects.toThrow(/not a sealed week/);
  });

  it('counts each page once by class, first match wins', () => {
    const fetched = PageAuditSchema.parse({
      schemaVersion: 2,
      url: 'https://a.example/1',
      week: WEEK,
      fetchedAt: null,
      outcome: 'fetched',
      httpStatus: 200,
      ...BASE_FINDINGS,
      stale: false,
    });
    const withLabel: PageAudit = {
      ...fetched,
      disclosures: [
        { rule: 'affiliate_link', class: 'affiliate_link_only', quote: 'link.coupang.com' },
        { rule: 'coupang_partners', class: 'label_text', quote: '쿠팡 파트너스 활동의 일환으로' },
      ],
      sellerOwned: [{ entityId: 'e1', name: '브랜드', signal: 'website' }],
    };
    const linkOnly: PageAudit = {
      ...fetched,
      disclosures: [
        { rule: 'affiliate_link', class: 'affiliate_link_only', quote: 'link.coupang.com' },
      ],
    };
    const english: PageAudit = { ...fetched, language: 'other' };
    const counts = countPageAudits([withLabel, linkOnly, english, fetched]);
    expect(counts.byClass).toEqual({
      disclosed: 1,
      brand_side: 0,
      affiliate_link_only: 1,
      no_text_label: 1,
      unreachable: 0,
      not_checked: 1,
    });
    expect(counts.byOutcome.fetched).toBe(4);
    expect(counts.notKorean).toBe(1);
  });
});
