/*
 * "추천이 시작된 주" as the pages write it: the first line of the landing check block, the line
 * under each brand row's "말한 AI" line and the tag on a page row that came in the same week as
 * the name. Each AI service is read against its own earlier answers only. The words say "same
 * week" and nothing more: never that a page made a service name a brand. Week counts are exact
 * counts of stored answers, so they carry no "최소"; every line is tagged as the site's own count.
 */
import type { BrandStart, BrandSupport, SurfaceId } from '@contracts/types.ts';
import { withSubject, withTopic } from './copy.ts';
import { shortDate } from './label-copy.ts';
import { graphemeCount } from './landing-result.ts';
import { LANDING_ONE_LIST_LINK_TEXT } from './one-list-view.ts';

export const SINCE_TITLE = '추천이 시작된 주';
/** The /about section that states the rule and the edition totals. */
export const SINCE_ANCHOR = 'since';
export const SINCE_PATH = `/about/#${SINCE_ANCHOR}`;

/**
 * The check-block line, link and tag included, stays within five lines on a 320px phone: the
 * block's 272px column at the line's 16px phone size holds about 23 graphemes a line once the
 * 13.33px rate the one-list budget measured (32 a line on 287px) is scaled and kept 8% short;
 * 360px and 390px phones hold about 27 and 29, so the line takes at most five and four lines.
 */
export const LANDING_START_MAX_CHARS = 116;

/** The tail the landing line prints after the sentence: the link and the tag. */
const LANDING_TAIL = ` (${LANDING_ONE_LIST_LINK_TEXT}) 자체 계산`;

type SurfaceName = (id: SurfaceId) => string;

type StartedEntry = BrandStart & { startWeek: string };

function isStarted(start: BrandStart): start is StartedEntry {
  return start.startWeek !== null;
}

function hasArrival(start: BrandStart): start is StartedEntry {
  return isStarted(start) && start.arrivalUrls.length > 0;
}

function compareWeeksDesc(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? 1 : -1;
}

export interface LandingStart {
  entityId: string;
  /** The sentence without the link and the tag. */
  sentence: string;
  /** The question page with the brand picked: the lead row's own link. */
  href: string;
  /** The block's rows the sentence counts, in row order. */
  urls: string[];
  /** The tag those rows carry. */
  tag: string;
}

interface LeadBrandRef {
  entityId: string;
  name: string;
  href: string;
}

function startSentence(
  name: string,
  surface: string,
  start: StartedEntry,
  pages: number | null,
): string {
  const count = pages === null ? '' : ` ${String(pages)}곳`;
  return `${withTopic(name)} ${withSubject(surface)} ${String(start.weeksAnswered)}주 중 ${shortDate(start.startWeek)} 주에 처음 꼽았고, 이름이 나온 인용 글${count}도 같은 AI가 그 주에 처음 인용했어요`;
}

function fits(sentence: string): boolean {
  return graphemeCount(`${sentence}${LANDING_TAIL}`) <= LANDING_START_MAX_CHARS;
}

/**
 * The landing line for one chip's lead brands, about rows of the block under it only: null when no
 * lead brand has a start whose arrival pages include one of `rowUrls`, or no such sentence fits.
 * Choice: the latest start, then the lead brands' order, then panel order. Over the budget the page
 * count goes first, then the next choice.
 */
export function landingStartSentence(
  lead: readonly LeadBrandRef[],
  brandSupport: readonly Pick<BrandSupport, 'entityId' | 'starts'>[],
  surfaceName: SurfaceName,
  rowUrls: readonly string[],
): LandingStart | null {
  const candidates = lead.flatMap((brand, index) => {
    const support = brandSupport.find((item) => item.entityId === brand.entityId);
    return (support?.starts ?? []).filter(hasArrival).flatMap((start) => {
      const urls = rowUrls.filter((url) => start.arrivalUrls.includes(url));
      return urls.length === 0 ? [] : [{ brand, start, urls, index }];
    });
  });
  const ordered = candidates.toSorted(
    (a, b) => compareWeeksDesc(a.start.startWeek, b.start.startWeek) || a.index - b.index,
  );
  for (const { brand, start, urls } of ordered) {
    const surface = surfaceName(start.surfaceId);
    const sentence = [
      startSentence(brand.name, surface, start, urls.length),
      startSentence(brand.name, surface, start, null),
    ].find(fits);
    if (sentence === undefined) continue;
    return {
      entityId: brand.entityId,
      sentence,
      href: brand.href,
      urls,
      tag: arrivalTag(brand.name, start, surfaceName),
    };
  }
  return null;
}

