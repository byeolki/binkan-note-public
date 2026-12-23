/*
 * The landing's first-screen result: one finished result per purchase category chip, computed from
 * the derived audit only, so every figure the first screen shows is reproduced in a unit test.
 */
import { questionChanged } from '@contracts/audit-schemas.ts';
import type {
  AnswerView,
  AuditSource,
  CategoryAudit,
  CopiedPair,
  Count,
  Headline,
  QuestionLabel,
  SiteAudit,
  ToggleEffect,
} from '@contracts/types.ts';
import { answerEvidence, orderedCategories } from './audit-data.ts';
import { disclosureView, type DisclosureLine } from './disclosure-view.ts';
import { floorCount, shortDate } from './label-copy.ts';

/*
 * Short chip names, so five purchase chips share one row from 360px. Categories outside the map
 * keep their full name.
 */
const CHIP_NAMES: Readonly<Record<string, string>> = {
  'products-home-mattresses': '매트리스',
  'services-education-home-learning': '학습지',
  'services-food': '밀키트',
  'services-education-online': '인강',
  'services-travel-booking': '여행',
};

export interface LandingChip {
  categoryKey: string;
  /** The chip's short name. */
  name: string;
  /** The category's full name, for the chip's title and the result's category line. */
  nameKo: string;
  question: QuestionLabel;
}

function bySlug(a: QuestionLabel, b: QuestionLabel): number {
  return a.questionSlug < b.questionSlug ? -1 : a.questionSlug > b.questionSlug ? 1 : 0;
}

/**
 * The category's question whose result can show a sentence struck in place: the one with the most
 * similar pair on a disclosed page; without such a pair in the category, the one with the most
 * disclosed cited pages. Ties by slug.
 */
export function defaultQuestion(
  audit: Pick<SiteAudit, 'questions'>,
  categoryKey: string,
): QuestionLabel | undefined {
  const inCategory = audit.questions.filter((label) => label.categoryKey === categoryKey);
  const similarity = (label: QuestionLabel): number => bestDisclosedPair(label)?.jaccard ?? -1;
  const withPair = inCategory.filter((label) => bestDisclosedPair(label) !== undefined);
  if (withPair.length > 0) {
    return withPair.toSorted((a, b) => similarity(b) - similarity(a) || bySlug(a, b))[0];
  }
  return inCategory.toSorted(
    (a, b) => b.counts.disclosedPages.k - a.counts.disclosedPages.k || bySlug(a, b),
  )[0];
}

/** What the polite status says when a chip switches the result in place. */
export function chipSaidLine(chip: Pick<LandingChip, 'nameKo' | 'question'>): string {
  return `${chip.nameKo} 질문의 결과를 보여 줘요: ${chip.question.questionText}`;
}

/** One chip per purchase category that has a question, in the headline's category order. */
export function landingChips(audit: SiteAudit): LandingChip[] {
  return orderedCategories(audit)
    .filter((category) => category.purchase)
    .flatMap((category: CategoryAudit) => {
      const question = defaultQuestion(audit, category.categoryKey);
      if (question === undefined) return [];
      return [
        {
          categoryKey: category.categoryKey,
          name: CHIP_NAMES[category.categoryKey] ?? category.nameKo,
          nameKo: category.nameKo,
          question,
        },
      ];
    });
}

/** The most similar pair whose page carries a visible disclosure; the first one on a tie. */
export function bestDisclosedPair(label: Pick<QuestionLabel, 'pairs'>): CopiedPair | undefined {
  let best: CopiedPair | undefined;
  for (const pair of label.pairs) {
    if (pair.pageDisclosed && (best === undefined || pair.jaccard > best.jaccard)) best = pair;
  }
  return best;
}

/** Distinct answer sentences paired with a sentence on a page that carries a visible disclosure. */
export function disclosedSentenceCount(label: Pick<QuestionLabel, 'answers' | 'pairs'>): number {
  const disclosed = new Set(
    label.pairs.filter((pair) => pair.pageDisclosed).map((pair) => pair.id),
  );
  return label.answers
    .flatMap((answer) => answer.sentences)
    .filter((sentence) => sentence.pairIds.some((id) => disclosed.has(id))).length;
}

export interface PairExcerpt {
  pair: CopiedPair;
  answer: AnswerView;
  /** The answer's sentence before the paired one, for context; null at the start. */
  before: string | null;
  sentence: string;
  after: string | null;
  /** Pages the answer cited, and how many of them carry a visible disclosure. */
  evidence: { cited: number; disclosed: number };
  source: AuditSource | undefined;
  /** The page's first disclosure line, shown inside the page column. */
  disclosure: DisclosureLine | undefined;
}

