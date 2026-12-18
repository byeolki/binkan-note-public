/**
 * The action checklist (design 1 screen 6, 2.7): a fixed template table keyed by (label,
 * page-check state). Every item points at one cited page and carries the citations behind it.
 */
import type {
  ActionabilityClass,
  ActionItem,
  BrandRef,
  CitedPage,
  EvidenceRef,
  GapItem,
  PageCheck,
  SurfaceId,
  WeekStart,
} from '@contracts/types.ts';

/** Most items one worklist shows (design 2.7). */
export const MAX_ACTIONS = 5;
/** Rivals named in an item's text before the rest are summarised as "외 n곳". */
const MAX_RIVALS_NAMED = 3;

/**
 * The "권하지 않는 방법" list shown under the checklist. Noun phrases only, never imperatives
 * (design 1 copy rule).
 */
export const NOT_RECOMMENDED_PRACTICES_KO: readonly string[] = [
  '가짜 후기',
  '대가 미표시 협찬',
  '위키 홍보성 편집',
  '키워드 도배 페이지',
  '순위 보장 대행 계약',
  '카페 바이럴',
  '별점 유도 리뷰 이벤트',
];

/**
 * What the actionable share counts: source types that have a possible response, which is not the
 * same as pages the brand can edit.
 */
export const ACTIONABLE_SHARE_DESCRIPTION_KO =
  '인용된 페이지 중 대응 방법이 있는 출처 유형(자사 사이트, 등록형 목록, 리뷰 플랫폼, 언론, 비교·순위 사이트, 커뮤니티·블로그)의 비중입니다. 미분류 페이지는 분모에서 뺍니다.';

/** Page-check states a template is written for. */
export type CheckKey = 'mentioned' | 'not_mentioned' | 'unconfirmed';

type ActionableLabel = Exclude<ActionabilityClass, 'out_of_reach' | 'unclassified'>;

interface ActionTemplate {
  title: string;
  detail: string;
}

const CHECK_SENTENCE: Record<CheckKey, string> = {
  mentioned: '페이지 확인 결과 브랜드 이름이 있습니다.',
  not_mentioned: '페이지 확인 결과 브랜드 이름이 없습니다.',
  unconfirmed: '이 페이지의 브랜드 언급 여부는 아직 확인하지 못했습니다.',
};

