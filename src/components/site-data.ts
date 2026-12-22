import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadDerivedSite } from '@contracts/load-derived-site.ts';
import { readVersionedJson } from '@contracts/read-json.ts';
import { CuratedConfigSchema, ManifestSchema } from '@contracts/store-schemas.ts';
import type {
  BrandIndexEntry,
  CellState,
  CitedPage,
  CuratedConfig,
  DerivedSite,
  GapItem,
  GapVerdict,
  Manifest,
  MentionGridCell,
  SourcePanel,
  Surface,
  SurfaceId,
  Worklist,
} from '@contracts/types.ts';
import { CHANGE_TEST_WEEKS } from '../analysis/constants.ts';
import { consecutiveWeeks } from '../analysis/raw-view.ts';
import { canonicalHost, partialSearchKeys, searchKeys, type SearchIndex } from './search.ts';

// Built by `npm run derive` from the synthetic store in fixtures/snapshot/generate-store.ts.
const DEFAULT_SITE_JSON = 'fixtures/snapshot/site-derived.json';
const CURATED_JSON = 'config/curated.json';
// The store layout scripts/derive.ts writes: <DATA_DIR>/derived/<week>/site.json.
const MANIFEST_FILE = 'manifest.json';
const DERIVED_DIR = 'derived';
const SITE_FILE = 'site.json';

export type BuildEnv = Readonly<Record<string, string | undefined>>;

export type SiteSource =
  | { kind: 'site_json'; path: string }
  | { kind: 'data_dir'; path: string }
  | { kind: 'fixture'; path: string };

/**
 * Where the build reads its derived site: `SITE_JSON` if set; else, with `DATA_DIR` set, the
 * site derive wrote for the store's newest sealed week; else the fixture snapshot.
 *
 * @throws Error when `DATA_DIR` is set and its manifest or that week's site.json is missing or
 *   unreadable. A real-data build must never fall back to the fixture without saying so.
 */
export function siteSource(env: BuildEnv): SiteSource {
  const siteJson = env['SITE_JSON'];
  if (siteJson !== undefined) return { kind: 'site_json', path: siteJson };
  const dataDir = env['DATA_DIR'];
  if (dataDir === undefined) return { kind: 'fixture', path: DEFAULT_SITE_JSON };
  const week = newestSealedWeek(dataDir);
  const path = join(dataDir, DERIVED_DIR, week, SITE_FILE);
  if (!existsSync(path)) {
    throw new Error(
      `DATA_DIR is set but ${path} does not exist; run \`npm run derive -- --data-dir ${dataDir}\` first`,
    );
  }
  return { kind: 'data_dir', path };
}

function newestSealedWeek(dataDir: string): string {
  const manifestPath = join(dataDir, MANIFEST_FILE);
  let weeks: readonly string[];
  try {
    weeks = readVersionedJson(manifestPath, ManifestSchema).weeks;
  } catch (error) {
    throw new Error(`DATA_DIR is set but ${manifestPath} cannot be read`, { cause: error });
  }
  // `weeks` lists sealed weeks only, and ISO dates sort as strings.
  const newest = [...weeks].sort().at(-1);
  if (newest === undefined) {
    throw new Error(`DATA_DIR is set but ${manifestPath} lists no sealed week`);
  }
  return newest;
}

/**
 * Loads the derived site from `siteSource(env)`.
 *
 * @throws Error when a `DATA_DIR` site does not parse or is sample data, since `DATA_DIR` marks
 *   a build meant to publish live GenRank data.
 */
export function loadSite(env: BuildEnv): DerivedSite {
  const source = siteSource(env);
  if (source.kind !== 'data_dir') return loadDerivedSite(source.path);
  let site: DerivedSite;
  try {
    site = loadDerivedSite(source.path);
  } catch (error) {
    throw new Error(`DATA_DIR is set but ${source.path} does not parse`, { cause: error });
  }
  if (site.manifest.dataMode === 'sample') {
    throw new Error(`DATA_DIR is set but ${source.path} holds sample data (dataMode: 'sample')`);
  }
  return site;
}

