/**
 * Whether a company's name in a question's answers comes with its own site in the citations. A
 * company is a brand whose GenRank entity record gives a website; its host is that address
 * without `www.`. Every stored answer of the kept weeks by a service of the current panel is put in
 * one of four cells: the company named (its GenRank list or, by the loose test `holds`, the answer
 * text) and its site cited (a cited URL on the host or a subdomain of it), named only, cited only,
 * or neither. Same-name ids are one company. Nothing here says why the two go together.
 */
import type { EntityId, OwnCitedRow, SurfaceId, WeekStart } from '@contracts/types.ts';
import { hostOf as urlHostOf } from './audit/seller.ts';
import { holds, type OwnNames } from './brand-starts.ts';
import type { QuestionWeeks, SurfaceAnswer } from './missing.ts';

type Answered = Extract<SurfaceAnswer, { state: 'answered' }>;

/** One answer with the week and service it came from. */
interface KeptAnswer {
  week: WeekStart;
  answer: Answered;
}

/** The counts of the cells summed over rows. */
export interface OwnCitedCells {
  both: number;
  namedOnly: number;
  citedOnly: number;
  neither: number;
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function keptAnswers(
  question: QuestionWeeks,
  weeks: readonly WeekStart[],
  panel: ReadonlySet<SurfaceId>,
): KeptAnswer[] {
  return weeks.flatMap((week) =>
    [...(question.weeks.get(week) ?? new Map<SurfaceId, SurfaceAnswer>())]
      .filter(([surfaceId]) => panel.has(surfaceId))
      .flatMap(([, answer]) => (answer.state === 'answered' ? [{ week, answer }] : [])),
  );
}

/**
 * The kept weeks with at least one answer to the question by a current service, so a question added
 * late or missing a week is not credited with it.
 */
export function answeredWeeks(
  question: QuestionWeeks,
  weeks: readonly WeekStart[],
  panel: ReadonlySet<SurfaceId>,
): number {
  return new Set(keptAnswers(question, weeks, panel).map(({ week }) => week)).size;
}

/** Whether `host` is the company host or a subdomain of it. */
export function isOnHost(host: string, companyHost: string): boolean {
  return host === companyHost || host.endsWith(`.${companyHost}`);
}

function urlsOnHost(answer: Answered, companyHost: string): string[] {
  return (answer.response.citations ?? []).flatMap((citation) =>
    citation.url === null ||
    citation.url === undefined ||
    !isOnHost(urlHostOf(citation.url), companyHost)
      ? []
      : [citation.url],
  );
}

/**
 * One id per company among the ids the answers list: an id the edition week lists comes first (it
 * is the one the question page shows a brand row for), then the lowest id; an id among the
 * same-name ids of an earlier pick is the same company and is dropped.
 */
function companies(
  answers: readonly KeptAnswer[],
  edition: WeekStart,
  ownNamesOf: (entityId: EntityId) => OwnNames,
): EntityId[] {
  const listedNow = new Set(
    answers.filter(({ week }) => week === edition).flatMap(({ answer }) => [...answer.entityIds]),
  );
  const listed = [...new Set(answers.flatMap(({ answer }) => [...answer.entityIds]))].sort(
    (a, b) => Number(listedNow.has(b)) - Number(listedNow.has(a)) || compareText(a, b),
  );
  const covered = new Set<EntityId>();
  const picked = listed.filter((id) => {
    if (covered.has(id)) return false;
    for (const other of ownNamesOf(id).listIds) covered.add(other);
    covered.add(id);
    return true;
  });
  return picked.sort(compareText);
}

/** The host of the company: its own record's website, else the first same-name id's. */
function companyHost(
  id: EntityId,
  own: OwnNames,
  hostOf: (entityId: EntityId) => string | null,
): string | null {
  const ids = [id, ...[...own.listIds].filter((other) => other !== id).sort(compareText)];
  for (const candidate of ids) {
    const host = hostOf(candidate);
    if (host !== null) return host;
  }
  return null;
}

/**
 * The host's first label, when long enough to be a name and not a word: an answer that writes the
 * brand by its domain ('3boon1' of 3boon1.com) names it as surely as one that writes '삼분의일'.
 */
const MIN_HOST_LABEL_CHARS = 4;

/*
 * Markdown links and bare URLs in the answer text are its citations written inline
 * ("([getfluently.app](https://getfluently.app/...))"); a host label found there is the citation,
 * not the answer naming the company, so it would put a cited-only answer in both.
 */
const INLINE_LINK = /\[[^\]]*\]\([^)]*\)|https?:\/\/\S+/gu;

/**
 * The label as a word of its own: inside a longer Latin word ('trip' in 'MyRealTrip', 'talk' in
 * 'italki') it is another name.
 */
function hostLabelOf(host: string): RegExp | null {
  const label = host.split('.')[0] ?? '';
  if (label.length < MIN_HOST_LABEL_CHARS) return null;
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  return new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'u');
}

