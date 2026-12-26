/**
 * Writes a small synthetic raw store to disk (the layout `loadRaw` reads), so the assembler is
 * tested through the real loaders. `sampleSpec()` is one category with three clear gaps, one
 * possible gap, an out-of-scope question, a Gemini model change and a retired surface.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { CuratedConfig, PageCheckRecord } from '@contracts/index';

export interface CitationSpec {
  url: string;
  title?: string | null;
  type?: string | null;
}

export interface AnswerSpec {
  model: string;
  entities: string[];
  text?: string;
  citations?: CitationSpec[];
  status?: string;
}

export interface QuestionSpec {
  slug: string;
  text: string;
  score: number | null;
  status?: string;
}

export interface EntitySpec {
  id: string;
  slug: string;
  name: string;
}

export interface CategorySpec {
  key: string;
  questions: QuestionSpec[];
  rankings: (EntitySpec & { rank: number })[];
  /**
   * GenRank's `rankings.total`, the brands it ranks in the category; defaults to the rows given.
   * No rank in `rankings` or `history` may exceed it.
   */
  total?: number;
  /** Rank per kept week, oldest first; null where unranked. */
  history?: Record<string, (number | null)[]>;
  graphLinks?: { domain: string; entity_id: string; answers: number }[] | undefined;
}

export interface StoreSpec {
  weeks: { week: string; version: string }[];
  surfaces: { id: string; name: string; weight: number }[];
  categories: CategorySpec[];
  /** Every entity any answer names, for names and slugs. */
  entities: EntitySpec[];
  answers: (week: string, slug: string) => AnswerSpec[] | null;
  entityAliases?: Record<string, string[]>;
  /** The website GenRank's entity record gives, by id. */
  entityWebsites?: Record<string, string>;
  idAlias?: Record<string, string>;
  pageChecks?: PageCheckRecord[];
}

const FETCHED_AT = '2026-12-14T00:00:00Z';

function meta(route: string) {
  return {
    route,
    params: {},
    fetchedAt: FETCHED_AT,
    status: 200,
    errorCode: null,
    etag: null,
    staleAt: null,
    quotaRemaining: 100,
    quotaMonthRemaining: 900,
  };
}

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

function writeResponse(dir: string, file: string, key: string, route: string, data: unknown) {
  writeJson(join(dir, file), { schemaVersion: 2, key, meta: meta(route), data });
  return { key, file, outcome: 'ok', meta: meta(route) };
}

function questionResult(spec: StoreSpec, week: string, slug: string, version: string) {
  const answers = spec.answers(week, slug);
  if (answers === null) return null;
  const names = new Map(spec.entities.map((entity) => [entity.id, entity]));
  return {
    question: { id: `id-${slug}`, slug, text: null, status: 'active' },
    week_start: week,
    methodology_version: version,
    responses: answers.map((answer) => ({
      model_id: answer.model,
      week_start: week,
      status: answer.status ?? 'ok',
      response_text: answer.text ?? '',
      entities: answer.entities.map((id, index) => ({
        id,
        slug: names.get(id)?.slug ?? id,
        name: names.get(id)?.name ?? id,
        rank: index + 1,
        role: 'answer',
      })),
      citations: (answer.citations ?? []).map((citation) => ({
        url: citation.url,
        domain: URL.canParse(citation.url) ? new URL(citation.url).hostname : null,
        title: citation.title ?? null,
        type: citation.type ?? null,
      })),
    })),
  };
}

