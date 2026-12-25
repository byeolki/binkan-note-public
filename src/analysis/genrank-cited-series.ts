/**
 * Answers that cite GenRank.com pages: a count per stored edition for the focus surface and for
 * every current surface, then the latest edition per question and category, and the hand-checked
 * sentences that name GenRank.com. Display only: no other count reads this.
 */
import type {
  GenrankCited,
  GenrankCitedAnswer,
  GenrankCitedQuestion,
  GenrankCitedQuote,
  GenrankCitedWeek,
  Count,
  CuratedConfig,
  SurfaceId,
  WeekStart,
} from '@contracts/types.ts';
import { GENRANK_PAGE_KINDS } from '@contracts/genrank-cited-schemas.ts';
import { answerSentences } from './answer-sentences.ts';
import { CHECKED_QUOTES, type CheckedQuote } from './data/genrank-quote-record.ts';
import { genrankCitations, isResultPageKind } from './genrank-cited.ts';
import { genrankUrl } from './genrank-url.ts';
import type { QuestionWeeks } from './missing.ts';
import type { CategoryView, RawView } from './raw-view.ts';

/** The surface the GenRank.com citations concentrate on; the copy names it, never "AI" at large. */
export const GENRANK_CITED_FOCUS_SURFACE: SurfaceId = 'serpapi/naver-ai-overview';

type CategoryConfig = CuratedConfig['categories'][number];

const GENRANK_NAME = 'GenRank.com';

/** Thrown when a hand-check record entry for the derived edition does not match the raw answer. */
export class QuoteRecordMismatchError extends Error {
  constructor(entry: CheckedQuote, reason: string) {
    super(
      `checked quote ${entry.questionSlug} (${entry.surfaceId}) does not match the raw answer: ${reason}`,
    );
    this.name = 'QuoteRecordMismatchError';
  }
}

interface CitingAnswer {
  surfaceId: SurfaceId;
  citedUrls: string[];
  responseText: string;
}

interface QuestionInCategory {
  categoryKey: string;
  category: CategoryView;
  question: QuestionWeeks;
}

/** Answered responses of one week on current surfaces that have at least one cited URL. */
function citingAnswers(
  question: QuestionWeeks,
  week: WeekStart,
  surfaceIds: readonly SurfaceId[],
): CitingAnswer[] {
  const answers = question.weeks.get(week);
  if (answers === null || answers === undefined) return [];
  return surfaceIds.flatMap((surfaceId): CitingAnswer[] => {
    const answer = answers.get(surfaceId);
    if (answer?.state !== 'answered') return [];
    // Positions follow the API list, so entries without a URL keep their place as ''.
    const citedUrls = (answer.response.citations ?? []).map((citation) => citation.url ?? '');
    if (!citedUrls.some((url) => url !== '')) return [];
    return [{ surfaceId, citedUrls, responseText: answer.response.response_text ?? '' }];
  });
}

/** Every curated question once, under the first category that lists it. */
function questionsOnce(view: RawView, categories: readonly CategoryConfig[]): QuestionInCategory[] {
  const claimed = new Set<string>();
  return categories.flatMap((config) => {
    const category = view.categories.get(config.key);
    if (category === undefined) return [];
    return category.answers.flatMap((question) => {
      if (claimed.has(question.slug)) return [];
      claimed.add(question.slug);
      return [{ categoryKey: config.key, category, question }];
    });
  });
}

function citedAnswer(slug: string, answer: CitingAnswer): GenrankCitedAnswer | null {
  const genrank = genrankCitations(answer.citedUrls, slug);
  if (genrank.length === 0) return null;
  return { surfaceId: answer.surfaceId, citations: answer.citedUrls.length, genrank };
}

function weekCounts(
  questions: readonly QuestionInCategory[],
  week: WeekStart,
  surfaceIds: readonly SurfaceId[],
): GenrankCitedWeek {
  const focus: Count = { k: 0, n: 0 };
  const all: Count = { k: 0, n: 0 };
  let focusResultPages = 0;
  let focusFirst = 0;
  let allQuestions = 0;
  for (const { question } of questions) {
    let questionCites = false;
    for (const answer of citingAnswers(question, week, surfaceIds)) {
      const cited = citedAnswer(question.slug, answer);
      const isFocus = answer.surfaceId === GENRANK_CITED_FOCUS_SURFACE;
      all.n += 1;
      if (isFocus) focus.n += 1;
      if (cited === null) continue;
      questionCites = true;
      all.k += 1;
      if (!isFocus) continue;
      focus.k += 1;
      if (cited.genrank.some((citation) => isResultPageKind(citation.kind))) focusResultPages += 1;
      if (cited.genrank.some((citation) => citation.position === 1)) focusFirst += 1;
    }
    if (questionCites) allQuestions += 1;
  }
  return {
    week,
    focus,
    focusResultPages,
    focusFirst,
    allSurfaces: all,
    allSurfacesQuestions: allQuestions,
  };
}

