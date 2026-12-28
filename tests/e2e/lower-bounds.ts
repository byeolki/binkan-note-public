import type {
  AnswerView,
  AuditLabelClass,
  AuditSource,
  LabelRow,
  QuestionLabel,
  SiteAudit,
} from '../../src/contracts/types.ts';
import {
  groupBlocks,
  openGroupCount,
  sentenceBlocks,
  type BlockGroup,
} from '../../src/components/answer-view.ts';
import { GENRANK_CITED_PATH } from '../../src/components/genrank-cited-view.ts';
import { landingFinding } from '../../src/components/landing-finding.ts';
import type { OgCard } from '../../src/og/page-meta.ts';

/*
 * The lower-bound check, driven by the derived data: for each page it takes the pair counts,
 * the paired answer-sentence counts, the answers-citing-disclosed counts, the page counts of
 * every lower-bound class (disclosed, brand side, affiliate link only, stale) and each brand's
 * named and disclosed pages that page renders, the pages two or more AI services cited (per
 * question and edition-wide), plus the landing finding's counts and the counts of
 * answers whose text holds no disclosure word (overall, per surface and in the finding), finds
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

// Classes found only on pages that were read; unread pages can hold more of each.
const FLOOR_CLASSES: readonly AuditLabelClass[] = [
  'disclosed',
  'brand_side',
  'affiliate_link_only',
];

function addRows(floors: PageFloors, rows: readonly LabelRow[]): void {
  for (const row of rows) {
    if (FLOOR_CLASSES.includes(row.labelClass)) addNumber(floors, '곳', row.pages);
  }
}

const isPaired = (answer: AnswerView, index: number): boolean =>
  (answer.sentences[index]?.pairIds.length ?? 0) > 0;

// The part of an answer folded away on a phone, as the question page folds it.
function foldedIndexes(answer: AnswerView): number[] {
  const groups = groupBlocks(sentenceBlocks(answer.sentences));
  const indexesOf = (group: BlockGroup): number[] =>
    group.kind === 'list'
      ? group.blocks.flatMap((block) => block.sentences)
      : group.block.sentences;
  return groups.slice(openGroupCount(groups)).flatMap(indexesOf);
}

function addAnswer(floors: PageFloors, label: QuestionLabel, answer: AnswerView): void {
  const byUrl = new Map(label.sources.map((source) => [source.url, source]));
  const cited = answer.citedUrls.flatMap((url) => byUrl.get(url) ?? []);
  const pages = (predicate: (source: AuditSource) => boolean): number =>
    cited.filter(predicate).length;
  for (const labelClass of FLOOR_CLASSES) {
    addNumber(
      floors,
      '곳',
      pages((source) => source.labelClass === labelClass),
    );
  }
  addNumber(
    floors,
    '곳',
    pages((source) => source.stale),
  );
  addNumber(
    floors,
    '쌍',
    answer.sentences.reduce((sum, sentence) => sum + sentence.pairIds.length, 0),
  );
  addNumber(floors, '개', answer.sentences.filter((_, index) => isPaired(answer, index)).length);
  addNumber(floors, '개', foldedIndexes(answer).filter((index) => isPaired(answer, index)).length);
}

function addQuestion(floors: PageFloors, label: QuestionLabel): void {
  addNumber(floors, '쌍', label.copiedPairs);
  addNumber(floors, '쌍', label.counts.pairs.k);
  addNumber(floors, '곳', label.counts.disclosedPages.k);
  addNumber(floors, '곳', label.stalePages);
  // Twins the identity rule misses can only raise the shared count.
  addNumber(floors, '곳', label.agreement?.sharedPages.k);
  // A page cited under addresses the identity rule does not join splits its weeks, so the steady
  // block's two-week and four-week counts can only be too low.
  addNumber(floors, '곳', label.steady?.shown.inTwoWeeks);
  addNumber(floors, '곳', label.steady?.shown.inFourWeeks);
  addRows(floors, label.rows);
  addNumber(floors, '개', label.counts.answersCitingDisclosed.k);
  const paired = label.answers.flatMap((answer) =>
    answer.sentences.filter((sentence) => sentence.pairIds.length > 0),
  );
  addNumber(floors, '개', paired.length);
  for (const answer of label.answers) addAnswer(floors, label, answer);
  // A brand's named and disclosed pages rest on the alias matcher and the text rules, so both can
  // only grow; its pages with no text label found are what was read and stay exact.
  for (const brand of label.brandSupport) {
    addNumber(floors, '곳', brand.counts.named);
    addNumber(floors, '곳', brand.counts.disclosed);
  }
  if (label.previous !== null) {
    addNumber(floors, '쌍', label.previous.pairs.k);
    addNumber(floors, '곳', label.previous.disclosedPages.k);
    addRows(floors, label.previous.rows);
    addNumber(floors, '개', label.previous.answersCitingDisclosed.k);
  }
  floors.rows.set(label.questionSlug, {
    answers: label.counts.answersCitingDisclosed.k,
    pairs: label.copiedPairs,
  });
}

function addHeadline(floors: PageFloors, audit: SiteAudit): void {
  const { headline } = audit;
  const finding = landingFinding(audit);
  if (finding !== undefined) {
    addNumber(floors, '개', finding.answers.k);
    addNumber(floors, '개', finding.silent.k);
    if (finding.part.kind === 'disclosed_sentences')
      addNumber(floors, '개', finding.part.sentences);
    else if (finding.part.pages > 0) addNumber(floors, '곳', finding.part.pages);
  }
  addNumber(floors, '개', headline.answersCitingDisclosed.k);
  addNumber(floors, '곳', headline.agreement.sharedPages.k);
  addNumber(floors, '곳', headline.steady.inFourWeeks);
  addNumber(floors, '곳', headline.steady.rowsInFourWeeks);
  // Any listed word in any sense counts as a mention, so these can only be undercounts.
  addNumber(floors, '개', headline.answersSilentOnDisclosure.k);
  for (const entry of headline.answersSilentOnDisclosureBySurface) {
    addNumber(floors, '개', entry.count.k);
  }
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
  addRows(floors, category.rows);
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
  // The GenRank-cited page reads the audit for its links only; every count it writes is an exact
  // citation count, so a number there that equals a headline floor is not one.
  if (route === GENRANK_CITED_PATH) return floors;
  const question = /^\/q\/([^/]+)\/$/.exec(route)?.[1];
  const category = /^\/c\/([^/]+)\/$/.exec(route)?.[1];
  if (question !== undefined) {
    const label = audit.questions.find((item) => item.questionSlug === question);
    if (label !== undefined) addQuestion(floors, label);
  } else if (category !== undefined) {
    addCategory(floors, audit, category);
  } else {
    // The landing, /about, /changes/, /copied/, /status, the feed and the 404 page all draw on the
    // headline (/copied/ states its pairs on disclosed pages), and the landing, /changes/ and the
    // feed list every category and question.
    addHeadline(floors, audit);
    if (route === '/' || route === '/changes/' || route === '/rss.xml') {
      for (const item of audit.categories) addCategory(floors, audit, item.categoryKey);
    }
  }
  const listed = questionSlugs.flatMap(
    (slug) => audit.questions.find((item) => item.questionSlug === slug) ?? [],
  );
  for (const label of listed) addQuestion(floors, label);
  // A brand page also counts its listed questions with an answer citing a disclosed page.
  addNumber(
    floors,
    '개',
    listed.filter((label) => label.counts.answersCitingDisclosed.k > 0).length,
  );
  return floors;
}

/*
 * Counts the site states as exact even when the number equals a lower bound on the same page:
 * totals (pages cited, answers, questions, categories), unread pages, the rows of classes that
 * are not lower bounds, what the toggle hides and pages where a disclosure "was found". Each is
 * matched on the words right before the number. Week records are exempt by element instead (see
 * `WEEK_RECORD_COUNT`).
 */
