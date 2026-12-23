import type { QuestionLabel, SiteAudit } from '../../src/contracts/types.ts';
import type { OgCard } from '../../src/og/page-meta.ts';

/*
 * The lower-bound check, driven by the derived data: for each page it takes the pair counts,
 * the answers-citing-disclosed counts and the disclosed-page counts that page renders, finds
 * every place the page writes one of those numbers as a count (the number with its unit, or a
 * table cell of a question row), and asks for '최소' right before it or a '(최소)' column head
 * above it. Images and unread pages are never read, so these counts can only be undercounts.
 */

export const FLOOR_MARK = '최소';
export const FLOOR_COLUMN_MARK = '(최소)';

type FloorUnit = '쌍' | '곳' | '개';

/** Per unit, the non-zero lower-bound numbers a page renders; per question row, its two counts. */
export interface PageFloors {
  numbers: Record<FloorUnit, Set<number>>;
  rows: Map<string, { answers: number; pairs: number }>;
}

// A count of zero has nothing left to undercount on what was read, so the site writes it plain.
function addNumber(floors: PageFloors, unit: FloorUnit, value: number | null | undefined): void {
  if (value !== null && value !== undefined && value > 0) floors.numbers[unit].add(value);
}

function emptyFloors(): PageFloors {
  return { numbers: { 쌍: new Set(), 곳: new Set(), 개: new Set() }, rows: new Map() };
}

function addQuestion(floors: PageFloors, label: QuestionLabel): void {
  addNumber(floors, '쌍', label.copiedPairs);
  addNumber(floors, '쌍', label.counts.pairs.k);
  addNumber(floors, '곳', label.counts.disclosedPages.k);
  addNumber(floors, '개', label.counts.answersCitingDisclosed.k);
  if (label.previous !== null) {
    addNumber(floors, '쌍', label.previous.pairs.k);
    addNumber(floors, '곳', label.previous.disclosedPages.k);
    addNumber(floors, '개', label.previous.answersCitingDisclosed.k);
  }
  floors.rows.set(label.questionSlug, {
    answers: label.counts.answersCitingDisclosed.k,
    pairs: label.copiedPairs,
  });
}

function addHeadline(floors: PageFloors, audit: SiteAudit): void {
  const { headline } = audit;
  addNumber(floors, '개', headline.answersCitingDisclosed.k);
  for (const entry of headline.byCategory) addNumber(floors, '개', entry.count.k);
  addNumber(floors, '쌍', headline.copiedPairs.total);
  for (const entry of headline.copiedPairs.bySurface) addNumber(floors, '쌍', entry.pairs);
  addNumber(floors, '쌍', headline.pairsOnDisclosedPages.k);
  addNumber(floors, '곳', headline.newDisclosedPages);
  if (headline.previous !== null) {
    addNumber(floors, '개', headline.previous.answersCitingDisclosed.k);
    addNumber(floors, '쌍', headline.previous.copiedPairs);
    addNumber(floors, '쌍', headline.previous.pairsOnDisclosedPages.k);
  }
}

function addCategory(floors: PageFloors, audit: SiteAudit, categoryKey: string): void {
  const category = audit.categories.find((item) => item.categoryKey === categoryKey);
  if (category === undefined) return;
  addNumber(floors, '쌍', category.copiedPairs);
  addNumber(floors, '개', category.answersCitingDisclosed.k);
  addNumber(floors, '곳', category.blogCommunityDisclosed.k);
  addNumber(floors, '곳', category.rows.find((row) => row.labelClass === 'disclosed')?.pages);
  for (const label of audit.questions) {
    if (label.categoryKey === categoryKey) addQuestion(floors, label);
  }
}

/**
 * The lower-bound numbers of one route (a site path with its trailing slash, or `/rss.xml`).
 * `questionSlugs` are the question rows the page lists, read from its markup, for pages whose
 * rows the audit alone does not name (the brand pages).
 */
