/*
 * Copy for the answers that name a company next to the answers that cite its own site: the landing
 * line of a chip, the line on the company's brand row and the edition totals of the method page.
 * Only two counts and the verbs 인용했고 / 없었어요 are said; why the two go together is not.
 */
import type { OwnCitedRow, OwnCitedTotals, QuestionLabel } from '@contracts/types.ts';
import { groupedCount } from './agreement-view.ts';
import { withSubject } from './copy.ts';
import { graphemeCount, matchesChip } from './landing-result.ts';
import { LANDING_ONE_LIST_LINK_TEXT, LANDING_ONE_LIST_MAX_CHARS } from './one-list-view.ts';
import { brandKeyOf } from './question-top.ts';

/** Fewer answers than this on either side make a pattern that one answer could be. */
export const OWN_CITED_MIN_ANSWERS = 5;
export const OWN_CITED_ANCHOR = 'own-cited';
export const OWN_CITED_PATH = `/about/#${OWN_CITED_ANCHOR}`;
export const OWN_CITED_TITLE = '자기 사이트를 인용한 답변';

/**
 * Whether the company's name came only with its own site: in at least five answers that cite it,
 * in no answer that does not, with at least five such answers, and once in the edition week.
 */
export function onlyWithOwnSite(row: OwnCitedRow): boolean {
  return (
    row.both >= OWN_CITED_MIN_ANSWERS &&
    row.namedOnly === 0 &&
    row.neither >= OWN_CITED_MIN_ANSWERS &&
    row.bothNow >= 1
  );
}

