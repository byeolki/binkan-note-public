/*
 * How the top of a question page reads, pure over the derived audit: the change from the previous
 * edition, the brand count lines with the brand picker, and "결제 전에 할 일" grouped into steps.
 * Every count that unread pages or a missed brand spelling could raise reads "최소"; a zero stays
 * plain only when every cited page was read.
 */
import type {
  AuditSource,
  BeforePayingItem,
  BrandSupport,
  ChangedQuestion,
  CopiedPair,
  Count,
  LabelCounts,
  QuestionCounts,
  QuestionLabel,
  SurfaceId,
  ToggleEffect,
} from '@contracts/types.ts';
import { reAskLink } from './audit-data.ts';
import { MINIMUM, shortDate } from './label-copy.ts';
import { unreadPages } from './label-view.ts';
import { strikeTarget, toDoSteps } from './landing-result.ts';

export { MAX_PICKED_BRANDS } from './question-pick.ts';

/** "최소 k{unit}" where unread pages could raise k; a zero with every page read stays exact. */
export function floorCount(k: number, unread: number, unit: string): string {
  return k === 0 && unread === 0 ? `0${unit}` : `${MINIMUM} ${String(k)}${unit}`;
}

/** One count of the change block: the value in both editions, or one value and "그대로". */
export interface ChangeRow {
  key: 'disclosedPages' | 'answersCitingDisclosed' | 'pairs';
  name: string;
  before: string;
  after: string;
  isSame: boolean;
  /** Disclosed pages found this edition that were not disclosed pages of it before. */
  newlyFound: number | null;
}

export interface QuestionChange {
  previousWeek: string;
  week: string;
  nextEdition: string;
  rows: ChangeRow[];
  /** The one line phones show: both edition labels and the disclosed pages in each. */
  summary: string;
  /** Pages that could not be read in each edition, shown when either is above zero. */
  unread: { before: number; after: number } | null;
}

type Edition = QuestionCounts & Pick<LabelCounts, 'rows'>;

function countText(key: ChangeRow['key'], count: Count, unread: number): string {
  if (key === 'disclosedPages') return floorCount(count.k, unread, '곳');
  if (key === 'pairs') return floorCount(count.k, unread, '쌍');
  return `${String(count.n)}개 중 ${floorCount(count.k, unread, '개')}`;
}

const CHANGE_ROWS: readonly { key: ChangeRow['key']; name: string }[] = [
  { key: 'disclosedPages', name: '표시가 있는 인용 페이지' },
  { key: 'answersCitingDisclosed', name: '표시 페이지를 인용한 답변' },
  { key: 'pairs', name: '표시가 있는 페이지와 거의 같은 문장' },
];

/** The change of one question from the previous edition, or null when no earlier edition has it. */
export function questionChange(
  label: Pick<QuestionLabel, 'week' | 'counts' | 'rows' | 'previous'>,
  changed: Pick<ChangedQuestion, 'deltas'> | undefined,
  nextEdition: string,
): QuestionChange | null {
  const { previous } = label;
  if (previous === null) return null;
  const now: Edition = { ...label.counts, rows: label.rows };
  const unreadBefore = unreadPages(previous.rows);
  const unreadAfter = unreadPages(now.rows);
  const rows = CHANGE_ROWS.map(({ key, name }) => {
    const before = countText(key, previous[key], unreadBefore);
    const after = countText(key, now[key], unreadAfter);
    const newlyFound =
      key === 'disclosedPages' && changed !== undefined && changed.deltas.newDisclosedPages.k > 0
        ? changed.deltas.newDisclosedPages.k
        : null;
    return { key, name, before, after, isSame: before === after, newlyFound };
  });
  const pages = rows[0];
  const summary =
    pages === undefined
      ? ''
      : `${shortDate(previous.week)} → ${shortDate(label.week)} 에디션 · 표시 페이지 ${
          pages.isSame ? `${pages.after}, 그대로` : `${pages.before} → ${pages.after}`
        }`;
  return {
    previousWeek: previous.week,
    week: label.week,
    nextEdition,
    rows,
    summary,
    unread: unreadBefore + unreadAfter === 0 ? null : { before: unreadBefore, after: unreadAfter },
  };
}

