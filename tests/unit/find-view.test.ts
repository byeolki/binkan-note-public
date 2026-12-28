import { describe, expect, it } from 'vitest';
import { loadDerivedSite } from '../../src/contracts/load-derived-site.ts';
import type {
  AnswerView,
  AuditSource,
  CitedWeek,
  QuestionLabel,
} from '../../src/contracts/types.ts';
import {
  VIDEO_HINT,
  answerLine,
  findLimits,
  findSources,
  findTargets,
  leadQuoteUrl,
  weeksLine,
} from '../../src/components/find-view.ts';
import { landingChips } from '../../src/components/landing-result.ts';
import { MAX_URL_LENGTH } from '../../src/components/page-seen.ts';

const site = loadDerivedSite('fixtures/snapshot/site-derived.json');

function required<T>(value: T | undefined | null, what: string): T {
  if (value === undefined || value === null) throw new Error(`the fixture has ${what}`);
  return value;
}

const audit = required(site.audit, 'an audit');
const base = required(audit.questions.flatMap((label) => label.sources)[0], 'a cited page');
const baseAnswer = required(audit.questions.flatMap((label) => label.answers)[0], 'an answer');

const SURFACES = [
  { id: 'google/gemini', name: 'Gemini', weight: 1 },
  { id: 'openai/gpt', name: 'ChatGPT', weight: 1 },
];
const WEEK = '2026-12-13';

function source(url: string, overrides: Partial<AuditSource> = {}): AuditSource {
  return {
    ...base,
    url,
    twinUrls: [],
    domain: new URL(url).hostname,
    labelClass: 'disclosed',
    pageType: 'blog',
    disclosures: [{ rule: 'r', class: 'label_text', quote: `${url}의 협찬 문장` }],
    citedBy: ['google/gemini'],
    citedWeeks: null,
    citedWeeksNotes: null,
    ...overrides,
  };
}

function answer(surfaceId: string, citedUrls: string[], words: string[] | null): AnswerView {
  return {
    ...baseAnswer,
    surfaceId,
    citedUrls,
    disclosureWordMentions:
      words === null ? null : words.map((word) => ({ sentenceIndex: 0, word, quote: word })),
  };
}

describe('findSources', () => {
  it('puts the lead quote page first, videos last, then the most cited, then by URL', () => {
    const sources = [
      source('https://video.example/v', { pageType: 'video', citedBy: ['a', 'b', 'c'] }),
      source('https://c.example/x', { citedBy: ['a'] }),
      source('https://b.example/x', { citedBy: ['a'] }),
      source('https://most.example/x', { citedBy: ['a', 'b'] }),
      source('https://lead.example/x', { pageType: 'video' }),
    ];
    expect(findSources({ sources }, 'https://lead.example/x').map((item) => item.url)).toEqual([
      'https://lead.example/x',
      'https://most.example/x',
      'https://c.example/x',
      'https://b.example/x',
      'https://video.example/v',
    ]);
    // Equal citations keep the derive order; the URL only breaks a tie that order leaves.
    expect(findSources({ sources }, null)[0]?.url).toBe('https://most.example/x');
  });

  it('leaves out pages without a readable line, without a disclosure, or that cannot be kept', () => {
    const sources = [
      source('https://banner.example/x', {
        disclosures: [{ rule: 'platform_revu', class: 'banner', quote: 'https://revu.net/b.png' }],
      }),
      source('https://link.example/x', {
        disclosures: [
          { rule: 'r', class: 'affiliate_link_only', quote: 'https://link.coupang.com' },
        ],
      }),
      source('https://none.example/x', { labelClass: 'no_text_label', disclosures: [] }),
      source(`https://long.example/${'a'.repeat(MAX_URL_LENGTH)}`),
      source('ftp://ftp.example/x'),
      source('https://ok.example/x'),
    ];
    expect(findSources({ sources }, null).map((item) => item.domain)).toEqual(['ok.example']);
  });

  it('keeps a banner found as a line of text, which reads as a quote', () => {
    const sources = [
      source('https://text-banner.example/x', {
        disclosures: [
          { rule: 'platform_revu', class: 'banner', quote: '레뷰를 통해 제품을 제공받았어요' },
        ],
      }),
    ];
    expect(findSources({ sources }, null)).toHaveLength(1);
  });
});