/** The landing line's whole visible text, link and tag included. */
export function landingStartText(start: Pick<LandingStart, 'sentence'>): string {
  return `${start.sentence}${LANDING_TAIL}`;
}

function startedPart(start: StartedEntry, surface: string): string {
  const when = `${String(start.weeksAnswered)}주 중 처음 꼽힌 주 · ${surface} ${shortDate(start.startWeek)} 주`;
  return start.arrivalUrls.length > 0
    ? `${when} · 이름이 나온 글 ${String(start.arrivalUrls.length)}곳도 같은 AI가 그 주에 처음 인용`
    : when;
}

function groupHead(start: BrandStart): string {
  return start.weeksNamed === start.weeksAnswered
    ? `${String(start.weeksAnswered)}주 내내 꼽음`
    : `${String(start.weeksAnswered)}주 중 ${String(start.weeksNamed)}주 꼽음`;
}

/**
 * The line under a brand row's "말한 AI" line, or null when no service that named the brand
 * answered the question in every kept week. Starts are one part per service; the other services
 * share a part with every service of the same count. Parts keep panel order.
 */
export function brandSinceLine(
  starts: readonly BrandStart[] | undefined,
  surfaceName: SurfaceName,
): string | null {
  const parts: { head: string; surfaces: string[] }[] = [];
  for (const start of starts ?? []) {
    const surface = surfaceName(start.surfaceId);
    if (isStarted(start)) {
      parts.push({ head: startedPart(start, surface), surfaces: [] });
      continue;
    }
    const head = groupHead(start);
    const group = parts.find((part) => part.head === head && part.surfaces.length > 0);
    if (group === undefined) parts.push({ head, surfaces: [surface] });
    else group.surfaces.push(surface);
  }
  if (parts.length === 0) return null;
  return parts
    .map((part) =>
      part.surfaces.length === 0 ? part.head : `${part.head} · ${part.surfaces.join(', ')}`,
    )
    .join(' / ');
}

/** "씰리 (Sealy) · 네이버 AI 브리핑이 12월 13일 주에 처음 인용 · 그 주에 처음 꼽음". */
export function arrivalTag(name: string, start: StartedEntry, surfaceName: SurfaceName): string {
  return `${name} · ${withSubject(surfaceName(start.surfaceId))} ${shortDate(start.startWeek)} 주에 처음 인용 · 그 주에 처음 꼽음`;
}

interface BrandStarts {
  name: string;
  starts?: readonly BrandStart[] | undefined;
}

/**
 * The tag of one page row, or null when the page did not arrive with any of `brands`: the first
 * brand in the given order whose start lists the page, and its first such service in panel order.
 */
export function arrivalTagFor(
  url: string,
  brands: readonly BrandStarts[],
  surfaceName: SurfaceName,
): string | null {
  for (const brand of brands) {
    const start = (brand.starts ?? []).find(
      (entry): entry is StartedEntry => hasArrival(entry) && entry.arrivalUrls.includes(url),
    );
    if (start !== undefined) return arrivalTag(brand.name, start, surfaceName);
  }
  return null;
}

/**
 * Every tag a page carries in one service's list of cited pages: one per brand, in the given
 * order, whose start by that service lists any of `urls` (the cited address and its page's).
 */
export function answerArrivalTags(
  urls: readonly string[],
  surfaceId: SurfaceId,
  brands: readonly BrandStarts[],
  surfaceName: SurfaceName,
): string[] {
  return brands.flatMap((brand) => {
    const start = (brand.starts ?? []).find(
      (entry): entry is StartedEntry =>
        entry.surfaceId === surfaceId &&
        hasArrival(entry) &&
        urls.some((url) => entry.arrivalUrls.includes(url)),
    );
    return start === undefined ? [] : [arrivalTag(brand.name, start, surfaceName)];
  });
}
