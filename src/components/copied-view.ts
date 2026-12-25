/*
 * The /copied/ page: every near-copy pair of the edition whose page carries a visible 협찬·제휴
 * disclosure, gathered from the question labels in one list. Pairs are listed as measured, most
 * similar first; the service is part of each pair's data and is never totalled or ranked.
 */
import { COPIED_PAIR_MIN_JACCARD } from '@contracts/types.ts';
import type { CopiedPair, QuestionLabel, SiteAudit } from '@contracts/types.ts';
import { detectDisclosures } from '../analysis/audit/disclosures.ts';
import { questionLabelPath } from './routes.ts';
import { disclosureView } from './disclosure-view.ts';
import { compactQuote, disclosureText, plainQuote } from './landing-result.ts';
import { TOGGLE_LABEL, pairsCount } from './label-copy.ts';

export const COPIED_PATH = '/copied/';
export const COPIED_TITLE = '협찬 표시가 있는 글과 거의 같은 AI 답변 문장';
export const COPIED_LINK = `${COPIED_TITLE} 모아 보기`;
/** The crumb, shorter than the title it sits above so the header keeps one line on a phone. */
export const COPIED_CRUMB = '거의 같은 답변 문장';
/** The label before each answer sentence; the service is named in the row's meta line. */
export const COPIED_ANSWER_LABEL = 'AI 답변';
/** The card kicker: what the page compares, since the card header already names the edition. */
export const COPIED_KICKER = 'AI 답변과 인용 페이지 비교';
/** The square card's footnote, which gives the similarity its scale. */
export const COPIED_SIMILARITY_NOTE = '유사도는 자체 계산이에요. 1이면 두 문장이 글자까지 같아요.';
/** Above this length the page's first sentence would fill a row, so the compact form is shown. */
const DISCLOSURE_SENTENCE_MAX_CHARS = 120;

const METHOD_LEAD =
  '답변 문장과 그 답변이 인용한 페이지의 문장을 글자 3개 단위로 비교해, 겹치는 비율이';
/** The method line, as the question page's pairs section words it. */
export const COPIED_METHOD = `${METHOD_LEAD} ${String(COPIED_PAIR_MIN_JACCARD)} 이상인 쌍이에요. 1이면 두 문장이 글자까지 같아요.`;
/** The same method for an edition with no pair to point at. */
export const COPIED_METHOD_NONE = `${METHOD_LEAD} ${String(COPIED_PAIR_MIN_JACCARD)} 이상이면 거의 같은 문장으로 봐요.`;
/** Says the line is this site's mark, kept only where the question page strikes the same sentence. */
export const COPIED_STRIKE_KEY = `줄은 이 성분표가 그은 표시예요. 답변에서 지워진 문장이 아니고, 질문 페이지에서 ‘${TOGGLE_LABEL}’를 켜면 줄이 그어지는 문장이에요.`;
/** The two cautions the landing comparison and the question page carry beside a pair. */
const PAIR_CAUTIONS = [
  '표시는 이 페이지의 것이고, 문장에 나온 브랜드의 협찬이라는 뜻은 아니에요.',
  '거의 같다는 것은 글자가 비슷하다는 뜻이에요. 누가 누구를 따라 썼는지는 말하지 않아요.',
] as const;
/** Each row names its service; this says that is not a ranking, as /about#pairs does. */
export const COPIED_SERVICE_NOTE =
  '쌍마다 답변한 AI 서비스를 적었어요. 서비스마다 답변 길이와 인용 수가 달라서, 어느 서비스의 답변인지로 서비스의 좋고 나쁨을 말할 수 없어요.';
/** Why every count here is a lower bound, as /changes/ words it. */
export const COPIED_FLOOR_NOTE =
  '읽지 못한 페이지와 이미지로만 된 표시는 세지 못해서 모든 수는 최소값이에요.';

/**
 * A disclosure line as a row shows it. Only a quote line is the page's own words; a banner link
 * line is this site's description of a link, so it is never shown in quote marks.
 */
export interface CopiedDisclosure {
  text: string;
  isQuote: boolean;
}

/** One pair on a disclosed page, with what the list shows beside it. */
export interface CopiedEntry {
  pair: CopiedPair;
  questionSlug: string;
  questionText: string;
  questionPath: string;
  genrankUrl: string;
  /** The cited page's host, as the question page's source list names it. */
  domain: string;
  /** The page's first disclosure line, shortened to its disclosing sentences; null when it has none. */
  disclosure: CopiedDisclosure | null;
  /** Whether the question page strikes this answer sentence when '협찬 빼고 보기' is on. */
  isStruck: boolean;
}

const SENTENCE = /.+?[.!?。]+(?=\s|$)|.+$/gsu;
const graphemes = new Intl.Segmenter('ko', { granularity: 'grapheme' });

/**
 * The shortest run of the disclosure's leading sentences that still holds a disclosure, by the
 * same detector the audit used, so a row never quotes a lead-in sentence ("…정리해드립니다.") or a
 * stub ("1.", "Ver.") as the page's disclosure. Leading pictographs and enclosing marks are dropped
 * as on the landing; a run too long for a row falls back to the landing's compact form.
 */
export function disclosureSentence(text: string): string {
  const plain = plainQuote(text);
  const sentences = plain.match(SENTENCE) ?? [plain];
  let prefix = '';
  for (const sentence of sentences) {
    prefix = `${prefix}${sentence}`.trim();
    if (detectDisclosures(prefix, '').length > 0) break;
  }
  const length = Array.from(graphemes.segment(prefix)).length;
  return length > DISCLOSURE_SENTENCE_MAX_CHARS ? compactQuote(text) : prefix;
}

