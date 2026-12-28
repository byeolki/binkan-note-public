import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/*
 * README code excerpts quote repository files line for line, and the opening sections must fit the
 * part of the README that is read first. These checks fail when a quoted file changes under an
 * excerpt, when text pushes a section past its window, or when the API path list names a path the
 * client does not call.
 */

const README = readFileSync('README.md', 'utf8');
const README_LINES = README.split('\n');

// How many lines above a fenced block may hold the link that names its source range.
const LINK_LOOKBACK = 3;
const RANGE_LINK = /\]\(([^)#\s]+)#L(\d+)-L(\d+)\)/g;
const FENCE = /^```/;

const RUN_HEADING = '## 실행 방법';
const RUN_HEADING_BEFORE = 1400;
const FINDINGS_HEADING = '## 이번 에디션에서 찾은 것';
const FINDINGS_HEADING_AT_MOST = 13000;

const CLIENT_SOURCE = readFileSync('src/genrank/client.ts', 'utf8');
const API_PREFIX = '/api/v2';
// Some readers stop around 8,000 bytes, so the full list of called paths must end before that.
const API_BLOCK_BEFORE_BYTE = 8000;
const API_PATH_COUNT = 9;
const API_PATH_LINE = /^\/api\/v2\/\S+$/;
const PATH_PARAM = /\{(\w+)\}/g;
// Methods of the object the client factory returns sit at four spaces of indent.
const NEXT_CLIENT_METHOD = /\n {4}\w+:/;

interface Excerpt {
  readmeLine: number;
  path: string;
  start: number;
  end: number;
  body: string;
}

function lastRangeLink(lines: readonly string[]): Omit<Excerpt, 'readmeLine' | 'body'> | null {
  const matches = lines.flatMap((line) => [...line.matchAll(RANGE_LINK)]);
  const last = matches.at(-1);
  if (last === undefined) return null;
  const [, path, start, end] = last;
  if (path === undefined || start === undefined || end === undefined) return null;
  if (path.startsWith('http')) return null;
  return { path, start: Number(start), end: Number(end) };
}

function linkedExcerpts(): Excerpt[] {
  const excerpts: Excerpt[] = [];
  let index = 0;
  while (index < README_LINES.length) {
    if (!FENCE.test(README_LINES[index] ?? '')) {
      index += 1;
      continue;
    }
    const open = index;
    let close = open + 1;
    while (close < README_LINES.length && !FENCE.test(README_LINES[close] ?? '')) close += 1;
    const link = lastRangeLink(README_LINES.slice(Math.max(0, open - LINK_LOOKBACK), open));
    if (link !== null) {
      excerpts.push({
        ...link,
        readmeLine: open + 1,
        body: README_LINES.slice(open + 1, close).join('\n'),
      });
    }
    index = close + 1;
  }
  return excerpts;
}

interface ApiBlock {
  paths: string[];
  endByte: number;
}

/** The fenced block whose every line is a GenRank API path, with the UTF-8 offset of its end. */
function apiPathBlock(): ApiBlock | null {
  let offset = 0;
  let open: number | null = null;
  for (const [index, line] of README_LINES.entries()) {
    offset += Buffer.byteLength(`${line}\n`, 'utf8');
    if (!FENCE.test(line)) continue;
    if (open === null) {
      open = index;
      continue;
    }
    const body = README_LINES.slice(open + 1, index);
    if (body.length > 0 && body.every((entry) => API_PATH_LINE.test(entry))) {
      return { paths: body, endByte: offset };
    }
    open = null;
  }
  return null;
}

/**
 * How the client source spells a README path: `{name}` becomes the encoded parameter, and a
 * category route goes through `categoryRoute(key, kind)`.
 */
function clientSpellings(path: string): string[] {
  const [route = ''] = path.slice(API_PREFIX.length).split('?');
  const literal = route.replace(
    PATH_PARAM,
    (_whole, name: string) => `\${encodeURIComponent(${name})}`,
  );
  const category = /^\/categories\/\{key\}\/(\w+)$/.exec(route);
  const quoted = [`'${literal}'`, `\`${literal}\``];
  return category === null ? quoted : [...quoted, `categoryRoute(key, '${category[1] ?? ''}')`];
}

function queryNames(path: string): string[] {
  const query = path.split('?')[1] ?? '';
  return query
    .split('&')
    .map((pair) => pair.split('=')[0] ?? '')
    .filter((name) => name !== '');
}