export function pageFloors(
  audit: SiteAudit,
  route: string,
  questionSlugs: readonly string[] = [],
): PageFloors {
  const floors = emptyFloors();
  const question = /^\/q\/([^/]+)\/$/.exec(route)?.[1];
  const category = /^\/c\/([^/]+)\/$/.exec(route)?.[1];
  if (question !== undefined) {
    const label = audit.questions.find((item) => item.questionSlug === question);
    if (label !== undefined) addQuestion(floors, label);
  } else if (category !== undefined) {
    addCategory(floors, audit, category);
  } else {
    // The landing, /about, /changes/, /status, the feed and the 404 page all draw on the headline,
    // and the landing, /changes/ and the feed list every category and question.
    addHeadline(floors, audit);
    if (route === '/' || route === '/changes/' || route === '/rss.xml') {
      for (const item of audit.categories) addCategory(floors, audit, item.categoryKey);
    }
  }
  for (const slug of questionSlugs) {
    const label = audit.questions.find((item) => item.questionSlug === slug);
    if (label !== undefined) addQuestion(floors, label);
  }
  return floors;
}

/*
 * Counts the site states as exact even when the number equals a lower bound on the same page:
 * totals (pages cited, answers, questions, categories), unread pages, the rows of classes that
 * are not lower bounds, what the toggle hides, and pages where a disclosure "was found". Each is
 * matched on the words right before the number.
 */
const EXACT_BEFORE: readonly RegExp[] = [
  /(인용|인용한|전체 인용|읽은 블로그·커뮤니티) 페이지 $/u,
  /인용 \d+번, 페이지 $/u,
  /(읽지 못함|읽지 못한|읽지 못한 페이지|세지 못한 페이지|열리지 않음|열리지 않은 페이지가|확인하지 않음|찾지 못함|찾지 못한 페이지|못 찾음) $/u,
  /읽지 못한 페이지 \d+곳 → $/u,
  /(사이트가 수집을 막음( \(robots\.txt\))?|수집하지 않는 사이트|웹 문서가 아님|문서가 너무 큼|글을 읽지 못함|한국어 페이지가 아님( \(한국어 표시만 찾음\))?|확인 기록 없음|\(읽지 않음\)) $/u,
  /찾은 (페이지 |곳 )?$/u,
  /빼면 $/u,
  /(질문|AI|AI 답변|분야|브랜드|이름이 나온 질문) $/u,
  /질문 \d+개 중 $/u,
  /가려지는 것: (문장 \d+개, )?(문장|답변) $/u,
  /(따로 손으로 열어 보니|틀린|고른|글자|가운데|\(위) $/u,
];

/*
 * The same kind of exact count, matched on the words right after the number: what the toggle
 * strikes ("답변 1개 전체와", "문장 1개에 줄을"), how many pages a fold holds ("1곳 펼치기") and
 * an answer whose cited pages all failed to open ("10곳 모두 읽지 못함").
 */
const EXACT_AFTER = /^( 전체와|에 줄| 펼치기| 모두 읽지)/u;

/*
 * Numbers that are not counts of found things: denominators ("N곳 중"), caps ("최대 3쌍",
 * "3쌍까지"), months ("24개월").
 */
function isNotACount(before: string, after: string): boolean {
  return /^\s*(중|까지|월)/u.test(after) || /최대 $/u.test(before);
}

function hasFloorMark(before: string): boolean {
  // The headline sentence keeps the plan's "적어도" for the same lower bound.
  return /(최소|적어도) $/u.test(before);
}

const CONTEXT_CHARS = 60;

/** Lower-bound counts in `text` written without '최소', each with the words around it. */
export function bareFloorCountsInText(text: string, floors: PageFloors): string[] {
  const hits: string[] = [];
  for (const unit of ['쌍', '곳', '개'] as const) {
    for (const value of floors.numbers[unit]) {
      const pattern = new RegExp(`(?<![\\d.,/])${String(value)}${unit}`, 'gu');
      for (const match of text.matchAll(pattern)) {
        const start = match.index;
        const end = start + match[0].length;
        const before = text.slice(Math.max(0, start - CONTEXT_CHARS), start);
        const after = text.slice(end, end + 6);
        if (hasFloorMark(before) || isNotACount(before, after) || EXACT_AFTER.test(after)) continue;
        if (EXACT_BEFORE.some((exact) => exact.test(before))) continue;
        hits.push(`${before.slice(-24)}[${match[0]}]${after}`);
      }
    }
  }
  return hits;
}

function cellText(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const CELL = /<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/g;

function cells(rowHtml: string): string[] {
  return [...rowHtml.matchAll(CELL)].map((match) => match[2] ?? '');
}

/**
 * Checks the question rows of every table in `html` against their counts, and returns the HTML
 * with the cells of '(최소)' columns emptied, so the text check does not read them again.
 */
function checkTables(html: string, floors: PageFloors, hits: string[]): string {
  return html.replace(/<table\b[\s\S]*?<\/table>/g, (table) => {
    const head = /<thead\b[\s\S]*?<\/thead>/.exec(table)?.[0] ?? '';
    const floorColumns = new Set(
      cells(head)
        .map((cell, index) => (cellText(cell).includes(FLOOR_COLUMN_MARK) ? index : -1))
        .filter((index) => index >= 0),
    );
    return table.replace(
      /<tr\b[^>]*data-question-row="([^"]+)"[^>]*>([\s\S]*?)<\/tr>/g,
      (row, slug: string, inner: string) => {
        const counts = floors.rows.get(slug);
        const texts = cells(inner).map(cellText);
        if (counts !== undefined) {
          const checks: [number, (text: string) => boolean, string][] = [
            [
              counts.answers,
              (text) => new RegExp(`(^|\\D)${String(counts.answers)}/\\d`).test(text),
              '답변',
            ],
            [
              counts.pairs,
              (text) => new RegExp(`(^|\\D)${String(counts.pairs)}쌍`).test(text),
              '쌍',
            ],
          ];
          for (const [value, matches, name] of checks) {
            if (value === 0) continue;
            const index = texts.findIndex(matches);
            if (index < 0) {
              hits.push(`${slug}: ${name} ${String(value)} is not in its row`);
            } else if (!floorColumns.has(index) && !texts[index]?.includes(FLOOR_MARK)) {
              hits.push(
                `${slug}: ${name} cell "${texts[index] ?? ''}" has no '최소' and no '(최소)' head`,
              );
            }
          }
        }
        let column = -1;
        return row.replace(CELL, (cell, tag: string) => {
          column += 1;
          return floorColumns.has(column) ? `<${tag}></${tag}>` : cell;
        });
      },
    );
  });
}

