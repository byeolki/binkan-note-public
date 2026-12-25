/**
 * Copy for answers that cite GenRank.com pages: the /genrank-cited/ page, the line under a question
 * page's answer, the note in its source list and the category page line. Counts only, said of
 * the surface that cited, with no reason given: the cause is not measured. "출처:" stays the
 * attribution word; what an answer cites is "인용".
 */
import type {
  GenrankCited,
  GenrankCitedAnswer,
  GenrankCitedQuote,
  GenrankPageKind,
  Surface,
} from '@contracts/types.ts';
import { isCheckedQuote } from '../analysis/data/genrank-quote-record.ts';
import { genrankCitations, isResultPageKind } from '../analysis/genrank-cited.ts';
import { surfaceLabel } from './audit-data.ts';
import { DERIVED_TAG_SHORT, withTopic } from './copy.ts';
import { shortDate } from './label-copy.ts';

export const GENRANK_CITED_PATH = '/genrank-cited/';
export const GENRANK_CITED_TITLE = 'GenRank.com 페이지를 인용한 답변';
export const GENRANK_CITED_LINK_TEXT = 'GenRank.com 페이지를 인용한 답변 모아 보기';

/** What GenRank.com is, in its own terms; the same words name its result pages. */
const GENRANK_DEFINITION = 'GenRank.com은 AI 답변에 나온 브랜드를 세어 순위를 공개하는 사이트예요.';
/** Opens every GenRank.com count shown beside the disclosure counts, so the two are not read as one. */
const SEPARATE_COUNT = '협찬 표시와는 별개로,';

const KIND_ROW_TEXT = {
  result: 'GenRank.com · AI 답변에 나온 브랜드를 센 페이지',
  newsroom: 'GenRank.com 소식 글',
  other: 'GenRank.com 페이지',
} as const;

const KIND_NAME_KO: Readonly<Record<GenrankPageKind, string>> = {
  e: '브랜드 페이지',
  q_same: '같은 질문의 페이지',
  q_other: '다른 질문의 페이지',
  c: '분야 페이지',
  newsroom: '소식 글',
  other: '그 밖의 페이지',
};

/** Kinds in the order the page lists them: most cited kind first on the real data, then the rest. */
const KIND_ORDER: readonly GenrankPageKind[] = ['e', 'q_same', 'q_other', 'c', 'newsroom', 'other'];

/** Native Korean numbers for the small counts a sentence spells out ("한 곳은", "여섯 곳에"). */
const NATIVE_NUMBERS = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열'];

type KindGroup = keyof typeof KIND_ROW_TEXT;

function kindGroup(kind: GenrankPageKind): KindGroup {
  if (isResultPageKind(kind)) return 'result';
  return kind === 'newsroom' ? 'newsroom' : 'other';
}

function places(count: number): string {
  const native = NATIVE_NUMBERS[count];
  return native === undefined || native === '' ? `${String(count)}곳` : `${native} 곳`;
}

/** The note appended to a GenRank.com row in an answer's source list. */
export function genrankRowText(kind: GenrankPageKind): string {
  return KIND_ROW_TEXT[kindGroup(kind)];
}

/** The GenRank.com kind of each cited URL of a question page answer, by URL. */
export function genrankKindsByUrl(
  citedUrls: readonly string[],
  questionSlug: string,
): ReadonlyMap<string, GenrankPageKind> {
  return new Map(
    genrankCitations(citedUrls, questionSlug).map((citation) => [citation.url, citation.kind]),
  );
}

function newsSentence(news: number, total: number): string {
  if (news === 0) return GENRANK_DEFINITION;
  if (news === total) {
    return total === 1
      ? '그 페이지는 GenRank.com 소식 글이에요.'
      : '모두 GenRank.com 소식 글이에요.';
  }
  return `${places(news)}은 GenRank.com 소식 글이에요.`;
}

/**
 * The line under a question page answer that cites GenRank.com, counted over the pages the
 * page's own source list shows; null when the answer cites none.
 */
export function answerGenrankLine(
  citedUrls: readonly string[],
  questionSlug: string,
): string | null {
  const kinds = [...genrankKindsByUrl(citedUrls, questionSlug).values()];
  if (kinds.length === 0) return null;
  const news = kinds.filter((kind) => kind === 'newsroom').length;
  const count = `${SEPARATE_COUNT} 이 답변이 인용한 페이지 ${String(citedUrls.length)}곳 가운데 ${String(kinds.length)}곳은 GenRank.com 페이지예요 (${DERIVED_TAG_SHORT}).`;
  return `${count} ${newsSentence(news, kinds.length)}`;
}