function categoryRecords(dir: string, week: string, category: CategorySpec, spec: StoreSpec) {
  const base = `raw/${week}/${category.key}`;
  const key = (kind: string) => `categories/${category.key}/${kind}`;
  const ref = { key: category.key, name_ko: category.key };
  const keptWeeks = spec.weeks.map((w) => w.week);
  const total = rankingsTotal(category);
  const records = [
    writeResponse(dir, `${base}/questions.json`, key('questions'), key('questions'), {
      category: ref,
      questions: category.questions.map((question) => ({
        id: `id-${question.slug}`,
        slug: question.slug,
        text: question.text,
        status: question.status ?? 'active',
        rank: question.score === null ? null : { score: question.score },
        first_measured_week: keptWeeks[0],
      })),
    }),
    writeResponse(dir, `${base}/rankings.json`, key('rankings'), key('rankings'), {
      category: ref,
      total,
      rankings: category.rankings,
    }),
  ];
  if (category.history) {
    const history = category.history;
    records.push(
      writeResponse(dir, `${base}/history.json`, key('history'), key('history'), {
        category: ref,
        weeks: spec.weeks.map((w) => ({ week_start: w.week, methodology_version: w.version })),
        entities: category.rankings.map(({ id, slug, name }) => ({ id, slug, name })),
        points: Object.entries(history).flatMap(([entityId, ranks]) =>
          ranks.flatMap((rank, index) =>
            rank === null || keptWeeks[index] === undefined
              ? []
              : [{ week_start: keptWeeks[index], entity_id: entityId, rank }],
          ),
        ),
      }),
    );
  }
  if (category.graphLinks) {
    records.push(
      writeResponse(dir, `${base}/graph.json`, key('graph'), key('graph'), {
        category: ref,
        window: { from_week: keptWeeks.at(-4), to_week: keptWeeks.at(-1), weeks: 4 },
        nodes: [],
        sources: { links: category.graphLinks },
      }),
    );
  }
  return records;
}

/** Writes the store described by `spec` into `dir` (which should be empty). */
export function writeStore(dir: string, spec: StoreSpec): void {
  const latest = spec.weeks.at(-1);
  if (latest === undefined) throw new Error('a store needs at least one week');
  const slugs = [...new Set(spec.categories.flatMap((c) => c.questions.map((q) => q.slug)))];
  for (const { week, version } of spec.weeks) {
    const questions: Record<string, unknown> = {};
    for (const slug of slugs) {
      const result = questionResult(spec, week, slug, version);
      if (result === null) continue;
      const key = `questions/${slug}/results?week=${week}`;
      questions[slug] = writeResponse(
        dir,
        `raw/${week}/questions/${slug}.json`,
        key,
        '/questions/{slug}/results',
        result,
      );
    }
    const isLatest = week === latest.week;
    const globals = isLatest
      ? [
          writeResponse(dir, `raw/${week}/models.json`, 'models', '/models', {
            models: spec.surfaces.map((s) => ({ model_id: s.id, name: s.name, weight: s.weight })),
          }),
        ]
      : [];
    const categories = isLatest
      ? Object.fromEntries(spec.categories.map((c) => [c.key, categoryRecords(dir, week, c, spec)]))
      : {};
    writeJson(join(dir, 'raw', week, 'bundle.json'), {
      schemaVersion: 2,
      week,
      runId: `run-${week}`,
      methodologyVersion: version,
      globals,
      categories,
      questions,
      sealed: true,
      sealedAt: FETCHED_AT,
    });
  }
  writeJson(join(dir, 'manifest.json'), {
    schemaVersion: 2,
    dataMode: 'sample',
    latestWeek: latest.week,
    editionLabel: 'placeholder',
    weeks: spec.weeks.map((w) => w.week),
    methodologyVersions: Object.fromEntries(spec.weeks.map((w) => [w.week, w.version])),
    categories: spec.categories.map((c) => c.key),
    generatedAt: FETCHED_AT,
    provenance: {
      runId: `run-${latest.week}`,
      fetchedAt: FETCHED_AT,
      requestCount: 1,
      routes: [{ route: '/models', count: 1 }],
    },
    newerRunAtBuild: null,
  });
  writeJson(join(dir, 'raw', 'idAlias.json'), { schemaVersion: 2, aliases: spec.idAlias ?? {} });
  const recordIds = new Set([
    ...Object.keys(spec.entityAliases ?? {}),
    ...Object.keys(spec.entityWebsites ?? {}),
  ]);
  for (const id of recordIds) {
    const entity = spec.entities.find((e) => e.id === id);
    const website = spec.entityWebsites?.[id];
    writeJson(join(dir, 'raw', 'entities', `${id}.json`), {
      schemaVersion: 2,
      key: `entities/${id}`,
      meta: meta(`/entities/${id}`),
      data: {
        entity: {
          id,
          slug: entity?.slug ?? id,
          name: entity?.name ?? id,
          aliases: spec.entityAliases?.[id] ?? [],
          ...(website === undefined ? {} : { website }),
        },
      },
    });
  }
  (spec.pageChecks ?? []).forEach((record, index) => {
    writeJson(join(dir, 'pagecheck', `${String(index).padStart(4, '0')}.json`), record);
  });
}

