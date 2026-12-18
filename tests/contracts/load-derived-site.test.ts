import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ACTIONABILITY_CLASSES,
  CELL_STATES,
  CHANGE_VERDICTS,
  CONTINUITY_NOTES,
  CuratedConfigSchema,
  DerivedSiteSchema,
  GAP_VERDICTS,
  PAGE_CHECK_REASONS,
  PAGE_CHECK_STATUSES,
  QUESTION_STATES,
  SchemaVersionMismatchError,
  loadDerivedSite,
  type DerivedSite,
} from '@contracts/index';
import { SITE_FIXTURE, STALE_SITE_FIXTURE, editJson, readJsonFile } from './helpers.ts';

const NON_ACTIONABLE = ['out_of_reach', 'unclassified'];
const MIN_CHIP_BRANDS = 6;

function allGaps(site: DerivedSite) {
  return site.worklists.flatMap((worklist) => worklist.gaps);
}

function allPages(site: DerivedSite) {
  return allGaps(site).flatMap((gap) => gap.sources.groups.flatMap((group) => group.pages));
}

function collect(site: DerivedSite) {
  const pages = allPages(site);
  return {
    cellStates: site.worklists.flatMap((w) =>
      w.grid.flatMap((row) => row.bySurface.flatMap((s) => s.weeks.map((cell) => cell.state))),
    ),
    questionStates: site.worklists.flatMap((w) => w.grid.map((row) => row.questionState)),
    gapVerdicts: allGaps(site).map((gap) => gap.verdict),
    changeVerdicts: site.worklists.map((w) => w.change.verdict),
    notes: site.worklists.flatMap((w) => [...w.notes, ...w.change.notes]),
    pageStatuses: pages.map((page) => page.check.status),
    pageReasons: pages.flatMap((page) => (page.check.reason ? [page.check.reason] : [])),
    pageLabels: pages.map((page) => page.label),
    actionLabels: site.worklists.flatMap((w) => w.actions.map((action) => action.label)),
  };
}

/** Parses a mutated copy of the raw snapshot JSON and returns the first issue message. */
function issueAfter(edit: (site: DerivedSite) => void): string | undefined {
  const copy = structuredClone(readJsonFile(SITE_FIXTURE)) as DerivedSite;
  edit(copy);
  const result = DerivedSiteSchema.safeParse(copy);
  return result.success ? undefined : (result.error.issues[0]?.message ?? 'invalid');
}

function first<T>(items: readonly T[], what: string): T {
  const item = items[0];
  if (item === undefined) throw new Error(`fixture lost ${what}`);
  return item;
}

function featuredWorklist(site: DerivedSite) {
  const worklist = site.worklists.find(
    (w) => w.brand.id === site.featured.entityId && w.category.key === site.featured.categoryKey,
  );
  if (!worklist) throw new Error('fixture lost its featured worklist');
  return worklist;
}

