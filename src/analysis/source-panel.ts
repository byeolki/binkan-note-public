/**
 * The cited-source panel of one gap question (design 1 screen 5, 2.3, 2.6).
 */
import type { CategoryGraphResponse } from '@contracts/api-schemas.ts';
import type {
  ActionabilityClass,
  BrandRef,
  CitedPage,
  Count,
  DomainFlow,
  EntityId,
  PageCheckStore,
  SourcePanel,
  SurfaceId,
  WeekStart,
} from '@contracts/types.ts';
import { ACTIONABILITY_CLASSES } from '@contracts/store-schemas.ts';
import { actionableShare, classifyPage, type ClassifyContext } from './actionability.ts';
import type { GapAnswer } from './gap.ts';
import { pageCheckFor, panelCoverage } from './page-checks.ts';

export interface SourcePanelOptions {
  classify: ClassifyContext;
  pageChecks: PageCheckStore;
  /** Current surfaces in display order. */
  surfaceIds: readonly SurfaceId[];
  topPages: number;
  week: WeekStart;
  window: { fromWeek: WeekStart; toWeek: WeekStart };
  graph: CategoryGraphResponse | null;
  benchmarkIds: readonly EntityId[];
  keeperOf: (id: EntityId) => EntityId;
  brandRef: (id: EntityId) => BrandRef;
}

export interface SourcePanelResult {
  panel: SourcePanel;
  actionableShare: Count;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    // An unparsable cited URL still needs a domain to display; the raw string is the honest one.
    return url;
  }
}

interface PageDraft {
  url: string;
  domain: string;
  title: string | null;
  genrankType: string | null;
  citedBy: CitedPage['citedBy'];
}

/** One draft per distinct URL, each citation counted once per (surface, week). */
function collectPages(gapAnswers: readonly GapAnswer[], options: SourcePanelOptions): PageDraft[] {
  const drafts = new Map<string, PageDraft>();
  for (const answer of gapAnswers) {
    const rivalsNamed = answer.rivalIds.map(options.brandRef);
    for (const citation of answer.response.citations ?? []) {
      const url = citation.url;
      if (url === null || url === undefined) continue;
      const draft = drafts.get(url) ?? {
        url,
        domain: citation.domain ?? hostOf(url),
        title: null,
        genrankType: null,
        citedBy: [],
      };
      draft.title ??= citation.title ?? null;
      draft.genrankType ??= citation.type ?? null;
      const isRepeat = draft.citedBy.some(
        (cite) => cite.surfaceId === answer.surfaceId && cite.week === answer.week,
      );
      if (!isRepeat) {
        draft.citedBy.push({ surfaceId: answer.surfaceId, week: answer.week, rivalsNamed });
      }
      drafts.set(url, draft);
    }
  }
  return [...drafts.values()];
}

function toCitedPage(draft: PageDraft, options: SourcePanelOptions): CitedPage {
  const { ruleId, label } = classifyPage(
    { url: draft.url, title: draft.title, genrankType: draft.genrankType },
    options.classify,
  );
  return {
    ...draft,
    evidenceCount: draft.citedBy.length,
    ruleId,
    label,
    check: pageCheckFor(options.pageChecks, draft.url, options.classify.brandId),
  };
}

function compareUrls(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function byEvidence(a: CitedPage, b: CitedPage): number {
  return b.evidenceCount - a.evidenceCount || compareUrls(a.url, b.url);
}

function groupByLabel(pages: readonly CitedPage[]): SourcePanel['groups'] {
  return ACTIONABILITY_CLASSES.map((label: ActionabilityClass) => ({
    label,
    pages: pages.filter((page) => page.label === label),
  })).filter((group) => group.pages.length > 0);
}

function uncitedSurfaces(
  gapAnswers: readonly GapAnswer[],
  surfaceIds: readonly SurfaceId[],
): SurfaceId[] {
  return surfaceIds.filter((surfaceId) => {
    const answers = gapAnswers.filter((answer) => answer.surfaceId === surfaceId);
    return (
      answers.length > 0 &&
      answers.every((answer) => !(answer.response.citations ?? []).some((c) => c.url))
    );
  });
}

function compareFlows(a: DomainFlow, b: DomainFlow): number {
  return (
    b.rivalAnswers - a.rivalAnswers ||
    b.brandAnswers - a.brandAnswers ||
    compareUrls(a.domain, b.domain)
  );
}

/**
 * Domains cited by answers naming the benchmark rivals versus those naming the brand, from the
 * category's `/graph` links (GenRank's four-week, category-wide aggregate).
 *
 * `rivalAnswers` is the largest single benchmark brand's link count for the domain, not a sum: an
 * answer naming two rivals appears in both brands' links, so a sum would count it twice. It is
 * therefore a lower bound of the answers naming any benchmark rival, and our calculation over
 * GenRank's links rather than a GenRank figure. `brandAnswers` is the brand's own link count (the
 * same maximum over the brand's keeper id and any merged ids).
 */
function graphFallback(options: SourcePanelOptions): SourcePanel['graphFallback'] {
  const { graph } = options;
  if (graph === null) return null;
  const rivals = new Set(options.benchmarkIds);
  const brandId = options.classify.brandId;
  const flows = new Map<string, DomainFlow>();
  for (const link of graph.sources?.links ?? []) {
    const id = options.keeperOf(link.entity_id);
    const isRival = rivals.has(id);
    if (!isRival && id !== brandId) continue;
    const flow = flows.get(link.domain) ?? {
      domain: link.domain,
      rivalAnswers: 0,
      brandAnswers: 0,
    };
    const answers = link.answers ?? 0;
    flows.set(link.domain, {
      ...flow,
      rivalAnswers: isRival ? Math.max(flow.rivalAnswers, answers) : flow.rivalAnswers,
      brandAnswers: id === brandId ? Math.max(flow.brandAnswers, answers) : flow.brandAnswers,
    });
  }
  return {
    window: {
      fromWeek: graph.window?.from_week ?? options.window.fromWeek,
      toWeek: graph.window?.to_week ?? options.window.toWeek,
    },
    domains: [...flows.values()]
      .filter((flow) => flow.rivalAnswers > 0 || flow.brandAnswers > 0)
      .sort(compareFlows),
  };
}

/**
 * Builds the panel from the gap answers' citations: every distinct page is labelled and counted,
 * the top `topPages` by evidence count (ties: URL order) are shown, grouped by label in display
 * order.
 */
export function buildSourcePanel(
  gapAnswers: readonly GapAnswer[],
  options: SourcePanelOptions,
): SourcePanelResult {
  const pages = collectPages(gapAnswers, options).map((draft) => toCitedPage(draft, options));
  const shown = [...pages].sort(byEvidence).slice(0, options.topPages);
  return {
    panel: {
      week: options.week,
      groups: groupByLabel(shown),
      citedPages: pages.length,
      unclassifiedPages: pages.filter((page) => page.label === 'unclassified').length,
      uncitedSurfaces: uncitedSurfaces(gapAnswers, options.surfaceIds),
      coverage: panelCoverage(shown),
      graphFallback: graphFallback(options),
    },
    actionableShare: actionableShare(pages.map((page) => page.label)),
  };
}