/** One brand of the question as its count line shows it. */
export interface BrandLine {
  entityId: string;
  /** Short key for the URL hash and storage; unique within the question. */
  key: string;
  name: string;
  genrankUrl: string;
  /** The brand's own page on this site, when one is built for the question's category. */
  sitePath: string | null;
  namedBy: SurfaceId[];
  /** Named by two or more AI services, or carrying the flagged sentence: shown before the fold. */
  isLead: boolean;
  counts: BrandSupport['counts'];
  /** The brand count line: N first with "최소", the parts that add up to N, never U inside N. */
  countLine: string;
  /** Unread pages, outside N; null when every cited page of the naming answers was read. */
  unreadLine: string | null;
  /** The flagged sentence, only on rows where every naming page is disclosed or the brand's own. */
  flag: string | null;
  /** Sponsorship lines of disclosed pages that carry the brand's name. */
  namedInDisclosure: string[];
}

export const FLAG_DISCLAIMER = '표시가 이 브랜드의 협찬이라는 뜻은 아니에요.';

function brandCountLine(counts: BrandSupport['counts']): string {
  const parts = [
    `이 브랜드 이름이 나온 인용 페이지 ${MINIMUM} ${String(counts.named)}곳`,
    `협찬·제휴 표시 있음 ${MINIMUM} ${String(counts.disclosed)}`,
    `이 브랜드 쪽 ${String(counts.own)}`,
    ...(counts.otherBrand > 0 ? [`다른 브랜드 쪽 ${String(counts.otherBrand)}`] : []),
    `글자 표시 못 찾음 ${String(counts.noTextLabel)}`,
  ];
  return parts.join(' · ');
}

/**
 * The flagged sentence. It speaks of read pages only and puts the unread ones aside, since a page
 * that could not be read may name the brand without a label.
 */
function flagSentence(
  counts: Pick<BrandSupport['counts'], 'named' | 'notRead'>,
  names: { subject: string; owner: string },
): string {
  const unread = counts.notRead > 0 ? ` (읽지 못한 ${String(counts.notRead)}곳 제외)` : '';
  return `읽은 인용 페이지 가운데 ${names.subject} 이름이 나온 ${String(counts.named)}곳 모두 협찬·제휴 표시가 있거나 ${names.owner} 쪽 페이지였어요${unread}.`;
}

const ON_ITS_ROW = { subject: '이 브랜드', owner: '이 브랜드' };

const KEY_LENGTH = 8;

function brandKeys(brands: readonly BrandSupport[]): Map<string, string> {
  const short = (id: string): string => id.replace(/-/gu, '').slice(0, KEY_LENGTH).toLowerCase();
  const taken = new Map<string, number>();
  for (const brand of brands)
    taken.set(short(brand.entityId), (taken.get(short(brand.entityId)) ?? 0) + 1);
  return new Map(
    brands.map((brand) => {
      const key = short(brand.entityId);
      return [brand.entityId, (taken.get(key) ?? 0) > 1 ? brand.entityId.toLowerCase() : key];
    }),
  );
}

/**
 * Every brand of the question in contract order. `sitePathOf` gives this site's page of the brand
 * in the question's category, or null when none is built.
 */
export function brandLines(
  label: Pick<QuestionLabel, 'brandSupport' | 'categoryKey'>,
  sitePathOf: (entityId: string) => string | null,
): BrandLine[] {
  const keys = brandKeys(label.brandSupport);
  return label.brandSupport.map((brand) => ({
    entityId: brand.entityId,
    key: keys.get(brand.entityId) ?? brand.entityId,
    name: brand.nameKo,
    genrankUrl: brand.genrankUrl,
    sitePath: sitePathOf(brand.entityId),
    namedBy: brand.namedBy,
    isLead: brand.namedBy.length >= 2 || brand.allNamingPagesDisclosedOrOwn,
    counts: brand.counts,
    countLine: brandCountLine(brand.counts),
    unreadLine:
      brand.counts.notRead > 0
        ? `읽지 못해 세지 못한 페이지 ${String(brand.counts.notRead)}곳 (위 ${String(brand.counts.named)}곳과 따로)`
        : null,
    flag: brand.allNamingPagesDisclosedOrOwn ? flagSentence(brand.counts, ON_ITS_ROW) : null,
    namedInDisclosure: [
      ...new Set(
        brand.pages.flatMap((page) =>
          page.namedInDisclosure === null ? [] : [page.namedInDisclosure.quote],
        ),
      ),
    ],
  }));
}

/** Brands shown before the fold: the lead ones, or the first two when none leads. */
export const FALLBACK_LEAD_BRANDS = 2;

export function leadBrands(lines: readonly BrandLine[]): { lead: BrandLine[]; rest: BrandLine[] } {
  const leads = lines.filter((line) => line.isLead);
  const lead = leads.length > 0 ? leads : lines.slice(0, FALLBACK_LEAD_BRANDS);
  const shown = new Set(lead.map((line) => line.entityId));
  return { lead, rest: lines.filter((line) => !shown.has(line.entityId)) };
}