/**
 * The checked quotes on screen for one edition.
 *
 * @throws Error when a quote is not in the hand-check record, so no unchecked sentence is built.
 */
export function checkedQuotes(cited: GenrankCited | undefined): GenrankCitedQuote[] {
  if (cited === undefined) return [];
  for (const quote of cited.quotes) {
    if (!isCheckedQuote(cited.week, quote)) {
      throw new Error(
        `quote of ${quote.questionSlug} (${quote.surfaceId}) is not in the hand-check record for ${cited.week}`,
      );
    }
  }
  return cited.quotes;
}

/** The page's lead: the focus surface's count in the latest edition and in the first stored one. */
export function citedLeadLine(cited: GenrankCited, surfaces: readonly Surface[]): string {
  const last = cited.series.at(-1);
  const first = cited.series[0];
  if (last === undefined || first === undefined) return '';
  const focus = surfaceLabel(surfaces, cited.focusSurfaceId);
  const latest = `${shortDate(cited.week)} 에디션에서 ${focus}의 출처를 단 답변 ${String(last.focus.n)}개 가운데 ${String(last.focus.k)}개가 GenRank.com 페이지를 인용했어요.`;
  if (first === last) return latest;
  return `${latest} ${shortDate(first.week)} 에디션에서는 ${String(first.focus.k)}개였어요.`;
}

/** What GenRank.com is and why its name is on every source line, under the lead. */
export function citedAboutLine(surfaceCount: number): string {
  return `GenRank.com은 AI 서비스 ${String(surfaceCount)}곳에 매주 같은 질문을 묻고, 답변에 나온 브랜드를 세어 순위를 공개하는 사이트예요. 이 사이트의 답변 데이터도 GenRank.com에서 받았어요.`;
}

/** How many of the latest edition's citing answers put a GenRank.com page first. */
export function citedFirstLine(cited: GenrankCited): string {
  const last = cited.series.at(-1);
  if (last === undefined || last.focus.k === 0) return '';
  return `${String(last.focus.k)}개 가운데 ${String(last.focusFirst)}개는 GenRank.com 페이지가 첫 번째 인용이었어요 (${DERIVED_TAG_SHORT}).`;
}

/** The edition series, one "date count" item per edition, oldest first; the page joins them. */
export function citedSeriesItems(cited: GenrankCited): string[] {
  return cited.series.map((week) => `${shortDate(week.week)} ${String(week.focus.k)}개`);
}

/** What the series counts, with the range of answers it counts among. */
export function citedSeriesNote(cited: GenrankCited, surfaces: readonly Surface[]): string {
  const totals = cited.series.map((week) => week.focus.n);
  const low = Math.min(...totals);
  const high = Math.max(...totals);
  const range = low === high ? String(low) : `${String(low)}~${String(high)}`;
  return `에디션마다 ${surfaceLabel(surfaces, cited.focusSurfaceId)}의 출처를 단 답변 ${range}개 가운데 GenRank.com 페이지를 인용한 답변 수 (${DERIVED_TAG_SHORT})`;
}

/** Every current surface in the latest edition, in one line. */
export function citedSurfacesLine(cited: GenrankCited): string {
  const last = cited.series.at(-1);
  if (last === undefined) return '';
  const questions = cited.categories.reduce((sum, category) => sum + category.questions, 0);
  return `같은 에디션의 AI 서비스 ${String(cited.bySurface.length)}곳을 모두 합하면 출처를 단 답변 ${String(last.allSurfaces.n)}개 가운데 ${String(last.allSurfaces.k)}개, 질문 ${String(questions)}개 가운데 ${String(last.allSurfacesQuestions)}개예요 (${DERIVED_TAG_SHORT}).`;
}

/**
 * The surfaces that cited GenRank.com in one line, focus surface first, and the ones that did not
 * in one sentence, so the zeros stay stated without a row each; '' for an empty half.
 */