/** A passing row with its question, the company's shown name and the weeks it spans. */
export interface OwnCitedPick {
  question: Pick<QuestionLabel, 'questionSlug' | 'questionText' | 'brandSupport'>;
  row: OwnCitedRow;
  name: string;
  weeks: number;
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** The passing rows of one question whose company has a brand row there, by entity id. */
export function questionOwnCited(
  question: Pick<QuestionLabel, 'questionSlug' | 'questionText' | 'brandSupport' | 'ownCited'>,
): OwnCitedPick[] {
  const own = question.ownCited;
  if (own === undefined) return [];
  return own.rows.flatMap((row) => {
    const brand = question.brandSupport.find((item) => item.entityId === row.entityId);
    if (brand === undefined || !onlyWithOwnSite(row)) return [];
    return [{ question, row, name: brand.nameKo, weeks: own.weeks }];
  });
}

/**
 * The row a landing chip shows: among the passing rows of the category's questions about the
 * chip's short name, the one with the most answers citing the company site, then question slug,
 * then entity id.
 */
export function chipOwnCited(
  questions: readonly QuestionLabel[],
  categoryKey: string,
): OwnCitedPick | undefined {
  return questions
    .filter(
      (label) => label.categoryKey === categoryKey && matchesChip(categoryKey, label.questionText),
    )
    .flatMap(questionOwnCited)
    .toSorted(
      (a, b) =>
        b.row.both - a.row.both ||
        compareText(a.question.questionSlug, b.question.questionSlug) ||
        compareText(a.row.entityId, b.row.entityId),
    )[0];
}

/** The question page with the company's brand row picked. */
export function ownCitedHref(pick: OwnCitedPick): string {
  return `/q/${pick.question.questionSlug}/#b=${brandKeyOf(pick.question.brandSupport, pick.row.entityId)}`;
}

const LANDING_TAIL = ` (${LANDING_ONE_LIST_LINK_TEXT}) 자체 계산`;

function namedLead(pick: OwnCitedPick): string {
  return `'${pick.question.questionText}'에 ${String(pick.weeks)}주간 ${withSubject(pick.name)} 나온 답변 ${String(pick.row.both)}개 모두 ${pick.name} 사이트를 인용했`;
}

/** "'질문'에 8주간 삼분의일이 나온 답변 18개 모두 삼분의일 사이트를 인용했고 인용 안 한 29개엔 없었어요". */
function fullLead(pick: OwnCitedPick): string {
  return `${namedLead(pick)}고 인용 안 한 ${String(pick.row.neither)}개엔 없었어요`;
}

function shortLead(pick: OwnCitedPick): string {
  return `${namedLead(pick)}어요`;
}

/** The landing's own-site line for a chip: its sentence and the brand row link. */
export interface LandingOwnCited {
  pick: OwnCitedPick;
  lead: string;
  href: string;
}

/**
 * The landing line within the one-list line's length: the full sentence, else without the count of
 * answers not citing the site, else null so the slot keeps its other line.
 */
export function landingOwnCitedLine(pick: OwnCitedPick | undefined): LandingOwnCited | null {
  if (pick === undefined) return null;
  const lead = [fullLead(pick), shortLead(pick)].find(
    (candidate) => graphemeCount(`${candidate}${LANDING_TAIL}`) <= LANDING_ONE_LIST_MAX_CHARS,
  );
  return lead === undefined ? null : { pick, lead, href: ownCitedHref(pick) };
}

/** The line's whole visible text, link and tag included. */
export function landingOwnCitedText(line: Pick<LandingOwnCited, 'lead'>): string {
  return `${line.lead}${LANDING_TAIL}`;
}

/** The landing title when the first chip shows the line, without the site name. */
export function landingOwnCitedTitle(pick: OwnCitedPick): string {
  return `한 질문에 ${String(pick.weeks)}주간 ${withSubject(pick.name)} 나온 AI 답변 ${String(pick.row.both)}개, 모두 ${pick.name} 사이트를 인용했어요`;
}

/** Landing descriptions, longest first, for `fitDescription`. */
export function landingOwnCitedDescriptions(pick: OwnCitedPick): string[] {
  return [
    `${fullLead(pick)}(자체 계산). 출처: GenRank.com`,
    `${shortLead(pick)}(자체 계산). 출처: GenRank.com`,
  ];
}

/**
 * The line under the company's count on its brand row, without the tag that links the method;
 * null unless the row passes.
 */
export function brandOwnCitedLine(
  pick: Pick<OwnCitedPick, 'row' | 'name' | 'weeks'>,
): string | null {
  const { row, name, weeks } = pick;
  if (!onlyWithOwnSite(row)) return null;
  return `${String(weeks)}주간 ${withSubject(name)} 나온 답변 ${String(row.both)}개 모두 ${name} 사이트(${row.host})를 인용 · 인용 안 한 답변 ${String(row.neither)}개엔 없음`;
}

/** The method page's edition totals. */
export function aboutOwnCitedTotals(totals: OwnCitedTotals, editionDate: string): string {
  const cited = totals.both + totals.citedOnly;
  const notCited = totals.namedOnly + totals.neither;
  return `${editionDate} 에디션까지 ${String(totals.weeks)}주: 회사 사이트를 인용한 답변 ${groupedCount(cited)}개 중 ${groupedCount(totals.both)}개에 그 회사 이름이 나왔고, 인용하지 않은 답변 ${groupedCount(notCited)}개 중에서는 ${groupedCount(totals.namedOnly)}개였어요 (자체 계산).`;
}

/** The method page's paragraphs before the totals. */
export const OWN_CITED_METHOD: readonly string[] = [
  'GenRank.com 브랜드 정보에 적힌 웹사이트 주소와 답변이 인용한 주소를 견줘요. 그 주소이거나 그 아래 주소면 회사 사이트로 봐요. 여러 회사가 함께 쓰는 포털이나 블로그 주소는 빼요.',
  '같은 질문에 지금의 AI 서비스들이 저장된 주마다 한 답변을, 그 회사 이름이 나왔는지와 그 회사 사이트를 인용했는지로 나눠 세요. 이름은 GenRank.com 목록과 답변 글 양쪽에서 찾고, 인용은 GenRank.com 목록에 있는 주소만 봐요. 한 답변에 회사가 여럿이면 회사마다 한 번씩 세요. 아래 합계는 한 질문에서 회사 이름과 그 회사 사이트 인용이 한 번이라도 함께 나온 질문과 회사만 더하고, 출처를 달지 않은 답변은 인용하지 않은 답변으로 세요.',
  '회사가 자기 사이트에 글을 쓰는 건 흔한 일이고, 왜 함께 나오는지는 말하지 않아요. 첫 화면과 질문 페이지에는 이름이 나온 답변이 다섯 개 이상이고 모두 회사 사이트를 인용했으며, 인용하지 않은 답변도 다섯 개 이상이고 이번 에디션에도 함께 나온 경우만 보여 줘요.',
];
