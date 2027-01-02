/*
 * The landing's first plate: an AI answer sentence that is the same as, or almost the same as, a
 * sentence on a page the answer cites, where that page carries a visible 협찬·제휴 disclosure. The
 * pair comes from the first chip's question, so the plate and the label sheet under it are about
 * one purchase; the edition's lead pair (`headline.leadPair`) stands in when that question has
 * none. Only a pair on a disclosed page leads: the plate
 * links the /copied/ list, which holds disclosed pairs only, and its line says the page carries a
 * disclosure. The copy says the sentences are the same, never which way the text travelled.
 */
import { isLeadCandidate } from '@contracts/audit-schemas.ts';
import type { CopiedPair, QuestionLabel, SiteAudit, SurfaceId } from '@contracts/types.ts';
import { similarityText } from './copied-view.ts';
import { pairsCount } from './label-copy.ts';
import { questionLabelPath } from './routes.ts';

/** What the plate shows; `pageSentence` is only drawn when `showsPageSentence` is set. */
export interface LeadPairPlate {
  surfaceName: string;
  questionText: string;
  questionPath: string;
  genrankUrl: string;
  answerSentence: string;
  pageSentence: string;
  /** Whether both sentences read the same, so the copy says "같은" rather than "거의 같은". */
  isSame: boolean;
  /** Whether the page sentence is drawn under the answer sentence (see `isPrefixPair`). */
  showsPageSentence: boolean;
  /**
   * Whether the meta line links the question; off when the label sheet under the plate already
   * names and links the same question.
   */
  linksQuestion: boolean;
  /** The cited page's host, as the question page's source list names it. */
  domain: string;
  /** "유사도 1.00 자체 계산": the similarity is this site's measure, never a GenRank score. */
  similarityNote: string;
  pageLine: string;
  /** The link to every disclosed pair of the edition. */
  allPairsLink: string;
}

/** Spaces and Unicode normalisation do not make two sentences different to a reader. */
function sentenceKey(sentence: string): string {
  return sentence.normalize('NFC').replace(/\s+/gu, ' ').trim();
}

/** The longest cut the plate reads as a bare sentence ending ("입니다", "이에요", "습니다"). */
const MAX_CUT_TAIL_CHARS = 3;

/**
 * A pair where one sentence is the other cut short by a bare ending (after trailing punctuation,
 * at most `MAX_CUT_TAIL_CHARS` with no space or punctuation) reads as one sentence; a longer tail
 * such as a hedge or a negation is a real difference. The second quote would only repeat the
 * first, so the plate prints the answer once and the page line still says "거의 같은", since the
 * two are not identical.
 */
export function isPrefixPair(answerSentence: string, pageSentence: string): boolean {
  const answer = sentenceKey(answerSentence).replace(/[\s\p{P}]+$/u, '');
  const page = sentenceKey(pageSentence).replace(/[\s\p{P}]+$/u, '');
  const isAnswerLonger = answer.length >= page.length;
  const longer = isAnswerLonger ? answer : page;
  const shorter = isAnswerLonger ? page : answer;
  if (shorter.length === 0 || !longer.startsWith(shorter)) return false;
  const tail = longer.slice(shorter.length);
  return tail.length <= MAX_CUT_TAIL_CHARS && !/[\s\p{P}]/u.test(tail);
}

export function pageLineFor(domain: string, isSame: boolean): string {
  const match = isSame ? '같은 문장이' : '거의 같은 문장이';
  return `이 답변이 인용한 ${domain} 글에도 ${match} 있고, 그 글에는 협찬·제휴 표시가 있어요.`;
}

/**
 * The count is of near-same pairs (the /copied/ list's own measure), so the link names them as
 * such even when the pair on the plate is identical.
 */
export function allPairsLinkFor(pairs: number): string {
  return `거의 같은 문장 ${pairsCount(pairs)} 모아 보기`;
}

/**
 * "질문 93개 중 한 답변": the plate's lead-in, so the plate reads as one answer out of the whole
 * edition, and stays true when another chip puts a different purchase under it.
 */
export function plateMetaLead(questionTotal: number): string {
  return `질문 ${String(questionTotal)}개 중 한 답변`;
}