/** A brand the rival pages were picked for: its name and the counts of its flagged sentence. */
export interface FlaggedBrand {
  name: string;
  named: number;
  notRead: number;
}

/** One step of "결제 전에 할 일": each lead item kind, then the closing group. */
export type ToDoStep =
  | {
      kind: 'rival_page';
      /** The flagged brands the pages were picked for, with the counts their sentence states. */
      flagged: FlaggedBrand[];
      /** `domain` is the cited page's host when the page is among the question's sources. */
      pages: { url: string; label: string; domain: string | null; rivalNames: string[] }[];
    }
  | { kind: 'toggle'; effect: ToggleEffect; copy: ToggleStepCopy }
  | { kind: 'disclosed_pair'; pair: CopiedPair; number: number; source: AuditSource | undefined }
  | { kind: 'most_cited_pages'; sources: AuditSource[]; notRead: number }
  | {
      kind: 'closing';
      questionText: string;
      reAsk: { label: string; url: string }[];
      /** Read pages with no visible disclosure found, for the in-place filter; empty when none. */
      cleanUrls: string[];
    };

type ItemOf<K extends BeforePayingItem['kind']> = Extract<BeforePayingItem, { kind: K }>;

function itemsOf<K extends BeforePayingItem['kind']>(
  items: readonly BeforePayingItem[],
  kind: K,
): ItemOf<K>[] {
  return items.filter((item): item is ItemOf<K> => item.kind === kind);
}

/**
 * The re-ask links named by where they open (a search page is called a search page), each
 * destination once; a link to an address this site does not know is left out.
 */
function reAskDestinations(items: readonly ItemOf<'re_ask'>[]): { label: string; url: string }[] {
  const byDestination = new Map<string, string>();
  for (const item of items) {
    const link = reAskLink({ surfaceId: item.surfaceId, reAskUrl: item.url });
    if (link === null || link.kind !== 'prefilled' || byDestination.has(link.destination)) continue;
    byDestination.set(link.destination, link.href);
  }
  return [...byDestination].map(([label, url]) => ({ label, url }));
}

/**
 * `beforePaying` grouped into the steps the page numbers, in contract order. Several rival pages
 * make one step, so the count matches the landing's "할 일 N가지" (`toDoSteps`).
 */
export function toDoList(label: QuestionLabel): ToDoStep[] {
  const brandOf = new Map(label.brandSupport.map((brand) => [brand.entityId, brand]));
  const names = (ids: readonly string[]): string[] =>
    ids.flatMap((id) => {
      const brand = brandOf.get(id);
      return brand === undefined ? [] : [brand.nameKo];
    });
  const flaggedBrands = (ids: readonly string[]): FlaggedBrand[] =>
    [...new Set(ids)].flatMap((id) => {
      const brand = brandOf.get(id);
      return brand === undefined
        ? []
        : [{ name: brand.nameKo, named: brand.counts.named, notRead: brand.counts.notRead }];
    });
  const sourceOf = (url: string): AuditSource | undefined =>
    label.sources.find((source) => source.url === url);
  const steps: ToDoStep[] = [];
  const seen = new Set<string>();
  for (const item of label.beforePaying) {
    if (seen.has(item.kind)) continue;
    if (item.kind === 'rival_page') {
      const rivals = itemsOf(label.beforePaying, 'rival_page');
      steps.push({
        kind: 'rival_page',
        flagged: flaggedBrands(rivals.flatMap((rival) => rival.forEntityIds)),
        pages: rivals.map((rival) => ({
          url: rival.url,
          label: rival.label,
          domain: sourceOf(rival.url)?.domain ?? null,
          rivalNames: names(rival.entityIds),
        })),
      });
    } else if (item.kind === 'toggle') {
      steps.push({ kind: 'toggle', effect: item.effect, copy: toggleStepCopy(item.effect) });
    } else if (item.kind === 'disclosed_pair') {
      const index = label.pairs.findIndex((pair) => pair.id === item.pairId);
      const pair = label.pairs[index];
      if (pair !== undefined) {
        steps.push({ kind: 'disclosed_pair', pair, number: index + 1, source: sourceOf(item.url) });
      }
    } else if (item.kind === 'most_cited_pages') {
      steps.push({
        kind: 'most_cited_pages',
        sources: item.urls.flatMap((url) => {
          const source = sourceOf(url);
          return source === undefined ? [] : [source];
        }),
        notRead: item.notRead,
      });
    } else {
      continue;
    }
    seen.add(item.kind);
  }
  steps.push({
    kind: 'closing',
    questionText: itemsOf(label.beforePaying, 'copy_question')[0]?.text ?? label.questionText,
    reAsk: reAskDestinations(itemsOf(label.beforePaying, 're_ask')),
    cleanUrls: itemsOf(label.beforePaying, 'no_disclosure_sources').flatMap((item) => item.urls),
  });
  return steps;
}