// ---- the sample scenario ----

export const WEEKS = [
  { week: '2026-10-25', version: '4.0' },
  { week: '2026-11-01', version: '4.2' },
  { week: '2026-11-08', version: '4.2' },
  { week: '2026-11-15', version: '4.3' },
  { week: '2026-11-22', version: '4.3' },
  { week: '2026-11-29', version: '4.3' },
  { week: '2026-12-06', version: '7.0' },
  { week: '2026-12-13', version: '7.1' },
];
export const WINDOW_START = '2026-11-22';

export const SURFACES = [
  { id: 'openai/gpt', name: 'GPT', weight: 0.25 },
  { id: 'serpapi/naver-ai-overview', name: 'Naver AI Briefing', weight: 0.23 },
  { id: 'anthropic/claude', name: 'Claude', weight: 0.19 },
  { id: 'google/gemini-new', name: 'Gemini', weight: 0.16 },
  { id: 'serpapi/google-ai-overview', name: 'Google AI Overviews', weight: 0.09 },
  { id: 'serpapi/naver-ai-mode', name: 'Naver AI Tab', weight: 0.08 },
];
const OLD_GEMINI = 'google/gemini-old';
const RETIRED = 'serpapi/bing-copilot';
const GEMINI_SWITCH = '2026-11-15';

export const CATEGORY = 'test-cafes';
export const LEAD = { id: 'ent-lead', slug: 'lead-coffee', name: '리드커피', rank: 1 };
export const RIVAL = { id: 'ent-rival', slug: 'rival-coffee', name: '라이벌커피', rank: 2 };
export const BRAND = { id: 'ent-brand', slug: 'gureum', name: '구름다방', rank: 9 };
export const OTHER = { id: 'ent-other', slug: 'other-bakery', name: '다른제과', rank: 12 };
export const UNCOVERED = { id: 'ent-small', slug: 'small-shop', name: '작은가게' };

export const URLS = {
  own: 'https://gureum.example/menu',
  place: 'https://place.naver.com/restaurant/111',
  review: 'https://www.hwahae.co.kr/reviews/1',
  news: 'https://n.news.naver.com/article/001/0001',
  ranking: 'https://ranking.example/cafe-top10',
  blog: 'https://blog.naver.com/someone/2230001',
  portal: 'https://search.example/portal',
  unknown: 'https://unknown.example/page',
  cafe: 'https://cafe.naver.com/club/1',
  rivalSite: 'https://lead-coffee.example/about',
};

const CITATIONS: Record<keyof typeof URLS, CitationSpec> = {
  own: { url: URLS.own, title: '구름다방 메뉴', type: 'other' },
  place: { url: URLS.place, type: 'directory' },
  review: { url: URLS.review, title: '카페 후기', type: 'other' },
  news: { url: URLS.news, title: '카페 업계 소식', type: 'media' },
  ranking: { url: URLS.ranking, title: '카페 TOP 10', type: 'other' },
  blog: { url: URLS.blog, title: '카페 투어', type: 'portal' },
  portal: { url: URLS.portal, type: 'portal' },
  unknown: { url: URLS.unknown, type: null },
  cafe: { url: URLS.cafe, type: 'community' },
  rivalSite: { url: URLS.rivalSite, title: '리드커피 소개', type: 'other' },
};