const LABEL_TEMPLATES: Record<ActionableLabel, Record<CheckKey, ActionTemplate>> = {
  own_site: {
    mentioned: {
      title: '이미 인용되는 자사 페이지의 정보 점검',
      detail:
        '자사 페이지가 인용되었지만 그 답변에는 브랜드가 나오지 않았습니다. 질문과 관련된 사실 정보가 최신이고 페이지 안에서 찾기 쉬운지 점검할 수 있습니다.',
    },
    not_mentioned: {
      title: '자사 페이지의 브랜드 이름 표기 보강',
      detail:
        '자사 페이지가 인용되었지만 그 답변에는 브랜드가 나오지 않았습니다. 브랜드 이름과 질문 관련 정보를 본문 텍스트로 싣는 방법이 있습니다.',
    },
    unconfirmed: {
      title: '이미 인용되는 자사 페이지의 정보 점검',
      detail:
        '자사 페이지가 인용되었지만 그 답변에는 브랜드가 나오지 않았습니다. 질문과 관련된 사실 정보가 최신인지 점검할 수 있습니다.',
    },
  },
  directory_listing: {
    mentioned: {
      title: '등록형 목록의 등록 정보 확인',
      detail: '영업 정보와 소개 문구가 정확하고 빠진 항목이 없는지 확인할 수 있습니다.',
    },
    not_mentioned: {
      title: '등록형 목록에 브랜드 등록 여부 확인',
      detail: '운영자가 정한 절차로 등록하거나 등록 정보를 갱신하는 방법이 있습니다.',
    },
    unconfirmed: {
      title: '등록형 목록의 등록 정보 확인',
      detail: '이 목록에 브랜드가 등록되어 있는지, 등록 정보가 정확한지 확인할 수 있습니다.',
    },
  },
  review_platform: {
    mentioned: {
      title: '리뷰 플랫폼의 실제 후기 응대',
      detail:
        '실제 이용자의 후기에 답글로 응대하고, 지적된 내용을 사실대로 설명하는 방법이 있습니다. 대가를 건 후기 요청은 포함하지 않습니다.',
    },
    not_mentioned: {
      title: '리뷰 플랫폼의 브랜드 페이지 확인',
      detail:
        '플랫폼에 브랜드 페이지가 있는지 확인하고, 실제 이용자가 대가 없이 후기를 남길 수 있도록 위치를 안내하는 방법이 있습니다.',
    },
    unconfirmed: {
      title: '리뷰 플랫폼의 실제 후기 응대',
      detail:
        '실제 이용자의 후기에 답글로 응대하는 방법이 있습니다. 대가를 건 후기 요청은 포함하지 않습니다.',
    },
  },
  media: {
    mentioned: {
      title: '언론 기사의 사실 정보 확인',
      detail: '실린 내용이 사실과 다르면 근거 자료와 함께 정정을 요청할 수 있습니다.',
    },
    not_mentioned: {
      title: '언론에 사실 기반 자료 제공',
      detail: '검증할 수 있는 수치와 출처를 담은 보도 자료를 해당 매체에 제공하는 방법이 있습니다.',
    },
    unconfirmed: {
      title: '언론에 사실 기반 자료 제공',
      detail: '검증할 수 있는 수치와 출처를 담은 보도 자료를 해당 매체에 제공하는 방법이 있습니다.',
    },
  },
  comparison_site: {
    mentioned: {
      title: '비교·순위 페이지의 정보 정정 요청',
      detail: '소개 내용이 사실과 다르면 출처를 붙여 운영자에게 정정을 요청할 수 있습니다.',
    },
    not_mentioned: {
      title: '비교·순위 페이지에 등재 요청',
      detail:
        '출처를 붙여 운영자에게 등재를 요청하는 방법이 있습니다. 순위를 돈으로 사는 계약은 포함하지 않습니다.',
    },
    unconfirmed: {
      title: '비교·순위 페이지에 등재나 정정 요청',
      detail: '출처를 붙여 운영자에게 등재나 정정을 요청하는 방법이 있습니다.',
    },
  },
  community: {
    mentioned: {
      title: '커뮤니티·블로그 글의 사실 정보 확인',
      detail:
        '공식 계정임을 밝히고 사실과 다른 내용에 출처와 함께 답하는 방법이 있습니다. 협업 콘텐츠라면 대가 관계를 표시합니다.',
    },
    not_mentioned: {
      title: '공식 채널 운영과 협업 표시',
      detail:
        '브랜드 공식 채널에 사실 정보를 꾸준히 올리는 방법과, 대가 관계를 표시한 협업 콘텐츠가 있습니다. 대가를 숨긴 게시글이나 조직적인 글 올리기는 포함하지 않습니다.',
    },
    unconfirmed: {
      title: '공식 채널 운영과 협업 표시',
      detail:
        '브랜드 공식 채널에 사실 정보를 꾸준히 올리는 방법과, 대가 관계를 표시한 협업 콘텐츠가 있습니다. 대가를 숨긴 게시글은 포함하지 않습니다.',
    },
  },
};

/**
 * The template state for a page check, or null when the page gets no item: unreachable pages,
 * policy skips. "언급 추정" (ambiguous) is not treated as a confirmed mention.
 */
export function checkKeyOf(check: PageCheck): CheckKey | null {
  if (check.status === 'mentioned') return check.ambiguous ? 'unconfirmed' : 'mentioned';
  if (check.status === 'not_mentioned') return 'not_mentioned';
  if (check.status === 'not_checked' && check.reason === 'not_run') return 'unconfirmed';
  return null;
}

function isActionableLabel(label: ActionabilityClass): label is ActionableLabel {
  return label !== 'out_of_reach' && label !== 'unclassified';
}

interface Candidate {
  page: CitedPage;
  evidence: EvidenceRef[];
  rivals: BrandRef[];
}

interface Eligible extends Candidate {
  label: ActionableLabel;
  checkKey: CheckKey;
}