/** The plate's accessible name, which says "거의 같은" whenever the visible line does. */
export function plateLabelFor(isSame: boolean): string {
  const match = isSame ? '같은' : '거의 같은';
  return `협찬·제휴 표시가 있는 글과 ${match} AI 답변 문장`;
}

/**
 * The pair the plate shows for one question: on a disclosed page, with an answer sentence long
 * enough to lead (the edition's lead pair rule), highest similarity, the first one on a tie.
 */
export function questionLeadPair(label: Pick<QuestionLabel, 'pairs'>): CopiedPair | undefined {
  let best: CopiedPair | undefined;
  for (const pair of label.pairs) {
    if (!pair.pageDisclosed || !isLeadCandidate(pair)) continue;
    if (best === undefined || pair.jaccard > best.jaccard) best = pair;
  }
  return best;
}

function plateFor(
  label: Pick<QuestionLabel, 'questionSlug' | 'questionText' | 'genrankUrl' | 'sources'>,
  pair: CopiedPair,
  disclosedPairs: number,
  surfaceName: (id: SurfaceId) => string,
): LeadPairPlate {
  const source = label.sources.find((item) => item.url === pair.url);
  const domain = source?.domain ?? (URL.canParse(pair.url) ? new URL(pair.url).hostname : pair.url);
  const isSame = sentenceKey(pair.answerSentence) === sentenceKey(pair.pageSentence);
  const showsPageSentence = !isSame && !isPrefixPair(pair.answerSentence, pair.pageSentence);
  return {
    surfaceName: surfaceName(pair.surfaceId),
    questionText: label.questionText,
    questionPath: questionLabelPath(label.questionSlug),
    genrankUrl: label.genrankUrl,
    answerSentence: pair.answerSentence,
    pageSentence: pair.pageSentence,
    isSame,
    showsPageSentence,
    linksQuestion: true,
    domain,
    similarityNote: `유사도 ${similarityText(pair.jaccard)} 자체 계산`,
    pageLine: pageLineFor(domain, isSame),
    allPairsLink: allPairsLinkFor(disclosedPairs),
  };
}

/**
 * The plate for the edition's lead pair, or null when there is none, when it is not on a disclosed
 * page, or when the edition counts no disclosed pair to link to.
 */
export function leadPairPlate(
  audit: Pick<SiteAudit, 'headline' | 'questions'>,
  surfaceName: (id: SurfaceId) => string,
): LeadPairPlate | null {
  const lead = audit.headline.leadPair;
  const pairs = audit.headline.pairsOnDisclosedPages.k;
  if (lead === null || !lead.onDisclosedPage || pairs === 0) return null;
  const label = audit.questions.find((question) => question.questionSlug === lead.questionSlug);
  if (label === undefined) return null;
  return plateFor({ ...label, questionText: lead.questionText }, lead.pair, pairs, surfaceName);
}

/**
 * The landing's plate: the best pair of the first chip's question (`questionLeadPair`), or the
 * edition's lead pair plate when there is no chip, that question has no such pair, or the edition
 * counts no disclosed pair to link to. The meta line links the question only when it is not the
 * first chip's, since the label sheet under the plate opens on that question on a plain load.
 */
export function landingPlate(
  audit: Pick<SiteAudit, 'headline' | 'questions'>,
  defaultQuestion: QuestionLabel | undefined,
  surfaceName: (id: SurfaceId) => string,
): LeadPairPlate | null {
  const pairs = audit.headline.pairsOnDisclosedPages.k;
  const pair = defaultQuestion === undefined ? undefined : questionLeadPair(defaultQuestion);
  if (defaultQuestion === undefined || pair === undefined || pairs === 0) {
    const fallback = leadPairPlate(audit, surfaceName);
    if (fallback === null || defaultQuestion === undefined) return fallback;
    const isSheetQuestion =
      fallback.questionPath === questionLabelPath(defaultQuestion.questionSlug);
    return { ...fallback, linksQuestion: !isSheetQuestion };
  }
  return { ...plateFor(defaultQuestion, pair, pairs, surfaceName), linksQuestion: false };
}