/** Which pages each current surface cites in a gap answer. */
const SURFACE_CITATIONS: Record<string, (keyof typeof URLS)[]> = {
  'openai/gpt': ['ranking', 'news', 'own'],
  'serpapi/naver-ai-overview': ['blog', 'ranking', 'place'],
  'anthropic/claude': ['ranking', 'review', 'unknown'],
  'google/gemini-new': ['blog', 'rivalSite'],
  'serpapi/google-ai-overview': ['portal', 'cafe'],
  'serpapi/naver-ai-mode': [],
};

const RIVAL_TEXT =
  '1. 리드커피: 원두를 직접 로스팅하고 가격 대비 만족도가 높습니다.\n2. 라이벌커피: 매장이 많아 접근성이 좋고 후기가 많습니다.';

function surfacesFor(week: string): string[] {
  const ids = SURFACES.map((s) => s.id);
  if (week >= GEMINI_SWITCH) return ids;
  return [...ids.map((id) => (id === 'google/gemini-new' ? OLD_GEMINI : id)), RETIRED];
}

function rivalAnswer(model: string, extra: string[] = []): AnswerSpec {
  return {
    model,
    entities: [LEAD.id, RIVAL.id, ...extra],
    text: RIVAL_TEXT,
    citations: (SURFACE_CITATIONS[model] ?? []).map((key) => CITATIONS[key]),
  };
}

const GAP_QUESTIONS = ['q-best', 'q-premium', 'q-dessert'];
const POSSIBLE_QUESTION = 'q-study';
const BRAND_ONLY_EARLY = '2026-10-25';
const POSSIBLE_BRAND_SURFACES = ['openai/gpt', 'anthropic/claude'];

/** Answers for the sample scenario. */
function sampleAnswers(week: string, slug: string): AnswerSpec[] | null {
  const models = surfacesFor(week);
  if (GAP_QUESTIONS.includes(slug)) {
    return models.map((model) => {
      if (week === BRAND_ONLY_EARLY && model === 'openai/gpt') {
        return { model, entities: [BRAND.id, LEAD.id], text: '구름다방과 리드커피가 있습니다.' };
      }
      // A retired surface names the brand in every early week; scope must ignore it.
      if (model === RETIRED) return { model, entities: [BRAND.id] };
      return rivalAnswer(model, slug === 'q-dessert' ? [UNCOVERED.id] : []);
    });
  }
  if (slug === POSSIBLE_QUESTION) {
    return models.map((model) =>
      POSSIBLE_BRAND_SURFACES.includes(model)
        ? { model, entities: [BRAND.id, LEAD.id, RIVAL.id], text: '구름다방, 리드커피, 라이벌커피' }
        : rivalAnswer(model),
    );
  }
  if (slug === 'q-out') {
    // Only the retired surface names the brand here, so the question stays out of scope.
    return models.map((model) =>
      model === RETIRED
        ? { model, entities: [BRAND.id] }
        : { model, entities: [LEAD.id, OTHER.id] },
    );
  }
  return null;
}

/** The category's ranking total; throws on a rank above it, which no GenRank list can hold. */
export function rankingsTotal(category: CategorySpec): number {
  const total = category.total ?? category.rankings.length;
  const ranks = [
    ...category.rankings.map((row) => row.rank),
    ...Object.values(category.history ?? {}).flat(),
  ];
  const over = ranks.find((rank) => rank !== null && rank > total);
  if (over !== undefined) {
    throw new Error(
      `rank ${String(over)} exceeds the rankings total ${String(total)} in ${category.key}`,
    );
  }
  return total;
}

