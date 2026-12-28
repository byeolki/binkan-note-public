/*
 * "표시 직접 찾아보기": the cited pages of a question whose disclosure line the visitor can look
 * for themselves, in the order the button offers them, and the sentences the panel shows once they
 * come back. Pure over the derived audit, so every sentence is reproduced in a unit test; the
 * client only fills these texts in and adds the visitor's own time.
 */
import type { AuditSource, QuestionLabel, Surface, WeekStart } from '@contracts/types.ts';
import { surfaceLabel } from './audit-data.ts';
import { ANSWER_WORDS_TERM } from './answer-words.ts';
import { sourceRecord } from './cited-weeks-view.ts';
import { disclosureView } from './disclosure-view.ts';
import {
  bestDisclosedPair,
  compactQuote,
  leadQuote,
  mostCitedFirst,
  pairExcerpt,
  quotedScene,
} from './landing-result.ts';
import { hasSeenButton } from './question-top.ts';

/** How many targets the landing carries per chip; the question page carries all of them. */
export const LANDING_TARGETS = 3;

/** Fewest cited weeks for the weeks sentence; one week is the edition itself. */
const MIN_WEEKS_SENTENCE = 2;

export const FIND_BUTTON = '표시 직접 찾아보기';
/** The act in one sentence, for the landing's description and share card. */
export const FIND_ACT_LINE =
  'AI 답변이 출처로 단 글에서 협찬·제휴 표시를 직접 찾아보고 걸린 시간을 재요.';
export const FIND_ANCHOR = 'find';
export const WORDS_LINK_TEXT = '낱말 목록';
export const VIDEO_HINT = '영상은 설명란에 있을 수 있어요';
export const SCRIPTS_OFF_LINE =
  '스크립트가 꺼져 있어 시간은 재지 못해요. 글을 열어 위 문장을 찾아볼 수 있어요.';

/** The limit paragraph of /about#find; the panel carries its first sentence. */
export function findLimits(shortDate: string): string[] {
  return [
    '걸린 시간은 글을 열고 돌아오기까지의 시간이라 글이 뜨는 시간과 읽은 시간이 들어 있어요.',
    '찾았는지는 누른 그대로 적을 뿐 확인하지 못해요.',
    `문장은 ${shortDate} 에디션에 읽은 것이라 지금 글과 다를 수 있고, 글 어디에 있는지는 기록하지 않았어요.`,
    '이미지로 된 표시는 읽지 못해요.',
    '표시가 있다는 것은 글쓴이가 협찬이나 제휴를 밝혔다는 뜻일 뿐, 글이 틀렸다거나 답변에 나온 브랜드의 협찬이라는 뜻이 아니에요.',
    '기록은 이 기기에만 남고 어디에도 보내지 않아요.',
  ];
}

/** What the citing answers did with the page's line, and whether any of them used a listed word. */
export interface AnswerLine {
  text: string;
  hasWords: boolean;
}

export interface FindTarget {
  url: string;
  domain: string;
  /** The disclosure line as stored, entities decoded. */
  quote: string;
  /** The line as the first screen's quote line shows it. */
  compact: string;
  /** A hint for video pages, whose line sits in the description. */
  hint: string | null;
  answer: AnswerLine | null;
  weeks: string | null;
}

function quoteLineOf(source: AuditSource): string | undefined {
  const line = disclosureView(source.disclosures).lines.find((item) => item.kind === 'quote');
  return line?.kind === 'quote' ? line.text : undefined;
}

function isTarget(source: AuditSource): boolean {
  return (
    source.labelClass === 'disclosed' &&
    hasSeenButton(source.url) &&
    quoteLineOf(source) !== undefined
  );
}

/**
 * The cited pages a visitor can look for a line on: disclosed, with a quoted line and a URL that
 * opens and fits the record. The lead quote's page comes first, then pages that are not videos,
 * then the most cited, then by URL.
 */
