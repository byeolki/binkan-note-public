/*
 * The words for "지난 에디션 이름, 이번에도?": the count line under the landing's buttons, what
 * watching promises, the confirmation after a press, and each watched brand's state after a new
 * edition. The two brands each get their own state; nothing here compares or orders them.
 * Browser-safe: type-only imports from the contracts.
 */
import type { KeptNames, QuestionLabel } from '@contracts/types.ts';
import { editionLabelFor, withSubject } from './copy.ts';
import { isFinalEdition } from './edition-age.ts';
import {
  MAX_WATCH_BRANDS,
  MAX_WATCH_NAME_CHARS,
  idKey,
  watchReason,
  type BrandState,
  type QuestionNames,
} from './watch.ts';

export const KEPT_ANCHOR = 'kept';
/** Kept in step with ABOUT_PATH in site-data.ts, which is build-time only. */
export const KEPT_HREF = `/about/#${KEPT_ANCHOR}`;
export const KEPT_TITLE = '지난 에디션 이름, 이번에도?';
export const DERIVED_NOTE = '자체 계산';

function shortDate(week: string): string {
  const [, month = '', day = ''] = week.split('-');
  return `${String(Number(month))}월 ${String(Number(day))}일`;
}

/**
 * "12월 13일에 꼽힌 이름 34개 중 16개가 이번엔 없어요", or the all-found form; null without a
 * previous edition or when it named nothing.
 */
export function keptLine(kept: KeptNames | null | undefined): string | null {
  if (kept === undefined || kept === null || kept.count.n === 0) return null;
  const { n, k } = kept.count;
  const day = shortDate(kept.previousWeek);
  return n === k
    ? `${day}에 꼽힌 이름 ${String(n)}개가 이번에도 모두 나와요`
    : `${day}에 꼽힌 이름 ${String(n)}개 중 ${String(n - k)}개가 이번엔 없어요`;
}

/**
 * Whether the landing offers watching on `week`: every watch line promises a later edition, so the
 * final edition, after which collection stops, offers none.
 */
export function offersWatch(week: string, finalWeek: string | null): boolean {
  return !isFinalEdition(week, finalWeek);
}

/**
 * What a press will tell and on which edition, naming the result's brands, since the brand block
 * sits behind a disclosure and "두 브랜드" alone would have no referent on the screen.
 */
export function watchPromise(names: readonly string[], nextEdition: string): string {
  if (names.length === 0) return watchReason(nextEdition, false);
  return `지켜보면 ${shortDate(nextEdition)} 에디션에도 ${namesSubject(names)} 꼽히는지 첫 화면 맨 위에 알려 줘요`;
}

/** "씰리 (Sealy), 여백 에센셜 매트리스가": the names in stored order, the particle after the last. */
function namesSubject(names: readonly string[]): string {
  return withSubject(names.join(', '));
}

/** The landing line after a press; without brands, the confirmation from before brands. */
export function watchOnLine(names: readonly string[], nextEdition: string): string {
  if (names.length === 0) return watchReason(nextEdition, true);
  return `지켜보는 중 · ${namesSubject(names)} 다음 에디션에도 꼽히는지 첫 화면 맨 위에 알려 줘요 · 이 기기에만 저장`;
}

/** The question page's sentence after a press, with the same names. */
export function questionWatchOnLine(names: readonly string[], nextEdition: string): string {
  if (names.length === 0) {
    return `지켜보는 중이에요. ${shortDate(nextEdition)} 새 에디션에서 바뀌면 첫 화면에 알려 줘요. 이 기기에만 저장돼요.`;
  }
  return `지켜보는 중이에요. ${namesSubject(names)} 다음 에디션에도 꼽히는지 첫 화면 맨 위에 알려 줘요. 이 기기에만 저장돼요.`;
}

/**
 * The edition's names per question slug, for the landing's watch strip. A listed brand's merged
 * and same-name ids carry its service count too, so a watch stored under one of them reads it as
 * listed; an id standing for two listed brands takes the larger count.
 *
 * @throws Error when two ids of one question map to the same key, since a watched brand could then
 *   read another brand's state.
 */
export function watchNames(
  labels: readonly Pick<
    QuestionLabel,
    'questionSlug' | 'brandSupport' | 'namesInTextOnly' | 'otherListIds'
  >[],
): Record<string, QuestionNames> {
  return Object.fromEntries(
    labels.map((label) => {
      const others = label.otherListIds ?? {};
      const listedCounts = new Map<string, number>();
      for (const brand of label.brandSupport) {
        listedCounts.set(brand.entityId, brand.namedBy.length);
      }
      for (const brand of label.brandSupport) {
        for (const other of others[brand.entityId] ?? []) {
          listedCounts.set(other, Math.max(listedCounts.get(other) ?? 0, brand.namedBy.length));
        }
      }
      const textOnly = (label.namesInTextOnly ?? []).filter((id) => !listedCounts.has(id));
      const ids = new Set([...listedCounts.keys(), ...textOnly]);
      if (new Set([...ids].map(idKey)).size !== ids.size) {
        throw new Error(`two entity ids of ${label.questionSlug} share one watch key`);
      }
      const listed = Object.fromEntries(
        [...listedCounts].map(([id, services]) => [idKey(id), services]),
      );
      return [label.questionSlug, { l: listed, t: textOnly.map(idKey) } satisfies QuestionNames];
    }),
  );
}

export function brandStateText(state: BrandState): string {
  if (state.state === 'listed')
    return `${state.name} 이번에도 꼽힘 (AI ${String(state.services)}곳)`;
  if (state.state === 'text') return `${state.name} 답변 글에만 나옴`;
  return `${state.name} 이 이름으로는 없음`;
}

/** The strip row's text before its question link, once a new edition has the brands' states. */
export function brandsRowText(week: string, states: readonly BrandState[]): string {
  return [
    '지켜보는 질문',
    `${shortDate(week)} 에디션`,
    ...states.map(brandStateText),
    DERIVED_NOTE,
  ].join(' · ');
}

/** The strip row's text in the edition the brands were watched in. */
export function waitingBrandsRowText(names: readonly string[]): string {
  return `지켜보는 질문 · ${names.join(', ')} · 다음 에디션에 다시 알려 줘요`;
}

/** The strip's closing line once a row shows brand states: the states read GenRank data. */
export function watchSourceLine(week: string): string {
  return `출처: GenRank.com · ${editionLabelFor(week)}`;
}

/** The two brands a watch button stores, as its data attribute carries them. */
export function watchBrandsAttr(brands: readonly { entityId: string; name: string }[]): string {
  return JSON.stringify(
    brands
      .slice(0, MAX_WATCH_BRANDS)
      .map((brand) => [brand.entityId, brand.name.slice(0, MAX_WATCH_NAME_CHARS)]),
  );
}