/** The paired sentence inside its answer, with one sentence on each side. */
export function pairExcerpt(label: QuestionLabel, pair: CopiedPair): PairExcerpt | undefined {
  for (const answer of label.answers) {
    if (answer.surfaceId !== pair.surfaceId) continue;
    const index = answer.sentences.findIndex((sentence) => sentence.pairIds.includes(pair.id));
    const sentence = answer.sentences[index];
    if (sentence === undefined) continue;
    const source = label.sources.find((item) => item.url === pair.url);
    return {
      pair,
      answer,
      before: answer.sentences[index - 1]?.text ?? null,
      sentence: sentence.text,
      after: answer.sentences[index + 1]?.text ?? null,
      evidence: answerEvidence(label, answer),
      source,
      disclosure: source === undefined ? undefined : disclosureView(source.disclosures).lines[0],
    };
  }
  return undefined;
}

/*
 * The landing switch strikes only the one sentence it shows. What the same switch does on the
 * question page is stated apart, on toggleEffect's basis: answers struck whole, then sentences in
 * the other answers, so the two numbers never count one sentence twice.
 */
export const SWITCH_OFF_LINE = '켜면 답변 속에서도 이 문장에 줄을 그어요.';
export const SWITCH_ON_LINE = '켰어요. 이 문장에 줄을 그었어요.';

/**
 * What the switch strikes on the question page, e.g. "답변 1개 전체와 다른 답변의 문장 2개", or null
 * when it strikes nothing there.
 */
export function strikeTarget(effect: ToggleEffect): string | null {
  const parts = [
    ...(effect.answers > 0 ? [`답변 ${String(effect.answers)}개 전체`] : []),
    ...(effect.sentences > 0
      ? [`${effect.answers > 0 ? '다른 답변의 ' : '답변 '}문장 ${String(effect.sentences)}개`]
      : []),
  ];
  return parts.length === 0 ? null : parts.join('와 ');
}

/** What '협찬 빼고 보기' strikes on the question page, or null when it strikes nothing there. */
export function questionPageStrikeLine(effect: ToggleEffect): string | null {
  const target = strikeTarget(effect);
  return target === null ? null : `질문 페이지에서는 ${target}에 줄을 그어요.`;
}

/** The question-page effect of the switch for a result without a pair, folded pages included. */
export function questionPageEffectNote(effect: ToggleEffect): string {
  const target = strikeTarget(effect);
  const fold = effect.pages > 0 ? `인용 페이지 ${String(effect.pages)}곳을 접어요.` : null;
  const lead = "질문 페이지에서 '협찬 빼고 보기'를 켜면";
  if (target === null) {
    return fold === null ? "이 질문에서는 '협찬 빼고 보기'로 가릴 것이 없어요." : `${lead} ${fold}`;
  }
  return fold === null
    ? `${lead} ${target}에 줄을 그어요.`
    : `${lead} ${target}에 줄을 긋고 ${fold}`;
}

/**
 * Whether "결제 전에 할 일" opens with the brand step: some brand of the question has a read cited
 * page with no text label found, so the step has a page to point at.
 */
export function hasBrandStep(label: Pick<QuestionLabel, 'brandSupport'>): boolean {
  return label.brandSupport.some((brand) => brand.counts.noTextLabel > 0);
}

/**
 * How many separate steps "결제 전에 할 일" holds: the brand step when there is one, each lead
 * item, then the closing group.
 */
export function toDoSteps(label: Pick<QuestionLabel, 'beforePaying' | 'brandSupport'>): number {
  const lead = new Set(
    label.beforePaying
      .map((item) => item.kind)
      .filter((kind) =>
        ['rival_page', 'toggle', 'disclosed_pair', 'most_cited_pages'].includes(kind),
      ),
  );
  return (hasBrandStep(label) ? 1 : 0) + lead.size + 1;
}

/** Up to two cited pages the result stands on when it has no pair on a disclosed page. */
export interface FallbackPages {
  kind: 'disclosed' | 'most_cited';
  sources: AuditSource[];
  /** Cited pages that could not be read, for the most-cited case. */
  notRead: number;
}

const FALLBACK_LIMIT = 2;

function mostCitedFirst(sources: readonly AuditSource[]): AuditSource[] {
  return sources
    .map((source, index) => ({ source, index }))
    .sort((a, b) => b.source.citedBy.length - a.source.citedBy.length || a.index - b.index)
    .map(({ source }) => source);
}

export function fallbackPages(label: Pick<QuestionLabel, 'sources'>): FallbackPages {
  const disclosed = label.sources.filter((source) => source.labelClass === 'disclosed');
  const notRead = label.sources.filter(
    (source) => source.labelClass === 'unreachable' || source.labelClass === 'not_checked',
  ).length;
  if (disclosed.length > 0) {
    return {
      kind: 'disclosed',
      sources: mostCitedFirst(disclosed).slice(0, FALLBACK_LIMIT),
      notRead,
    };
  }
  const read = label.sources.filter(
    (source) => source.labelClass !== 'unreachable' && source.labelClass !== 'not_checked',
  );
  return { kind: 'most_cited', sources: mostCitedFirst(read).slice(0, FALLBACK_LIMIT), notRead };
}