let cachedSite: DerivedSite | undefined;

/** The derived site the whole build renders; see `siteSource` for where it comes from. */
export function getSite(): DerivedSite {
  cachedSite ??= loadSite(process.env);
  return cachedSite;
}

let cachedCurated: CuratedConfig | undefined;

/** The curated config; `/about` quotes its page-check settings. */
export function getCurated(): CuratedConfig {
  cachedCurated ??= CuratedConfigSchema.parse(JSON.parse(readFileSync(CURATED_JSON, 'utf8')));
  return cachedCurated;
}

/**
 * The top-N brands each category covers, as `config/curated.json` sets it; the largest when
 * categories differ, since the copy states one cap.
 */
export function coveredTopN(): number {
  return Math.max(...getCurated().categories.map((category) => category.coveredTopN));
}

/**
 * How many weeks the out-of-scope rule read: the kept weeks (the change test's span ending at the
 * latest week) that the manifest records.
 */
export function scopeWeekCount(manifest: Pick<Manifest, 'latestWeek' | 'weeks'>): number {
  const recorded = new Set(manifest.weeks);
  return consecutiveWeeks(manifest.latestWeek, CHANGE_TEST_WEEKS).filter((week) =>
    recorded.has(week),
  ).length;
}

export const BRANDS_PATH = '/brands/';
export const ABOUT_PATH = '/about/';
export const STATUS_PATH = '/status/';
export const SEARCH_INDEX_PATH = '/search-index.json';

export function auditPath(worklist: Pick<Worklist, 'brand' | 'category'>): string {
  return `/b/${worklist.brand.id}/${worklist.category.key}/`;
}

export function actionsPath(worklist: Pick<Worklist, 'brand' | 'category'>): string {
  return `${auditPath(worklist)}actions/`;
}

export function questionPath(
  worklist: Pick<Worklist, 'brand' | 'category'>,
  questionSlug: string,
): string {
  return `${auditPath(worklist)}q/${questionSlug}/`;
}

/**
 * Ids inside a question card that make up its accessible name: the title and verdict, then a short
 * chip summary. `labelledBy` is the value for the card's `aria-labelledby`.
 */
export function questionNameIds(prefix: string): {
  head: string;
  brief: string;
  labelledBy: string;
} {
  const head = `${prefix}-head`;
  const brief = `${prefix}-brief`;
  return { head, brief, labelledBy: `${head} ${brief}` };
}

/** Id of the audit page's gap-list heading, the target of the verdict's "격차 질문" link. */
export function gapsHeadingId(worklist: Pick<Worklist, 'brand' | 'category'>): string {
  return `gaps-${worklist.brand.id}-${worklist.category.key}`;
}

/**
 * Id of the out-of-scope heading under the grid, the target of the gap list's scope line. The grid
 * and the gap list both read it here so the link and its target cannot drift apart.
 */
export function outOfScopeId(worklist: Pick<Worklist, 'brand' | 'category'>): string {
  return `grid-${worklist.brand.id}-${worklist.category.key}-out-of-scope`;
}

/**
 * Out-of-scope rows shown before the fold. Every row carries the same tag, so past a few rows the
 * list only pushes the gap list down.
 */
export const OUT_OF_SCOPE_SHOWN = 5;

/** Id of the action-list heading, the target of the verdict's "할 일" link. */
export function actionsHeadingId(worklist: Pick<Worklist, 'brand' | 'category'>): string {
  return `actions-${worklist.brand.id}-${worklist.category.key}`;
}

/**
 * The absolute address a link prints on paper, from the configured site origin; undefined without
 * one, and print then shows no address for the relative link.
 */
export function printHref(path: string, site: URL | undefined): string | undefined {
  return site === undefined ? undefined : new URL(path, site).href;
}

export function findWorklist(
  site: DerivedSite,
  entityId: string,
  categoryKey: string,
): Worklist | undefined {
  return site.worklists.find((w) => w.brand.id === entityId && w.category.key === categoryKey);
}

