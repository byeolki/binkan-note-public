import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import type {
  AnswerView,
  AuditSource,
  BrandPageClass,
  BrandSupport,
  QuestionLabel,
  SiteAudit,
} from '../../src/contracts/types.ts';

/*
 * Small question labels for the one-list rule, built on the audit fixture's first question so every
 * field the contract requires is there. Only the fields the rule reads are set by hand.
 */

function required<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`the audit fixture has no ${what}`);
  return value;
}

const BASE = required(SITE_AUDIT_FIXTURE.questions[0], 'question');
const BASE_SOURCE = required(BASE.sources[0], 'source');
const BASE_ANSWER = required(BASE.answers[0], 'answer');

export function oneListSource(url: string, overrides: Partial<AuditSource> = {}): AuditSource {
  return {
    ...BASE_SOURCE,
    url,
    twinUrls: [],
    domain: new URL(url).host,
    title: `글 ${new URL(url).pathname}`,
    labelClass: 'no_text_label',
    citedWeeks: null,
    citedWeeksNotes: null,
    ...overrides,
  };
}

/** A brand named by `surfaces`, held by each page in `pages` with its class. */
export function oneListBrand(
  name: string,
  surfaces: readonly string[],
  pages: readonly (readonly [string, BrandPageClass])[],
): BrandSupport {
  return {
    entityId: `e-${name}`,
    nameKo: name,
    genrankUrl: `https://www.genrank.com/ko-kr/e/${encodeURIComponent(name)}`,
    namedBy: [...surfaces],
    counts: { named: 0, disclosed: 0, own: 0, otherBrand: 0, noTextLabel: 0, notRead: 0 },
    pages: pages.map(([url, pageClass]) => ({ url, pageClass, namedInDisclosure: null })),
    allNamingPagesDisclosedOrOwn: false,
  };
}

export function oneListAnswer(surfaceId: string, citedUrls: readonly string[]): AnswerView {
  return { ...BASE_ANSWER, surfaceId, citedUrls: [...citedUrls], disclosureWordMentions: null };
}

export function oneListLabel(input: {
  slug: string;
  categoryKey?: string;
  questionText?: string;
  answers: AnswerView[];
  brands: BrandSupport[];
  sources: AuditSource[];
}): QuestionLabel {
  return {
    ...BASE,
    questionSlug: input.slug,
    questionText: input.questionText ?? `${input.slug} 매트리스 질문`,
    categoryKey: input.categoryKey ?? BASE.categoryKey,
    answers: input.answers,
    brandSupport: input.brands,
    sources: input.sources,
  };
}

/** Brand names `prefix1`…`prefixN`, each held by every page in `pages` with the given class. */
export function brandsOnPages(
  count: number,
  surfaces: readonly string[],
  pages: readonly (readonly [string, BrandPageClass])[],
  prefix = '브랜드',
): BrandSupport[] {
  return Array.from({ length: count }, (_, index) =>
    oneListBrand(`${prefix}${String(index + 1)}`, surfaces, pages),
  );
}

/** The case recorded first in the hand-check record, as one label of the fixture's first chip. */
export const RECORDED_CASE = {
  week: '2026-12-20',
  slug: 'mattress-brands-back-pain',
  surfaceId: 'serpapi/google-ai-overview',
  url: 'https://brikorea.com/bbs/board.php?bo_table=rep_1&wr_id=5166',
  questionText: '허리가 안 좋은 사람에게 좋은 매트리스 브랜드는?',
  title:
    '[브랜드평판] 매트리스 브랜드 2025년 7월 빅데이터 분석결과...1위 지누스 매트리스, 2위 시몬스 매트리스, 3위 템퍼 매트리스 > 브랜드평판지수 | 한국기업평판연구소 브랜드평판지수',
  names: ['지누스', '템퍼', '시몬스', '씰리', '에이스침대'],
} as const;

/** The audit fixture with the recorded case added as a question of the first chip's category. */
export function auditWithRecordedCase(): SiteAudit {
  const label = oneListLabel({
    slug: RECORDED_CASE.slug,
    questionText: RECORDED_CASE.questionText,
    answers: [oneListAnswer(RECORDED_CASE.surfaceId, [RECORDED_CASE.url])],
    brands: RECORDED_CASE.names.map((name) =>
      oneListBrand(name, [RECORDED_CASE.surfaceId], [[RECORDED_CASE.url, 'no_text_label']]),
    ),
    sources: [oneListSource(RECORDED_CASE.url, { title: RECORDED_CASE.title })],
  });
  // No pair and no disclosed page, so the added question never becomes a chip's own question.
  const plain: QuestionLabel = {
    ...label,
    pairs: [],
    copiedPairs: 0,
    counts: { ...label.counts, disclosedPages: { k: 0, n: 1 } },
  };
  return { ...SITE_AUDIT_FIXTURE, questions: [...SITE_AUDIT_FIXTURE.questions, plain] };
}
