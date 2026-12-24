/*
 * How one answer reads on its question page: the margin figure (pages with a visible disclosure
 * among the pages it cited), the one-line ledger of its other findings, and its sentences grouped
 * into paragraphs. Pure over the derived audit.
 */
import { sourcesByCitedUrl } from '@contracts/audit-schemas.ts';
import type { AnswerSentence, AnswerView, AuditSource, QuestionLabel } from '@contracts/types.ts';
import { pageCount } from './label-view.ts';

export type AnswerMargin =
  | { kind: 'no_citations' }
  /** Every cited page was unreachable or not checked: no figure, the blank mark instead. */
  | { kind: 'all_unread'; cited: number }
  | { kind: 'count'; cited: number; disclosed: number; unread: number; figure: string };

function citedSources(label: QuestionLabel, answer: Pick<AnswerView, 'citedUrls'>): AuditSource[] {
  const byUrl = sourcesByCitedUrl(label.sources);
  return answer.citedUrls.flatMap((url) => {
    const source = byUrl.get(url);
    return source === undefined ? [] : [source];
  });
}

const isUnread = (source: AuditSource): boolean =>
  source.labelClass === 'unreachable' || source.labelClass === 'not_checked';

export function answerMargin(
  label: QuestionLabel,
  answer: Pick<AnswerView, 'citedUrls'>,
): AnswerMargin {
  const sources = citedSources(label, answer);
  const cited = answer.citedUrls.length;
  if (cited === 0) return { kind: 'no_citations' };
  const unread = sources.filter(isUnread).length;
  if (unread === cited) return { kind: 'all_unread', cited };
  const disclosed = sources.filter((source) => source.labelClass === 'disclosed').length;
  // A count unread pages could raise reads "최소"; a zero stays plain, as everywhere on the site.
  const figure = pageCount(disclosed, disclosed > 0);
  return { kind: 'count', cited, disclosed, unread, figure };
}

/**
 * The answer's other findings, non-zero only, for its one-line ledger. Every count but the unread
 * one is a lower bound, as on the label, so it reads "최소".
 */
export function answerFindings(label: QuestionLabel, answer: AnswerView): string[] {
  const sources = citedSources(label, answer);
  const count = (predicate: (source: AuditSource) => boolean): number =>
    sources.filter(predicate).length;
  const pairs = answer.sentences.reduce((sum, sentence) => sum + sentence.pairIds.length, 0);
  const items: [number, (n: number) => string][] = [
    [
      count((s) => s.labelClass === 'affiliate_link_only'),
      (n) => `제휴 링크만 ${pageCount(n, true)}`,
    ],
    [count((s) => s.labelClass === 'brand_side'), (n) => `추천된 브랜드 쪽 ${pageCount(n, true)}`],
    [count((s) => s.stale), (n) => `오래된 글 ${pageCount(n, true)}`],
    [count(isUnread), (n) => `읽지 못함 ${String(n)}곳`],
    [pairs, (n) => `거의 같은 문장 ${pageCount(n, true, '쌍')}`],
  ];
  return items.filter(([n]) => n > 0).map(([n, text]) => text(n));
}

export interface SentenceBlock {
  /** `item` is one bullet of the answer's own list; consecutive items render as one list. */
  kind: 'heading' | 'paragraph' | 'item';
  /** Indexes into the answer's sentences. */
  sentences: number[];
}

const SENTENCE_END = /[.!?。…)”"』」]$|[다요죠까네]$/u;
const HEADING_MAX_CHARS = 40;
// The answer's own list shape: numbered or bulleted items ("2. 소재별 특징", "- 메모리폼 …"),
// items that open with a short label ("폼 매트리스 선호: 이케아 …") and lines that end in a colon.
const LIST_ITEM_START = /^(?:\d{1,2}[.)]|[-*•·])\s/u;
const BULLET_START = /^[-*•·]\s+/u;
const LABEL_LEAD = /^[^.!?:：]{1,24}[:：]\s/u;
const LEAD_IN_END = /[:：]$/u;

/**
 * Short lines without a sentence ending ("1. 예산별 대표 모델") are the answer's own headings; they
 * start a new paragraph and stand on their own line. A list item, a labelled item or a line ending
 * in a colon starts a new paragraph too, so the answer keeps its list shape; everything else joins
 * the running paragraph.
 */
export function sentenceBlocks(
  sentences: readonly Pick<AnswerSentence, 'text'>[],
): SentenceBlock[] {
  const blocks: SentenceBlock[] = [];
  sentences.forEach((sentence, index) => {
    const text = sentence.text.trim();
    const isHeading = text.length <= HEADING_MAX_CHARS && !SENTENCE_END.test(text);
    if (isHeading) {
      blocks.push({ kind: 'heading', sentences: [index] });
      return;
    }
    const last = blocks.at(-1);
    if (BULLET_START.test(text)) {
      blocks.push({ kind: 'item', sentences: [index] });
      return;
    }
    const startsBlock = [LIST_ITEM_START, LABEL_LEAD, LEAD_IN_END].some((rule) => rule.test(text));
    if ((last?.kind === 'paragraph' || last?.kind === 'item') && !startsBlock) {
      last.sentences.push(index);
    } else blocks.push({ kind: 'paragraph', sentences: [index] });
  });
  return blocks;
}

/** The bullet marker an answer's list item starts with, which the rendered list draws itself. */
export function withoutBullet(text: string): string {
  return text.replace(BULLET_START, '');
}

/** Sentence blocks grouped for rendering: runs of list items become one list. */
export type BlockGroup =
  | { kind: 'heading' | 'paragraph'; block: SentenceBlock }
  | { kind: 'list'; blocks: SentenceBlock[] };

export function groupBlocks(blocks: readonly SentenceBlock[]): BlockGroup[] {
  const groups: BlockGroup[] = [];
  for (const block of blocks) {
    const last = groups.at(-1);
    if (block.kind !== 'item') groups.push({ kind: block.kind, block });
    else if (last?.kind === 'list') last.blocks.push(block);
    else groups.push({ kind: 'list', blocks: [block] });
  }
  return groups;
}

/**
 * How many leading groups stay open on a phone: the first one, and the one after it when the first
 * is a heading, so the visible part always holds a sentence of the answer.
 */
export function openGroupCount(groups: readonly BlockGroup[]): number {
  if (groups.length <= 1) return groups.length;
  return groups[0]?.kind === 'heading' ? 2 : 1;
}
