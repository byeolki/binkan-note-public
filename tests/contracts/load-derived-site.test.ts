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
  GAP_VERDICTS,
  PAGE_CHECK_REASONS,
  PAGE_CHECK_STATUSES,
  QUESTION_STATES,
  SchemaVersionMismatchError,
  loadDerivedSite,
  type DerivedSite,
} from '@contracts/index';
import { SITE_FIXTURE, STALE_SITE_FIXTURE, editJson } from './helpers.ts';

const NON_ACTIONABLE = ['out_of_reach', 'unclassified'];

function collect(site: DerivedSite) {
  const gaps = site.worklists.flatMap((worklist) => worklist.gaps);
  const pages = gaps.flatMap((gap) => gap.sources.groups.flatMap((group) => group.pages));
  return {
    cellStates: site.worklists.flatMap((w) =>
      w.grid.flatMap((row) => row.bySurface.flatMap((s) => s.weeks.map((cell) => cell.state))),
    ),
    questionStates: site.worklists.flatMap((w) => w.grid.map((row) => row.questionState)),
    gapVerdicts: gaps.map((gap) => gap.verdict),
    changeVerdicts: site.worklists.map((w) => w.change.verdict),
    notes: site.worklists.flatMap((w) => [...w.notes, ...w.change.notes]),
    pageStatuses: pages.map((page) => page.check.status),
    pageReasons: pages.flatMap((page) => (page.check.reason ? [page.check.reason] : [])),
    pageLabels: pages.map((page) => page.label),
    actionLabels: site.worklists.flatMap((w) => w.actions.map((action) => action.label)),
    policySkips: pages.filter(
      (p) => p.check.status === 'not_checked' && p.check.reason === 'policy',
    ),
  };
}

describe('loadDerivedSite', () => {
  const site = loadDerivedSite(SITE_FIXTURE);

  it('validates the snapshot fixture', () => {
    expect(site.manifest.dataMode).toBe('sample');
    expect(site.manifest.newerRunAtBuild).toBeNull();
    expect(site.manifest.weeks).toContain(site.manifest.latestWeek);
  });

  it('validates the stale snapshot fixture', () => {
    const stale = loadDerivedSite(STALE_SITE_FIXTURE);
    expect(stale.manifest.newerRunAtBuild).not.toBeNull();
  });

  it('has a featured case with at least three clear gaps', () => {
    const featured = site.worklists.find(
      (w) => w.brand.id === site.featured.entityId && w.category.key === site.featured.categoryKey,
    );
    expect(site.featured.gate).toBe('clear');
    expect(featured?.gaps.filter((gap) => gap.verdict === 'clear').length).toBeGreaterThanOrEqual(
      3,
    );
  });

  it('covers every enum state the site has to render', () => {
    const seen = collect(site);
    expect(new Set(seen.cellStates)).toEqual(new Set(CELL_STATES));
    expect(new Set(seen.questionStates)).toEqual(new Set(QUESTION_STATES));
    expect(new Set(seen.gapVerdicts)).toEqual(new Set(GAP_VERDICTS));
    expect(new Set(seen.changeVerdicts)).toEqual(new Set(CHANGE_VERDICTS));
    expect(new Set(seen.notes)).toEqual(new Set(CONTINUITY_NOTES));
    expect(new Set(seen.pageStatuses)).toEqual(new Set(PAGE_CHECK_STATUSES));
    expect(new Set(seen.pageReasons)).toEqual(new Set(PAGE_CHECK_REASONS));
    expect(new Set(seen.pageLabels)).toEqual(new Set(ACTIONABILITY_CLASSES));
    expect(new Set(seen.actionLabels)).toEqual(
      new Set(ACTIONABILITY_CLASSES.filter((label) => !NON_ACTIONABLE.includes(label))),
    );
    expect(seen.policySkips.length).toBeGreaterThan(0);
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

describe('CuratedConfigSchema', () => {
  it('accepts a well-formed config and rejects a reach threshold above 1', () => {
    const config = {
      categories: [{ key: 'sample-bakery-cafe', nameKo: '베이커리 카페', coveredTopN: 30 }],
      featuredShortlist: [{ entityId: 'ent-s004', categoryKey: 'sample-bakery-cafe' }],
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
