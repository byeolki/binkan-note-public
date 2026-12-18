import type {
  ActionabilityClass,
  CellState,
  ChangeVerdict,
  ContinuityNote,
  Count,
  GapVerdict,
  PageCheck,
  PageCoverage,
  Rate,
  WeekStart,
} from '@contracts/types.ts';

export const ATTRIBUTION = '출처: GenRank.com';
export const GENRANK_HOME = 'https://www.genrank.com/ko-kr';
export const DERIVED_TAG = '자체 계산 (GenRank.com 집계 기반, GenRank 점수 아님)';
export const DERIVED_TAG_SHORT = '자체 계산';
export const HEADLINE_LEAD = 'AI 답변 근거 감사:';
export const HEADLINE_REST = '경쟁사는 나오고 우리 브랜드는 빠진 질문과, 그 답변이 인용한 페이지';
export const SUB_HEADLINE =
  'AI 6곳의 실제 답변과 인용 출처를 질문 전체에 걸쳐 확인합니다. 순위 상승을 약속하지 않습니다.';
export const SAMPLE_BANNER = '샘플 데이터 (실제 GenRank.com 최신 데이터 아님)';
export const NO_GAP = '이번 4주 표본에서는 격차로 볼 질문이 없습니다.';
export const NO_ANSWER = '답변 없음';
export const NEW_QUESTION = '새 질문';
export const UNCITED = '출처 미표시';
export const TAGS_NOTE = '키워드 일치 (자체 분류)';
export const GRAPH_FALLBACK_TITLE =
  '경쟁사를 언급한 답변이 인용한 도메인 vs 우리 브랜드를 언급한 답변이 인용한 도메인';
export const GRAPH_FALLBACK_LABEL = '4주 도메인 흐름 (GenRank.com 집계)';
export const CHECKLIST_TITLE = '할 수 있는 일';
export const GENRANK_LINK = 'GenRank.com에서 보기';
export const NOT_RECOMMENDED_TITLE = '권하지 않는 방법';
export const NOT_RECOMMENDED = [
  '가짜 후기',
  '대가 미표시 협찬',
  '위키 홍보성 편집',
  '키워드 도배 페이지',
  '순위 보장 대행 계약',
] as const;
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
  insufficient_data: '판단 불가 (주 수 부족)',
};

export const CONTINUITY_NOTE: Record<ContinuityNote, string> = {
  panel_change: '12월 6일부터 AI 8곳에서 6곳으로 바뀜. 두 기간 모두 현재 6곳만 비교',
  entity_merge:
    '12월 13일부터 띄어쓰기만 다른 이름을 같은 브랜드로 합침. 이전 주는 합쳐진 id로 다시 묶어 계산',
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

export const CELL_STATE: Record<CellState, string> = {
  mentioned: '언급됨',
  not_mentioned: '언급 안 됨',
  no_answer: NO_ANSWER,
  not_measured: '측정 전',
};

const WEEK_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function weekParts(week: WeekStart): { year: number; month: number; day: number } {
  const match = WEEK_PATTERN.exec(week);
  if (match === null) throw new Error(`not a week start: ${week}`);
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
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

/** "참고 구간 0~14%": the Wilson bounds alone, for blocks that state the caveat once. */
export function intervalRange(rate: Rate): string {
  return `참고 구간 ${percent(rate.low)}~${percent(rate.high)}%`;
}

/** The interval line from the copy table: count, Wilson bounds and the honest caveat. */
export function intervalLine(rate: Rate): string {
  return `${countLine(rate)} · ${intervalRange(rate)} (${INTERVAL_CAVEAT})`;
}

/** "0 / 23": the large figure of a gap comparison. */
export function ratioFigure(rate: Pick<Rate, 'k' | 'n'>): string {
  return `${String(rate.k)} / ${String(rate.n)}`;
}

export function benchmarkLine(rate: Pick<Rate, 'k' | 'n'>): string {
  return `비교 브랜드 중앙값: ${String(rate.n)}개 중 ${String(rate.k)}개`;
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

/** The landing's one-sentence finding for the featured case, from fields already on the page. */
export function findingSentence(input: {
  brand: string;
  questions: number;
  gapQuestions: number;
  topGap: { brandRate: Count; benchmarkRate: Count } | undefined;
}): string {
  const { brand, questions, gapQuestions, topGap } = input;
  if (gapQuestions === 0) return NO_GAP;
  const lead = `${withTopic(brand)} 질문 ${String(questions)}개 중 ${String(gapQuestions)}개에서 경쟁사만 나온 답변이 많았`;
  if (topGap === undefined) return `${lead}습니다.`;
  return `${lead}고, 맨 위 질문에서는 비교 브랜드가 답변 ${String(topGap.benchmarkRate.n)}개 중 ${String(topGap.benchmarkRate.k)}개에 나올 때 ${withTopic(brand)} ${String(topGap.brandRate.k)}개에 나왔습니다.`;
}

export function surfacesLine(rivalSurfaces: number, brandSurfaces: number, brand: string): string {
  return `경쟁사를 언급한 AI ${String(rivalSurfaces)}곳 · ${withObject(brand)} 언급한 AI ${String(brandSurfaces)}곳`;
}

/** Grid cell text: "4주 중 n회", or "답변 없음" when no week was answered. */
export function cellCountLine(weeksShown: number, mentions: number, answered: number): string {
  if (answered === 0) return NO_ANSWER;
  return `${String(weeksShown)}주 중 ${String(mentions)}회`;
}

export function pageCheckText(check: PageCheck, brand: string): string {
  switch (check.status) {
    case 'mentioned':
      return `이 페이지에 ${brand} 이름 ${check.ambiguous ? '추정' : '있음'}`;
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
export const NO_CITED_PAGES = '이 질문의 격차 답변은 출처를 표시하지 않았습니다';

export function coverageLine(coverage: PageCoverage): string {
  return `확인 ${String(coverage.checked)}개 중 ${String(coverage.reachable)}개 열림 · ${String(coverage.notCheckedPolicy)}개 정책상 확인 안 함 · ${String(coverage.unreachable)}개 열리지 않음`;
}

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