export function featuredWorklist(site: DerivedSite): Worklist {
  const worklist = findWorklist(site, site.featured.entityId, site.featured.categoryKey);
  if (worklist === undefined) {
    throw new Error(
      `featured case ${site.featured.entityId}/${site.featured.categoryKey} has no worklist`,
    );
  }
  return worklist;
}

/**
 * The surface's label as derive wrote it into `Surface.name`. It is used as is: derive may keep a
 * model name to tell two surfaces apart, and relabelling here would merge them again.
 */
export function surfaceName(surfaces: readonly Surface[], id: SurfaceId): string {
  return surfaces.find((s) => s.id === id)?.name ?? id;
}

/** Brand chips for the landing page: one link per brand, to its first listed category. */
export function exampleBrands(
  site: DerivedSite,
  limit: number,
): { brand: BrandIndexEntry; worklist: Worklist }[] {
  const chips: { brand: BrandIndexEntry; worklist: Worklist }[] = [];
  for (const brand of site.brands) {
    const first = brand.categories[0];
    if (first === undefined) continue;
    const worklist = findWorklist(site, brand.id, first.key);
    if (worklist !== undefined) chips.push({ brand, worklist });
    if (chips.length === limit) break;
  }
  return chips;
}

/** A panel's shown pages as one list, highest evidence count first (ties: URL order). */
export function panelPages(panel: SourcePanel): CitedPage[] {
  return panel.groups.flatMap((group) => group.pages).sort(byEvidence);
}

function byEvidence(a: CitedPage, b: CitedPage): number {
  return b.evidenceCount - a.evidenceCount || a.url.localeCompare(b.url);
}

/**
 * Distinct cited pages across a worklist's gaps, highest evidence count first. A page cited in
 * several gaps counts every citation once, keyed by (question, surface, week), so its count
 * matches the checklist's evidence count for the same page.
 */
export function topCitedPages(worklist: Worklist, limit: number): CitedPage[] {
  const byUrl = new Map<string, { page: CitedPage; keys: Set<string> }>();
  for (const gap of worklist.gaps) {
    for (const page of panelPages(gap.sources)) {
      const entry = byUrl.get(page.url) ?? { page, keys: new Set<string>() };
      for (const citation of page.citedBy) {
        entry.keys.add(`${gap.question.slug}|${citation.surfaceId}|${citation.week}`);
      }
      byUrl.set(page.url, entry);
    }
  }
  return [...byUrl.values()]
    .map(({ page, keys }) => ({ ...page, evidenceCount: keys.size }))
    .sort(byEvidence)
    .slice(0, limit);
}

/**
 * The comparison-brand row's mark for one week: filled when a comparison brand was named, empty
 * when not, and the week's own no-answer or not-measured state otherwise.
 */
export function rivalMarkState(cell: MentionGridCell): CellState {
  if (cell.rivalNamed === undefined) return cell.state;
  return cell.rivalNamed ? 'mentioned' : 'not_mentioned';
}

/**
 * Whether one week's brand mark is drawn as a gap: the brand was missing while a comparison brand
 * was named, in a question that carries a gap verdict. In questions without one such weeks stay a
 * plain blank, because on real data they are the majority and would bury the verdicts.
 */
export function isGapMark(verdict: GapVerdict | undefined, cell: MentionGridCell): boolean {
  if (verdict !== 'clear' && verdict !== 'possible') return false;
  return cell.state === 'not_mentioned' && cell.rivalNamed === true;
}

/** Anchor id of one action item, on the audit page and the checklist alike. */
export function actionAnchor(actionId: string): string {
  return `todo-${actionId}`;
}

/**
 * The checklist item that cites this question first, or null when no action rests on it. The
 * actions are ordered by evidence, so the first match is the strongest.
 */
export function actionTarget(worklist: Worklist, questionSlug: string): string | null {
  const action = worklist.actions.find((item) =>
    item.evidence.some((ref) => ref.questionSlug === questionSlug),
  );
  return action === undefined ? null : `${actionsPath(worklist)}#${actionAnchor(action.id)}`;
}