function questionText(category: CategoryView, slug: string): string {
  const listed = category.questions.find((question) => question.slug === slug)?.text;
  return listed ?? category.resultTexts.get(slug) ?? slug;
}

function checkedQuote(
  entry: CheckedQuote,
  questions: readonly GenrankCitedQuestion[],
  texts: ReadonlyMap<string, string>,
): GenrankCitedQuote {
  const answer = questions
    .find((question) => question.questionSlug === entry.questionSlug)
    ?.answers.find((item) => item.surfaceId === entry.surfaceId);
  if (answer === undefined) {
    throw new QuoteRecordMismatchError(entry, 'no answer citing GenRank.com');
  }
  if (!entry.text.includes(GENRANK_NAME)) {
    throw new QuoteRecordMismatchError(entry, 'the sentence does not name GenRank.com');
  }
  const responseText = texts.get(`${entry.questionSlug}\n${entry.surfaceId}`) ?? '';
  if (!answerSentences(responseText).includes(entry.text)) {
    throw new QuoteRecordMismatchError(entry, 'the text is not a sentence of the answer');
  }
  return { questionSlug: entry.questionSlug, surfaceId: entry.surfaceId, text: entry.text };
}

/**
 * The block for `view.latestWeek`, or null when the focus surface is not on the current panel.
 *
 * @throws QuoteRecordMismatchError when a record entry for the latest week does not match its raw
 *   answer, since a quote must never go on screen unchecked.
 */
export function buildGenrankCited(
  view: RawView,
  categories: readonly CategoryConfig[],
  record: readonly CheckedQuote[] = CHECKED_QUOTES,
): GenrankCited | null {
  const surfaceIds = view.surfaces.map((surface) => surface.id);
  if (!surfaceIds.includes(GENRANK_CITED_FOCUS_SURFACE)) return null;
  const week = view.latestWeek;
  const questions = questionsOnce(view, categories);
  const storedWeeks = view.keptWeeks.filter((kept) =>
    Object.hasOwn(view.methodologyVersions, kept),
  );
  const series = storedWeeks.map((stored) => weekCounts(questions, stored, surfaceIds));

  const texts = new Map<string, string>();
  const bySurface = new Map<SurfaceId, Count>(surfaceIds.map((id) => [id, { k: 0, n: 0 }]));
  const kinds = new Map(GENRANK_PAGE_KINDS.map((kind) => [kind, 0]));
  const citedQuestions: GenrankCitedQuestion[] = [];
  const categoryCounts = new Map<string, { questions: number; focusQuestions: number }>();
  for (const { categoryKey, category, question } of questions) {
    const counts = categoryCounts.get(categoryKey) ?? { questions: 0, focusQuestions: 0 };
    categoryCounts.set(categoryKey, counts);
    const answered = question.weeks.get(week);
    if (answered === null || answered === undefined) continue;
    if (![...answered.values()].some((answer) => answer.state === 'answered')) continue;
    counts.questions += 1;
    const answers: GenrankCitedAnswer[] = [];
    for (const answer of citingAnswers(question, week, surfaceIds)) {
      const count = bySurface.get(answer.surfaceId);
      if (count !== undefined) count.n += 1;
      const cited = citedAnswer(question.slug, answer);
      if (cited === null) continue;
      if (count !== undefined) count.k += 1;
      answers.push(cited);
      texts.set(`${question.slug}\n${answer.surfaceId}`, answer.responseText);
      if (answer.surfaceId !== GENRANK_CITED_FOCUS_SURFACE) continue;
      counts.focusQuestions += 1;
      for (const citation of cited.genrank)
        kinds.set(citation.kind, (kinds.get(citation.kind) ?? 0) + 1);
    }
    if (answers.length === 0) continue;
    citedQuestions.push({
      questionSlug: question.slug,
      questionText: questionText(category, question.slug),
      categoryKey,
      genrankUrl: genrankUrl('q', question.slug),
      answers,
    });
  }
  const quotes = record
    .filter((entry) => entry.edition === week)
    .map((entry) => checkedQuote(entry, citedQuestions, texts));
  return {
    week,
    focusSurfaceId: GENRANK_CITED_FOCUS_SURFACE,
    series,
    bySurface: surfaceIds.map((surfaceId) => ({
      surfaceId,
      count: bySurface.get(surfaceId) ?? { k: 0, n: 0 },
    })),
    focusKinds: GENRANK_PAGE_KINDS.map((kind) => ({ kind, citations: kinds.get(kind) ?? 0 })),
    questions: citedQuestions,
    categories: categories.flatMap((config) => {
      const counts = categoryCounts.get(config.key);
      return counts === undefined ? [] : [{ categoryKey: config.key, ...counts }];
    }),
    quotes,
  };
}