const EXACT_BEFORE: readonly RegExp[] = [
  // A brand's named pages ("이름이 나온 읽은 인용 페이지") are a floor, not the cited-page total.
  /(?<!이름이 나온 (?:읽은 )?)(인용|인용한|전체 인용|읽은 블로그·커뮤니티) 페이지 $/u,
  /인용 \d+번, 페이지 $/u,
  /(읽지 못함|읽지 못한|읽지 못한 페이지|세지 못한 페이지|열리지 않음|열리지 않은 페이지가|확인하지 않음|확인하지 않은 페이지가|찾지 못함|찾지 못한 페이지|못 찾음) $/u,
  /읽지 못한 페이지 \d+곳 → $/u,
  /(사이트가 수집을 막음( \(robots\.txt\))?|수집하지 않는 사이트|웹 문서가 아님|문서가 너무 큼|글을 읽지 못함|한국어 페이지가 아님( \(한국어 표시만 찾음\))?|확인 기록 없음|\(읽지 않음\)) $/u,
  /찾은 (페이지 |곳 )?$/u,
  /빼면 $/u,
  // The stored API responses behind the edition (/status) are counted exactly, not read pages.
  /이번 에디션을 이룬 API 응답 $/u,
  // The landing share text restates the two-brand row's no-label counts (M), which are never floors.
  /두? ?브랜드가 나오는 인용 페이지는 (\d+곳, )?$/u,
  /(질문|AI|AI 답변|분야|브랜드|이름이 나온 질문) $/u,
  /질문 \d+개 중 $/u,
  /가려지는 것: (문장 \d+개, )?(문장|답변) $/u,
  /(따로 손으로 열어 보니|틀린|고른|글자|가운데|\(위) $/u,
  // The steady block's total counts addresses exactly; one page under two addresses counts twice.
  /주소 기준 $/u,
  // How many services qualify for the steady block, a count of stored answers.
  /이 기준을 채운 AI는 $/u,
  // The names one answer lists ("이 답변이 꼽은 5곳(…)") come from GenRank.com, not from reading.
  /꼽은 $/u,
  /*
   * "추천이 시작된 주" counts stored answers week by week, and its page count is the arrival pages
   * the derive listed ("이름이 나온 인용 글 1곳도"), which /about states as found ones only.
   */
  /(\d+주 내내|처음 꼽힌 이름|그 주에 처음 인용한 경우|AI 서비스별로 센 이름|이름이 나온 (?:인용 )?글) $/u,
  /*
   * "지난 에디션 이름, 이번에도?" counts the stored list ids of the previous edition and those no
   * edition answer holds; both are exact counts of stored answers, not pages read. The landing
   * line says "에 꼽힌 이름" and the /about total "에디션이 꼽은 이름".
   */
  /(에 꼽힌|에디션이 꼽은) 이름 \d+개 중 $/u,
  /*
   * "자기 사이트를 인용한 답변" counts stored answers by whether they name the company and cite its
   * site, on the landing line, the brand row and the /about totals; none of it is a page read.
   */
  /((?:이|가) 나온 답변|인용 안 한|인용 안 한 답변|회사 사이트를 인용한 답변|인용하지 않은 답변) $/u,
];

/*
 * The same kind of exact count, matched on the words right after the number: what the toggle
 * strikes ("답변 1개 전체와", "문장 1개에 줄을"), how many pages a fold holds ("1곳 펼치기"), how
 * many sentences an answer fold holds ("문장 23개 더"), an answer whose cited pages all failed to
 * open ("10곳 모두 읽지 못함") and the brand flag, which speaks of read pages only ("읽은 인용 페이지
 * 가운데 … 이름이 나온 2곳 모두 협찬·제휴 표시가 있거나"), and how many pages the landing check
 * lists right under its lead to open ("아래 2곳을 열어").
 */
const EXACT_AFTER = /^( 전체와|에 줄| 펼치기| 더| 모두 읽지| 모두 협찬|을 열어)/u;

/*
 * Numbers that are not counts of found things: denominators ("N곳 중"), caps ("최대 3쌍",
 * "3쌍까지"), thresholds ("4곳 이상"), months ("24개월").
 */
function isNotACount(before: string, after: string): boolean {
  return /^\s*(중|까지|이상|월)/u.test(after) || /최대 $/u.test(before);
}

function hasFloorMark(before: string): boolean {
  // Sentences that write answers as "N개 중 적어도 K개" keep the "적어도" wording; nowhere else.
  return /(최소|중 적어도) $/u.test(before);
}

const CONTEXT_CHARS = 60;

// The site writes a zero plain on every label, line and description, so a page never mixes the two.
const FLOORED_ZERO = /(?:최소|적어도) 0(?:쌍|곳|개)(?!\d)/gu;

/*
 * Pages with no text label found are what was read: unread pages and missed brand spellings can
 * raise the number, image labels can lower it, so it is never a floor and never carries '최소'.
 */
const FLOORED_NO_LABEL =
  /(?:표시를 못 찾은 곳|표시 못 찾음|표시를 찾지 못한 페이지|브랜드가 나오는 인용 페이지는(?: \d+곳,)?) (?:최소|적어도) \d+/gu;

/**
 * Lower-bound counts in `text` written without '최소', and zeros and no-label counts written with
 * it, each with the words around it.
 */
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
  for (const match of text.matchAll(FLOORED_NO_LABEL)) {
    hits.push(`no-label count written as a lower bound: [${match[0]}]`);
  }
  for (const match of text.matchAll(FLOORED_ZERO)) {
    hits.push(
      `zero written as a lower bound: ${text.slice(Math.max(0, match.index - 24), match.index)}[${match[0]}]`,
    );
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

/*
 * Answer sentences are third-party text too. A paired sentence nests its text in a `pm` span, so
 * that span goes first; the sentence span then holds only its pair links. The rest of an answer's
 * blockquote (the fold summary) is written by the site and stays in.
 */
const PAIRED_TEXT = /<span\b[^>]*class="pm(?:\s[^"]*)?"[^>]*>[\s\S]*?<\/span>/g;
const ANSWER_SENTENCE = /<span\b[^>]*\bdata-sentence\b[^>]*>[\s\S]*?<\/span>/g;

