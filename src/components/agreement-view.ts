/*
 * The agreement figure and its copy: for one question, which brand the most AI services named
 * (GenRank's per-answer brand list) and how many of the pages they cited were cited by two or more
 * of them (our calculation). One row per answering service in panel order, never ranked; one tick
 * per cited page. Shared pages take reserved slots at the left of every row, so a join between
 * two rows citing the same page is a vertical line through slots that are empty in the rows
 * between them. The copy states the two counts and draws no conclusion from them.
 */
import type {
  AgreementTotals,
  AuditSource,
  QuestionAgreement,
  QuestionLabel,
  Surface,
  SurfaceId,
} from '@contracts/types.ts';
import { surfaceLabel } from './audit-data.ts';
import { citedTitle } from './cited-title.ts';
import { withObject, withSubject } from './copy.ts';
import { labelRowName } from './label-view.ts';
import { hasZeroCheck, type ZeroCheck } from './shared-zero-checks.ts';

/** Above this many shared pages the figure draws no joins and the key states the count. */
export const AGREE_JOIN_LIMIT = 6;

/** The link from the landing's source line to the question page's block. */
export const AGREE_PAGES_LINK = 'AI별 인용 페이지';
export const AGREE_ANCHOR = 'agreement';
export const AGREE_DERIVED_NOTE = '브랜드는 GenRank 목록, 페이지 수는 자체 계산';
/** The tick's key, read as "눈금 하나는 페이지 한 곳"; under 376px only its unit stays. */
export const AGREE_TICK_LEAD = '눈금 하나는';
export const AGREE_TICK_NOTE = '페이지 한 곳';
export const AGREE_JOIN_NOTE = '함께 인용한 페이지';

const NATIVE_COUNTS = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열'];

/** "다섯 곳" for services: native numerals up to ten, digits after. */
export function servicesCount(count: number): string {
  return `${NATIVE_COUNTS[count] ?? String(count)} 곳`;
}

/** Counts of four digits and more are grouped with commas, as Korean prose writes them. */
export function groupedCount(count: number): string {
  return count.toLocaleString('en-US');
}

/**
 * The edition-wide base rate for the landing's edition block. The page total is summed question by
 * question, so a page cited under two questions counts twice; the sentence says so, and the
 * shared count (a lower bound, so never a flat zero) is counted within each question the same way.
 */
export function editionAgreementLine(questions: number, totals: AgreementTotals): string {
  const lead = `질문 ${String(questions)}개에서 각각 센 인용한 페이지를 모두 더하면 ${groupedCount(totals.pages)}곳이고, 그중 같은 질문에서 AI 두 곳 이상이 함께 인용한 페이지`;
  const shared = totals.sharedPages.k;
  return shared === 0
    ? `${lead}는 찾지 못했어요.`
    : `${lead}가 최소 ${groupedCount(shared)}곳이에요.`;
}

/** The base rate in fewer words, for a search-result description beside the first chip's line. */
export function editionAgreementShort(totals: AgreementTotals): string {
  const lead = `질문마다 센 인용 페이지를 더하면 ${groupedCount(totals.pages)}곳, 그중 같은 질문에서 함께 인용한 페이지`;
  const shared = totals.sharedPages.k;
  return shared === 0
    ? `${lead}는 찾지 못했어요.`
    : `${lead} 최소 ${groupedCount(shared)}곳이에요.`;
}

type AgreementLabel = Pick<QuestionLabel, 'week' | 'questionSlug' | 'agreement'>;

/** How the shared count reads, by the lower-bound rule: a flat zero only with a hand check. */
export type SharedState =
  { kind: 'some'; pages: number } | { kind: 'checked_zero' } | { kind: 'not_found' };

export function sharedState(
  label: AgreementLabel & { agreement: QuestionAgreement },
  checks: readonly ZeroCheck[],
): SharedState {
  const { sharedPages, possibleTwinPages, pages } = label.agreement;
  if (sharedPages.k > 0) return { kind: 'some', pages: sharedPages.k };
  const isChecked =
    possibleTwinPages === 0 &&
    hasZeroCheck(checks, { week: label.week, questionSlug: label.questionSlug, pages });
  return isChecked ? { kind: 'checked_zero' } : { kind: 'not_found' };
}

/**
 * Who named which brand: "AI 다섯 곳이 에이스침대를 말했어요." The lead brand and every tied brand
 * are named; when the tied brands are named by different sets of services, "각각" says so.
 */
