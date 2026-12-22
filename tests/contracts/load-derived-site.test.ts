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
  type AnswerCard,
  type CitedPage,
  type DerivedSite,
} from '@contracts/index';
import {
  DERIVED_SITE_FIXTURE,
  SITE_FIXTURE,
  STALE_SITE_FIXTURE,
  editJson,
  readJsonFile,
} from './helpers.ts';

const NON_ACTIONABLE = ['out_of_reach', 'unclassified'];
const MIN_CHIP_BRANDS = 6;
const TOP_PAGES_PER_GAP_QUESTION = 5;
/** Cited in two worklists' panels, so it can disagree across panels. */
const SHARED_UNREACHABLE_URL = 'https://blog.naver.com/sample-writer/100000001';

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

/** Parses a mutated copy of a snapshot's raw JSON and returns the first issue message. */
function issueAfter(
  edit: (site: DerivedSite) => void,
  fixture: string = SITE_FIXTURE,
): string | undefined {
  const copy = structuredClone(readJsonFile(fixture)) as DerivedSite;
  edit(copy);
  const result = DerivedSiteSchema.safeParse(copy);
  return result.success ? undefined : (result.error.issues[0]?.message ?? 'invalid');
}

function first<T>(items: readonly T[], what: string): T {
  const item = items[0];
  if (item === undefined) throw new Error(`fixture lost ${what}`);
  return item;
}

function gapOf(site: DerivedSite, entityId: string, slug: string) {
  const gap = site.worklists
    .filter((w) => w.brand.id === entityId)
    .flatMap((w) => w.gaps)
    .find((g) => g.question.slug === slug);
  if (!gap) throw new Error(`fixture lost the ${entityId} gap ${slug}`);
  return gap;
}

/**
 * Points the first action of the worklist that shows a matching page at that page, with one
 * citation as evidence, and moves it to the end so the evidence-count order still holds.
 */