/** The page's visible text plus its share descriptions, without scripts or third-party text. */
export function pageText(html: string): string {
  const metas = [...html.matchAll(META_TEXT)].map(
    (match) => /content="([^"]*)"/.exec(match[0])?.[1] ?? '',
  );
  const body = /<body\b[\s\S]*<\/body>/.exec(html)?.[0] ?? html;
  return [...metas, body]
    .join(' ')
    .replace(/<(script|style|q)\b[\s\S]*?<\/\1>/g, ' ')
    .replace(CITED_TITLE, ' ')
    .replace(PAIRED_TEXT, ' ')
    .replace(ANSWER_SENTENCE, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/\s+/g, ' ');
}

/** The question slugs of the table rows in `html`. */
export function questionRowSlugs(html: string): string[] {
  return [...html.matchAll(/data-question-row="([^"]+)"/g)].map((match) => match[1] ?? '');
}

/*
 * The landing's two-brand row holds only no-label counts (M), which are never floors: its links
 * must not carry '최소', and the row is then left out of the floor check, where an M equal to a
 * floor of the page would read as a bare floor. The block holds paragraphs only, no nested div.
 */
const LEAD_BRANDS = /<div\b[^>]*\bdata-lead-brands\b[^>]*>[\s\S]*?<\/div>/g;