/** The number on the "결제 전에 할 일 N가지" button, the same rule as the landing's. */
export function toDoCount(label: Pick<QuestionLabel, 'beforePaying'>): number {
  return toDoSteps(label);
}

/** What the list was built from, in one line under its heading. */
export function toDoFromLine(label: QuestionLabel): string {
  const disclosed = label.counts.disclosedPages;
  const unread = unreadPages(label.rows);
  const parts = [
    `인용 페이지 ${String(disclosed.n)}곳 중 협찬·제휴 표시 ${floorCount(disclosed.k, unread, '곳')}`,
    ...(label.counts.pairs.k > 0
      ? [
          `표시가 있는 페이지와 거의 같은 답변 문장 ${floorCount(label.counts.pairs.k, unread, '쌍')}`,
        ]
      : []),
    `답변에 나온 브랜드 ${String(label.brandSupport.length)}개`,
  ];
  return `이 질문의 결과로 만든 목록이에요: ${parts.join(', ')}.`;
}

/**
 * The rival-page step's opening: the flagged sentence of each brand the pages were picked for,
 * within the same limits as its brand row (read pages only, unread pages put aside).
 */
export function rivalStepLines(flagged: readonly FlaggedBrand[]): string[] {
  return flagged.map((brand) => flagSentence(brand, { subject: brand.name, owner: '그 브랜드' }));
}

/** The '협찬 빼고 보기' step: what to do, and its status before and after the switch is used. */
export interface ToggleStepCopy {
  what: string;
  off: string;
  on: string;
}

/**
 * Built from what the switch does on this question, so it never promises a strike that does not
 * happen: sentences struck, answers struck whole and disclosed pages folded in the source lists,
 * each named only when the question has it.
 */
export function toggleStepCopy(effect: ToggleEffect): ToggleStepCopy {
  const target = strikeTarget(effect);
  const pages = String(effect.pages);
  const hasFold = effect.pages > 0;
  if (target === null && !hasFold) {
    return { what: "이 질문에서는 '협찬 빼고 보기'로 가릴 것이 없어요.", off: '꺼짐', on: '켜짐' };
  }
  if (target === null) {
    return {
      what: `이 질문의 인용 페이지 가운데 협찬·제휴 표시가 있는 ${pages}곳을 답변별 목록에서 접고, 남은 출처로 답변을 다시 읽어 보세요. 이 질문에서는 줄을 긋는 문장이 없어요.`,
      off: `꺼짐 · 켜면 아래 인용 페이지 목록에서 표시가 있는 ${pages}곳이 접혀요`,
      on: `켜짐 · 아래 인용 페이지 목록에서 표시가 있는 ${pages}곳을 접었어요`,
    };
  }
  const reasons = [
    ...(effect.answers > 0
      ? [`인용한 페이지가 모두 협찬·제휴 표시가 있는 답변 ${String(effect.answers)}개 전체`]
      : []),
    ...(effect.sentences > 0
      ? [
          `${effect.answers > 0 ? '다른 답변에서 ' : ''}표시가 있는 페이지와 거의 같은 문장 ${String(effect.sentences)}개`,
        ]
      : []),
  ].join('와 ');
  if (!hasFold) {
    return {
      what: `${reasons}에 줄을 긋고 답변을 다시 읽어 보세요.`,
      off: `꺼짐 · 켜면 아래 ${target}에 줄이 그어져요`,
      on: `켜짐 · 아래 ${target}에 줄을 그었어요`,
    };
  }
  return {
    what: `${reasons}에 줄을 긋고, 인용 페이지 목록에서 협찬·제휴 표시가 있는 ${pages}곳을 접은 뒤 답변을 다시 읽어 보세요.`,
    off: `꺼짐 · 켜면 아래 ${target}에 줄이 그어지고 표시가 있는 인용 페이지 ${pages}곳이 접혀요`,
    on: `켜짐 · 아래 ${target}에 줄을 긋고 표시가 있는 인용 페이지 ${pages}곳을 접었어요`,
  };
}
