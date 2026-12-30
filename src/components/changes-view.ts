/*
 * The weekly return: "이번 주 바뀐 질문" (/changes/) and the RSS feed, pure over the derived audit.
 * Every count is a lower bound (pages that could not be read and images are not counted), so a
 * change is written as the two lower bounds side by side with "최소", and only its direction is
 * put in words; a difference of two lower bounds is never shown as a number.
 */
import type { ChangedQuestion, Count, SiteAudit } from '@contracts/types.ts';
import { editionLabelFor } from './copy.ts';
import { floorCount, percent, shortDate, SITE_NAME } from './label-copy.ts';
import { questionChange, type QuestionChange } from './question-top.ts';
import { questionLabelPath } from './routes.ts';

/** The answers citing a disclosed page, a lower bound, written with "최소" and the share. */
export function minimumAnswersLine(count: Count): string {
  const share = percent(count);
  return `인용이 있는 AI 답변 ${String(count.n)}개 중 ${floorCount(count.k, '개')}${share === null ? '' : ` (${share})`}`;
}

export const CHANGES_PATH = '/changes/';
export const CHANGES_TITLE = '이번 주 바뀐 질문';
export const RSS_PATH = '/rss.xml';
export const RSS_TITLE = `${SITE_NAME} · ${CHANGES_TITLE}`;
export const CHANGES_ORDER_NOTE =
  '찾은 표시 페이지 수가 많이 바뀐 질문부터 놓았어요. 이 순서는 답변이나 브랜드의 품질과 관계없어요.';
export const FOUND_DIFFERENCE_NOTE =
  "두 에디션의 수가 모두 '최소'라서 몇 곳이 늘거나 줄었는지는 빼지 않고, 두 수를 나란히 적어요.";

export interface ChangeEntry {
  slug: string;
  path: string;
  questionText: string;
  genrankUrl: string;
  categoryName: string;
  change: QuestionChange;
  /**
   * Which way the disclosed pages found moved, in words. Both counts are lower bounds, so their
   * difference is never shown as a number.
   */
  foundDirection: string;
}

function direction(delta: number): string {
  if (delta > 0) return '찾은 표시 페이지가 늘었어요';
  if (delta < 0) return '찾은 표시 페이지가 줄었어요';
  return '찾은 표시 페이지 수는 같아요';
}

/** One row per changed question, in `changedQuestions` order. */
export function changeEntries(audit: SiteAudit): ChangeEntry[] {
  const labels = new Map(audit.questions.map((label) => [label.questionSlug, label]));
  const categories = new Map(audit.categories.map((category) => [category.categoryKey, category]));
  return audit.changedQuestions.flatMap((entry: ChangedQuestion) => {
    const label = labels.get(entry.questionSlug);
    if (label === undefined) return [];
    const change = questionChange(label, entry, audit.headline.nextEditionDate);
    if (change === null) return [];
    return [
      {
        slug: label.questionSlug,
        path: questionLabelPath(label.questionSlug),
        questionText: label.questionText,
        genrankUrl: label.genrankUrl,
        categoryName: categories.get(label.categoryKey)?.nameKo ?? label.categoryKey,
        change,
        foundDirection: direction(entry.deltas.disclosedPages),
      },
    ];
  });
}

export interface ChangesSummary {
  questions: number;
  changed: number;
  /** Questions whose found disclosed pages went up, went down, or stayed with other changes. */
  more: number;
  fewer: number;
  same: number;
}

export function changesSummary(
  audit: Pick<SiteAudit, 'questions' | 'changedQuestions'>,
): ChangesSummary {
  const deltas = audit.changedQuestions.map((entry) => entry.deltas.disclosedPages);
  return {
    questions: audit.questions.length,
    changed: deltas.length,
    more: deltas.filter((delta) => delta > 0).length,
    fewer: deltas.filter((delta) => delta < 0).length,
    same: deltas.filter((delta) => delta === 0).length,
  };
}

export function changesLede(summary: ChangesSummary): string {
  return `질문 ${String(summary.questions)}개 중 ${String(summary.changed)}개에서 협찬·제휴 표시가 있는 인용 페이지나 그 페이지를 인용한 답변이 바뀌었어요. 찾은 표시 페이지가 늘어난 질문 ${String(summary.more)}개, 줄어든 질문 ${String(summary.fewer)}개, 찾은 수는 같고 페이지나 답변이 바뀐 질문 ${String(summary.same)}개예요.`;
}

/**
 * The lede of an edition without a previous one; it promises the first comparison only when a next
 * edition comes (`nextEdition` null on the final edition).
 */
export function changesNoneLine(week: string, nextEdition: string | null): string {
  const none = `${editionLabelFor(week)}은 견줄 지난 에디션 기록이 없어요.`;
  return nextEdition === null
    ? none
    : `${none} 다음 에디션 ${shortDate(nextEdition)}부터 바뀐 질문을 보여 줘요.`;
}

