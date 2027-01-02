import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COLLECTION_LATE, STALE_AFTER_DAYS } from '../../src/components/edition-age.ts';
import { returnLine } from '../../src/components/return-view.ts';
import { REQUEST_TIMEOUT_MS } from '../../src/genrank/client.ts';

/*
 * README code excerpts quote repository files line for line, line links named after a symbol land
 * on that symbol, and the opening sections must stay within fixed offsets. These checks fail when a
 * quoted or linked file changes under the README, when text pushes a section past its window, or
 * when the API path list names a path the client does not call.
 */

const README = readFileSync('README.md', 'utf8');
const README_LINES = README.split('\n');

// How many lines above a fenced block may hold the link that names its source range.
const LINK_LOOKBACK = 3;
const RANGE_LINK = /\]\(([^)#\s]+)#L(\d+)-L(\d+)\)/g;
const FENCE = /^```/;
// A link whose whole text is one backticked identifier, to a line range: [`name`](path#La-Lb).
const SYMBOL_LINK = /\[`([A-Za-z_$][\w$]*)`\]\(([^)#\s]+)#L(\d+)-L(\d+)\)/g;
// A link whose whole text is a line range: [La-Lb](path#fragment).
const RANGE_LABEL_LINK = /\[(L\d+-L\d+)\]\([^)#\s]+#([^)\s]+)\)/g;

const RUN_HEADING = '## 실행 방법';
const RUN_HEADING_BEFORE = 1400;
const FINDINGS_HEADING = '## 이번 에디션에서 찾은 것';
const FINDINGS_HEADING_AT_MOST = 13000;

const CLIENT_SOURCE = readFileSync('src/genrank/client.ts', 'utf8');
const API_PREFIX = '/api/v2';
// The path list opens the code a reader meets first, so it must end within the first 4,000 bytes.
const API_BLOCK_BEFORE_BYTE = 4000;
const API_PATH_COUNT = 9;
const API_PATH_LINE = /^\/api\/v2\/\S+$/;
const PATH_PARAM = /\{(\w+)\}/g;
// Methods of the object the client factory returns sit at four spaces of indent.
const NEXT_CLIENT_METHOD = /\n {4}\w+:/;

// The phone capture row sits between the API section and the responsive excerpt, so a reader who
// stops early meets the screens next to the CSS that lays them out.
const API_HEADING = '## GenRank API 경로';
const PHONE_ROW_HEADING = '## 화면 근거';
const RESPONSIVE_HEADING = '### 반응형 서식';
const PHONE_ROW_IMAGES = [
  '.github/readme/phone-landing.png',
  '.github/readme/phone-find-returned.png',
  '.github/readme/phone-question-top.png',
];
const PHONE_ROW_BEFORE_BYTE = 4500;
const HEADING_LINE = /^#{1,6} /;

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
  '.github/workflows/refresh.yml#L8-L11',
  '.github/workflows/refresh.yml#L129-L137',
  'src/pipeline/store-writer.ts#L268-L275',
  'src/og/page-meta.ts#L214-L220',
  'src/layouts/Base.astro#L85-L87',
  'src/og/page-meta.ts#L490-L497',
  'src/styles/tokens.css#L109-L113',
  'src/components/edition-age.ts#L64-L66',
  'src/pages/q/[slug].astro#L52-L57',
  'src/components/QuestionSearch.astro#L86-L93',
  'src/pages/q/[slug].astro#L143-L152',
  'src/components/GenrankDeepLink.astro#L14-L18',
  'src/components/LandingResult.astro#L445-L449',
];

// The design and return sections sit after the findings, so they are held to the lines, not a window.
const LATE_EXCERPTS = [
  'src/styles/tokens.css#L35-L41',
  'src/styles/tokens.css#L49-L59',
  'src/styles/tokens.css#L94-L97',
  'src/styles/layout/landing.css#L1-L20',
  'src/styles/blocks/action-bar.css#L23-L36',
  'src/components/return-view.ts#L54-L69',
];

// Readers who stop around 8,000 bytes must still meet these excerpts whole.
const EARLY_EXCERPT_BEFORE_BYTE = 8000;
// Next to the cron excerpt, the same window must say the schedule is gated and checks for a new edition.
const EARLY_REFRESH_TERMS = ['REFRESH_ENABLED', '새 에디션'];
// In the order the README places them. The full failed-search excerpt after the per-question route
// may pass 8,000; the search states it shows are named in prose inside the window instead
// (SEARCH_STATE_STRINGS), and the excerpt stays before the findings (REQUIRED_EXCERPTS).
const EARLY_EXCERPTS = [
  'src/components/LandingResult.astro#L445-L449',
  'src/styles/tokens.css#L109-L113',
  'src/og/page-meta.ts#L214-L220',
  'src/layouts/Base.astro#L85-L87',
  'src/pipeline/store-writer.ts#L268-L275',
  '.github/workflows/refresh.yml#L8-L11',
  'src/components/edition-age.ts#L64-L66',
  'src/pages/q/[slug].astro#L52-L57',
];
// The slow, empty and failed question-search states, as the screen prints them.
const SEARCH_STATE_SOURCE = readFileSync('src/components/QuestionSearch.astro', 'utf8');
const SEARCH_STATE_STRINGS = [
  '오래 걸리고 있어요.',
  '낱말이 들어간 질문은 이번 에디션에 없어요.',
  '질문 목록을 불러오지 못했어요.',
  '다시 시도',
];

/** UTF-8 offset just past the closing fence of the excerpt opened at `readmeLine`. */
function excerptEndByte({ readmeLine, body }: Excerpt): number {
  const closeLine = readmeLine + body.split('\n').length + 1;
  return Buffer.byteLength(`${README_LINES.slice(0, closeLine).join('\n')}\n`, 'utf8');
}

function excerptSource({ path, start, end }: Excerpt): string {
  return `${path}#L${String(start)}-L${String(end)}`;
}

describe('README code excerpts', () => {
  const excerpts = linkedExcerpts();

  it('finds the responsive, meta, store, refresh, API failure, route, state and link excerpts', () => {
    expect(excerpts.map(excerptSource)).toEqual(expect.arrayContaining(REQUIRED_EXCERPTS));
  });

  it('finds the design and return-reason excerpts', () => {
    expect(excerpts.map(excerptSource)).toEqual(expect.arrayContaining(LATE_EXCERPTS));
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

  it.each(EARLY_EXCERPTS.map((source) => [source]))(
    `ends %s before byte ${String(EARLY_EXCERPT_BEFORE_BYTE)}`,
    (source) => {
      const excerpt = excerpts.find((item) => excerptSource(item) === source);
      expect(excerpt).toBeDefined();
      if (excerpt === undefined) return;
      expect(excerptEndByte(excerpt)).toBeLessThan(EARLY_EXCERPT_BEFORE_BYTE);
    },
  );

  it.each(EARLY_REFRESH_TERMS.map((term) => [term]))(
    `mentions %s before byte ${String(EARLY_EXCERPT_BEFORE_BYTE)}`,
    (term) => {
      const early = Buffer.from(README, 'utf8')
        .subarray(0, EARLY_EXCERPT_BEFORE_BYTE)
        .toString('utf8');
      expect(early).toContain(term);
    },
  );

  it.each(SEARCH_STATE_STRINGS.map((state) => [state]))(
    `names the search state '%s' before byte ${String(EARLY_EXCERPT_BEFORE_BYTE)} as the screen spells it`,
    (state) => {
      const early = Buffer.from(README, 'utf8')
        .subarray(0, EARLY_EXCERPT_BEFORE_BYTE)
        .toString('utf8');
      expect(SEARCH_STATE_SOURCE).toContain(state);
      expect(early).toContain(`'${state}'`);
    },
  );

  it.each(
    excerpts.map((excerpt) => [`README:${String(excerpt.readmeLine)} ${excerpt.path}`, excerpt]),
  )('%s matches the linked lines', (_name, { path, start, end, body }) => {
    const source = readFileSync(path, 'utf8').split('\n');
    expect(end).toBeLessThanOrEqual(source.length);
    expect(body).toBe(source.slice(start - 1, end).join('\n'));
  });
});

describe('README symbol links', () => {
  const links = [...README.matchAll(SYMBOL_LINK)].map(([, name = '', path = '', start, end]) => ({
    name,
    path,
    start: Number(start),
    end: Number(end),
  }));

  it('finds the symbol links', () => {
    expect(links.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['questionLabelMeta', 'readRuns', 'summarizeLedger']),
    );
  });

  it.each(
    links.map((link) => [
      `${link.name} ${link.path}#L${String(link.start)}-L${String(link.end)}`,
      link,
    ]),
  )('%s names a symbol inside the linked lines', (_name, { name, path, start, end }) => {
    const source = readFileSync(path, 'utf8').split('\n');
    expect(end).toBeLessThanOrEqual(source.length);
    expect(source.slice(start - 1, end).join('\n')).toContain(name);
  });
});

// A line remap moves the fragment, so a label that kept the old numbers would point elsewhere.
describe('README line-range labels', () => {
  const links = [...README.matchAll(RANGE_LABEL_LINK)].map(([, label = '', fragment = '']) => ({
    label,
    fragment,
  }));

  it('finds the line-range labels', () => {
    expect(links.length).toBeGreaterThan(0);
  });

  it('labels every line-range link with its own fragment', () => {
    expect(links.filter(({ label, fragment }) => label !== fragment)).toEqual([]);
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

/** UTF-8 offset just past README line `index` (0-based). */
function lineEndByte(index: number): number {
  return Buffer.byteLength(`${README_LINES.slice(0, index + 1).join('\n')}\n`, 'utf8');
}

function nextHeadingIndex(after: number): number {
  return README_LINES.findIndex((line, index) => index > after && HEADING_LINE.test(line));
}

describe('README phone capture row', () => {
  const apiLine = README_LINES.indexOf(API_HEADING);
  const rowHeadingLine = README_LINES.indexOf(PHONE_ROW_HEADING);
  const imageLine = README_LINES.findIndex((line) =>
    PHONE_ROW_IMAGES.every((path) => line.includes(`](${path})`)),
  );
  // The caption row follows the image row and its delimiter row.
  const captionLine = imageLine + 2;

  it(`follows "${API_HEADING}" directly and is followed by "${RESPONSIVE_HEADING}"`, () => {
    expect(apiLine).toBeGreaterThanOrEqual(0);
    expect(nextHeadingIndex(apiLine)).toBe(rowHeadingLine);
    expect(README_LINES[nextHeadingIndex(rowHeadingLine)]).toBe(RESPONSIVE_HEADING);
  });

  it('shows the three captures in order on one table row, with a caption row under it', () => {
    expect(imageLine).toBeGreaterThan(rowHeadingLine);
    expect(imageLine).toBeLessThan(nextHeadingIndex(rowHeadingLine));
    const line = README_LINES[imageLine] ?? '';
    const positions = PHONE_ROW_IMAGES.map((path) => line.indexOf(path));
    expect(positions).toEqual([...positions].sort((left, right) => left - right));
    expect(README_LINES[captionLine]).toMatch(/^\| .+ \|$/);
  });

  it.each(PHONE_ROW_IMAGES.map((path) => [path]))('%s exists', (path) => {
    expect(existsSync(path)).toBe(true);
  });

  it(`ends before byte ${String(PHONE_ROW_BEFORE_BYTE)}`, () => {
    expect(imageLine).toBeGreaterThanOrEqual(0);
    expect(lineEndByte(captionLine)).toBeLessThan(PHONE_ROW_BEFORE_BYTE);
  });
});

const TOKENS_CSS = readFileSync('src/styles/tokens.css', 'utf8');
const HEX = /#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/giu;

function expandHex(hex: string): string {
  const digits = hex.slice(1).toLowerCase();
  return digits.length === 3
    ? `#${[...digits].map((digit) => `${digit}${digit}`).join('')}`
    : `#${digits}`;
}

/** The lines of the section opened by `heading`, up to the next heading of any level. */
function sectionLines(heading: string): string[] {
  const at = README_LINES.indexOf(heading);
  if (at === -1) return [];
  const next = nextHeadingIndex(at);
  return README_LINES.slice(at + 1, next === -1 ? undefined : next);
}

describe('README phone capture captions', () => {
  const rowHeadingLine = README_LINES.indexOf(PHONE_ROW_HEADING);
  const section = sectionLines(PHONE_ROW_HEADING).join('\n');
  const imageLine = README_LINES.findIndex((line) =>
    PHONE_ROW_IMAGES.every((path) => line.includes(`](${path})`)),
  );
  const captionRow = README_LINES[imageLine + 2] ?? '';

  it('names the token file the caption values come from', () => {
    expect(rowHeadingLine).toBeGreaterThanOrEqual(0);
    expect(section).toContain('src/styles/tokens.css');
  });

  // A caption colour that tokens.css does not define would describe a palette the site no longer has.
  it('states only colours that tokens.css defines', () => {
    const colours = captionRow.match(HEX) ?? [];
    expect(colours.length).toBeGreaterThan(0);
    expect(colours.filter((hex) => !TOKENS_CSS.includes(`${expandHex(hex)};`))).toEqual([]);
  });
});

const API_FAILURE_HEADING = '### API가 느리거나 실패할 때';
const API_FAILURE_EXCERPTS = ['src/components/edition-age.ts#L64-L66'];
const MS_PER_SECOND = 1000;

describe('README API slow and failed block', () => {
  const at = README_LINES.indexOf(API_FAILURE_HEADING);
  const section = sectionLines(API_FAILURE_HEADING).join('\n');
  const excerpts = linkedExcerpts();

  it(`sits before "${FINDINGS_HEADING}" and ends before byte ${String(EARLY_EXCERPT_BEFORE_BYTE)}`, () => {
    expect(at).toBeGreaterThanOrEqual(0);
    expect(at).toBeLessThan(README_LINES.indexOf(FINDINGS_HEADING));
    expect(lineEndByte(at + sectionLines(API_FAILURE_HEADING).length)).toBeLessThan(
      EARLY_EXCERPT_BEFORE_BYTE,
    );
  });

  it.each(API_FAILURE_EXCERPTS.map((source) => [source]))(
    'quotes %s inside the block',
    (source) => {
      const excerpt = excerpts.find((item) => excerptSource(item) === source);
      expect(excerpt).toBeDefined();
      if (excerpt === undefined) return;
      expect(excerpt.readmeLine).toBeGreaterThan(at);
      expect(excerpt.readmeLine).toBeLessThan(at + sectionLines(API_FAILURE_HEADING).length);
    },
  );

  it('gives the request timeout and the stale threshold the code uses', () => {
    expect(section).toContain(`${String(REQUEST_TIMEOUT_MS / MS_PER_SECOND)}초`);
    expect(section).toContain(`${String(STALE_AFTER_DAYS)}일`);
  });

  it('prints the band copy as the code spells it', () => {
    expect(section).toContain(`'${COLLECTION_LATE}'`);
  });
});

const RETURN_HEADING = '## 다시 찾아올 이유';
// The 01-03 edition is the last one built; the line before it names that edition as the next.
const FINAL_WEEK = '2027-01-03';
const WEEK_BEFORE_FINAL = '2026-12-27';
const DAYS_INTO_JANUARY = /1월 (\d+)일/gu;

describe('README return reason', () => {
  const section = sectionLines(RETURN_HEADING).join('\n');
  const finalLine = returnLine({
    week: FINAL_WEEK,
    nextEdition: FINAL_WEEK,
    finalWeek: FINAL_WEEK,
    isStorageOpen: true,
  });
  const watchLine = returnLine({
    week: WEEK_BEFORE_FINAL,
    nextEdition: FINAL_WEEK,
    finalWeek: FINAL_WEEK,
    isStorageOpen: true,
  });

  it('prints the bar line of both modes as return-view.ts makes them', () => {
    expect(finalLine.mode).toBe('final');
    expect(watchLine.mode).toBe('watch');
    expect(section).toContain(`'${finalLine.text}'`);
    expect(section).toContain(`'${watchLine.text}'`);
  });

  it('names no edition after the final one', () => {
    const finalDay = Number(FINAL_WEEK.slice(-2));
    const days = [...section.matchAll(DAYS_INTO_JANUARY)].map(([, day]) => Number(day));
    expect(days.length).toBeGreaterThan(0);
    expect(days.filter((day) => day > finalDay)).toEqual([]);
  });
});
