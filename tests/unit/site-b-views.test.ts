import { describe, expect, it } from 'vitest';
import type { AuditSource, LabelRow, QuestionLabel } from '../../src/contracts/types.ts';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import { answerFindings, answerMargin, sentenceBlocks } from '../../src/components/answer-view.ts';
import {
  factsLines,
  factsCaption,
  labelRowName,
  pageCount,
  percentOf,
  splitQualifier,
} from '../../src/components/label-view.ts';
import { pageReads } from '../../src/components/audit-data.ts';
import { noDisclosedPageLine, noToggleLine } from '../../src/components/label-copy.ts';
import { byShare, percentText, questionCount, shareOf } from '../../src/components/landing-view.ts';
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
    // A zero reads plain even with unread pages, as the page's description writes it.
    expect(lines.at(-1)?.count).toBe('0쌍');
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

describe('label rows and footnote', () => {
  it('names each row in one short line and the affiliate row as links only', () => {
    expect(labelRowName('affiliate_link_only')).toBe('제휴 링크만 있음');
    expect(labelRowName('brand_side')).toBe('추천된 브랜드 쪽 페이지');
    expect(labelRowName('no_text_label')).toBe('글자로 된 표시를 찾지 못함');
    const lines = factsLines({
      week: label.week,
      pagesCited: 4,
      rows: [row('affiliate_link_only', 1), row('not_checked', 1)],
      stalePages: 1,
      copiedPairs: 0,
      sources: [{ notCheckedReason: 'robots' }],
    });
    expect(lines.map((line) => line.name).filter((name) => name.includes('('))).toEqual([]);
  });

  it('says in the caption what the short row names leave out, for the rows shown only', () => {
    const rest = factsCaption(
      [{ key: 'affiliate_link_only' }, { key: 'stale' }, { key: 'not_checked:robots' }],
      label.week,
    );
    expect(rest).toContain('읽지 못한 페이지도 세지 않아서');
    expect(rest).toContain(
      '‘제휴 링크만 있음’은 글자로 된 표시를 찾지 못했거나, 글이 추천하는 것과 상관없는 광고 배너의 쿠팡 파트너스 문구만 있는 페이지예요.',
    );
    expect(rest).toContain('robots.txt');
    expect(rest).not.toContain('브랜드 쪽');
    // Sentences are joined with a space, never glued ("최소예요.읽지").
    expect(rest).not.toMatch(/요\.\S/u);
  });
});

describe('the no-disclosed-page line', () => {
  it('says no text label was found only when no Partners line was left uncounted', () => {
    expect(noDisclosedPageLine([{ uncountedDisclosure: null }])).toBe(
      '인용 페이지에서 글자로 된 협찬·제휴 표시를 찾지 못했어요.',
    );
    expect(
      noDisclosedPageLine([{ uncountedDisclosure: null }, { uncountedDisclosure: 'site_footer' }]),
    ).toBe(
      '인용 페이지에서 찾은 글자 표시는 사이트 바닥글의 쿠팡 파트너스 문구뿐이라 세지 않았어요.',
    );
    expect(
      noDisclosedPageLine([
        { uncountedDisclosure: 'site_footer' },
        { uncountedDisclosure: 'unrelated_banner' },
      ]),
    ).toBe(
      '인용 페이지에서 찾은 글자 표시는 글이 추천하는 것과 상관없는 광고 배너나 사이트 바닥글의 쿠팡 파트너스 문구뿐이라 세지 않았어요.',
    );
  });

  it('keeps the toggle line free of "찾지 못" when a banner line was left uncounted', () => {
    const line = noToggleLine([{ uncountedDisclosure: 'unrelated_banner' }]);
    expect(line).not.toContain('찾지 못');
    expect(line).toContain("'협찬 빼고 보기'로 가릴 것이 없어요.");
  });
});

describe('page reads', () => {
  it('counts each cited page once, split into read, unreachable and not checked', () => {
    const a = source('https://a.example/1', { labelClass: 'disclosed' });
    const b = source('https://a.example/2', { labelClass: 'unreachable' });
    const c = source('https://a.example/3', {
      labelClass: 'not_checked',
      notCheckedReason: 'robots',
    });
    const reads = pageReads({
      questions: [
        { ...label, sources: [a, b] },
        { ...label, sources: [a, c] },
      ],
    });
    expect(reads).toEqual({
      cited: 3,
      read: 1,
      unreachable: 1,
      notChecked: 1,
      notCheckedReasons: [{ reason: 'robots', pages: 1 }],
    });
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
    expect(findings).toEqual(['제휴 링크만 최소 1곳', '오래된 글 최소 1곳']);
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

  it('starts a paragraph at each list item, labelled item and colon lead-in', () => {
    const blocks = sentenceBlocks([
      { text: '가성비만 보면 하이브리드가 무난해요.' },
      { text: '단단한 스프링 선호: 이케아 모델이 무난한 선택이에요.' },
      { text: '퀸은 150×200cm예요.' },
      { text: '폼 매트리스 선호: 다른 모델이 단단한 편이에요.' },
      { text: '1. 예산별 대표 모델 (쿠팡 기준 가격)' },
      { text: '10만 원대 초반: 25cm 모델은 설치가 간편해요.' },
      {
        text: '매트리스를 고를 때는 경도와 소재, 체험 기간, 배송과 설치 조건까지 차례로 확인할 것:',
      },
      { text: '경도를 먼저 보세요.' },
    ]);
    expect(blocks.map((block) => block.sentences)).toEqual([[0], [1, 2], [3], [4], [5], [6, 7]]);
  });
});
