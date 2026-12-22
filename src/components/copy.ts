import { BENCHMARK_SIZE } from '../analysis/constants.ts';
import { isRankMoveWithinNoise } from '../analysis/stats.ts';
import type { ChipKind } from './chips.ts';
import type {
  ActionabilityClass,
  CellState,
  ChangeResult,
  ChangeVerdict,
  ContinuityNote,
  Count,
  GapVerdict,
  MentionGridCell,
  PageCheck,
  PageCoverage,
  Rate,
  WeekStart,
  WeeklyRate,
  Worklist,
} from '@contracts/types.ts';

export const ATTRIBUTION = '출처: GenRank.com';
export const GENRANK_HOME = 'https://www.genrank.com/ko-kr';
export const DERIVED_TAG = '자체 계산 (GenRank.com 집계 기반, GenRank 점수 아님)';
export const DERIVED_TAG_SHORT = '자체 계산';
export const SITE_TAGLINE = 'AI 답변 근거 감사';
export const HEADLINE = 'AI는 우리 브랜드를 말할까요?';

/**
 * The landing's one line of sub copy. The AI count comes from the site's surfaces, so a panel
 * change cannot leave the line stale.
 */
export function subHeadline(surfaceCount: number): string {
  return `AI ${String(surfaceCount)}곳의 실제 답변에서 우리 브랜드만 빠진 질문을 찾아 드려요.`;
}

export const SAMPLE_BANNER = '샘플 데이터 (실제 GenRank.com 최신 데이터 아님)';
export const NO_GAP = '이번 4주 표본에서는 격차로 볼 질문이 없습니다.';
export const NO_ANSWER = '답변 없음';
export const NEW_QUESTION = '새 질문';
export const UNCITED = '출처 미표시';
export const TAGS_NOTE = '키워드 일치 (자체 분류)';
/**
 * The domain table counts GenRank's category-wide links, not this question's answers, so its
 * heading names that scope; otherwise identical rows on two questions read as an error.
 */
export function graphFallbackTitle(categoryName: string, brand: string): string {
  return `${categoryName} 전체 질문 기준: 경쟁사를 언급한 답변과 ${withObject(brand)} 언급한 답변이 인용한 도메인`;
}
export const GRAPH_FALLBACK_LABEL = '4주 도메인 흐름 (GenRank.com 링크 집계로 계산)';
/** The fallback's numbers are our lower bound over GenRank's links, not GenRank figures. */
export const GRAPH_FALLBACK_NOTE =
  '숫자는 GenRank.com 링크 집계로 계산한 최솟값입니다. 한 답변이 여러 경쟁사를 언급하면 가장 많이 잡힌 경쟁사 한 곳의 수만 셉니다.';
export const SEARCH_LABEL = '브랜드 찾기';
export const SEARCH_PLACEHOLDER = '브랜드 이름 또는 홈페이지 주소';
export const SEARCH_SUBMIT = '찾기';
export const SEARCH_FAILED = '브랜드 목록을 불러오지 못했습니다.';
export const BRANDS_TITLE = '다루는 브랜드';

/** The "Not covered" lead: what was typed, why it is missing, and the category chips after it. */
export function uncoveredLead(query: string, categoryCount: number, coveredTopN: number): string {
  return `'${query}'${endsWithConsonant(query) ? '은' : '는'} 아직 다루지 않습니다. ${String(categoryCount)}개 카테고리의 GenRank 순위 상위 ${String(coveredTopN)}개 브랜드만 분석합니다. 다루는 카테고리에서 브랜드 고르기:`;
}

/** The outbound link of the uncovered state. It opens GenRank.com's home: the site has no search address to link. */
export function uncoveredOutLink(query: string): string {
  return `GenRank.com에서 '${query}' 찾아보기`;
}

/** "'카페'는 카테고리 이름입니다." The link to that category's brands follows it. */
export function categoryMatchLead(query: string): string {
  return `'${query}'${endsWithConsonant(query) ? '은' : '는'} 카테고리 이름입니다.`;
}

export function categoryMatchLink(categoryName: string, brandCount: number): string {
  return `${categoryName}의 브랜드 ${String(brandCount)}개 보기`;
}

export const SEARCH_EMPTY = '브랜드 이름이나 홈페이지 주소를 입력해 주세요.';