export function findSources(
  label: Pick<QuestionLabel, 'sources'>,
  leadUrl: string | null,
): AuditSource[] {
  const cited = mostCitedFirst(label.sources.filter(isTarget));
  const rank = new Map(cited.map((source, index) => [source.url, index]));
  const position = (source: AuditSource): number => rank.get(source.url) ?? 0;
  return [...cited].sort(
    (a, b) =>
      Number(b.url === leadUrl) - Number(a.url === leadUrl) ||
      Number(a.pageType === 'video') - Number(b.pageType === 'video') ||
      position(a) - position(b) ||
      a.url.localeCompare(b.url),
  );
}

function citesPage(
  source: Pick<AuditSource, 'url' | 'twinUrls'>,
  citedUrls: readonly string[],
): boolean {
  const urls = new Set([source.url, ...source.twinUrls]);
  return citedUrls.some((url) => urls.has(url));
}

/**
 * What the answers citing the page said: for one answer, whether it used a listed word; for
 * several, how many used none. Null when no answer of the question resolves to the page.
 */
export function answerLine(
  label: Pick<QuestionLabel, 'answers'>,
  source: Pick<AuditSource, 'url' | 'twinUrls'>,
  surfaces: readonly Surface[],
): AnswerLine | null {
  const citing = label.answers.filter(
    (answer) => answer.disclosureWordMentions !== null && citesPage(source, answer.citedUrls),
  );
  const [only] = citing;
  if (only === undefined) return null;
  const silent = citing.filter((answer) => answer.disclosureWordMentions?.length === 0).length;
  const words = `${ANSWER_WORDS_TERM} 같은 말이`;
  if (citing.length === 1) {
    const name = surfaceLabel(surfaces, only.surfaceId);
    return silent === 1
      ? { text: `이 글을 출처로 단 ${name} 답변에는 ${words} 없었어요.`, hasWords: false }
      : { text: `이 글을 출처로 단 ${name} 답변에는 ${words} 있었어요.`, hasWords: true };
  }
  const total = String(citing.length);
  if (silent === 0) {
    return {
      text: `이 글을 출처로 단 답변 ${total}개에는 모두 ${words} 있었어요.`,
      hasWords: true,
    };
  }
  return {
    text: `이 글을 출처로 단 답변 ${total}개 중 ${String(silent)}개에는 ${words} 없었어요.`,
    hasWords: silent < citing.length,
  };
}

/** "같은 질문의 답변이 이 글을 최근 8주 중 7주 인용했어요.", from two cited weeks; else null. */
export function weeksLine(
  source: Pick<AuditSource, 'citedWeeks' | 'citedWeeksNotes'>,
  week: WeekStart,
  storedWeeks: readonly WeekStart[],
): string | null {
  const record = sourceRecord(source, week, storedWeeks);
  if (record === null || record.weeksCited < MIN_WEEKS_SENTENCE) return null;
  return `같은 질문의 답변이 이 글을 최근 ${String(record.span)}주 중 ${String(record.weeksCited)}주 인용했어요.`;
}

/** Every target of a question with its panel sentences, in the order the button offers them. */
export function findTargets(
  label: Pick<QuestionLabel, 'sources' | 'answers' | 'week'>,
  leadUrl: string | null,
  surfaces: readonly Surface[],
  storedWeeks: readonly WeekStart[],
): FindTarget[] {
  return findSources(label, leadUrl).flatMap((source) => {
    const quote = quoteLineOf(source);
    if (quote === undefined) return [];
    return [
      {
        url: source.url,
        domain: source.domain,
        quote,
        compact: compactQuote(quote),
        hint: source.pageType === 'video' ? VIDEO_HINT : null,
        answer: answerLine(label, source, surfaces),
        weeks: weeksLine(source, label.week, storedWeeks),
      },
    ];
  });
}

/**
 * The page the landing's quote line names for a question, the same way the landing picks it, so
 * the question page offers its targets in the landing's order.
 */
export function leadQuoteUrl(label: QuestionLabel): string | null {
  const pair = bestDisclosedPair(label);
  const excerpt = pair === undefined ? undefined : pairExcerpt(label, pair);
  return leadQuote(label, quotedScene(excerpt))?.url ?? null;
}