/*
 * The derive only warns when a pair matches no answer sentence, and such a sentence is not struck
 * on the question page, so the list draws its line only where the question page draws one.
 */
function isStruckOnQuestionPage(label: QuestionLabel, pair: CopiedPair): boolean {
  return label.answers.some(
    (answer) =>
      answer.surfaceId === pair.surfaceId &&
      answer.sentences.some(
        (sentence) =>
          sentence.pairIds.includes(pair.id) &&
          (sentence.strike !== null || answer.strike !== null),
      ),
  );
}

function entryOf(label: QuestionLabel, pair: CopiedPair): CopiedEntry {
  const source = label.sources.find((item) => item.url === pair.url);
  const line = source === undefined ? undefined : disclosureView(source.disclosures).lines[0];
  return {
    pair,
    questionSlug: label.questionSlug,
    questionText: label.questionText,
    questionPath: questionLabelPath(label.questionSlug),
    genrankUrl: label.genrankUrl,
    domain: source?.domain ?? (URL.canParse(pair.url) ? new URL(pair.url).hostname : pair.url),
    disclosure:
      line === undefined
        ? null
        : { text: disclosureSentence(disclosureText(line)), isQuote: line.kind === 'quote' },
    isStruck: isStruckOnQuestionPage(label, pair),
  };
}

/**
 * Every pair whose page carries a visible disclosure, most similar first; equal similarities
 * follow the question slug, then the label's own pair order, so the list is the same every build.
 */
export function disclosedPairEntries(audit: Pick<SiteAudit, 'questions'>): CopiedEntry[] {
  const entries = audit.questions.flatMap((label) =>
    label.pairs
      .filter((pair) => pair.pageDisclosed)
      .map((pair, order) => ({ entry: entryOf(label, pair), order })),
  );
  return entries
    .sort(
      (a, b) =>
        b.entry.pair.jaccard - a.entry.pair.jaccard ||
        a.entry.questionSlug.localeCompare(b.entry.questionSlug) ||
        a.order - b.order,
    )
    .map(({ entry }) => entry);
}

/** How many questions the entries come from. */
export function copiedQuestionCount(entries: readonly CopiedEntry[]): number {
  return new Set(entries.map((entry) => entry.questionSlug)).size;
}

/** The count sentence on top of the page; the zero state says plainly that none were found. */
export function copiedLede(editionLabel: string, entries: readonly CopiedEntry[]): string {
  if (entries.length === 0) {
    return `${editionLabel}의 AI 답변에서는 협찬·제휴 표시가 있는 인용 페이지의 문장과 거의 같은 답변 문장을 찾지 못했어요.`;
  }
  return `${editionLabel}의 AI 답변에서, 협찬·제휴 표시가 있는 인용 페이지의 문장과 거의 같은 답변 문장을 ${pairsCount(entries.length)} 찾았어요. 질문 ${String(copiedQuestionCount(entries))}개에서 나왔고, 유사도가 높은 순이에요.`;
}

/** The cautions read before the list: the strike key first when a row is struck, the service last. */
export function copiedCautions(entries: readonly CopiedEntry[]): string[] {
  const strike = entries.some((entry) => entry.isStruck) ? [COPIED_STRIKE_KEY] : [];
  return [...strike, ...PAIR_CAUTIONS, COPIED_SERVICE_NOTE];
}

/** The landing's link, count inside; with no pair it states the zero instead of inviting a look. */
export function copiedLandingLink(pairs: number): string {
  return pairs === 0
    ? `${COPIED_TITLE}: 이번 에디션은 0쌍`
    : `${COPIED_TITLE} ${pairsCount(pairs)} 모아 보기`;
}

/** One question's row on the square card: its text, its pairs and its highest similarity. */
export interface CopiedQuestionRow {
  questionText: string;
  pairs: number;
  topSimilarity: string;
}

/** The entries by question, in the order of each question's most similar pair. */
export function copiedQuestionRows(entries: readonly CopiedEntry[]): CopiedQuestionRow[] {
  const rows = new Map<string, { questionText: string; pairs: number; top: number }>();
  for (const entry of entries) {
    const row = rows.get(entry.questionSlug);
    if (row === undefined) {
      rows.set(entry.questionSlug, {
        questionText: entry.questionText,
        pairs: 1,
        top: entry.pair.jaccard,
      });
    } else {
      rows.set(entry.questionSlug, { ...row, pairs: row.pairs + 1 });
    }
  }
  return [...rows.values()].map((row) => ({
    questionText: row.questionText,
    pairs: row.pairs,
    topSimilarity: similarityText(row.top),
  }));
}

export function similarityText(jaccard: number): string {
  return jaccard.toFixed(2);
}

/** The strongest pair in one sentence, by its question and similarity; no answer text. */
export function strongestPairLine(entry: CopiedEntry): string {
  return `가장 비슷한 쌍은 「${entry.questionText}」 질문에서 나왔어요(유사도 ${similarityText(entry.pair.jaccard)}).`;
}

/** The shorter form, for a card or description without room for the question text. */
export function strongestPairShort(entry: CopiedEntry): string {
  return `가장 비슷한 쌍의 유사도: ${similarityText(entry.pair.jaccard)}.`;
}

/** The card's strongest-pair lead, with the scale a reader of the card alone needs. */
export function strongestPairCardLine(entry: CopiedEntry): string {
  return `가장 비슷한 쌍은 「${entry.questionText}」 질문에서 나왔어요(유사도 ${similarityText(entry.pair.jaccard)}, 1이면 같은 문장).`;
}

/** The card's shorter form, when the question text leaves the lead too long. */
export function strongestPairCardShort(entry: CopiedEntry): string {
  return `가장 비슷한 쌍의 유사도: ${similarityText(entry.pair.jaccard)} (1이면 같은 문장).`;
}
