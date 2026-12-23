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
} from '@contracts/types.ts';
import { answerEvidence, orderedCategories } from './audit-data.ts';
import { disclosureView, type DisclosureLine } from './disclosure-view.ts';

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

/** The category's question with the most disclosed cited pages; ties by slug. */
export function defaultQuestion(
  audit: Pick<SiteAudit, 'questions'>,
  categoryKey: string,
): QuestionLabel | undefined {
  return audit.questions
    .filter((label) => label.categoryKey === categoryKey)
    .toSorted((a, b) => b.counts.disclosedPages.k - a.counts.disclosedPages.k || bySlug(a, b))[0];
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

/** Answers the toggle acts on: a struck sentence or a struck answer. */
export function struckAnswers(label: Pick<QuestionLabel, 'answers'>): number {
  return label.answers.filter(
    (answer) =>
      answer.strike !== null || answer.sentences.some((sentence) => sentence.strike !== null),
  ).length;
}

/** How many separate steps "결제 전에 할 일" holds: each lead item, then the closing group. */
export function toDoSteps(label: Pick<QuestionLabel, 'beforePaying'>): number {
  const lead = new Set(
    label.beforePaying
      .map((item) => item.kind)
      .filter((kind) =>
        ['rival_page', 'toggle', 'disclosed_pair', 'most_cited_pages'].includes(kind),
      ),
  );
  return lead.size + 1;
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

const MINIMUM_COUNT = (k: number): string => `최소 ${String(k)}개`;

/**
 * The change of one question from the previous edition, in the words of the watch strip, or null
 * when it did not change by the site's changed-question rule.
 */
export function watchChangeText(audit: SiteAudit, label: QuestionLabel): string | null {
  const entry = audit.changedQuestions.find((item) => item.questionSlug === label.questionSlug);
  if (entry === undefined || label.previous === null || !questionChanged(entry.deltas)) return null;
  const { previous, counts } = label;
  if (entry.deltas.disclosedPages !== 0) {
    return `표시 페이지 ${MINIMUM_COUNT(previous.disclosedPages.k)} → ${MINIMUM_COUNT(counts.disclosedPages.k)}`;
  }
  if (entry.deltas.answersCitingDisclosed !== 0) {
    return `표시 페이지를 인용한 답변 ${MINIMUM_COUNT(previous.answersCitingDisclosed.k)} → ${MINIMUM_COUNT(counts.answersCitingDisclosed.k)}`;
  }
  if (entry.deltas.pairs !== 0) {
    return `표시 페이지와 거의 같은 문장 ${MINIMUM_COUNT(previous.pairs.k)} → ${MINIMUM_COUNT(counts.pairs.k)}`;
  }
  return `새로 인용된 표시 페이지 ${MINIMUM_COUNT(entry.deltas.newDisclosedPages.k)}`;
}
