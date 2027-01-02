/*
 * What the landing's first screen gives as the reason to open it again, in the line over the
 * pinned action bar's buttons, and the strip row that keeps that promise on the next visit.
 *
 * Before the final edition the reason is the watch: a later edition will be built, so the line can
 * say that it shows what changed. On the final edition no later edition comes, so the line names
 * none and promises no change. The reason left is the visitor's own record on this device (the
 * questions they looked into come back in the strip under the label sheet) and their next purchase, which
 * another of the questions may cover. Where storage refuses writes no record is kept, so the line
 * says that instead of promising one. Browser-safe: no build-time imports.
 */
import { isFinalEdition } from './edition-age.ts';

export type ReturnMode = 'watch' | 'final';

export interface ReturnLine {
  mode: ReturnMode;
  /** The line with scripts on, which every control behind the promise needs. */
  text: string;
  /** The line without scripts, which promises only what the static page itself holds. */
  noscriptText: string;
}

export interface ReturnLineInput {
  week: string;
  nextEdition: string;
  finalWeek: string | null;
  isStorageOpen: boolean;
}

/** The second bar button on the final edition, where the watch button stood before it. */
export const RETURN_FINAL_ACTION = '다른 질문 찾기';

function monthDay(week: string): string {
  const [, month = '', day = ''] = week.split('-');
  return `${String(Number(month))}월 ${String(Number(day))}일`;
}

/**
 * The edition the watch line names: the next one, but never past the final edition, which is the
 * last a watch can be answered in.
 */
function watchedEdition(nextEdition: string, finalWeek: string | null): string {
  return finalWeek !== null && nextEdition > finalWeek ? finalWeek : nextEdition;
}

/** The bar line for the edition on screen. */
export function returnLine({
  week,
  nextEdition,
  finalWeek,
  isStorageOpen,
}: ReturnLineInput): ReturnLine {
  if (finalWeek !== null && isFinalEdition(week, finalWeek)) {
    const last = `${monthDay(finalWeek)} 에디션이 마지막이에요`;
    return {
      mode: 'final',
      text: isStorageOpen
        ? `${last}. 찾아본 질문은 이 브라우저에 남아 다시 열면 성분표 아래에 보여요.`
        : `${last}. 이 브라우저는 저장이 막혀 있어 기록이 남지 않아요.`,
      noscriptText: last,
    };
  }
  const next = monthDay(watchedEdition(nextEdition, finalWeek));
  return {
    mode: 'watch',
    text: `지켜보면 ${next} 에디션에서 바뀌었는지 성분표 아래에 보여 줘요`,
    noscriptText: `다음 에디션 ${next}`,
  };
}

export interface RecordCounts {
  /** Pages marked 찾았어요 after a trip, in the edition on screen. */
  found: number;
  /** Pages marked 못 찾았어요 after a trip, in the edition on screen. */
  notFound: number;
  /** Pages marked 표시 봤어요 in the check. */
  seenSaw: number;
  /** Pages marked 표시 못 봤어요 in the check. */
  seenNone: number;
}

/**
 * "내 기록 · 찾은 표시 2곳 · 못 찾은 표시 1곳": the strip row's text over its question link, plain
 * counts of the visitor's own presses with zero parts left out. Nothing here compares the counts
 * or turns them into a score.
 */
export function recordRowText({ found, notFound, seenSaw, seenNone }: RecordCounts): string {
  const parts: [number, string][] = [
    [found, '찾은 표시'],
    [notFound, '못 찾은 표시'],
    [seenSaw, '표시 본 곳'],
    [seenNone, '표시 못 본 곳'],
  ];
  return [
    '내 기록',
    ...parts.filter(([count]) => count > 0).map(([count, name]) => `${name} ${String(count)}곳`),
  ].join(' · ');
}

/** Whether a record row has anything to say. */
export function hasRecord(counts: RecordCounts): boolean {
  return counts.found + counts.notFound + counts.seenSaw + counts.seenNone > 0;
}