export function brandClause(
  agreement: Pick<QuestionAgreement, 'brand' | 'surfaces' | 'tiedBrands' | 'rows'>,
): string {
  const names = [agreement.brand, ...agreement.tiedBrands].map((brand) => brand.nameKo);
  const object = withObject(names.join('·'));
  const count = agreement.surfaces.length;
  const sameSet = agreement.tiedBrands.every(
    (brand) => brand.surfaces.join(' ') === agreement.surfaces.join(' '),
  );
  const all = count === agreement.rows.length ? ' 모두' : '';
  if (!sameSet) return `${object} 각각 AI ${servicesCount(count)}이 말했어요.`;
  return `AI ${servicesCount(count)}이${all} ${object} 말했어요.`;
}

/** "AI 두 곳 이상이 함께 인용한 페이지는 0곳이에요" and its lower-bound forms. */
export function sharedClause(state: SharedState): string {
  const lead = 'AI 두 곳 이상이 함께 인용한 페이지는';
  if (state.kind === 'some') return `${lead} 최소 ${String(state.pages)}곳이에요.`;
  if (state.kind === 'checked_zero') return `${lead} 0곳이에요.`;
  return `${lead} 찾지 못했어요.`;
}

/** The figure's sentence: the brand clause, then the pages and the shared count. */
export function agreementSentence(
  agreement: QuestionAgreement,
  state: SharedState,
): { brand: string; pages: string } {
  const pages =
    agreement.pages === 0
      ? '인용한 페이지는 없어요.'
      : `인용한 페이지 ${groupedCount(agreement.pages)}곳 중 ${sharedClause(state)}`;
  return { brand: brandClause(agreement), pages };
}

/** One line for a card or a category page: the sentence without a break. */
export function agreementLine(agreement: QuestionAgreement, state: SharedState): string {
  const sentence = agreementSentence(agreement, state);
  return `${sentence.brand} ${sentence.pages}`;
}

/**
 * The landing's one agreement sentence under the disclosure evidence: "AI 다섯 곳이 에이스침대를
 * 말했지만, 두 곳 이상이 함께 인용한 페이지는 0곳이에요." The page count is left to the figure
 * further down, so the sentence stays short enough to keep the action row in the first screen.
 */
export function agreementShortLine(
  agreement: Pick<QuestionAgreement, 'brand' | 'surfaces' | 'tiedBrands' | 'rows' | 'pages'>,
  state: SharedState,
): string {
  const brand = brandClause(agreement).replace(/했어요\.$/u, '');
  if (agreement.pages === 0) return `${brand}했지만, 인용한 페이지는 없어요.`;
  const shared = sharedClause(state).replace(/^AI /u, '');
  return state.kind === 'some' ? `${brand}했고, ${shared}` : `${brand}했지만, ${shared}`;
}

function sharedTail(lead: string, state: SharedState): string {
  if (state.kind === 'some') return `${lead} 최소 ${String(state.pages)}곳`;
  if (state.kind === 'checked_zero') return `${lead} 0곳`;
  return `${lead}는 찾지 못함`;
}

/**
 * The landing's page title: "매트리스 질문에서 AI 다섯 곳이 에이스침대를 말했어요 · 인용한 페이지
 * 41곳 중 함께 인용한 페이지 0곳". The chip's short name stands for the question, whose own text
 * is too long for a title beside the two counts.
 */
export function agreementTitle(
  subject: string,
  agreement: QuestionAgreement,
  state: SharedState,
): string {
  const brand = brandClause(agreement).replace(/\.$/u, '');
  const pages = sharedTail(
    `인용한 페이지 ${groupedCount(agreement.pages)}곳 중 함께 인용한 페이지`,
    state,
  );
  return `${subject} 질문에서 ${brand} · ${pages}`;
}

/**
 * The sentence in two short lines for a share card: "AI 다섯 곳이 에이스침대를 말했어요" and
 * "인용한 페이지 41곳 중 AI 두 곳 이상이 함께 인용한 페이지 0곳".
 */
export function agreementCardLines(agreement: QuestionAgreement, state: SharedState): string[] {
  const brand = brandClause(agreement).replace(/\.$/u, '');
  const pages = sharedTail(
    `인용한 페이지 ${groupedCount(agreement.pages)}곳 중 AI 두 곳 이상이 함께 인용한 페이지`,
    state,
  );
  return [brand, pages];
}