const META_TEXT =
  /<meta\b[^>]*(?:name="description"|property="og:description"|property="og:image:alt"|name="twitter:description"|name="twitter:image:alt")[^>]*>/g;

// Links to cited pages (the only nofollow links) carry the page's own title, third-party text like
// the quotes, which may hold any count.
const CITED_TITLE = /<a\b[^>]*rel="[^"]*\bnofollow\b[^"]*"[^>]*>[\s\S]*?<\/a>/g;

/** The page's visible text plus its share descriptions, without scripts or third-party text. */
export function pageText(html: string): string {
  const metas = [...html.matchAll(META_TEXT)].map(
    (match) => /content="([^"]*)"/.exec(match[0])?.[1] ?? '',
  );
  const body = /<body\b[\s\S]*<\/body>/.exec(html)?.[0] ?? html;
  return [...metas, body]
    .join(' ')
    .replace(/<(script|style|blockquote|q)\b[\s\S]*?<\/\1>/g, ' ')
    .replace(CITED_TITLE, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/\s+/g, ' ');
}

/** The question slugs of the table rows in `html`. */
export function questionRowSlugs(html: string): string[] {
  return [...html.matchAll(/data-question-row="([^"]+)"/g)].map((match) => match[1] ?? '');
}

/** Every lower-bound count of `floors` that `html` writes without '최소' or a '(최소)' column. */
export function bareFloorCounts(html: string, floors: PageFloors): string[] {
  const hits: string[] = [];
  const rest = checkTables(html, floors, hits);
  return [...hits, ...bareFloorCountsInText(pageText(rest), floors)];
}

/** The route a built file under dist/ serves: `q/x/index.html` → `/q/x/`. */
export function routeOf(file: string): string {
  if (file === 'index.html') return '/';
  if (file.endsWith('/index.html')) return `/${file.slice(0, -'index.html'.length)}`;
  return `/${file}`;
}

/** The words a share card draws, in reading order. */
export function cardText(card: OgCard): string {
  const facts = card.facts;
  return [
    card.kicker,
    card.title,
    ...card.leads,
    ...(facts === undefined
      ? []
      : [
          facts.totalNote,
          facts.unitHead,
          ...facts.lines.map((line) => `${line.name} ${line.count}`),
        ]),
  ].join(' ');
}