export const SEARCH_TOO_SHORT = '두 글자 이상 입력해 주세요.';
export const SUGGESTION_LEAD = '혹시 ';

/** "을 찾으셨나요?" or "를 찾으셨나요?", after the last suggested brand name. */
export function suggestionTail(lastName: string): string {
  return `${withObject(lastName).slice(lastName.length)} 찾으셨나요?`;
}

export const CHECKLIST_TITLE = '할 수 있는 일';
export const GENRANK_LINK = 'GenRank.com에서 보기';
export const NOT_RECOMMENDED_TITLE = '권하지 않는 방법';
export const LIMITS_TITLE = '이 도구가 알려주지 못하는 것';
export const LIMITS = [
  '인용된 페이지에 실리면 추천된다는 인과는 증명하지 못합니다.',
  '정해진 질문만 봅니다.',
  '출처를 표시하지 않은 답변은 근거를 알 수 없습니다.',
  '질문 하나의 수치는 방향만 보여줍니다.',
] as const;

export const GAP_VERDICT: Record<GapVerdict, string> = {
  clear: '분명한 격차',
  possible: '격차 가능성',
  none: '차이 판단 어려움',
};

export const CHANGE_VERDICT: Record<ChangeVerdict, string> = {
  real_change: '4주 단위로 실제 변화로 보임',
  within_noise: '주별 흔들림 범위 안 (변화로 보기 어려움)',
  insufficient_data: '판단 불가 (자료 부족)',
};

export const CONTINUITY_NOTE: Record<ContinuityNote, string> = {
  panel_change: '12월 6일부터 AI 8곳에서 6곳으로 바뀜. 두 기간 모두 현재 6곳만 비교',
  entity_merge:
    '12월 13일부터 띄어쓰기만 다른 이름을 같은 브랜드로 합침. 이전 주는 합쳐진 브랜드로 다시 묶어 계산',
  surface_model_change: '11월 15일에 AI 한 곳의 답변 모델이 바뀜. 같은 서비스로 이어서 계산',
};

export const SOURCE_LABEL: Record<ActionabilityClass, string> = {
  own_site: '자사 사이트',
  directory_listing: '등록형 목록',
  review_platform: '리뷰 플랫폼',
  media: '언론',
  comparison_site: '비교·순위 사이트',
  community: '커뮤니티·블로그',
  out_of_reach: '손댈 수 없음',
  unclassified: '미분류',
};

/**
 * The next step for each label that has one: the "할 수 있는 일" column on `/about` and the "할 일"
 * line of each checklist item read the same string.
 */
export const NEXT_STEP: Record<ActionableClass, string> = {
  own_site: '이미 인용되는 자사 페이지를 다듬기',
  review_platform: '실제 고객 리뷰 받기, 리뷰에 답하기',
  directory_listing: '자사 정보를 등록하고 빠진 항목 채우기',
  media: '사실 중심 보도 자료 내기',
  comparison_site: '근거 자료를 붙여 포함이나 정정 요청하기',
  community: '공식 채널 운영, 대가 관계를 밝힌 협업',
};

export const NEXT_STEP_LABEL = '할 일';
export const WHY_LABEL = '왜';
export const HOW_LABEL = '방법';

/**
 * The body of an action's "왜: …" or "방법: …" text without its label, so the page can set the label
 * apart; text without the prefix is returned whole.
 */
export function actionTextBody(text: string, label: string): string {
  const prefix = `${label}:`;
  return text.startsWith(prefix) ? text.slice(prefix.length).trimStart() : text;
}

/*
 * Control, format (bidi overrides, zero-width) and line or paragraph separator characters. Decoded,
 * they would make the shown address read differently from the link it points to.
 */
const INVISIBLE_CHARACTERS = /[\p{Cc}\p{Cf}\u2028\u2029]/gu;

/**
 * A cited page's address for reading: percent-encoded text (Korean paths, for example) is decoded,
 * reserved characters and invisible characters stay encoded. A malformed encoding is shown as stored,
 * with invisible characters encoded, rather than failing the build. Links keep the stored address in their href.
 */
export function readableUrl(url: string): string {
  let decoded: string;
  try {
    decoded = decodeURI(url);
  } catch {
    // decodeURI throws URIError on a malformed escape; the stored address is still a correct label,
    // but it may carry raw invisible characters of its own.
    return encodeInvisible(url);
  }
  return encodeInvisible(decoded);
}