/**
 * The client source from each spelling of the route to the next method of the returned client, so
 * a query name is checked inside the call that sends it.
 */
function callSources(spellings: readonly string[]): string[] {
  return spellings.flatMap((spelling) => {
    const calls: string[] = [];
    let at = CLIENT_SOURCE.indexOf(spelling);
    while (at !== -1) {
      const rest = CLIENT_SOURCE.slice(at);
      const next = NEXT_CLIENT_METHOD.exec(rest.slice(spelling.length));
      calls.push(rest.slice(0, next === null ? undefined : spelling.length + next.index));
      at = CLIENT_SOURCE.indexOf(spelling, at + spelling.length);
    }
    return calls;
  });
}

/** Offset in code points, the unit a Python str index counts. */
function codePointOffset(text: string, needle: string): number {
  const at = text.indexOf(needle);
  return at === -1 ? -1 : [...text.slice(0, at)].length;
}

const REQUIRED_EXCERPTS = [
  '.github/workflows/refresh.yml#L8-L10',
  '.github/workflows/refresh.yml#L129-L137',
  'src/og/page-meta.ts#L484-L491',
  'src/pages/q/[slug].astro#L48-L53',
  'src/components/search-client.ts#L131-L136',
  'src/components/search-client.ts#L137-L144',
  'src/components/QuestionSearch.astro#L75-L85',
  'src/components/QuestionSearch.astro#L86-L93',
  'src/pages/q/[slug].astro#L122-L131',
  'src/components/GenrankDeepLink.astro#L14-L18',
];

function excerptSource({ path, start, end }: Excerpt): string {
  return `${path}#L${String(start)}-L${String(end)}`;
}

describe('README code excerpts', () => {
  const excerpts = linkedExcerpts();

  it('finds the refresh, meta, route, state and link excerpts', () => {
    expect(excerpts.map(excerptSource)).toEqual(expect.arrayContaining(REQUIRED_EXCERPTS));
  });

  // A reader who stops at the findings heading must still meet every required excerpt.
  it(`places the required excerpts before "${FINDINGS_HEADING}"`, () => {
    const findingsLine = README_LINES.indexOf(FINDINGS_HEADING) + 1;
    expect(findingsLine).toBeGreaterThan(0);
    const late = excerpts
      .filter((excerpt) => REQUIRED_EXCERPTS.includes(excerptSource(excerpt)))
      .filter(({ readmeLine }) => readmeLine >= findingsLine)
      .map(excerptSource);
    expect(late).toEqual([]);
  });

  it.each(
    excerpts.map((excerpt) => [`README:${String(excerpt.readmeLine)} ${excerpt.path}`, excerpt]),
  )('%s matches the linked lines', (_name, { path, start, end, body }) => {
    const source = readFileSync(path, 'utf8').split('\n');
    expect(end).toBeLessThanOrEqual(source.length);
    expect(body).toBe(source.slice(start - 1, end).join('\n'));
  });
});

describe('README windows', () => {
  it(`starts "${RUN_HEADING}" before ${String(RUN_HEADING_BEFORE)}`, () => {
    const offset = codePointOffset(README, RUN_HEADING);
    expect(offset).toBeGreaterThanOrEqual(0);
    expect(offset).toBeLessThan(RUN_HEADING_BEFORE);
  });

  it(`starts "${FINDINGS_HEADING}" at or before ${String(FINDINGS_HEADING_AT_MOST)}`, () => {
    const offset = codePointOffset(README, FINDINGS_HEADING);
    expect(offset).toBeGreaterThanOrEqual(0);
    expect(offset).toBeLessThanOrEqual(FINDINGS_HEADING_AT_MOST);
  });
});

describe('README API path block', () => {
  const block = apiPathBlock();

  it(`lists ${String(API_PATH_COUNT)} paths and ends before byte ${String(API_BLOCK_BEFORE_BYTE)}`, () => {
    expect(block).not.toBeNull();
    expect(block?.paths).toHaveLength(API_PATH_COUNT);
    expect(block?.endByte).toBeLessThan(API_BLOCK_BEFORE_BYTE);
  });

  it.each((block?.paths ?? []).map((path) => [path]))(
    '%s is called in src/genrank/client.ts',
    (path) => {
      const calls = callSources(clientSpellings(path));
      expect(calls.length).toBeGreaterThan(0);
      for (const name of queryNames(path)) {
        const sent = new RegExp(`\\b${name}\\b`);
        expect(
          calls.some((call) => sent.test(call)),
          name,
        ).toBe(true);
      }
    },
  );
});