/** The edition-wide line with both editions, or null when there is no previous edition. */
export function editionChangeLine(headline: SiteAudit['headline']): string | null {
  if (headline.previous === null) return null;
  return `${shortDate(headline.previous.week)} ${minimumAnswersLine(headline.previous.answersCitingDisclosed)} → ${shortDate(headline.week)} ${minimumAnswersLine(headline.answersCitingDisclosed)}`;
}

/** The change rows of one question as one plain sentence, for the feed and the share text. */
export function changeSentence(change: QuestionChange): string {
  return change.rows
    .map((row) =>
      row.isSame
        ? `${row.name} ${row.after}, 그대로`
        : `${row.name} ${shortDate(change.previousWeek)} ${row.before} → ${shortDate(change.week)} ${row.after}`,
    )
    .join(' · ');
}

const XML_ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

export function escapeXml(text: string): string {
  return text.replace(/[&<>"']/gu, (char) => XML_ESCAPES[char] ?? char);
}

/** RFC 822 date of an edition week, midnight in Korea. */
export function rssDate(week: string): string {
  return new Date(`${week}T00:00:00+09:00`).toUTCString();
}

export interface RssItem {
  title: string;
  /** Site path or absolute address. */
  link: string;
  guid: string;
  description: string;
  pubDate: string;
  category?: string;
}

/**
 * One item per edition the audit knows (its headline line, linking /changes/) and one per changed
 * question (its change line, linking its page).
 */
export function rssItems(audit: SiteAudit): RssItem[] {
  const { headline } = audit;
  const source = (week: string): string =>
    `출처: GenRank.com · ${editionLabelFor(week)} · 수치는 자체 계산`;
  const editions = [
    {
      week: headline.week,
      count: headline.answersCitingDisclosed,
      pairs: headline.copiedPairs.total,
    },
    ...(headline.previous === null
      ? []
      : [
          {
            week: headline.previous.week,
            count: headline.previous.answersCitingDisclosed,
            pairs: headline.previous.copiedPairs,
          },
        ]),
  ].map((edition): RssItem => ({
    title: `${editionLabelFor(edition.week)}: ${minimumAnswersLine(edition.count)}가 협찬·제휴 표시가 있는 페이지를 인용`,
    link: CHANGES_PATH,
    guid: `edition-${edition.week}`,
    description: `${minimumAnswersLine(edition.count)}가 협찬·제휴 표시가 있는 페이지를 인용했어요. 답변 문장이 인용 페이지 문장과 거의 같은 경우 ${floorCount(edition.pairs, '쌍')}. ${
      edition.week === headline.week ? `바뀐 질문 ${String(audit.changedQuestions.length)}개. ` : ''
    }${source(edition.week)}`,
    pubDate: rssDate(edition.week),
  }));
  const questions = changeEntries(audit).map((entry): RssItem => ({
    title: `${entry.questionText}: 표시 페이지 ${entry.change.rows[0]?.before ?? ''} → ${entry.change.rows[0]?.after ?? ''}`,
    link: entry.path,
    guid: `${entry.slug}@${headline.week}`,
    description: `${changeSentence(entry.change)}. ${source(headline.week)}`,
    pubDate: rssDate(headline.week),
    category: entry.categoryName,
  }));
  return [...editions, ...questions];
}

/** The RSS 2.0 document. `absolute` turns a site path into the address the feed links. */
export function rssXml(input: {
  /** Undefined before the first audited edition: the feed then holds its channel and no items. */
  audit: SiteAudit | undefined;
  absolute: (path: string) => string;
  /** The feed's own address, when the site address is known. */
  selfUrl: string | null;
}): string {
  const { audit, absolute, selfUrl } = input;
  const items = (audit === undefined ? [] : rssItems(audit))
    .map((item) =>
      [
        '    <item>',
        `      <title>${escapeXml(item.title)}</title>`,
        `      <link>${escapeXml(absolute(item.link))}</link>`,
        `      <guid isPermaLink="false">${escapeXml(item.guid)}</guid>`,
        `      <description>${escapeXml(item.description)}</description>`,
        `      <pubDate>${item.pubDate}</pubDate>`,
        ...(item.category === undefined
          ? []
          : [`      <category>${escapeXml(item.category)}</category>`]),
        '    </item>',
      ].join('\n'),
    )
    .join('\n');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${escapeXml(RSS_TITLE)}</title>`,
    `    <link>${escapeXml(absolute(CHANGES_PATH))}</link>`,
    `    <description>${escapeXml(`AI 답변이 인용한 페이지의 협찬·제휴 표시가 에디션마다 어떻게 바뀌었는지. 출처: GenRank.com${audit === undefined ? '' : ` · ${editionLabelFor(audit.week)}`} · 수치는 자체 계산`)}</description>`,
    '    <language>ko</language>',
    ...(audit === undefined ? [] : [`    <lastBuildDate>${rssDate(audit.week)}</lastBuildDate>`]),
    ...(selfUrl === null
      ? []
      : [`    <atom:link href="${escapeXml(selfUrl)}" rel="self" type="application/rss+xml" />`]),
    ...(items === '' ? [] : [items]),
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}