/** GenRank ranks the top 30 brands of a category; the sample covers four of them. */
export const SAMPLE_RANKINGS_TOTAL = 30;

export function sampleSpec(): StoreSpec {
  return {
    weeks: WEEKS,
    surfaces: SURFACES,
    categories: [
      {
        key: CATEGORY,
        questions: [
          { slug: 'q-best', text: '카페 순위 알려줘', score: 100 },
          { slug: 'q-premium', text: '프리미엄 카페 어디야?', score: 80 },
          { slug: 'q-dessert', text: '디저트 맛있는 카페는?', score: null },
          { slug: POSSIBLE_QUESTION, text: '공부하기 좋은 카페는?', score: 90 },
          { slug: 'q-out', text: '빵집 추천해줘', score: 50 },
        ],
        rankings: [LEAD, RIVAL, BRAND, OTHER],
        total: SAMPLE_RANKINGS_TOTAL,
        history: {
          [BRAND.id]: [11, 10, 12, 10, 9, 11, 10, 9],
          [LEAD.id]: [1, 1, 1, 1, 1, 1, 1, 1],
        },
        graphLinks: [
          { domain: 'blog.naver.com', entity_id: LEAD.id, answers: 30 },
          { domain: 'blog.naver.com', entity_id: RIVAL.id, answers: 20 },
          { domain: 'blog.naver.com', entity_id: BRAND.id, answers: 4 },
          { domain: 'ranking.example', entity_id: RIVAL.id, answers: 12 },
          { domain: 'gureum.example', entity_id: BRAND.id, answers: 2 },
          { domain: 'elsewhere.example', entity_id: OTHER.id, answers: 9 },
        ],
      },
    ],
    entities: [LEAD, RIVAL, BRAND, OTHER, UNCOVERED],
    answers: sampleAnswers,
    entityAliases: { [BRAND.id]: ['Gureum Dabang', '구름다방(주)'] },
    pageChecks: [
      checkRecord(URLS.ranking, 'fetched', { [BRAND.id]: 0, [LEAD.id]: 8 }),
      checkRecord(URLS.blog, 'fetched', { [BRAND.id]: 4 }),
      checkRecord(URLS.news, 'unreachable'),
      checkRecord(URLS.cafe, 'not_checked'),
      checkRecord(URLS.review, 'fetched', { [LEAD.id]: 4 }),
    ],
  };
}

export function checkRecord(
  url: string,
  status: PageCheckRecord['status'],
  matchedChars: Record<string, number> = {},
  ambiguous: Record<string, boolean> = {},
): PageCheckRecord {
  const base = { schemaVersion: 2 as const, url, status, checkedAt: '2026-12-15T00:00:00Z' };
  if (status === 'unreachable')
    return { ...base, reason: 'timeout', matchedChars: {}, ambiguous: {} };
  if (status === 'not_checked')
    return { ...base, reason: 'policy', matchedChars: {}, ambiguous: {} };
  const flags = Object.fromEntries(
    Object.keys(matchedChars).map((id) => [id, ambiguous[id] ?? false]),
  );
  return { ...base, matchedChars, ambiguous: flags };
}

export function sampleCurated(overrides: Partial<CuratedConfig> = {}): CuratedConfig {
  return {
    categories: [{ key: CATEGORY, nameKo: '테스트 카페', coveredTopN: 4 }],
    featuredShortlist: [{ entityId: BRAND.id, categoryKey: CATEGORY }],
    pageCheck: { topPagesPerGapQuestion: 5, reachThreshold: 0.4 },
    ...overrides,
  };
}

export const SAMPLE_BRAND_HOSTS = {
  schemaVersion: 2 as const,
  brands: {
    [BRAND.id]: { hosts: ['gureum.example'], pathPrefixes: [] },
    [LEAD.id]: { hosts: ['lead-coffee.example'], pathPrefixes: [] },
  },
};