function namesCompany(answer: Answered, own: OwnNames, hostLabel: RegExp | null): boolean {
  if (holds(answer, own)) return true;
  if (hostLabel === null) return false;
  const prose = (answer.response.response_text ?? '').replace(INLINE_LINK, ' ');
  return hostLabel.test(prose.toLowerCase());
}

function rowOf(
  entityId: EntityId,
  host: string,
  own: OwnNames,
  answers: readonly KeptAnswer[],
  edition: WeekStart,
): OwnCitedRow {
  const row: OwnCitedRow = {
    entityId,
    host,
    both: 0,
    namedOnly: 0,
    citedOnly: 0,
    neither: 0,
    bothNow: 0,
    urlsNow: [],
  };
  const urlsNow = new Set<string>();
  const hostLabel = hostLabelOf(host);
  for (const { week, answer } of answers) {
    const named = namesCompany(answer, own, hostLabel);
    const urls = urlsOnHost(answer, host);
    const cited = urls.length > 0;
    if (named && cited) {
      row.both += 1;
      if (week === edition) {
        row.bothNow += 1;
        for (const url of urls) urlsNow.add(url);
      }
    } else if (named) row.namedOnly += 1;
    else if (cited) row.citedOnly += 1;
    else row.neither += 1;
  }
  return { ...row, urlsNow: [...urlsNow].sort(compareText) };
}

/**
 * The question's companies whose name came with their own site at least once, one row each, by
 * entity id.
 *
 * @param weeks the kept weeks up to the edition, oldest first; the last one is the edition week.
 * @param panel the current services; answers of any other service are left out.
 * @param hostOf the company host of an id, or null for a brand without one or with a portal or
 *   shared host.
 */
export function ownCited(
  question: QuestionWeeks,
  weeks: readonly WeekStart[],
  panel: ReadonlySet<SurfaceId>,
  ownNamesOf: (entityId: EntityId) => OwnNames,
  hostOf: (entityId: EntityId) => string | null,
): OwnCitedRow[] {
  const edition = weeks.at(-1);
  if (edition === undefined) return [];
  const answers = keptAnswers(question, weeks, panel);
  return companies(answers, edition, ownNamesOf).flatMap((id) => {
    const own = ownNamesOf(id);
    if (own.terms.terms.length === 0) return [];
    const host = companyHost(id, own, hostOf);
    if (host === null) return [];
    const row = rowOf(id, host, own, answers, edition);
    return row.both >= 1 ? [row] : [];
  });
}

/** The four cells summed over rows. */
export function ownCitedCells(rows: readonly OwnCitedRow[]): OwnCitedCells {
  return rows.reduce(
    (sum, row) => ({
      both: sum.both + row.both,
      namedOnly: sum.namedOnly + row.namedOnly,
      citedOnly: sum.citedOnly + row.citedOnly,
      neither: sum.neither + row.neither,
    }),
    { both: 0, namedOnly: 0, citedOnly: 0, neither: 0 },
  );
}

/**
 * Hosts where anyone publishes, so a page there is not the company's own site even when its
 * GenRank record gives the address. Matched exactly: a subdomain a platform hands one owner (a
 * builder site such as `brand.imweb.me`) stays that owner's.
 */
const PORTAL_HOSTS: ReadonlySet<string> = new Set([
  'google.com',
  'youtube.com',
  'm.youtube.com',
  'naver.com',
  'm.naver.com',
  'blog.naver.com',
  'm.blog.naver.com',
  'cafe.naver.com',
  'post.naver.com',
  'smartstore.naver.com',
  'brand.naver.com',
  'daum.net',
  'kakao.com',
  'pf.kakao.com',
  'tistory.com',
  'instagram.com',
  'facebook.com',
  'x.com',
  'twitter.com',
  'tiktok.com',
  'linktr.ee',
  'imweb.me',
  'notion.site',
]);

/** Whether the host is a portal or a publishing platform itself. */
export function isPortalHost(host: string): boolean {
  return PORTAL_HOSTS.has(host);
}

/**
 * A company-host lookup that skips portal hosts and hosts given for brands of different names.
 *
 * @param websiteHostOf the host of an id's GenRank website, or null.
 * @param nameKeyOf a key equal for ids that are the same brand by name.
 */
export function companyHostLookup(
  ids: readonly EntityId[],
  websiteHostOf: (entityId: EntityId) => string | null,
  nameKeyOf: (entityId: EntityId) => string,
): (entityId: EntityId) => string | null {
  const namesByHost = new Map<string, Set<string>>();
  for (const id of ids) {
    const host = websiteHostOf(id);
    if (host === null) continue;
    namesByHost.set(host, (namesByHost.get(host) ?? new Set<string>()).add(nameKeyOf(id)));
  }
  return (entityId) => {
    const host = websiteHostOf(entityId);
    if (host === null || isPortalHost(host)) return null;
    return (namesByHost.get(host)?.size ?? 0) > 1 ? null : host;
  };
}