function checkLeadBrands(html: string, hits: string[]): string {
  return html.replace(LEAD_BRANDS, (block) => {
    for (const link of block.matchAll(/<a\b[^>]*\bdata-lead-brand\b[^>]*>([\s\S]*?)<\/a>/g)) {
      const text = cellText(link[1] ?? '');
      if (/최소|적어도/u.test(text))
        hits.push(`no-label count written as a lower bound: [${text}]`);
    }
    return ' ';
  });
}

/*
 * A week record counts stored citations, which nothing unread can raise, so its count line
 * ("8주 중 6주 인용 · 답변 6개") and the category sentence ("8주 중 8주 동안 질문 5개의 답변 16개에
 * 인용됐어요.") are exact. They are exempt by the elements that hold them, which hold text only, so
 * the same words anywhere else on a page are still checked.
 */
const WEEK_RECORD_COUNT =
  /<span\b[^>]*\s(?:data-cited-weeks-count|data-longest-sentence)(?=[\s=>])[^>]*>[^<]*<\/span>/g;

function dropWeekRecordCounts(html: string): string {
  return html.replace(WEEK_RECORD_COUNT, ' ');
}

/** Every lower-bound count of `floors` that `html` writes without '최소' or a '(최소)' column. */
export function bareFloorCounts(html: string, floors: PageFloors): string[] {
  const hits: string[] = [];
  const rest = checkTables(checkLeadBrands(dropWeekRecordCounts(html), hits), floors, hits);
  return [...hits, ...bareFloorCountsInText(pageText(rest), floors)];
}

// Astro writes the 404 page to dist/404.html, not 404/index.html, so hosts serve it for any
// unknown address; its page meta still names it by the directory-style route.
const NOT_FOUND_ROUTE = '/404/';
const NOT_FOUND_FILE = '404.html';

/** The route a built file under dist/ serves: `q/x/index.html` → `/q/x/`, `404.html` → `/404/`. */
export function routeOf(file: string): string {
  if (file === NOT_FOUND_FILE) return NOT_FOUND_ROUTE;
  if (file === 'index.html') return '/';
  if (file.endsWith('/index.html')) return `/${file.slice(0, -'index.html'.length)}`;
  return `/${file}`;
}

/** The built file under dist/ for a page route, the inverse of `routeOf` for page routes. */
export function distFileOf(route: string): string {
  if (route === NOT_FOUND_ROUTE) return NOT_FOUND_FILE;
  return `${route.slice(1)}index.html`;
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