/**
 * The gap listed after this question, in the audit page's order; the first gap when this question
 * has none; undefined after the last one.
 */
export function nextGap(worklist: Worklist, questionSlug: string): GapItem | undefined {
  const position = worklist.gaps.findIndex((gap) => gap.question.slug === questionSlug);
  return worklist.gaps[position + 1];
}

export interface CategoryGroup {
  key: string;
  nameKo: string;
  genrankUrl: string;
  brands: { brand: BrandIndexEntry; rank: number; path: string }[];
}

/** Covered brands grouped by category, categories in manifest order and brands by GenRank rank. */
export function coveredByCategory(site: DerivedSite): CategoryGroup[] {
  const groups = new Map<string, CategoryGroup>();
  for (const worklist of site.worklists) {
    const { key, nameKo, genrankUrl } = worklist.category;
    const brand = site.brands.find((b) => b.id === worklist.brand.id);
    if (brand === undefined) continue;
    const group = groups.get(key) ?? { key, nameKo, genrankUrl, brands: [] };
    group.brands.push({ brand, rank: worklist.category.rank, path: auditPath(worklist) });
    groups.set(key, group);
  }
  const order = site.manifest.categories;
  return [...groups.values()]
    .map((group) => ({ ...group, brands: group.brands.sort((a, b) => a.rank - b.rank) }))
    .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
}

/** The client search index: covered brands only, each with the audit pages it has. */
export function buildSearchIndex(site: DerivedSite): SearchIndex {
  const entries = site.brands.flatMap((brand) => {
    const categories = brand.categories.flatMap((category) => {
      const worklist = findWorklist(site, brand.id, category.key);
      return worklist === undefined ? [] : [{ ...category, path: auditPath(worklist) }];
    });
    if (categories.length === 0) return [];
    const keyInput = { name: brand.name, aliases: brand.aliases, hosts: brand.websiteHosts };
    return [
      {
        id: brand.id,
        name: brand.name,
        keys: searchKeys(keyInput),
        partialKeys: partialSearchKeys(keyInput),
        hosts: brand.websiteHosts.map(canonicalHost),
        categories,
      },
    ];
  });
  const categories = coveredByCategory(site).map(({ key, nameKo, brands }) => ({
    key,
    nameKo,
    brandCount: brands.length,
  }));
  return { entries, categories, coveredTopN: coveredTopN() };
}

/**
 * GenRank.com brand pages by brand name, from every brand reference in the derived site. Answer
 * cards list brands by name only, so this is how their names find a page; a name no reference
 * carries has none.
 */
export function brandPagesByName(site: DerivedSite): ReadonlyMap<string, string> {
  const pages = new Map<string, string>();
  const add = (ref: { name: string; genrankUrl: string }): void => {
    if (!pages.has(ref.name)) pages.set(ref.name, ref.genrankUrl);
  };
  site.brands.forEach(add);
  for (const worklist of site.worklists) {
    add(worklist.brand);
    for (const gap of worklist.gaps) {
      gap.benchmark.brands.forEach(add);
      for (const quote of gap.quotes) add(quote.rival);
      for (const group of gap.sources.groups) {
        for (const page of group.pages) {
          for (const citation of page.citedBy) citation.rivalsNamed.forEach(add);
        }
      }
    }
    for (const action of worklist.actions) action.rivals.forEach(add);
  }
  return pages;
}

let cachedBrandPages: ReadonlyMap<string, string> | undefined;

/** `brandPagesByName` over the site the build renders. */
export function brandPageFor(name: string): string | undefined {
  cachedBrandPages ??= brandPagesByName(getSite());
  return cachedBrandPages.get(name);
}

/** The gap questions whose answers cited this page, in the audit page's order. */
export function citingQuestions(worklist: Worklist, url: string): GapItem['question'][] {
  return worklist.gaps
    .filter((gap) => panelPages(gap.sources).some((page) => page.url === url))
    .map((gap) => gap.question);
}