/** Disclosed cited pages in this edition and, when it exists, the previous one. */
export interface ChangeLine {
  previous: { week: string; disclosedPages: number } | null;
  current: { week: string; disclosedPages: number };
  nextEdition: string;
}

export function changeLine(label: QuestionLabel, nextEdition: string): ChangeLine {
  return {
    previous:
      label.previous === null
        ? null
        : { week: label.previous.week, disclosedPages: label.previous.disclosedPages.k },
    current: { week: label.week, disclosedPages: label.counts.disclosedPages.k },
    nextEdition,
  };
}

export interface SpreadEnd {
  categoryKey: string;
  nameKo: string;
  count: Count;
}

/** The categories with the highest and lowest share of answers citing a disclosed page. */
export function categorySpread(
  headline: Pick<Headline, 'byCategory'>,
): { highest: SpreadEnd; lowest: SpreadEnd } | undefined {
  const counted = headline.byCategory.filter((entry) => entry.count.n > 0);
  if (counted.length < 2) return undefined;
  const share = (entry: SpreadEnd): number => entry.count.k / entry.count.n;
  const pick = (better: (a: number, b: number) => boolean): SpreadEnd =>
    counted.reduce((best, entry) => (better(share(entry), share(best)) ? entry : best));
  const highest = pick((a, b) => a > b);
  const lowest = pick((a, b) => a < b);
  const strip = ({ categoryKey, nameKo, count }: SpreadEnd): SpreadEnd => ({
    categoryKey,
    nameKo,
    count,
  });
  return { highest: strip(highest), lowest: strip(lowest) };
}

/**
 * The change of one question from the previous edition, in the words of the watch strip, or null
 * when it did not change by the site's changed-question rule.
 */
export function watchChangeText(audit: SiteAudit, label: QuestionLabel): string | null {
  const entry = audit.changedQuestions.find((item) => item.questionSlug === label.questionSlug);
  if (entry === undefined || label.previous === null || !questionChanged(entry.deltas)) return null;
  const { previous, counts } = label;
  const before =
    audit.headline.previous === null ? '' : `${shortDate(audit.headline.previous.week)} `;
  const after = `${shortDate(audit.week)} `;
  const pair = (name: string, from: number, to: number, unit: string): string =>
    `${name} ${before}${floorCount(from, unit)} → ${after}${floorCount(to, unit)}`;
  if (entry.deltas.disclosedPages !== 0) {
    return pair('표시 페이지', previous.disclosedPages.k, counts.disclosedPages.k, '곳');
  }
  if (entry.deltas.answersCitingDisclosed !== 0) {
    return pair(
      '표시 페이지를 인용한 답변',
      previous.answersCitingDisclosed.k,
      counts.answersCitingDisclosed.k,
      '개',
    );
  }
  if (entry.deltas.pairs !== 0) {
    return pair('표시 페이지와 거의 같은 문장', previous.pairs.k, counts.pairs.k, '쌍');
  }
  return `${after}새로 인용된 표시 페이지 ${floorCount(entry.deltas.newDisclosedPages.k, '곳')}`;
}

/** The first-screen disclosure quote is cut here; the full line is in the comparison below it. */
export const COMPACT_QUOTE_CHARS = 18;

/**
 * A disclosure line short enough to keep the caption under the struck sentence to two lines on a
 * phone: cut at the last space within the limit (mid-word only when it has none), then '…'.
 */
export function compactQuote(text: string): string {
  const segmenter = new Intl.Segmenter('ko', { granularity: 'grapheme' });
  const chars = Array.from(segmenter.segment(text.trim()), (part) => part.segment);
  if (chars.length <= COMPACT_QUOTE_CHARS) return chars.join('');
  const head = chars.slice(0, COMPACT_QUOTE_CHARS + 1).join('');
  const space = head.lastIndexOf(' ');
  const cut = space > 0 ? head.slice(0, space) : chars.slice(0, COMPACT_QUOTE_CHARS).join('');
  return `${cut.trimEnd()}…`;
}

/** The hash that opens the landing with a chip's result, read by the landing script. */
export const CHIP_HASH_PREFIX = '#c=';

/** The landing address of a chip's scene: the landing itself for the first chip. */
export function landingScenePath(categoryKey: string, isFirst: boolean): string {
  return isFirst ? '/' : `/${CHIP_HASH_PREFIX}${categoryKey}`;
}