describe('answerLine', () => {
  const page = source('https://a.example/x', { twinUrls: ['https://a.example/x?m=1'] });

  it('names the one citing service and whether it used a listed word', () => {
    expect(
      answerLine({ answers: [answer('google/gemini', [page.url], [])] }, page, SURFACES),
    ).toEqual({
      text: '이 글을 출처로 단 Gemini 답변에는 협찬·광고·제휴 같은 말이 없었어요.',
      hasWords: false,
    });
    expect(
      answerLine({ answers: [answer('google/gemini', [page.url], ['광고'])] }, page, SURFACES),
    ).toEqual({
      text: '이 글을 출처로 단 Gemini 답변에는 협찬·광고·제휴 같은 말이 있었어요.',
      hasWords: true,
    });
  });

  it('counts several citing answers, a twin URL among them', () => {
    const answers = [
      answer('google/gemini', [page.url], []),
      answer('openai/gpt', ['https://a.example/x?m=1'], ['제휴']),
      answer('openai/gpt', ['https://other.example/'], null),
    ];
    expect(answerLine({ answers }, page, SURFACES)).toEqual({
      text: '이 글을 출처로 단 답변 2개 중 1개에는 협찬·광고·제휴 같은 말이 없었어요.',
      hasWords: true,
    });
    const allSilent = [
      answer('google/gemini', [page.url], []),
      answer('openai/gpt', [page.url], []),
    ];
    expect(answerLine({ answers: allSilent }, page, SURFACES)).toEqual({
      text: '이 글을 출처로 단 답변 2개 중 2개에는 협찬·광고·제휴 같은 말이 없었어요.',
      hasWords: false,
    });
    const allWords = [
      answer('google/gemini', [page.url], ['광고']),
      answer('openai/gpt', [page.url], ['협찬']),
    ];
    expect(answerLine({ answers: allWords }, page, SURFACES)?.text).toBe(
      '이 글을 출처로 단 답변 2개에는 모두 협찬·광고·제휴 같은 말이 있었어요.',
    );
  });

  it('is left out when no answer resolves to the page', () => {
    expect(
      answerLine(
        { answers: [answer('google/gemini', ['https://b.example/'], [])] },
        page,
        SURFACES,
      ),
    ).toBeNull();
  });
});

describe('weeksLine', () => {
  const weeks = (list: string[]): CitedWeek[] =>
    list.map((week) => ({ week, answers: 1, surfaces: ['google/gemini'] }));

  it('states the cited weeks from two weeks up', () => {
    const twice = { citedWeeks: weeks(['2026-12-06', WEEK]), citedWeeksNotes: [] };
    expect(weeksLine(twice, WEEK, site.manifest.weeks)).toBe(
      '같은 질문의 답변이 이 글을 최근 8주 중 2주 인용했어요.',
    );
    expect(
      weeksLine({ citedWeeks: weeks([WEEK]), citedWeeksNotes: [] }, WEEK, site.manifest.weeks),
    ).toBeNull();
    expect(
      weeksLine({ citedWeeks: null, citedWeeksNotes: null }, WEEK, site.manifest.weeks),
    ).toBeNull();
  });
});

describe('findTargets on the fixture', () => {
  const chip = landingChips(audit)[0];
  if (chip === undefined) throw new Error('the fixture has a chip');
  const label: QuestionLabel = chip.question;
  const targets = findTargets(label, leadQuoteUrl(label), site.surfaces, site.manifest.weeks);

  it('gives the first chip a line to find, with the sentences the panel shows', () => {
    expect(targets.length).toBeGreaterThanOrEqual(2);
    for (const target of targets) {
      expect(target.quote.length).toBeGreaterThan(0);
      expect(target.compact.length).toBeLessThanOrEqual(target.quote.length + 1);
      expect(target.hint).toBeNull();
    }
    expect(targets.some((target) => target.weeks !== null)).toBe(true);
    expect(targets.every((target) => target.answer !== null)).toBe(true);
  });

  it('puts the landing quote page first', () => {
    const lead = leadQuoteUrl(label);
    if (lead !== null && targets.some((target) => target.url === lead)) {
      expect(targets[0]?.url).toBe(lead);
    }
  });

  it('marks video pages with the description hint', () => {
    const video = source('https://www.youtube.com/watch?v=1', { pageType: 'video' });
    const [target] = findTargets(
      { sources: [video], answers: [], week: WEEK },
      null,
      SURFACES,
      site.manifest.weeks,
    );
    expect(target?.hint).toBe(VIDEO_HINT);
    expect(target?.answer).toBeNull();
  });
});

describe('the limits paragraph', () => {
  it('names what the time holds, what is not checked, and that nothing leaves the device', () => {
    const text = findLimits('12월 27일').join(' ');
    expect(text).toMatch(/^걸린 시간은 글을 열고 돌아오기까지의 시간이라/u);
    expect(text).toContain('12월 27일 에디션에 읽은 것');
    expect(text).toContain('이미지로 된 표시는 읽지 못해요.');
    expect(text).toMatch(/기록은 이 기기에만 남고 어디에도 보내지 않아요\.$/u);
    expect(text).not.toMatch(/숨은|숨긴/u);
  });
});
