import { describe, expect, it } from 'vitest';
import type { AuditSource, LabelRow, QuestionLabel } from '../../src/contracts/types.ts';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import { answerFindings, answerMargin, sentenceBlocks } from '../../src/components/answer-view.ts';
import {
  factsLines,
  pageCount,
  percentOf,
  splitQualifier,
} from '../../src/components/label-view.ts';
import {
  byShare,
  pairTotals,
  percentText,
  questionCount,
  shareOf,
} from '../../src/components/landing-view.ts';
import { diffParts } from '../../src/components/pair-diff.ts';

const audit = SITE_AUDIT_FIXTURE;
const firstLabel = audit.questions[0];
if (firstLabel === undefined) throw new Error('fixture has no question');
const label: QuestionLabel = firstLabel;

function source(url: string, overrides: Partial<AuditSource>): AuditSource {
  const base = label.sources[0];
  if (base === undefined) throw new Error('fixture question has no source');
  return { ...base, url, notCheckedReason: null, stale: false, ...overrides };
}

function row(labelClass: LabelRow['labelClass'], pages: number): LabelRow {
  const template = label.rows[0];
  if (template === undefined) throw new Error('fixture question has no row');
  return { ...template, labelClass, pages };
}

describe('label view', () => {
  it('moves a trailing parenthesised qualifier off the name', () => {
    expect(splitQualifier('추천된 브랜드 쪽 페이지 (이름 일치)')).toEqual({
      name: '추천된 브랜드 쪽 페이지',
      qualifier: '(이름 일치)',
    });
    expect(splitQualifier('읽지 못함')).toEqual({ name: '읽지 못함', qualifier: null });
  });

  it('marks floor counts with 최소 and rounds shares of the pages cited', () => {
    expect(pageCount(3, true)).toBe('최소 3곳');
    expect(pageCount(0, false)).toBe('0곳');
    expect(percentOf(1, 3)).toBe(33);
    expect(percentOf(1, 0)).toBe(0);
  });

  it('keeps contract row order, ends with the pairs line and floors disclosed counts', () => {
    const lines = factsLines({
      week: label.week,
      pagesCited: 10,
      rows: [row('disclosed', 2), row('no_text_label', 6), row('unreachable', 2)],
      copiedPairs: 0,
    });
    expect(lines.map((line) => line.key)).toEqual([
      'disclosed',
      'no_text_label',
      'unreachable',
      'pairs',
    ]);
    expect(lines[0]?.count).toBe('최소 2곳');
    expect(lines[0]?.percent).toBe(20);
    expect(lines[1]?.count).toBe('6곳');
    // Unread pages could hold a pair too, so even a zero pairs count reads as a floor.
    expect(lines.at(-1)?.count).toBe('최소 0쌍');
    expect(lines.at(-1)?.percent).toBeNull();
  });

  it('adds one sub-line per not-checked reason when the sources are given', () => {
    const lines = factsLines({
      week: label.week,
      pagesCited: 2,
      rows: [row('not_checked', 2)],
      copiedPairs: 1,
      sources: [{ notCheckedReason: 'robots' }, { notCheckedReason: 'robots' }],
    });
    const sub = lines.filter((line) => line.isSub);
    expect(sub).toHaveLength(1);
    expect(sub[0]?.count).toBe('2곳');
  });
});

describe('landing view', () => {
  it('formats shares with one decimal and nothing for an empty count', () => {
    expect(shareOf({ k: 1, n: 4 })).toBe(0.25);
    expect(percentText({ k: 23, n: 45 })).toBe('51.1%');
    expect(percentText({ k: 0, n: 0 })).toBe('');
  });

  it('counts only answers with citations as the denominator', () => {
    const count = questionCount(label);
    expect(count.n).toBe(label.answers.filter((answer) => answer.citedUrls.length > 0).length);
    expect(count.k).toBeLessThanOrEqual(count.n);
  });

  it('sorts categories by share, highest first', () => {
    const sorted = byShare(audit.categories);
    const shares = sorted.map((category) => shareOf(category.answersCitingDisclosed));
    expect(shares).toEqual([...shares].sort((a, b) => b - a));
  });

  it('totals pairs across questions to the headline count', () => {
    const totals = pairTotals(audit);
    expect(totals.pairs).toBe(audit.headline.copiedPairs.total);
    expect(totals.sentences).toBeGreaterThan(0);
    expect(totals.identical).toBeLessThanOrEqual(totals.pairs);
  });
});

describe('pair diff', () => {
  it('greys only the words the other sentence lacks and keeps the text whole', () => {
    const parts = diffParts('가성비 좋은 매트리스는 A입니다.', '가성비 좋은 매트리스는 B입니다.');
    expect(parts.map((part) => part.text).join('')).toBe('가성비 좋은 매트리스는 A입니다.');
    expect(parts.filter((part) => !part.isShared).map((part) => part.text)).toEqual(['A입니다.']);
  });

  it('ignores punctuation at word edges', () => {
    expect(diffParts('좋아요, 정말', '좋아요 정말!').every((part) => part.isShared)).toBe(true);
  });
});

describe('answer view', () => {
  const answer = label.answers[0];
  if (answer === undefined) throw new Error('fixture question has no answer');

  it('shows the blank mark when every cited page went unread', () => {
    const unread = {
      ...label,
      sources: [
        source('https://a.example/1', { labelClass: 'unreachable' }),
        source('https://a.example/2', {
          labelClass: 'not_checked',
          notCheckedReason: 'robots',
        }),
      ],
    };
    const margin = answerMargin(unread, {
      citedUrls: ['https://a.example/1', 'https://a.example/2'],
    });
    expect(margin).toEqual({ kind: 'all_unread', cited: 2 });
    expect(answerMargin(unread, { citedUrls: [] })).toEqual({ kind: 'no_citations' });
  });

  it('floors the disclosed count when some cited page went unread', () => {
    const mixed = {
      ...label,
      sources: [
        source('https://a.example/1', { labelClass: 'disclosed' }),
        source('https://a.example/2', { labelClass: 'unreachable' }),
        source('https://a.example/3', { labelClass: 'no_text_label' }),
      ],
    };
    const urls = ['https://a.example/1', 'https://a.example/2', 'https://a.example/3'];
    expect(answerMargin(mixed, { citedUrls: urls })).toMatchObject({
      kind: 'count',
      figure: '최소 1곳',
    });
    const clean = {
      ...mixed,
      sources: [source('https://a.example/3', { labelClass: 'no_text_label' })],
    };
    expect(answerMargin(clean, { citedUrls: ['https://a.example/3'] })).toMatchObject({
      figure: '0곳',
    });
  });

  it('lists only the findings that occur', () => {
    const findings = answerFindings(
      {
        ...label,
        sources: [
          source('https://a.example/1', { labelClass: 'affiliate_link_only', stale: true }),
        ],
      },
      { ...answer, citedUrls: ['https://a.example/1'], sentences: [] },
    );
    expect(findings).toEqual(['제휴 링크만 1곳', '오래된 글 1곳']);
  });

  it('stands short lines without a sentence ending on their own as headings', () => {
    const blocks = sentenceBlocks([
      { text: '1. 예산별 대표 모델' },
      { text: '가성비가 좋아요.' },
      { text: '배송도 빨라요.' },
    ]);
    expect(blocks).toEqual([
      { kind: 'heading', sentences: [0] },
      { kind: 'paragraph', sentences: [1, 2] },
    ]);
  });
});