function retargetFirstAction(site: DerivedSite, matches: (page: CitedPage) => boolean) {
  for (const worklist of site.worklists) {
    for (const gap of worklist.gaps) {
      const page = gap.sources.groups.flatMap((group) => group.pages).find(matches);
      const action = worklist.actions[0];
      if (!page || !action) continue;
      const cite = first(page.citedBy, 'citation');
      Object.assign(action, {
        label: page.label,
        pageUrl: page.url,
        evidence: [{ questionSlug: gap.question.slug, week: cite.week, surfaceId: cite.surfaceId }],
        evidenceCount: 1,
      });
      worklist.actions = [...worklist.actions.slice(1), action];
      return;
    }
  }
  throw new Error('fixture lost a matching page in a worklist with actions');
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

  it('shows place and news-portal pages as policy skips, as the pipeline would', () => {
    const portalPages = allPages(site).filter((page) =>
      ['place.naver.com', 'n.news.naver.com'].includes(page.domain),
    );
    expect(portalPages.length).toBeGreaterThan(0);
    for (const page of portalPages)
      expect(page.check).toMatchObject({ status: 'not_checked', reason: 'policy' });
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

  it('cuts each panel to the top pages and keeps the counts of all cited pages', () => {
    for (const gap of allGaps(site)) {
      const pages = gap.sources.groups.flatMap((group) => group.pages);
      expect(pages.length).toBeLessThanOrEqual(TOP_PAGES_PER_GAP_QUESTION);
      expect(gap.actionableShare.n).toBe(gap.sources.citedPages - gap.sources.unclassifiedPages);
    }
    const cut = gapOf(site, 'ent-s004', 'sample-bakery-best');
    expect(cut.sources.citedPages).toBeGreaterThan(TOP_PAGES_PER_GAP_QUESTION);
    expect(cut.actionableShare).toEqual({ k: 7, n: 8 });
    expect(gapOf(site, 'ent-s004', 'sample-bakery-study').actionableShare).toEqual({ k: 3, n: 3 });
  });

  it('delivers groups and pages in one display order across panels', () => {
    for (const gap of allGaps(site)) {
      const labels = gap.sources.groups.map((group) => ACTIONABILITY_CLASSES.indexOf(group.label));
      expect(labels).toEqual([...labels].sort((a, b) => a - b));
      for (const group of gap.sources.groups) {
        const counts = group.pages.map((page) => page.evidenceCount);
        expect(counts).toEqual([...counts].sort((a, b) => b - a));
      }
    }
    for (const worklist of site.worklists) {
      const counts = worklist.actions.map((action) => action.evidenceCount);
      expect(counts).toEqual([...counts].sort((a, b) => b - a));
    }
  });

  it('carries a site-wide page-check state deduplicated by url', () => {
    const urls = new Set(allPages(site).map((page) => page.url));
    const { coverage, mode } = site.pageCheck;
    expect(mode).toBe('headline');
    expect(coverage.checked + coverage.notRun).toBe(urls.size);
    expect(coverage.notRun).toBeGreaterThan(0);
  });

  it('keeps match terms that include the brand name, and a list of hosts', () => {
    for (const brand of site.brands) {
      expect(brand.aliases).toContain(brand.name);
      expect(Array.isArray(brand.websiteHosts)).toBe(true);
    }
  });

  it('takes category names from the worklists for every manifest category', () => {
    const named = new Set(site.worklists.map((w) => w.category.key));
    for (const key of site.manifest.categories) expect(named).toContain(key);
  });

  it('can note the Gemini model change inside a change window', () => {
    expect(CONTINUITY_NOTES).toContain('surface_model_change');
    expect(site.worklists.some((w) => w.change.notes.includes('surface_model_change'))).toBe(true);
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

  it('rejects an outOfScope list whose length differs from outOfScopeQuestions', () => {
    expect(
      issueAfter((site) => {
        featuredWorklist(site).outOfScope = [];
        featuredWorklist(site).outOfScopeQuestions = 1;
      }),
    ).toMatch(/outOfScope\.length/);
    expect(
      issueAfter((site) => {
        delete featuredWorklist(site).outOfScope;
      }),
    ).toBeUndefined();
  });

  describe('answer card', () => {
    // Only the derived snapshot carries the grid rival side a card points at.
    const cardIssueAfter = (edit: (site: DerivedSite) => void) =>
      issueAfter(edit, DERIVED_SITE_FIXTURE);

    /** Puts a card on the featured worklist at its first latest-week gap cell. */
    function withCard(site: DerivedSite, edit: (card: AnswerCard) => void = () => undefined) {
      const worklist = featuredWorklist(site);
      const week = worklist.window.toWeek;
      for (const row of worklist.grid) {
        for (const surface of row.bySurface) {
          const cell = surface.weeks.find((c) => c.week === week);
          if (cell?.state !== 'not_mentioned' || cell.rivalNamed !== true) continue;
          const card: AnswerCard = {
            questionSlug: row.questionSlug,
            surfaceId: surface.surfaceId,
            week,
            listed: [{ name: '리드커피', rank: 1 }],
            listedMore: 0,
          };
          edit(card);
          worklist.answerCard = card;
          return;
        }
      }
      throw new Error('fixture lost a latest-week gap cell');
    }

    it('accepts a card on a latest-week gap cell, and no card', () => {
      expect(cardIssueAfter((site) => withCard(site))).toBeUndefined();
      expect(
        cardIssueAfter((site) => {
          delete featuredWorklist(site).answerCard;
        }),
      ).toBeUndefined();
    });

    it('rejects a card off the latest week or on a cell that is not a gap answer', () => {
      expect(
        cardIssueAfter((site) =>
          withCard(site, (card) => {
            card.week = featuredWorklist(site).window.fromWeek;
          }),
        ),
      ).toMatch(/answerCard/);
      expect(
        cardIssueAfter((site) =>
          withCard(site, (card) => {
            card.surfaceId = 'no/such-surface';
          }),
        ),
      ).toMatch(/answerCard/);
    });

    it('rejects an empty list, more than eight brands and a negative listedMore', () => {
      expect(cardIssueAfter((site) => withCard(site, (card) => (card.listed = [])))).toBeDefined();
      expect(
        cardIssueAfter((site) =>
          withCard(site, (card) => {
            card.listed = Array.from({ length: 9 }, (_, index) => ({
              name: `brand-${String(index)}`,
              rank: index + 1,
            }));
          }),
        ),
      ).toBeDefined();
      expect(
        cardIssueAfter((site) => withCard(site, (card) => (card.listedMore = -1))),
      ).toBeDefined();
    });
  });

  it('accepts actions without whyKo and howKo, but not with empty ones', () => {
    expect(
      issueAfter((site) => {
        for (const action of featuredWorklist(site).actions) {
          delete action.whyKo;
          delete action.howKo;
        }
      }),
    ).toBeUndefined();
    expect(
      issueAfter((site) => {
        first(featuredWorklist(site).actions, 'action').howKo = '';
      }),
    ).toBeDefined();
  });

  describe('grid rival side', () => {
    type GridSurface = DerivedSite['worklists'][number]['grid'][number]['bySurface'][number];
    const isAnswered = (state: string) => state === 'mentioned' || state === 'not_mentioned';

    function answeredSurface(site: DerivedSite): GridSurface {
      const surface = featuredWorklist(site)
        .grid.flatMap((row) => row.bySurface)
        .find((s) => s.weeks.some((cell) => isAnswered(cell.state)));
      if (!surface) throw new Error('fixture lost an answered grid surface');
      return surface;
    }

    function withRivalSide(surface: GridSurface, named: boolean): void {
      surface.weeks = surface.weeks.map((cell) =>
        isAnswered(cell.state) ? { ...cell, rivalNamed: named } : cell,
      );
      const k = named ? surface.weeks.filter((cell) => isAnswered(cell.state)).length : 0;
      surface.rivalCount = { k, n: surface.count.n };
    }

    it('accepts a consistent rival side and a grid without one', () => {
      expect(issueAfter(() => undefined)).toBeUndefined();
      expect(issueAfter((site) => withRivalSide(answeredSurface(site), false))).toBeUndefined();
    });

    it('rejects rivalNamed on a cell without an answer', () => {
      expect(
        issueAfter((site) => {
          const surface = featuredWorklist(site)
            .grid.flatMap((row) => row.bySurface)
            .find((s) => s.weeks.some((cell) => !isAnswered(cell.state)));
          const cell = surface?.weeks.find((c) => !isAnswered(c.state));
          if (!cell) throw new Error('fixture lost an unanswered cell');
          cell.rivalNamed = false;
        }),
      ).toMatch(/answered cells/);
    });

    it('rejects a rivalCount whose n differs from count.n', () => {
      expect(
        issueAfter((site) => {
          const surface = answeredSurface(site);
          withRivalSide(surface, false);
          surface.rivalCount = { k: 0, n: surface.count.n + 1 };
        }),
      ).toMatch(/rivalCount/);
    });

    it('rejects a rival side on only some cells, or without its count', () => {
      expect(
        issueAfter((site) => {
          const surface = answeredSurface(site);
          withRivalSide(surface, true);
          const cell = surface.weeks.find((c) => isAnswered(c.state));
          if (cell) delete cell.rivalNamed;
        }),
      ).toMatch(/rivalCount/);
      expect(
        issueAfter((site) => {
          const surface = answeredSurface(site);
          withRivalSide(surface, true);
          delete surface.rivalCount;
        }),
      ).toMatch(/rivalCount/);
    });

    it('rejects a rivalCount.k that does not count the flagged cells', () => {
      expect(
        issueAfter((site) => {
          const surface = answeredSurface(site);
          withRivalSide(surface, true);
          surface.rivalCount = { k: 0, n: surface.count.n };
        }),
      ).toMatch(/rivalCount/);
    });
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

  it('rejects an actionable share that is not over all cited pages', () => {
    expect(
      issueAfter((site) => {
        gapOf(site, 'ent-s004', 'sample-bakery-best').actionableShare = { k: 4, n: 4 };
      }),
    ).toMatch(/actionableShare/);
    expect(
      issueAfter((site) => {
        gapOf(site, 'ent-s004', 'sample-bakery-best').actionableShare = { k: 2, n: 8 };
      }),
    ).toMatch(/actionableShare/);
    expect(
      issueAfter((site) => {
        gapOf(site, 'ent-s004', 'sample-bakery-best').sources.citedPages = 4;
      }),
    ).toMatch(/actionableShare/);
    expect(
      issueAfter((site) => {
        const sources = gapOf(site, 'ent-s003', 'sample-bakery-best').sources;
        sources.unclassifiedPages = 0;
        sources.citedPages = 4;
      }),
    ).toMatch(/actionableShare/);
  });

  it('accepts an optional count of text mentions GenRank did not list, never negative', () => {
    expect(
      issueAfter((site) => {
        gapOf(site, 'ent-s004', 'sample-bakery-best').textMentionsNotCounted = 2;
      }),
    ).toBeUndefined();
    expect(
      issueAfter((site) => {
        gapOf(site, 'ent-s004', 'sample-bakery-best').textMentionsNotCounted = -1;
      }),
    ).toBeDefined();
    expect(
      issueAfter((site) => {
        gapOf(site, 'ent-s004', 'sample-bakery-best').textMentionsNotCounted = 1.5;
      }),
    ).toBeDefined();
  });

  it('rejects panel coverage that does not count the panel pages', () => {
    expect(
      issueAfter((site) => {
        const coverage = first(featuredWorklist(site).gaps, 'gap').sources.coverage;
        coverage.reachable += 1;
        coverage.notCheckedPolicy -= 1;
      }),
    ).toMatch(/count this panel's pages/);
  });

  it('rejects a page outside the group of its label', () => {
    expect(
      issueAfter((site) => {
        const group = first(first(featuredWorklist(site).gaps, 'gap').sources.groups, 'group');
        group.label = 'media';
      }),
    ).toMatch(/group of its own label/);
  });

  it('rejects site page-check coverage that does not match the panels', () => {
    expect(
      issueAfter((site) => {
        site.pageCheck.coverage.notRun += 1;
      }),
    ).toMatch(/pageCheck\.coverage/);
    expect(
      issueAfter((site) => {
        site.pageCheck.mode = 'off';
      }),
    ).toMatch(/mode off/);
  });

  it('sets mode off exactly when no panel page was checked', () => {
    const uncheckAll = (site: DerivedSite) => {
      for (const page of allPages(site)) {
        page.check = {
          status: 'not_checked',
          reason: 'not_run',
          checkedAt: null,
          matchedChars: 0,
          ambiguous: false,
        };
      }
      for (const gap of allGaps(site)) {
        gap.sources.coverage = { checked: 0, reachable: 0, notCheckedPolicy: 0, unreachable: 0 };
      }
      const urls = new Set(allPages(site).map((page) => page.url));
      site.pageCheck.coverage = {
        checked: 0,
        reachable: 0,
        notCheckedPolicy: 0,
        unreachable: 0,
        notRun: urls.size,
      };
    };
    expect(
      issueAfter((site) => {
        uncheckAll(site);
        site.pageCheck.mode = 'off';
      }),
    ).toBeUndefined();
    expect(
      issueAfter((site) => {
        uncheckAll(site);
        site.pageCheck.mode = 'secondary';
      }),
    ).toMatch(/mode off/);
  });

  it("ties each action to its page's actionable label", () => {
    expect(
      issueAfter((site) => {
        first(featuredWorklist(site).actions, 'action').label = 'media';
      }),
    ).toMatch(/action's label/);
    expect(
      issueAfter((site) => {
        retargetFirstAction(site, (page) => page.label === 'out_of_reach');
      }),
    ).toMatch(/action's label/);
  });

  it('lets a page whose check did not run carry an action', () => {
    expect(
      issueAfter((site) => {
        retargetFirstAction(site, (page) => page.check.reason === 'not_run');
      }),
    ).toBeUndefined();
  });

  it('rejects one url with two fetch outcomes across panels', () => {
    expect(
      issueAfter((site) => {
        const panel = gapOf(site, 'ent-s004', 'sample-bakery-salt-bread').sources;
        const page = panel.groups
          .flatMap((group) => group.pages)
          .find((p) => p.url === SHARED_UNREACHABLE_URL);
        if (!page) throw new Error('fixture lost the shared unreachable page');
        page.check = {
          status: 'not_mentioned',
          checkedAt: '2026-12-15T02:00:00Z',
          matchedChars: 0,
          ambiguous: false,
        };
        panel.coverage.reachable += 1;
        panel.coverage.unreachable -= 1;
      }),
    ).toMatch(/one fetch outcome/);
  });

  it('rejects page-check reasons that do not fit the status', () => {
    const withCheck = (check: Record<string, unknown>) =>
      issueAfter((site) => {
        const page = first(
          first(first(featuredWorklist(site).gaps, 'gap').sources.groups, 'group').pages,
          'page',
        );
        Object.assign(page, {
          check: { checkedAt: '2026-12-15T02:00:00Z', matchedChars: 0, ambiguous: false, ...check },
        });
      });
    expect(withCheck({ status: 'not_checked', reason: 'timeout' })).toMatch(/reason pairs/);
    expect(withCheck({ status: 'not_checked', reason: 'http_error' })).toMatch(/reason pairs/);
    expect(withCheck({ status: 'unreachable', reason: 'policy' })).toMatch(/reason pairs/);
    expect(withCheck({ status: 'unreachable', reason: 'not_run', checkedAt: null })).toMatch(
      /reason pairs/,
    );
    expect(withCheck({ status: 'unreachable', reason: 'timeout', checkedAt: null })).toMatch(
      /never checked/,
    );
    expect(withCheck({ status: 'not_checked', reason: 'policy', checkedAt: null })).toMatch(
      /never checked/,
    );
  });

  it('rejects match terms without the brand name and a single host string', () => {
    expect(
      issueAfter((site) => {
        first(site.brands, 'brand').aliases = [];
      }),
    ).toMatch(/brand name/);
    expect(
      issueAfter((site) => {
        Object.assign(first(site.brands, 'brand'), { name: 'CU', aliases: ['CU'] });
      }),
    ).toBeUndefined();
    expect(
      issueAfter((site) => {
        Object.assign(first(site.brands, 'brand'), { websiteHosts: 'dalbit-bakery.example' });
      }),
    ).toBeDefined();
    expect(
      issueAfter((site) => {
        first(site.brands, 'brand').websiteHosts = [
          'dalbit-bakery.example',
          'shop.dalbit-bakery.example',
        ];
      }),
    ).toBeUndefined();
  });

  it('rejects an evidence url and a surface weight given as a percent', () => {
    expect(
      issueAfter((site) => {
        const action = first(featuredWorklist(site).actions, 'action');
        Object.assign(first(action.evidence, 'evidence'), { url: action.pageUrl });
      }),
    ).toBeDefined();
    expect(
      issueAfter((site) => {
        first(site.surfaces, 'surface').weight = 25;
      }),
    ).toBeDefined();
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
