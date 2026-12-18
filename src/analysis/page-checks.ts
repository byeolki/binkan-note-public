/**
 * Page-check verdicts per brand and the site-wide page-check mode (design 2.6).
 */
import type {
  CitedPage,
  EntityId,
  PageCheck,
  PageCheckMode,
  PageCheckStore,
  PageCoverage,
  SitePageCheck,
} from '@contracts/types.ts';

const NOT_RUN: PageCheck = {
  status: 'not_checked',
  reason: 'not_run',
  checkedAt: null,
  matchedChars: 0,
  ambiguous: false,
};

/**
 * The verdict for one brand on one page. A page without a record, or a record that did not
 * evaluate the brand, is `not_checked` / `not_run`.
 */
export function pageCheckFor(store: PageCheckStore, url: string, brandId: EntityId): PageCheck {
  const record = store.get(url);
  if (record === null) return NOT_RUN;
  const base = { checkedAt: record.checkedAt, matchedChars: 0, ambiguous: false };
  if (record.status === 'unreachable') {
    return { status: 'unreachable', reason: record.reason ?? 'http_error', ...base };
  }
  if (record.status === 'not_checked') return { status: 'not_checked', reason: 'policy', ...base };
  const matchedChars = record.matchedChars[brandId];
  if (matchedChars === undefined) return NOT_RUN;
  if (matchedChars === 0) return { status: 'not_mentioned', ...base };
  return {
    status: 'mentioned',
    checkedAt: record.checkedAt,
    matchedChars,
    ambiguous: record.ambiguous[brandId] ?? false,
  };
}

type CoverageClass = 'reachable' | 'notCheckedPolicy' | 'unreachable' | 'notRun';

function coverageClass(check: PageCheck): CoverageClass {
  if (check.status === 'unreachable') return 'unreachable';
  if (check.status === 'not_checked') {
    return check.reason === 'policy' ? 'notCheckedPolicy' : 'notRun';
  }
  return 'reachable';
}

function tally(classes: readonly CoverageClass[]): PageCoverage & { notRun: number } {
  const count = (wanted: CoverageClass) => classes.filter((c) => c === wanted).length;
  const reachable = count('reachable');
  const notCheckedPolicy = count('notCheckedPolicy');
  const unreachable = count('unreachable');
  return {
    checked: reachable + notCheckedPolicy + unreachable,
    reachable,
    notCheckedPolicy,
    unreachable,
    notRun: count('notRun'),
  };
}

/** Coverage of one panel's shown pages; `not_run` pages are left out. */
export function panelCoverage(pages: readonly CitedPage[]): PageCoverage {
  const { checked, reachable, notCheckedPolicy, unreachable } = tally(
    pages.map((page) => coverageClass(page.check)),
  );
  return { checked, reachable, notCheckedPolicy, unreachable };
}

function modeOf(coverage: PageCoverage, reachThreshold: number): PageCheckMode {
  if (coverage.checked === 0) return 'off';
  const denominator = coverage.reachable + coverage.unreachable;
  if (denominator === 0 || coverage.reachable === 0) return 'secondary';
  return coverage.reachable / denominator < reachThreshold ? 'secondary' : 'headline';
}

/**
 * Site-wide coverage and mode. Each distinct URL among the panels' pages counts once; a URL that
 * is `not_run` for one brand but checked for another counts with its fetch outcome.
 */
export function sitePageCheck(pages: readonly CitedPage[], reachThreshold: number): SitePageCheck {
  const byUrl = new Map<string, CoverageClass>();
  for (const page of pages) {
    const known = byUrl.get(page.url);
    if (known === undefined || known === 'notRun') byUrl.set(page.url, coverageClass(page.check));
  }
  const coverage = tally([...byUrl.values()]);
  return { mode: modeOf(coverage, reachThreshold), coverage };
}