describe('loadDerivedSite', () => {
  const site = loadDerivedSite(SITE_FIXTURE);

  it('validates the snapshot fixture', () => {
    expect(site.manifest.dataMode).toBe('sample');
    expect(site.manifest.newerRunAtBuild).toBeNull();
    expect(site.manifest.weeks).toContain(site.manifest.latestWeek);
  });

  it('keeps the stale snapshot equal to the main one apart from newerRunAtBuild', () => {
    const stale = loadDerivedSite(STALE_SITE_FIXTURE);
    expect(stale.manifest.newerRunAtBuild).not.toBeNull();
    expect({ ...stale, manifest: { ...stale.manifest, newerRunAtBuild: null } }).toEqual(site);
  });

  it('has a featured case with at least three clear gaps', () => {
    expect(site.featured.gate).toBe('clear');
    const clear = featuredWorklist(site).gaps.filter((gap) => gap.verdict === 'clear');
    expect(clear.length).toBeGreaterThanOrEqual(3);
  });

  it('covers every enum state the site has to render', () => {
    const seen = collect(site);
    expect(new Set(seen.cellStates)).toEqual(new Set(CELL_STATES));
    expect(new Set(seen.questionStates)).toEqual(new Set(QUESTION_STATES));
    expect(new Set(seen.gapVerdicts)).toEqual(new Set(GAP_VERDICTS.filter((v) => v !== 'none')));
    expect(new Set(seen.changeVerdicts)).toEqual(new Set(CHANGE_VERDICTS));
    expect(new Set(seen.notes)).toEqual(new Set(CONTINUITY_NOTES));
    expect(new Set(seen.pageStatuses)).toEqual(new Set(PAGE_CHECK_STATUSES));
    expect(new Set(seen.pageReasons)).toEqual(new Set(PAGE_CHECK_REASONS));
    expect(new Set(seen.pageLabels)).toEqual(new Set(ACTIONABILITY_CLASSES));
    expect(new Set(seen.actionLabels)).toEqual(
      new Set(ACTIONABILITY_CLASSES.filter((label) => !NON_ACTIONABLE.includes(label))),
    );
  });

  it('covers the page-check cases the site words differently', () => {
    const checks = allPages(site).map((page) => page.check);
    expect(checks.some((c) => c.status === 'not_checked' && c.reason === 'policy')).toBe(true);
    expect(checks.some((c) => c.status === 'not_checked' && c.reason === 'not_run')).toBe(true);
    expect(checks.some((c) => c.status === 'mentioned' && c.ambiguous)).toBe(true);
  });

  it('covers the source panel and grid edge cases', () => {
    const panels = allGaps(site).map((gap) => gap.sources);
    expect(panels.some((p) => p.groups.length === 0 && p.graphFallback !== null)).toBe(true);
    expect(panels.some((p) => p.uncitedSurfaces.length > 0)).toBe(true);
    const counts = site.worklists.flatMap((w) =>
      w.grid.flatMap((row) => row.bySurface.map((s) => s.count)),
    );
    expect(counts.some((count) => count.n === 0)).toBe(true);
    for (const row of site.worklists.flatMap((w) => w.grid)) {
      expect(row.questionText.length).toBeGreaterThan(0);
      expect(row.genrankUrl).toMatch(/^https:\/\/www\.genrank\.com\/ko-kr\/q\//);
    }
  });

  it('has enough routable brands for the chips, one of them in two categories', () => {
    expect(site.brands.length).toBeGreaterThanOrEqual(MIN_CHIP_BRANDS);
    expect(site.brands.some((brand) => brand.categories.length >= 2)).toBe(true);
    const routable = new Set(site.worklists.map((w) => `${w.brand.id}|${w.category.key}`));
    for (const brand of site.brands) {
      for (const category of brand.categories)
        expect(routable).toContain(`${brand.id}|${category.key}`);
    }
  });

  it('keeps gaps and questionsWithoutGap consistent with the grid', () => {
    for (const worklist of site.worklists) {
      expect(worklist.gaps.every((gap) => gap.verdict !== 'none')).toBe(true);
      expect(worklist.questionsWithoutGap).toBe(worklist.grid.length - worklist.gaps.length);
    }
  });

  it('throws on a schemaVersion mismatch', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bn-site-'));
    try {
      const path = join(dir, 'site.json');
      copyFileSync(SITE_FIXTURE, path);
      editJson(path, (copy) => {
        const manifest = copy['manifest'] as Record<string, unknown>;
        manifest['schemaVersion'] = 1;
      });
      expect(() => loadDerivedSite(path)).toThrow(SchemaVersionMismatchError);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('DerivedSiteSchema invariants', () => {
  it('rejects a gap item with verdict none', () => {
    expect(
      issueAfter((site) => {
        const gap = first(featuredWorklist(site).gaps, 'gap');
        gap.verdict = 'none';
      }),
    ).toMatch(/only clear and possible/);
  });

  it('rejects a questionsWithoutGap that does not match the grid', () => {
    expect(
      issueAfter((site) => {
        featuredWorklist(site).questionsWithoutGap += 1;
      }),
    ).toMatch(/questionsWithoutGap/);
  });

  it('rejects coverage parts that do not add up to checked', () => {
    expect(
      issueAfter((site) => {
        first(featuredWorklist(site).gaps, 'gap').sources.coverage.checked += 1;
      }),
    ).toMatch(/coverage\.checked/);
  });

  it('rejects a page whose evidenceCount differs from its citations', () => {
    expect(
      issueAfter((site) => {
        const group = first(first(featuredWorklist(site).gaps, 'gap').sources.groups, 'group');
        first(group.pages, 'page').evidenceCount += 1;
      }),
    ).toMatch(/citedBy\.length/);
  });

  it('rejects action evidence that is not a citation of its page', () => {
    expect(
      issueAfter((site) => {
        const action = first(featuredWorklist(site).actions, 'action');
        first(action.evidence, 'evidence').week = '2026-10-25';
      }),
    ).toMatch(/citedBy/);
    expect(
      issueAfter((site) => {
        first(featuredWorklist(site).actions, 'action').evidenceCount += 1;
      }),
    ).toMatch(/evidence\.length/);
  });

  it('rejects ambiguous on a page that is not mentioned', () => {
    expect(
      issueAfter((site) => {
        const page = allPages(site).find(
          (p) => p.check.status === 'mentioned' && p.check.ambiguous,
        );
        if (!page) throw new Error('fixture lost its ambiguous page');
        page.check = { ...page.check, status: 'not_mentioned' };
      }),
    ).toMatch(/mentioned/);
  });

  it('rejects a not_run page with a check time', () => {
    expect(
      issueAfter((site) => {
        const page = allPages(site).find((p) => p.check.reason === 'not_run');
        if (!page) throw new Error('fixture lost its not_run page');
        page.check = { ...page.check, checkedAt: '2026-12-18T05:00:00Z' };
      }),
    ).toMatch(/never checked/);
  });

  it('rejects a listed brand category without a worklist', () => {
    expect(
      issueAfter((site) => {
        first(site.brands, 'brand').categories.push({
          key: 'no-such-category',
          nameKo: '없음',
          rank: 1,
        });
      }),
    ).toMatch(/needs a worklist/);
  });
});

describe('CuratedConfigSchema', () => {
  it('accepts a well-formed config and rejects a reach threshold above 1', () => {
    const config = {
      categories: [{ key: 'places-cafes', nameKo: '카페 및 베이커리', coveredTopN: 30 }],
      featuredShortlist: [{ entityId: 'ent-s004', categoryKey: 'places-cafes' }],
      pageCheck: { topPagesPerGapQuestion: 5, reachThreshold: 0.4 },
    };
    expect(() => CuratedConfigSchema.parse(config)).not.toThrow();
    expect(() =>
      CuratedConfigSchema.parse({
        ...config,
        pageCheck: { topPagesPerGapQuestion: 5, reachThreshold: 40 },
      }),
    ).toThrow();
  });
});