export function citedSurfaceCounts(
  cited: GenrankCited,
  surfaces: readonly Surface[],
): { citing: string; none: string } {
  const ordered = [...cited.bySurface].sort(
    (a, b) =>
      Number(b.surfaceId === cited.focusSurfaceId) - Number(a.surfaceId === cited.focusSurfaceId) ||
      b.count.k - a.count.k,
  );
  const citing = ordered
    .filter((entry) => entry.count.k > 0)
    .map(
      (entry) =>
        `${surfaceLabel(surfaces, entry.surfaceId)} ${String(entry.count.n)}개 중 ${String(entry.count.k)}개`,
    );
  const none = ordered
    .filter((entry) => entry.count.k === 0)
    .map((entry) => surfaceLabel(surfaces, entry.surfaceId));
  const noneNames = none.join(', ');
  return {
    citing: citing.length === 0 ? '' : `${citing.join(' · ')} (${DERIVED_TAG_SHORT})`,
    none:
      none.length === 0
        ? ''
        : `${withTopic(noneNames)} 이번 에디션에 GenRank.com 페이지를 인용한 답변이 없었어요 (${DERIVED_TAG_SHORT}).`,
  };
}

/** The focus surface's GenRank.com citations per page kind, or '' when it cites none. */
export function citedKindsLine(cited: GenrankCited, surfaces: readonly Surface[]): string {
  const counts = new Map(cited.focusKinds.map((entry) => [entry.kind, entry.citations]));
  const parts = KIND_ORDER.flatMap((kind) => {
    const citations = counts.get(kind) ?? 0;
    return citations === 0 ? [] : [`${KIND_NAME_KO[kind]} ${String(citations)}번`];
  });
  if (parts.length === 0) return '';
  return `${surfaceLabel(surfaces, cited.focusSurfaceId)}의 답변이 인용한 GenRank.com 페이지는 ${parts.join(', ')}이에요 (인용 횟수, ${DERIVED_TAG_SHORT}).`;
}

/** Surfaces and page kinds of one question's GenRank.com citations, for the question list. */
export function citedAnswerText(answer: GenrankCitedAnswer, surfaces: readonly Surface[]): string {
  const kinds = KIND_ORDER.filter((kind) =>
    answer.genrank.some((citation) => citation.kind === kind),
  );
  return `${surfaceLabel(surfaces, answer.surfaceId)}: ${kinds.map((kind) => KIND_NAME_KO[kind]).join(', ')}`;
}

/** The quote's caption after the question: which surface's answer the sentence comes from. */
export function citedQuoteSource(quote: GenrankCitedQuote, surfaces: readonly Surface[]): string {
  return `${surfaceLabel(surfaces, quote.surfaceId)} 답변`;
}

/** The quote block's source note: the sentences are the answers' own, ranks included. */
export const QUOTE_SOURCE_NOTE =
  '문장은 답변 원문 그대로 · 문장 속 순위와 점수는 답변이 쓴 것이고 GenRank.com 순위와 맞춰 보지 않았어요';

/**
 * The category page line, or null when the focus surface cited GenRank.com in none of the
 * category's questions.
 */
export function categoryCitedLine(
  cited: GenrankCited | undefined,
  categoryKey: string,
  surfaces: readonly Surface[],
): string | null {
  const category = cited?.categories.find((item) => item.categoryKey === categoryKey);
  if (cited === undefined || category === undefined || category.focusQuestions === 0) return null;
  return `${SEPARATE_COUNT} 이 분야 질문 ${String(category.questions)}개 가운데 ${String(category.focusQuestions)}개에서 ${surfaceLabel(surfaces, cited.focusSurfaceId)} 답변이 GenRank.com 페이지를 인용했어요 (${shortDate(cited.week)} 에디션, ${DERIVED_TAG_SHORT}).`;
}

/** The share card leads and description of /genrank-cited/. */
export function citedCardLeads(cited: GenrankCited, surfaces: readonly Surface[]): string[] {
  const last = cited.series.at(-1);
  const first = cited.series[0];
  if (last === undefined || first === undefined) return [];
  return [
    `${surfaceLabel(surfaces, cited.focusSurfaceId)} 답변 ${String(last.focus.n)}개 중 ${String(last.focus.k)}개가 GenRank.com 페이지를 인용했어요.`,
    `${shortDate(first.week)} 에디션에는 ${String(first.focus.k)}개였어요.`,
  ];
}