export interface AgreeKeyPart {
  kind: 'tick' | 'disclosed' | 'join' | 'shared';
  /** Words before `text` that narrow phones drop, so the key keeps one line with its unit. */
  lead: string | null;
  text: string;
}

/**
 * The key under the rows: the tick, the disclosed count beside its filled tick (a lower bound,
 * never printed as 0곳), and the join when the figure draws one, or the shared count when it has
 * too many shared pages to draw.
 */
export function agreeKey(agreement: QuestionAgreement, drawsJoins: boolean): AgreeKeyPart[] {
  const disclosed = agreement.disclosedPages.k;
  const shared = agreement.sharedPages.k;
  return [
    { kind: 'tick', lead: AGREE_TICK_LEAD, text: AGREE_TICK_NOTE },
    {
      kind: 'disclosed',
      lead: null,
      text:
        disclosed === 0 ? '협찬·제휴 표시 찾지 못함' : `협찬·제휴 표시 최소 ${String(disclosed)}곳`,
    },
    ...(drawsJoins ? [{ kind: 'join' as const, lead: null, text: AGREE_JOIN_NOTE }] : []),
    ...(!drawsJoins && shared > 0
      ? [
          {
            kind: 'shared' as const,
            lead: null,
            text: `${AGREE_JOIN_NOTE} 최소 ${String(shared)}곳`,
          },
        ]
      : []),
  ];
}

export interface AgreeTick {
  row: number;
  col: number;
  isDisclosed: boolean;
  isShared: boolean;
}

/** A line between two rows citing the page of the slot `col`. */
export interface AgreeJoin {
  col: number;
  fromRow: number;
  toRow: number;
}

export interface AgreePage {
  url: string;
  title: string;
  domain: string;
  classWord: string;
  isDisclosed: boolean;
  /** How many services cited this page; 1 when only this row did. */
  citedBy: number;
}

export interface AgreeRow {
  surfaceId: SurfaceId;
  ai: string;
  namesBrand: boolean;
  /**
   * The agreed brand, with the tied brands the row names ("공단기·해커스공무원"), when the row names
   * it; else the row's first-named brand, else null.
   */
  brand: string | null;
  /** The brand GenRank lists first for this answer, when it is not a brand the row shows. */
  firstBrand: string | null;
  pages: AgreePage[];
  disclosed: number;
  shared: number;
  /** The row read aloud, since the ticks are drawn for sight only. */
  spoken: string;
}

export interface AgreeFigure {
  rows: AgreeRow[];
  /** Tick slots in the widest row. */
  columns: number;
  ticks: AgreeTick[];
  joins: AgreeJoin[];
  drawsJoins: boolean;
  /** Distinct pages cited by two or more rows, as the figure counts them. */
  sharedPages: number;
}

/** The source a row's cited URL belongs to, by its URL or one of its twins. */
function sourceIndexOf(sources: readonly Pick<AuditSource, 'url' | 'twinUrls'>[]) {
  const byUrl = new Map<string, number>();
  sources.forEach((source, index) => {
    byUrl.set(source.url, index);
    for (const twin of source.twinUrls) byUrl.set(twin, index);
  });
  return (url: string): string => {
    const index = byUrl.get(url);
    return index === undefined ? `url:${url}` : `source:${String(index)}`;
  };
}

function spokenRow(row: Omit<AgreeRow, 'spoken'>, agreed: string): string {
  const said = row.namesBrand
    ? `${withObject(row.brand ?? agreed)} 말함`
    : `${withObject(agreed)} 말하지 않음`;
  const first = row.firstBrand === null ? '' : `, 먼저 말한 브랜드 ${row.firstBrand}`;
  if (row.pages.length === 0) return `${said}${first}. 인용한 페이지 없음.`;
  const disclosed = row.disclosed === 0 ? '' : `, 최소 ${String(row.disclosed)}곳에 협찬·제휴 표시`;
  const shared =
    row.shared === 0 ? '' : `, 다른 AI와 함께 인용한 페이지 최소 ${String(row.shared)}곳`;
  return `${said}${first}. 인용한 페이지 ${String(row.pages.length)}곳${disclosed}${shared}.`;
}