function addRivals(rivals: BrandRef[], named: readonly BrandRef[]): void {
  for (const rival of named) {
    if (!rivals.some((known) => known.id === rival.id)) rivals.push(rival);
  }
}

/** Pages shown in the gap panels, merged by URL across questions. */
function collectCandidates(gaps: readonly GapItem[]): Candidate[] {
  const byUrl = new Map<string, Candidate>();
  for (const gap of gaps) {
    for (const page of gap.sources.groups.flatMap((group) => group.pages)) {
      const candidate = byUrl.get(page.url) ?? { page, evidence: [], rivals: [] };
      for (const cite of page.citedBy) {
        candidate.evidence.push({
          questionSlug: gap.question.slug,
          week: cite.week,
          surfaceId: cite.surfaceId,
        });
        addRivals(candidate.rivals, cite.rivalsNamed);
      }
      byUrl.set(page.url, candidate);
    }
  }
  return [...byUrl.values()];
}

/** "12월 13일" from a YYYY-MM-DD week start. */
export function formatWeekKo(week: WeekStart): string {
  const [, month, day] = week.split('-').map(Number);
  return `${String(month)}월 ${String(day)}일`;
}

function pageName(page: CitedPage): string {
  return page.title ? `${page.domain}의 "${page.title}"` : page.domain;
}

function rivalNames(rivals: readonly BrandRef[]): string {
  const named = rivals.slice(0, MAX_RIVALS_NAMED).map((rival) => rival.name);
  const rest = rivals.length - named.length;
  return rest > 0 ? `${named.join(', ')} 외 ${String(rest)}곳` : named.join(', ');
}

function evidenceSentence(
  candidate: Candidate,
  surfaceName: (id: SurfaceId) => string,
  surfaceOrder: readonly SurfaceId[],
): string {
  const surfaces = surfaceOrder
    .filter((id) => candidate.evidence.some((ref) => ref.surfaceId === id))
    .map(surfaceName);
  const weeks = [...new Set(candidate.evidence.map((ref) => ref.week))].sort().map(formatWeekKo);
  return [
    `인용 페이지: ${pageName(candidate.page)}.`,
    `인용한 답변: ${surfaces.join(', ')} (${weeks.join(', ')} 주).`,
    `그 답변에 나온 브랜드: ${rivalNames(candidate.rivals)}.`,
  ].join(' ');
}

function compareCandidates(a: Candidate, b: Candidate): number {
  const byCount = b.evidence.length - a.evidence.length;
  if (byCount !== 0) return byCount;
  if (a.page.url === b.page.url) return 0;
  return a.page.url < b.page.url ? -1 : 1;
}

export interface ActionOptions {
  /** Current surfaces in display order. */
  surfaceIds: readonly SurfaceId[];
  surfaceName: (id: SurfaceId) => string;
}

/**
 * Checklist items for one worklist: one per actionable page shown in its gap panels, ranked by
 * evidence count (ties: URL order), at most five. Out-of-reach, unclassified, unreachable and
 * policy-skipped pages give no item; a page not yet checked (`not_run`) may.
 */
export function buildActions(gaps: readonly GapItem[], options: ActionOptions): ActionItem[] {
  const eligible: Eligible[] = [];
  for (const candidate of collectCandidates(gaps)) {
    const { label } = candidate.page;
    const checkKey = checkKeyOf(candidate.page.check);
    if (!isActionableLabel(label) || checkKey === null || candidate.evidence.length === 0) continue;
    eligible.push({ ...candidate, label, checkKey });
  }
  return eligible
    .sort(compareCandidates)
    .slice(0, MAX_ACTIONS)
    .map((item, index): ActionItem => {
      const template = LABEL_TEMPLATES[item.label][item.checkKey];
      return {
        id: `action-${String(index + 1)}`,
        templateId: `${item.label}.${item.checkKey}`,
        label: item.label,
        pageUrl: item.page.url,
        titleKo: `${item.page.domain}: ${template.title}`,
        detailKo: [
          evidenceSentence(item, options.surfaceName, options.surfaceIds),
          CHECK_SENTENCE[item.checkKey],
          template.detail,
        ].join(' '),
        rivals: item.rivals,
        evidence: item.evidence,
        evidenceCount: item.evidence.length,
      };
    });
}