function encodeInvisible(text: string): string {
  return text.replace(INVISIBLE_CHARACTERS, (character) => encodeURIComponent(character));
}

const WEB_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:']);

/**
 * Whether a cited address may become a link. Cited addresses come from third-party answers, so any
 * other scheme (`javascript:`, `data:`) or an address without a scheme is shown as text only.
 */
export function isWebUrl(url: string): boolean {
  if (!URL.canParse(url)) return false;
  return WEB_PROTOCOLS.has(new URL(url).protocol);
}

function hasNextStep(label: ActionabilityClass): label is ActionableClass {
  return label !== 'out_of_reach' && label !== 'unclassified';
}

/** The next step for a label, or null for labels without one (checklist items never have those). */
export function nextStepFor(label: ActionabilityClass): string | null {
  return hasNextStep(label) ? NEXT_STEP[label] : null;
}

export type ActionableClass = Exclude<ActionabilityClass, 'out_of_reach' | 'unclassified'>;

export const CELL_STATE: Record<CellState, string> = {
  mentioned: '언급됨',
  not_mentioned: '언급 안 됨',
  no_answer: NO_ANSWER,
  not_measured: '측정 전',
};

/** The term /about defines in its benchmark section; the grid legend links it there. */
export const BENCHMARK_TERM = '비교 브랜드';

