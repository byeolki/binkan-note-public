/*
 * What the /status page and the edition banner say about the data behind the site: how old the
 * edition is, which weeks are missing, and what the fetch record (ledger.jsonl, one line per HTTP
 * request the refresh made, retries included) shows about rate limits, server errors and stale
 * answers. The summary functions are pure; `loadLedgerSummary` is the only file read.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { Manifest, WeekStart } from '@contracts/types.ts';
import { FINAL_EDITION_WEEK } from '../config/collection.ts';
import { STALE_AFTER_DAYS, isFinalEdition } from './edition-age.ts';
import type { BuildEnv } from './site-data.ts';

const LEDGER_FILE = 'ledger.jsonl';
const DAY_MS = 86_400_000;
const WEEK_DAYS = 7;
const HTTP_OK_MIN = 200;
const HTTP_OK_MAX = 299;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_SERVICE_UNAVAILABLE = 503;

// Only the fields the summary reads; the ledger lines carry more (params, quota headers).
const LedgerLineSchema = z.object({
  route: z.string(),
  status: z.number().int(),
  errorCode: z.string().nullable(),
  stale: z.boolean(),
  time: z.iso.datetime(),
});
type LedgerLine = z.infer<typeof LedgerLineSchema>;

export interface LedgerSummary {
  requests: number;
  ok: number;
  /** 429 answers; the client waited and asked again. */
  rateLimited: number;
  /** 503 answers; the client backed off and asked again. */
  unavailable: number;
  /** Other non-2xx answers, and requests the client refused to send (status 0). */
  otherErrors: number;
  /** Answers GenRank.com marked stale; they are stored but never seal a week. */
  stale: number;
  firstAt: string;
  lastAt: string;
}

/** Sums the fetch record; null when it holds no line. */
export function summarizeLedger(lines: readonly LedgerLine[]): LedgerSummary | null {
  const first = lines[0];
  if (first === undefined) return null;
  const summary: LedgerSummary = {
    requests: 0,
    ok: 0,
    rateLimited: 0,
    unavailable: 0,
    otherErrors: 0,
    stale: 0,
    firstAt: first.time,
    lastAt: first.time,
  };
  for (const line of lines) {
    summary.requests += 1;
    if (line.status >= HTTP_OK_MIN && line.status <= HTTP_OK_MAX) summary.ok += 1;
    else if (line.status === HTTP_TOO_MANY_REQUESTS) summary.rateLimited += 1;
    else if (line.status === HTTP_SERVICE_UNAVAILABLE) summary.unavailable += 1;
    else summary.otherErrors += 1;
    if (line.stale) summary.stale += 1;
    if (line.time < summary.firstAt) summary.firstAt = line.time;
    if (line.time > summary.lastAt) summary.lastAt = line.time;
  }
  return summary;
}

/**
 * Parses ledger.jsonl text.
 *
 * @throws Error naming the line number when a line is not a valid ledger entry.
 */
export function parseLedger(text: string): LedgerLine[] {
  return text
    .split('\n')
    .map((line, index) => ({ line: line.trim(), number: index + 1 }))
    .filter(({ line }) => line !== '')
    .map(({ line, number }) => {
      try {
        return LedgerLineSchema.parse(JSON.parse(line));
      } catch (error) {
        throw new Error(`${LEDGER_FILE} line ${String(number)} is not a ledger entry`, {
          cause: error,
        });
      }
    });
}

/**
 * The fetch record of a `DATA_DIR` build; null for fixture and `SITE_JSON` builds, which have no
 * store, and for a store without a ledger.
 */
export function loadLedgerSummary(env: BuildEnv): LedgerSummary | null {
  const dataDir = env['DATA_DIR'];
  if (dataDir === undefined || env['SITE_JSON'] !== undefined) return null;
  const path = join(dataDir, LEDGER_FILE);
  if (!existsSync(path)) return null;
  return summarizeLedger(parseLedger(readFileSync(path, 'utf8')));
}

function weekTime(week: WeekStart): number {
  return Date.parse(`${week}T00:00:00Z`);
}

/** Week starts between the first and the latest recorded week that the store does not hold. */
export function missingWeeks(weeks: readonly WeekStart[]): WeekStart[] {
  const sorted = [...weeks].sort();
  const first = sorted[0];
  const last = sorted.at(-1);
  if (first === undefined || last === undefined) return [];
  const held = new Set(sorted);
  const missing: WeekStart[] = [];
  for (let time = weekTime(first); time <= weekTime(last); time += WEEK_DAYS * DAY_MS) {
    const week = new Date(time).toISOString().slice(0, 10);
    if (!held.has(week)) missing.push(week);
  }
  return missing;
}

/** Whole days from the edition's week start to `at`. */
export function editionAgeDays(latestWeek: WeekStart, at: Date): number {
  return Math.floor((at.getTime() - weekTime(latestWeek)) / DAY_MS);
}

/** Past the same day count as the browser's edition age line, so both say "late" together. */
export function isEditionOverdue(latestWeek: WeekStart, at: Date): boolean {
  return editionAgeDays(latestWeek, at) > STALE_AFTER_DAYS;
}

/** The notice about a late edition a page carries; see `editionNotice`. */
export type EditionNotice = 'stale' | 'overdue' | 'ended' | 'band';

/**
 * Which one notice about a late edition a page carries. A build that already knew the edition was
 * behind ('stale': GenRank.com had a newer run; 'overdue': the edition was past the threshold when
 * the site data was made) prints its banner in the HTML, so visitors without scripts see it too;
 * when that edition is `finalWeek`, the banner says collection ended there instead ('ended'). Only
 * a build that knew of neither leaves the visitor's browser to decide ('band'). Two notices with
 * the same meaning never share a screen.
 */
export function editionNotice(
  manifest: Pick<Manifest, 'latestWeek' | 'generatedAt' | 'newerRunAtBuild'>,
  finalWeek: string | null = FINAL_EDITION_WEEK,
): EditionNotice {
  const isBehind =
    manifest.newerRunAtBuild !== null ||
    isEditionOverdue(manifest.latestWeek, new Date(manifest.generatedAt));
  if (isBehind && isFinalEdition(manifest.latestWeek, finalWeek)) return 'ended';
  if (manifest.newerRunAtBuild !== null) return 'stale';
  if (isBehind) return 'overdue';
  return 'band';
}

/** What the /status page says about the edition; see `editionState`. */
export type EditionState = 'sample' | 'stale' | 'overdue' | 'ended' | 'current';

/**
 * The /status edition state. Sample data says so first, since its dates are not a real
 * collection. Live data on `finalWeek` is 'ended' at any age: the setting itself is the fact that
 * no newer edition will come, and the state line is no warning, so unlike the banners it does not
 * wait for the threshold. Otherwise it follows `editionNotice`, so the state line and the page's
 * banner never disagree.
 */
export function editionState(
  manifest: Pick<Manifest, 'dataMode' | 'latestWeek' | 'generatedAt' | 'newerRunAtBuild'>,
  finalWeek: string | null = FINAL_EDITION_WEEK,
): EditionState {
  if (manifest.dataMode === 'sample') return 'sample';
  if (isFinalEdition(manifest.latestWeek, finalWeek)) return 'ended';
  const notice = editionNotice(manifest, finalWeek);
  return notice === 'band' ? 'current' : notice;
}