/** The rows, ticks and joins of one question's figure. */
export function agreeFigure(
  label: Pick<QuestionLabel, 'sources'> & { agreement: QuestionAgreement },
  surfaces: readonly Surface[],
): AgreeFigure {
  const { agreement, sources } = label;
  const keyOf = sourceIndexOf(sources);
  const sourceOf = new Map<string, AuditSource>();
  for (const source of sources) {
    sourceOf.set(keyOf(source.url), source);
  }
  const rowKeys = agreement.rows.map((row) => [...new Set(row.pages.map((p) => keyOf(p.url)))]);
  const citing = new Map<string, number[]>();
  rowKeys.forEach((keys, rowIndex) => {
    for (const key of keys) citing.set(key, [...(citing.get(key) ?? []), rowIndex]);
  });
  const sharedKeys = [...citing.entries()]
    .filter(([, rows]) => rows.length > 1)
    .map(([key]) => key);
  const drawsJoins = sharedKeys.length > 0 && sharedKeys.length <= AGREE_JOIN_LIMIT;
  const slotOf = new Map(drawsJoins ? sharedKeys.map((key, index) => [key, index]) : []);
  const reserved = slotOf.size;

  const ticks: AgreeTick[] = [];
  const rows = agreement.rows.map((row, rowIndex): AgreeRow => {
    const keys = rowKeys[rowIndex] ?? [];
    let next = reserved;
    for (const key of keys) {
      const source = sourceOf.get(key);
      const slot = slotOf.get(key);
      const col = slot ?? next;
      if (slot === undefined) next += 1;
      ticks.push({
        row: rowIndex,
        col,
        isDisclosed: source?.labelClass === 'disclosed',
        isShared: (citing.get(key)?.length ?? 0) > 1,
      });
    }
    const pages = keys.map((key): AgreePage => {
      const source = sourceOf.get(key);
      const url = row.pages.find((page) => keyOf(page.url) === key)?.url ?? '';
      const labelClass =
        source?.labelClass ?? row.pages.find((p) => p.url === url)?.labelClass ?? 'not_checked';
      return {
        url,
        title: citedTitle(source?.title) ?? source?.domain ?? url,
        domain: source?.domain ?? url,
        classWord: labelRowName(labelClass),
        isDisclosed: labelClass === 'disclosed',
        citedBy: citing.get(key)?.length ?? 1,
      };
    });
    // A row that names the agreed brand also shows the tied brands it names, so every brand the
    // sentence names is in the rows that count it.
    const named = row.namesBrand
      ? [
          agreement.brand,
          ...agreement.tiedBrands.filter((brand) => brand.surfaces.includes(row.surfaceId)),
        ]
      : [];
    const firstBrand =
      row.firstBrand !== null &&
      row.firstBrand.entityId !== agreement.brand.entityId &&
      !named.some((brand) => brand.entityId === row.firstBrand?.entityId)
        ? row.firstBrand.nameKo
        : null;
    const view = {
      surfaceId: row.surfaceId,
      ai: surfaceLabel(surfaces, row.surfaceId),
      namesBrand: row.namesBrand,
      brand: row.namesBrand
        ? named.map((brand) => brand.nameKo).join('·')
        : (row.firstBrand?.nameKo ?? null),
      firstBrand,
      pages,
      disclosed: pages.filter((page) => page.isDisclosed).length,
      shared: pages.filter((page) => page.citedBy > 1).length,
    };
    return { ...view, spoken: spokenRow(view, agreement.brand.nameKo) };
  });

  const joins: AgreeJoin[] = drawsJoins
    ? sharedKeys.flatMap((key) => {
        const citingRows = citing.get(key) ?? [];
        const col = slotOf.get(key) ?? 0;
        return citingRows
          .slice(1)
          .map((toRow, index) => ({ col, fromRow: citingRows[index] ?? toRow, toRow }));
      })
    : [];
  const columns = Math.max(1, ...ticks.map((tick) => tick.col + 1));
  return { rows, columns, ticks, joins, drawsJoins, sharedPages: sharedKeys.length };
}

/**
 * The heading of one service's page list on the question page: the page count, then the brand the
 * answer named first when that is not the agreed brand, printed once.
 */
export function agreeListHeading(row: Pick<AgreeRow, 'ai' | 'pages' | 'firstBrand'>): {
  pages: string;
  firstBrand: string | null;
} {
  return {
    pages:
      row.pages.length === 0
        ? `${row.ai} 답변에는 인용한 페이지가 없어요`
        : `${withSubject(row.ai)} 인용한 페이지 ${String(row.pages.length)}곳`,
    firstBrand: row.firstBrand === null ? null : `먼저 말한 브랜드 ${row.firstBrand}`,
  };
}