const WEEK_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function weekParts(week: WeekStart): { year: number; month: number; day: number } {
  const match = WEEK_PATTERN.exec(week);
  if (match === null) throw new Error(`not a week start: ${week}`);
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

/** "12월 13일 주", for text read aloud where "12/13" would be ambiguous. */
export function weekOfLabel(week: WeekStart): string {
  const { month, day } = weekParts(week);
  return `${String(month)}월 ${String(day)}일 주`;
}

/** "2026년 12월 13일 에디션", for blocks whose week differs from the manifest edition. */
export function editionLabelFor(week: WeekStart): string {
  const { year, month, day } = weekParts(week);
  return `${String(year)}년 ${String(month)}월 ${String(day)}일 에디션`;
}

export function shortWeek(week: WeekStart): string {
  const { month, day } = weekParts(week);
  return `${String(month)}/${String(day)}`;
}

export function staleBanner(editionLabel: string): string {
  return `이 화면은 ${editionLabel} 기준입니다. 빌드 시점에 더 새로운 에디션이 있었지만 아직 반영하지 않았습니다.`;
}

function percent(fraction: number): string {
  return String(Math.round(fraction * 100));
}

export function countLine(rate: Pick<Rate, 'k' | 'n'>): string {
  return `답변 ${String(rate.n)}개 중 ${String(rate.k)}개`;
}

export const INTERVAL_CAVEAT = '같은 질문의 반복이라 실제보다 좁게 보일 수 있음';

export const INTERVAL_TERM = '참고 구간';

/** "0~14%": the Wilson bounds, shown after a linked "참고 구간" term. */
export function intervalBounds(rate: Rate): string {
  return `${percent(rate.low)}~${percent(rate.high)}%`;
}

/** "참고 구간 0~14%": the Wilson bounds alone, for blocks that state the caveat once. */
export function intervalRange(rate: Rate): string {
  return `${INTERVAL_TERM} ${intervalBounds(rate)}`;
}

/** The interval line from the copy table: count, Wilson bounds and the honest caveat. */
export function intervalLine(rate: Rate): string {
  return `${countLine(rate)} · ${intervalRange(rate)} (${INTERVAL_CAVEAT})`;
}

/** "0 / 23": the large figure of a gap comparison. */
export function ratioFigure(rate: Pick<Rate, 'k' | 'n'>): string {
  return `${String(rate.k)} / ${String(rate.n)}`;
}

/** The gap card's label for the comparison side; the grid's bottom row uses `GRID_RIVAL_ROW`. */
export const BENCHMARK_CARD_LABEL = '비교 브랜드 가운데 값';
export const BENCHMARK_CARD_NOTE = `많이 나온 경쟁사 최대 ${String(BENCHMARK_SIZE)}곳`;

export function benchmarkLine(rate: Pick<Rate, 'k' | 'n'>): string {
  return `답변 ${String(rate.n)}개 중 ${String(rate.k)}개`;
}

/**
 * The rate label's base: the rate pools only questions where the brand appeared at least once, so
 * the label names that base and the category's full question count.
 */
export function rateBaseLine(brand: string, inScope: number, categoryQuestions: number): string {
  return `${withSubject(brand)} 기록된 주에 한 번이라도 나온 질문 ${String(inScope)}개 기준 (카테고리 질문 ${String(categoryQuestions)}개 중)`;
}

export const OUT_OF_SCOPE_REASON =
  '한 번도 나오지 않은 질문은 이 브랜드와 관련 있는 질문인지 알 수 없어 격차 판정에서 뺐습니다.';

/**
 * The no-gap empty state: the base it covers, and what happened to the never-named questions. It
 * points below the grid only when the worklist names those questions, so the page lists them there.
 */
export function noGapLine(
  worklist: Pick<Worklist, 'brand' | 'grid' | 'outOfScopeQuestions' | 'outOfScope'>,
): string {
  const { brand, grid, outOfScopeQuestions } = worklist;
  const lead = `${withSubject(brand.name)} 나온 질문 ${String(grid.length)}개에서는 격차가 없습니다.`;
  if (outOfScopeQuestions === 0) return lead;
  const tail = listsOutOfScope(worklist)
    ? '질문 목록 아래에 따로 적었습니다.'
    : '격차 판정에서 뺐습니다.';
  return `${lead} 한 번도 나오지 않은 질문 ${String(outOfScopeQuestions)}개는 ${tail}`;
}

/** Whether the worklist names its out-of-scope questions, so the page can list them. */
export function listsOutOfScope(worklist: Pick<Worklist, 'outOfScope'>): boolean {
  return (worklist.outOfScope?.length ?? 0) > 0;
}

/** Heading of the out-of-scope rows under the grid. */
export function outOfScopeTitle(count: number): string {
  return `범위 밖 질문 ${String(count)}개`;
}

/** Summary of the fold that holds the out-of-scope rows past the first few. */
export function moreOutOfScopeLine(rest: number): string {
  return `나머지 범위 밖 질문 ${String(rest)}개 보기`;
}

/**
 * Tag on each out-of-scope row. The scope rule reads the kept weeks (up to 8) that are recorded, so
 * the tag names how many weeks that was.
 */
export function outOfScopeTag(recordedWeeks: number): string {
  return `${String(recordedWeeks)}주 동안 한 번도 안 나옴`;
}

/**
 * "GenRank 순위 9위 (GenRank.com 순위표 12개 브랜드 중)". `totalRanked` is GenRank's own ranked
 * count; when it cannot hold the rank it is left out rather than shown as a contradiction.
 */
export function rankLine(
  rank: number,
  totalRanked: number,
): { rank: string; total: string | null } {
  return {
    rank: `${String(rank)}위`,
    total: totalRanked >= rank ? `GenRank.com 순위표 ${String(totalRanked)}개 브랜드 중` : null,
  };
}

const HANGUL_START = 0xac00;
const HANGUL_END = 0xd7a3;
const JONGSEONG_COUNT = 28;

/** Whether the last syllable of a Korean word ends in a consonant (받침), which picks the particle. */
function endsWithConsonant(word: string): boolean {
  const code = word.trim().codePointAt(word.trim().length - 1) ?? 0;
  if (code < HANGUL_START || code > HANGUL_END) return false;
  return (code - HANGUL_START) % JONGSEONG_COUNT !== 0;
}

/** "구름다방은" / "모퉁이커피는". */
export function withTopic(word: string): string {
  return `${word}${endsWithConsonant(word) ? '은' : '는'}`;
}

/** "구름다방이" / "모퉁이커피가". */
export function withSubject(word: string): string {
  return `${word}${endsWithConsonant(word) ? '이' : '가'}`;
}

/** "구름다방을" / "모퉁이커피를". */
export function withObject(word: string): string {
  return `${word}${endsWithConsonant(word) ? '을' : '를'}`;
}

/** Long enough for most question texts; past it the finding sentence wraps into a paragraph. */
export const FINDING_QUESTION_MAX_CHARS = 40;

const graphemes = new Intl.Segmenter('ko', { granularity: 'grapheme' });

/**
 * A question text for the finding sentence, cut with "…" when too long. It counts visible
 * characters (grapheme clusters), so a joined emoji or a decomposed Hangul syllable is never split.
 */
export function cappedQuestion(text: string): string {
  const characters = Array.from(graphemes.segment(text.trim()), (part) => part.segment);
  if (characters.length <= FINDING_QUESTION_MAX_CHARS) return characters.join('');
  return `${characters.slice(0, FINDING_QUESTION_MAX_CHARS).join('').trimEnd()}…`;
}

type TopGap = { verdict: GapVerdict; questionText: string; brandRate: Count; benchmarkRate: Count };

/**
 * The top-gap half of the finding: the question with the largest gap and its counts. The landing
 * shows it alone under the stat line, which already carries the gap counts.
 */
export function topGapSentence(input: { brand: string; topGap: TopGap }): string {
  const { brand, topGap } = input;
  const question = `「${cappedQuestion(topGap.questionText)}」 질문에서`;
  const where = topGap.verdict === 'clear' ? question : `격차 가능성이 있는 ${question}`;
  return `${where} 비교 브랜드 가운데 값은 답변 ${String(topGap.benchmarkRate.n)}개 중 ${String(topGap.benchmarkRate.k)}개, ${withTopic(brand)} ${String(topGap.brandRate.k)}개입니다.`;
}

/**
 * The audit page's finding, from fields already on the page. Clear and possible gaps are counted
 * apart, and a possible gap is worded as a possibility, never as a fact.
 */
export function findingSentence(input: {
  brand: string;
  questions: number;
  clearGaps: number;
  possibleGaps: number;
  topGap: TopGap | undefined;
}): string {
  const { brand, questions, clearGaps, possibleGaps, topGap } = input;
  if (clearGaps + possibleGaps === 0) return NO_GAP;
  const lead =
    clearGaps === 0
      ? `${withTopic(brand)} 질문 ${String(questions)}개 중 ${String(possibleGaps)}개에서 격차 가능성이 보였습니다. 분명한 격차로 판정된 질문은 없습니다.`
      : `${withTopic(brand)} 질문 ${String(questions)}개 중 ${[
          `${String(clearGaps)}개에서 분명한 격차`,
          ...(possibleGaps > 0 ? [`${String(possibleGaps)}개에서 격차 가능성`] : []),
        ].join(', ')}이 보였습니다.`;
  if (topGap === undefined) return lead;
  return `${lead} ${topGapSentence({ brand, topGap })}`;
}

/** The question and gap counts for one worklist, shared by its stat line and its finding. */
export function gapCounts(worklist: Pick<Worklist, 'grid' | 'gaps'>): {
  questions: number;
  clearGaps: number;
  possibleGaps: number;
} {
  return {
    questions: worklist.grid.length,
    clearGaps: worklist.gaps.filter((gap) => gap.verdict === 'clear').length,
    possibleGaps: worklist.gaps.filter((gap) => gap.verdict === 'possible').length,
  };
}

function worklistTopGap(worklist: Pick<Worklist, 'gaps'>): TopGap | undefined {
  const topGap = worklist.gaps[0];
  if (topGap === undefined) return undefined;
  return {
    verdict: topGap.verdict,
    questionText: topGap.question.text,
    brandRate: topGap.brandRate,
    benchmarkRate: topGap.benchmark.rate,
  };
}

/** The finding for one worklist, from the fields its audit page shows. */
export function worklistFinding(worklist: Pick<Worklist, 'brand' | 'grid' | 'gaps'>): string {
  return findingSentence({
    brand: worklist.brand.name,
    ...gapCounts(worklist),
    topGap: worklistTopGap(worklist),
  });
}

/** The audit page's verdict: the finding, or the no-gap line that names its base. */
export function auditVerdict(
  worklist: Pick<Worklist, 'brand' | 'grid' | 'gaps' | 'outOfScopeQuestions' | 'outOfScope'>,
): string {
  if (worklist.gaps.length > 0) return worklistFinding(worklist);
  return noGapLine(worklist);
}

/**
 * The checklist's opening line: "구름다방 · 테스트 카페 · 2026년 12월 13일 에디션: 질문 5개 중 4개에서
 * 분명한 격차, 1개에서 격차 가능성". Possible gaps stay worded as possibilities.
 */
export function checklistFindingLine(
  worklist: Pick<Worklist, 'brand' | 'category' | 'grid' | 'gaps' | 'window'>,
): string {
  const clear = worklist.gaps.filter((gap) => gap.verdict === 'clear').length;
  const possible = worklist.gaps.filter((gap) => gap.verdict === 'possible').length;
  const questions = `질문 ${String(worklist.grid.length)}개`;
  const parts = [
    ...(clear > 0 ? [`${String(clear)}개에서 분명한 격차`] : []),
    ...(possible > 0 ? [`${String(possible)}개에서 격차 가능성`] : []),
  ];
  const summary =
    parts.length === 0 ? `${questions}에서 격차 없음` : `${questions} 중 ${parts.join(', ')}`;
  const where = [
    worklist.brand.name,
    worklist.category.nameKo,
    editionLabelFor(worklist.window.toWeek),
  ];
  return `${where.join(' · ')}: ${summary}`;
}

/**
 * Answers in the window whose text names the brand while GenRank's list for them does not. The
 * count covers every such answer, gap evidence or not, so it is not worded as removed evidence.
 */
export function textMentionsLine(count: number): string {
  return `답변 ${String(count)}개는 본문에 브랜드 이름이 있으나 GenRank.com 집계에는 없습니다 (근거로 쓰지 않음)`;
}

export function surfacesLine(rivalSurfaces: number, brandSurfaces: number, brand: string): string {
  return `경쟁사를 언급한 AI ${String(rivalSurfaces)}곳 · ${withObject(brand)} 언급한 AI ${String(brandSurfaces)}곳`;
}

/** The visible count beside one row of grid marks, "n회". */
export function timesLine(mentions: number): string {
  return `${String(mentions)}회`;
}

/** The lead of a brand count, "4주 중", shown in the grid's column header and read before "n회". */
export function weeksLead(weeksShown: number): string {
  return `${String(weeksShown)}주 중`;
}

/** The rival half of a grid cell's count, "비교 브랜드 m회", from the pooled `rivalCount.k`. */
export function rivalCountLine(rivalMentions: number): string {
  return `${BENCHMARK_TERM} ${timesLine(rivalMentions)}`;
}

/** Grid cell text: "4주 중 n회", or "답변 없음" when no week was answered. */
export function cellCountLine(weeksShown: number, mentions: number, answered: number): string {
  if (answered === 0) return NO_ANSWER;
  return `${weeksLead(weeksShown)} ${timesLine(mentions)}`;
}

/**
 * Question-page strip total as its parts, ["4주 중 0회", "비교 브랜드 4회"], shown joined by " · ";
 * the brand count stands alone when the row has no rival side or no answered week.
 */
export function stripTotalParts(
  weeksShown: number,
  count: Pick<Count, 'k' | 'n'>,
  rivalMentions: number | undefined,
): string[] {
  const brand = cellCountLine(weeksShown, count.k, count.n);
  if (rivalMentions === undefined || count.n === 0) return [brand];
  return [brand, rivalCountLine(rivalMentions)];
}

/** Question-page strip state for one week, naming both sides when the week has a rival side. */
export function stripStateText(cell: MentionGridCell): string {
  if (cell.rivalNamed === undefined) return CELL_STATE[cell.state];
  if (cell.state === 'mentioned') return cell.rivalNamed ? '둘 다 나옴' : '이 브랜드만 나옴';
  return cell.rivalNamed ? `${BENCHMARK_TERM}만 나옴` : '둘 다 없음';
}

export function pageCheckText(check: PageCheck, brand: string): string {
  switch (check.status) {
    case 'mentioned':
      return check.ambiguous
        ? `이 페이지에 ${brand} 이름이 있는 것으로 보임 (추정)`
        : `이 페이지에 ${brand} 이름 있음`;
    case 'not_mentioned':
      return `이 페이지에 ${brand} 이름 없음`;
    case 'unreachable':
      return '열리지 않음';
    case 'not_checked':
      return check.reason === 'policy' ? '정책상 확인 안 함' : '아직 확인하지 않음';
  }
}

export const PAGE_CHECK_EXPLAINER =
  '정책상 확인 안 함: 사이트가 자동 접근을 막고 있어 열지 않은 페이지. 열리지 않음: 열려고 했지만 오류나 시간 초과로 내용을 읽지 못한 페이지.';
export const PAGE_CHECK_SECONDARY_NOTE =
  '대부분의 인용 페이지를 열 수 없어서, 페이지 확인 결과는 일부 페이지에만 있습니다.';
export function moreQuotesLine(rest: number): string {
  return `나머지 인용문 ${String(rest)}개 보기`;
}

export const NO_CITED_PAGES = '이 질문의 격차 답변은 출처를 표시하지 않았습니다';

/** "확인 31개 중 22개 열림 · 6개 정책상 확인 안 함"; zero parts after the first are left out. */
export function coverageLine(coverage: PageCoverage): string {
  const parts = [
    `확인 ${String(coverage.checked)}개 중 ${String(coverage.reachable)}개 열림`,
    ...(coverage.notCheckedPolicy > 0
      ? [`${String(coverage.notCheckedPolicy)}개 정책상 확인 안 함`]
      : []),
    ...(coverage.unreachable > 0 ? [`${String(coverage.unreachable)}개 열리지 않음`] : []),
  ];
  return parts.join(' · ');
}

function sumCounts(rates: readonly WeeklyRate[]): Count {
  return rates.reduce((sum, rate) => ({ k: sum.k + rate.count.k, n: sum.n + rate.count.n }), {
    k: 0,
    n: 0,
  });
}

export const CHANGE_POOL_LABEL = '8주 모두 답한 질문 기준';

/**
 * The counts behind the change verdict: "8주 모두 답한 질문 기준: 최근 4주 답변 72개 중 2개 · 이전 4주
 * 답변 72개 중 2개". The change test pools only questions answered in all eight weeks, so these
 * counts can be smaller than the four-week rate's; the label says which pool they come from.
 */
export function changeCountsLine(change: Pick<ChangeResult, 'current' | 'previous'>): string {
  const current = `최근 ${String(change.current.length)}주 ${countLine(sumCounts(change.current))}`;
  const previous =
    change.previous.length === 0
      ? '이전 기간 기록 없음'
      : `이전 ${String(change.previous.length)}주 ${countLine(sumCounts(change.previous))}`;
  return `${CHANGE_POOL_LABEL}: ${current} · ${previous}`;
}

export interface RankMove {
  previous: number;
  latest: number;
  within: boolean;
}

/**
 * This week's GenRank rank move against the noise band, judged by the analysis rule. null when
 * the band or either of the last two ranks is missing.
 */
export function rankMove(
  series: readonly { rank: number | null }[],
  band: number | null,
): RankMove | null {
  const latest = series.at(-1)?.rank ?? null;
  const previous = series.at(-2)?.rank ?? null;
  if (band === null || latest === null || previous === null) return null;
  return { previous, latest, within: isRankMoveWithinNoise(latest - previous, band) };
}

/** "10위 → 9위 (1계단)", or "(변동 없음)" when the rank held. */
export function rankMoveSteps(move: Pick<RankMove, 'previous' | 'latest'>): string {
  const steps = Math.abs(move.latest - move.previous);
  const size = steps === 0 ? '변동 없음' : `${String(steps)}계단`;
  return `${String(move.previous)}위 → ${String(move.latest)}위 (${size})`;
}

export function rankMoveLine(move: RankMove, band: number): string {
  const verdict = move.within
    ? '이번 주 순위 변화는 흔들림 범위 안'
    : '이번 주 순위 변화가 흔들림 범위보다 큼';
  return `${verdict}: ${rankMoveSteps(move)}, 흔들림 범위 ±${String(band)}계단`;
}

export const RANK_LEGEND = '흔들림 범위: 지난주 순위 ± 주마다 순위가 움직인 폭의 가운데 값';

export const RANK_BAND_UNAVAILABLE = '순위 기록이 부족해 흔들림 범위를 계산하지 않았습니다.';

const KST_FORMAT = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function kstDateTime(iso: string): string {
  return `${KST_FORMAT.format(new Date(iso))} (한국 시간)`;
}

/** The tail every data block's source line carries after the edition. */
export const SOURCE_DERIVED = '수치는 자체 계산';
/** The tail of a block that shows only GenRank's own values. */
export const GENRANK_VALUES = '수치는 GenRank.com 값';

/** A chip's state in words: the visible legend and each chip's screen-reader label. */
export function chipLabel(kind: ChipKind, brand: string): string {
  return CHIP_LABEL[kind].replace(BRAND_SLOT, brand);
}

const BRAND_SLOT = '{brand}';
const CHIP_LABEL: Record<ChipKind, string> = {
  named: `${BRAND_SLOT} 언급`,
  rivals: '경쟁사만 언급',
  neither: '둘 다 없음',
  no_answer: NO_ANSWER,
  not_measured: '측정 전',
};

/** A week's state in the 4-week table, short enough for four columns. */
export const WEEK_STATE: Record<ChipKind, string> = {
  named: '언급',
  rivals: '경쟁사만',
  neither: '둘 다 없음',
  no_answer: NO_ANSWER,
  not_measured: '측정 전',
};

/**
 * The big number's sentence. It names the week so it cannot be read as the 4-week verdicts.
 * `total` is never zero here: the page shows no big number without an answered question.
 */
export function bigNumberLine(input: { blank: number; total: number; brand: string }): string {
  const { blank, total, brand } = input;
  if (blank === 0) {
    return `이번 주 질문 ${String(total)}개 모두 AI 한 곳 이상이 ${withObject(brand)} 말했어요`;
  }
  return `이번 주 질문 ${String(total)}개 중 ${String(blank)}개에서 어느 AI도 ${withObject(brand)} 말하지 않았어요`;
}

/** Caption under the big number's boxes. */
export function bigNumberUnitsLine(brand: string): string {
  return `점선 칸은 이번 주 어느 AI도 ${withObject(brand)} 말하지 않은 질문`;
}

/** One question's latest week in words, split so the count can be set in bold. */
export function rowWeekLine(input: {
  answered: number;
  named: number;
  surfaceCount: number;
  brand: string;
}): { lead: string; strong: string; tail: string } {
  const { answered, named, surfaceCount, brand } = input;
  if (answered === 0) return { lead: '이번 주 ', strong: '답변 없음', tail: '' };
  const who =
    answered === surfaceCount ? `AI ${String(answered)}곳` : `답한 AI ${String(answered)}곳`;
  if (named === 0) {
    return { lead: `${who} `, strong: '모두', tail: ` ${withObject(brand)} 말하지 않았어요` };
  }
  return {
    lead: `${who} 중 `,
    strong: `${String(named)}곳`,
    tail: `이 ${withObject(brand)} 말했어요`,
  };
}

/** One question's 4-week counts: the brand's answers and, for a gap, the comparison median. */
export function rowWindowLine(input: {
  brand: string;
  brandCount: Pick<Count, 'k' | 'n'>;
  benchmark?: Pick<Count, 'k'>;
}): string {
  const { brand, brandCount, benchmark } = input;
  const base = `최근 4주 답변 ${String(brandCount.n)}개 중 ${brand} ${String(brandCount.k)}개`;
  return benchmark === undefined
    ? base
    : `${base} · ${BENCHMARK_TERM} 가운데 값 ${String(benchmark.k)}개`;
}

export const ASKED_TAIL = '에게 물었어요';
export const LISTED_CAPTION = '이 답변에 나온 브랜드 (GenRank.com 집계)';
export const BLANK_SLOT = '빈칸';

export function listedMoreLine(more: number): string {
  return `외 ${String(more)}개`;
}

/** The answer card's quote caption: which AI said it, about which comparison brand. */
export function answerQuoteCite(surface: string, rival: string): string {
  return `${surface} 답변에서 ${withObject(rival)} 다룬 문장`;
}

/** The audit question list's lead: the verdict counts and how to read the chips. */
export function questionListLead(worklist: Pick<Worklist, 'grid' | 'gaps'>): string {
  const { clearGaps, possibleGaps } = gapCounts(worklist);
  const counts = [
    ...(clearGaps > 0 ? [`분명한 격차 ${String(clearGaps)}개`] : []),
    ...(possibleGaps > 0 ? [`격차 가능성 ${String(possibleGaps)}개`] : []),
  ].join(', ');
  return `${counts}예요. 칩은 이번 주 답변이고, 눌러서 4주 기록을 볼 수 있어요.`;
}
