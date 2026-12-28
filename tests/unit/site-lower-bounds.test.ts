import { describe, expect, it } from 'vitest';
import { GENRANK_CITED_PATH } from '../../src/components/genrank-cited-view.ts';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import type {
  AnswerSentence,
  AuditLabelClass,
  QuestionLabel,
  SiteAudit,
} from '../../src/contracts/types.ts';
import {
  bareFloorCounts,
  bareFloorCountsInText,
  distFileOf,
  pageFloors,
  routeOf,
  type PageFloors,
} from '../e2e/lower-bounds.ts';
import { landingFinding } from '../../src/components/landing-finding.ts';
import { COPIED_PATH, copiedLede, disclosedPairEntries } from '../../src/components/copied-view.ts';

function floors(input: {
  pairs?: number[];
  pages?: number[];
  answers?: number[];
  rows?: [string, { answers: number; pairs: number }][];
}): PageFloors {
  return {
    numbers: {
      쌍: new Set(input.pairs ?? []),
      곳: new Set(input.pages ?? []),
      개: new Set(input.answers ?? []),
    },
    rows: new Map(input.rows ?? []),
  };
}

describe('bareFloorCountsInText', () => {
  it('flags a lower-bound count without "최소" in any phrasing', () => {
    const hits = bareFloorCountsInText(
      '답변 문장과 거의 같은 인용 페이지 문장은 11쌍이에요.',
      floors({ pairs: [11] }),
    );
    expect(hits).toEqual([expect.stringContaining('[11쌍]')]);
  });

  it('accepts "최소" and the headline\'s "적어도" right before the number', () => {
    const text = '거의 같은 문장 최소 11쌍 · 답변 48개 중 적어도 25개';
    expect(bareFloorCountsInText(text, floors({ pairs: [11], answers: [25] }))).toEqual([]);
  });

  it('accepts "적어도" only in the "N개 중 적어도 K개" form', () => {
    const hits = bareFloorCountsInText(
      '답변 문장 적어도 2개가 인용 페이지 문장과 거의 같아요. 질문 적어도 2개.',
      floors({ answers: [2] }),
    );
    expect(hits).toHaveLength(2);
  });

  it('skips denominators, caps, months and counts stated as exact', () => {
    const text =
      '인용 페이지 5곳 중 최소 2곳 · 최대 3쌍 · 3쌍까지 · 발행 2개월 · 읽지 못함 2곳 · 질문 5개';
    expect(
      bareFloorCountsInText(text, floors({ pairs: [3], pages: [5, 2], answers: [2, 5] })),
    ).toEqual([]);
  });

  it('skips the one-list threshold and the names an answer lists, and flags bare holding pages', () => {
    const text =
      '브랜드를 4곳 이상 꼽은 답변 · 이 답변이 꼽은 5곳(지누스, 템퍼)은 한 편에 모두 나와요. 이런 글이 2곳 있어요.';
    expect(bareFloorCountsInText(text, floors({ pages: [4, 5, 2] }))).toEqual([
      expect.stringContaining('이런 글이 [2곳]'),
    ]);
    expect(bareFloorCountsInText('이런 글이 최소 2곳 있어요.', floors({ pages: [2] }))).toEqual([]);
  });

  it('skips the landing check count of pages listed to open, and flags other bare counts', () => {
    const text = '아래 2곳을 열어 이미지로 된 협찬·제휴 표시가 있는지 보세요. 표시 있는 곳 2곳.';
    expect(bareFloorCountsInText(text, floors({ pages: [2] }))).toEqual([
      expect.stringContaining('표시 있는 곳 [2곳]'),
    ]);
  });

  it('flags a zero written with "최소" or "적어도", since the site writes zeros plain', () => {
    const hits = bareFloorCountsInText(
      '제휴 링크만 있음 최소 0곳 · 답변 6개 중 적어도 0개 · 협찬·제휴 표시 0곳 · 최소 10곳',
      floors({ pages: [10] }),
    );
    expect(hits).toEqual([
      expect.stringContaining('[최소 0곳]'),
      expect.stringContaining('[적어도 0개]'),
    ]);
  });

  it('reads the kept-name counts on the landing and in the /about total as exact', () => {
    const text =
      '12월 13일에 꼽힌 이름 20개 중 1개가 이번엔 없어요 · 12월 20일 에디션: 12월 13일 에디션이 꼽은 이름 20개 중 1개를 이번 답변에서 찾지 못했어요 (자체 계산). · 표시 있는 글 1개';
    expect(bareFloorCountsInText(text, floors({ answers: [1] }))).toEqual([
      expect.stringContaining('표시 있는 글 [1개]'),
    ]);
  });

  it('reads the own-site counts on the landing, the brand row and the /about totals as exact', () => {
    const text =
      "'허리 매트리스는?'에 8주간 삼분의일이 나온 답변 18개 모두 삼분의일 사이트를 인용했고 인용 안 한 29개엔 없었어요 · 8주간 룸핏매트가 나온 답변 7개 모두 · 인용 안 한 답변 25개엔 없음 · 회사 사이트를 인용한 답변 20개 중 1,265개에 그 회사 이름이 나왔고, 인용하지 않은 답변 60개 중에서는 4,907개였어요 · 표시 있는 글 18개";
    expect(bareFloorCountsInText(text, floors({ answers: [7, 18, 20, 25, 29, 60] }))).toEqual([
      expect.stringContaining('표시 있는 글 [18개]'),
    ]);
  });

  it('reads the unread page counts of the /status sentence as exact', () => {
    const text =
      '이번 에디션의 AI 답변이 인용한 페이지 49곳 가운데 38곳을 읽었어요. 열어 봤지만 열리지 않은 페이지가 2곳, 확인하지 않은 페이지가 9곳이에요. · 표시 있는 페이지 9곳';
    expect(bareFloorCountsInText(text, floors({ pages: [2, 9] }))).toEqual([
      expect.stringContaining('표시 있는 페이지 [9곳]'),
    ]);
  });

  it('reads the two-brand counts of the landing share text as exact, and flags them with "최소"', () => {
    const text =
      '표시 있는 글과 자기 페이지를 빼면 AI가 가장 많이 말한 두 브랜드가 나오는 인용 페이지는 0곳, 1곳이에요(자체 계산). · 한 브랜드: AI가 가장 많이 말한 브랜드가 나오는 인용 페이지는 1곳이에요. · 표시 있는 페이지 1곳';
    expect(bareFloorCountsInText(text, floors({ pages: [1] }))).toEqual([
      expect.stringContaining('표시 있는 페이지 [1곳]'),
    ]);
    expect(
      bareFloorCountsInText(
        'AI가 가장 많이 말한 두 브랜드가 나오는 인용 페이지는 0곳, 최소 1곳이에요.',
        floors({ pages: [1] }),
      ),
    ).toEqual([expect.stringContaining('no-label count written as a lower bound')]);
  });

  it('reads the edition response count of /status as exact', () => {
    const text = '이번 에디션을 이룬 API 응답 1개. 수집 시각 · 표시 있는 페이지 1개';
    expect(bareFloorCountsInText(text, floors({ answers: [1] }))).toEqual([
      expect.stringContaining('표시 있는 페이지 [1개]'),
    ]);
  });

  it("leaves numbers that are not this page's lower bounds alone", () => {
    expect(bareFloorCountsInText('거의 같은 문장 4쌍', floors({ pairs: [5] }))).toEqual([]);
  });
});

describe('bareFloorCounts on week records', () => {
  const recordFloors = floors({ answers: [2, 3, 6, 16] });

  it('reads the counts inside the record elements as exact', () => {
    const html = [
      '<p class="cw__row"><span class="cw__count" data-cited-weeks-count>8주 중 6주 인용 · 답변 6개</span></p>',
      '<p class="cw__note"><span data-cited-weeks-count>8주 중 12월 20일 주에만 인용 · 답변 2개</span> · <span data-cited-weeks-unmeasured>11월 15일에는 측정 기록이 없어요</span></p>',
      '<li><span data-longest-sentence>8주 중 8주 동안 질문 5개의 답변 16개에 인용됐어요.</span></li>',
      '<li><span data-longest-sentence>8주 중 12월 20일 주에만 질문 1개의 답변 3개에 인용됐어요.</span></li>',
    ].join('');
    expect(bareFloorCounts(html, recordFloors)).toEqual([]);
  });

  it('checks the same words outside the record elements', () => {
    const html = [
      '<p>8주 중 6주 인용 · 답변 6개</p>',
      '<p data-cited-weeks-note>8주 중 12월 20일 주에만 인용 · 답변 2개</p>',
      '<span data-cited-weeks-counts>8주 중 8주 동안 질문 5개의 답변 16개에 인용됐어요.</span>',
    ].join('');
    expect(bareFloorCounts(html, recordFloors)).toEqual([
      expect.stringContaining('[2개]'),
      expect.stringContaining('[6개]'),
      expect.stringContaining('[16개]'),
    ]);
  });
});

describe('bareFloorCounts on question tables', () => {
  const head =
    '<thead><tr><th>질문</th><th>답변 <span>(최소)</span></th><th>거의 같은 문장</th></tr></thead>';
  const row = (pairs: string): string =>
    `<tr data-question-row="q1"><th><a href="/q/q1/">질문</a></th><td>2/6</td><td>${pairs}</td></tr>`;
  const rowFloors = floors({ pairs: [5], answers: [2], rows: [['q1', { answers: 2, pairs: 5 }]] });

  it('accepts a "(최소)" column head and a "최소" cell', () => {
    const html = `<body><table>${head}<tbody>${row('최소 5쌍')}</tbody></table></body>`;
    expect(bareFloorCounts(html, rowFloors)).toEqual([]);
  });

  it('flags a bare pairs cell and an answers column without "(최소)"', () => {
    const bareHead = head.replace(' <span>(최소)</span>', '');
    const html = `<body><table>${bareHead}<tbody>${row('5쌍')}</tbody></table></body>`;
    const hits = bareFloorCounts(html, rowFloors);
    expect(hits).toContainEqual(expect.stringContaining('q1: 답변 cell "2/6"'));
    expect(hits).toContainEqual(expect.stringContaining('q1: 쌍 cell "5쌍"'));
  });

  it('reports a row whose count is not rendered', () => {
    const html = `<body><table>${head}<tbody>${row('최소 4쌍')}</tbody></table></body>`;
    expect(bareFloorCounts(html, rowFloors)).toContainEqual('q1: 쌍 5 is not in its row');
  });
});

describe('bareFloorCounts on answer text', () => {
  const answer = (summary: string): string =>
    '<body><blockquote class="doc"><p><span class="s" data-sentence data-paired>' +
    '<span class="pm">추천 매트리스 3개를 골랐어요.</span><a class="pm__ref" href="#p1">≈1</a>' +
    `</span></p><details class="rest"><summary><span>${summary}</span></summary></details>` +
    '</blockquote></body>';

  it('reads the fold summary inside the answer and skips the answer sentences', () => {
    const hits = bareFloorCounts(
      answer('답변 나머지 펼치기 · 문장 5개 더 · 거의 같은 문장 3개가 들어 있어요'),
      floors({ answers: [3, 5] }),
    );
    expect(hits).toEqual([expect.stringContaining('거의 같은 문장 [3개]')]);
  });

  it('accepts a fold summary that says "최소"', () => {
    const html = answer('답변 나머지 펼치기 · 문장 5개 더 · 거의 같은 문장 최소 3개가 들어 있어요');
    expect(bareFloorCounts(html, floors({ answers: [3, 5] }))).toEqual([]);
  });
});

describe('routeOf and distFileOf', () => {
  const pairs = [
    ['/', 'index.html'],
    ['/about/', 'about/index.html'],
    ['/q/some-question/', 'q/some-question/index.html'],
    ['/b/brand/category/', 'b/brand/category/index.html'],
    ['/404/', '404.html'],
  ] as const;

  it('maps each page route to the file the build writes, and back', () => {
    for (const [route, file] of pairs) {
      expect(distFileOf(route)).toBe(file);
      expect(routeOf(file)).toBe(route);
    }
  });

  it('keeps a non-page file such as the feed at its own path', () => {
    expect(routeOf('rss.xml')).toBe('/rss.xml');
  });
});

describe('pageFloors', () => {
  const sentence = (paired: boolean): AnswerSentence => ({
    text: '문장이에요.',
    pairIds: paired ? ['p1'] : [],
    strike: null,
  });

  function withQuestion(change: (label: QuestionLabel) => QuestionLabel): {
    audit: SiteAudit;
    label: QuestionLabel;
  } {
    const first = SITE_AUDIT_FIXTURE.questions[0];
    if (first === undefined) throw new Error('the fixture has no question');
    const label = change(first);
    return { audit: { ...SITE_AUDIT_FIXTURE, questions: [label] }, label };
  }

  it('counts the per-surface silent answers among the floors of /about', () => {
    const page = pageFloors(SITE_AUDIT_FIXTURE, '/about/');
    const counts = SITE_AUDIT_FIXTURE.headline.answersSilentOnDisclosureBySurface.filter(
      (entry) => entry.count.k > 0,
    );
    expect(counts.length).toBeGreaterThan(0);
    for (const entry of counts) {
      expect(page.numbers.개.has(entry.count.k), entry.surfaceId).toBe(true);
      const cell = `<td>${String(entry.count.n)}개 중 최소 ${String(entry.count.k)}개</td>`;
      expect(bareFloorCounts(cell, page)).toEqual([]);
      expect(bareFloorCounts(cell.replace('최소 ', ''), page).length).toBeGreaterThan(0);
    }
  });

  it('takes no floors on the GenRank-cited page, whose counts are exact', () => {
    const about = pageFloors(SITE_AUDIT_FIXTURE, '/about/');
    expect(about.numbers.개.size).toBeGreaterThan(0);
    const cited = pageFloors(SITE_AUDIT_FIXTURE, GENRANK_CITED_PATH);
    expect([...cited.numbers.쌍, ...cited.numbers.곳, ...cited.numbers.개]).toEqual([]);
    const [count] = about.numbers.개;
    const line = `네이버 AI탭 71개 중 ${String(count)}개 (자체 계산)`;
    expect(bareFloorCountsInText(line, cited)).toEqual([]);
  });

  it('takes every lower-bound class row and the stale pages of a question', () => {
    const pagesOf: Record<AuditLabelClass, number> = {
      disclosed: 11,
      brand_side: 12,
      affiliate_link_only: 13,
      no_text_label: 90,
      unreachable: 90,
      not_checked: 90,
    };
    const { audit, label } = withQuestion((item) => ({
      ...item,
      stalePages: 7,
      rows: item.rows.map((row) => ({ ...row, pages: pagesOf[row.labelClass] })),
    }));
    const found = pageFloors(audit, `/q/${label.questionSlug}/`).numbers.곳;
    for (const value of [7, 11, 12, 13]) expect(found.has(value)).toBe(true);
    expect(found.has(90)).toBe(false);
  });

  it("takes each brand's named and disclosed pages, never its pages with no text label", () => {
    const { audit, label } = withQuestion((item) => ({
      ...item,
      brandSupport: item.brandSupport.slice(0, 1).map((brand) => ({
        ...brand,
        counts: { ...brand.counts, named: 41, disclosed: 42, noTextLabel: 93, notRead: 94 },
      })),
    }));
    const found = pageFloors(audit, `/q/${label.questionSlug}/`).numbers.곳;
    for (const value of [41, 42]) expect(found.has(value)).toBe(true);
    for (const value of [93, 94]) expect(found.has(value)).toBe(false);
  });

  it('accepts the brand count line and flags its no-label count written with "최소"', () => {
    const line =
      '이름이 나온 읽은 인용 페이지 최소 6곳 · 협찬·제휴 표시 있음 최소 1 · 이 브랜드 쪽 2 · 글자로 된 표시를 못 찾은 곳 3';
    expect(bareFloorCountsInText(line, floors({ pages: [6, 1] }))).toEqual([]);
    expect(
      bareFloorCountsInText('글자로 된 표시를 못 찾은 곳 최소 3', floors({ pages: [] })),
    ).toEqual([expect.stringContaining('no-label count')]);
    expect(
      bareFloorCountsInText('이름이 나온 읽은 인용 페이지 6곳', floors({ pages: [6] })),
    ).toHaveLength(1);
  });

  it("takes each answer's paired sentences, its folded paired sentences and the question total", () => {
    const opening = '1. 예산별 대표 모델';
    const { audit, label } = withQuestion((item) => ({
      ...item,
      answers: item.answers.slice(0, 1).map((first) => ({
        ...first,
        sentences: [
          { ...sentence(false), text: opening },
          sentence(true),
          { ...sentence(false), text: '2. 소재별 특징' },
          ...Array.from({ length: 13 }, () => sentence(true)),
        ],
      })),
    }));
    const found = pageFloors(audit, `/q/${label.questionSlug}/`).numbers.개;
    // 14 paired in the answer, 13 of them after the first heading and paragraph, which stay open.
    expect(found.has(14)).toBe(true);
    expect(found.has(13)).toBe(true);
  });
});

describe('the landing finding and two-brand line', () => {
  const audit: SiteAudit = SITE_AUDIT_FIXTURE;

  it('counts the finding numbers among the landing floors', () => {
    const finding = landingFinding(audit);
    if (finding === undefined) throw new Error('the fixture has a finding');
    const landing = pageFloors(audit, '/');
    expect(landing.numbers['개'].has(finding.answers.k)).toBe(true);
    if (finding.part.kind === 'disclosed_sentences') {
      expect(landing.numbers['개'].has(finding.part.sentences)).toBe(true);
    }
    const bare = `<p>${finding.sentence.replace('최소 ', '')}</p>`;
    expect(bareFloorCounts(bare, landing).length).toBeGreaterThan(0);
    expect(bareFloorCounts(`<p>${finding.sentence}</p>`, landing)).toEqual([]);
  });

  it('counts the silent answers among the floors of the landing and /about', () => {
    const finding = landingFinding(audit);
    if (finding?.silentSentence == null) throw new Error('the fixture has a silent count');
    const { headline } = audit;
    for (const route of ['/', '/about/']) {
      const page = pageFloors(audit, route);
      expect(page.numbers['개'].has(headline.answersSilentOnDisclosure.k), route).toBe(true);
      for (const entry of headline.answersSilentOnDisclosureBySurface) {
        if (entry.count.k > 0) expect(page.numbers['개'].has(entry.count.k), route).toBe(true);
      }
    }
    const landing = pageFloors(audit, '/');
    expect(landing.numbers['개'].has(finding.silent.k)).toBe(true);
    expect(bareFloorCounts(`<p>${finding.silentSentence}</p>`, landing)).toEqual([]);
    const bare = `<p>${finding.silentSentence.replace('최소 ', '')}</p>`;
    expect(bareFloorCounts(bare, landing).length).toBeGreaterThan(0);
  });

  it('counts the pairs on disclosed pages among the /copied/ floors', () => {
    const entries = disclosedPairEntries(audit);
    const page = pageFloors(audit, COPIED_PATH);
    expect(page.numbers['쌍'].has(audit.headline.pairsOnDisclosedPages.k)).toBe(true);
    const lede = copiedLede('2026년 12월 20일 에디션', entries);
    expect(bareFloorCountsInText(lede, page)).toEqual([]);
    expect(bareFloorCountsInText(lede.replace('최소 ', ''), page).length).toBeGreaterThan(0);
  });

  it('flags a no-label count written with 최소 in the two-brand row and reads the rest as exact', () => {
    const line = (text: string): string =>
      `<div class="result__brands" data-lead-brands><p class="result__brands-row"><span class="result__brands-k">남는 인용 페이지</span> <span class="result__brand" data-lead-brand-item><a href="/q/x/#b=a,b" data-lead-brand data-no-label="3"><span class="result__brand-name">템퍼</span> <span class="result__brand-n">${text}</span></a></span></p><p class="result__brands-note" data-lead-caution>표시를 못 찾았다고 협찬이 없던 건 아니에요</p></div>`;
    const page = floors({ pages: [3] });
    expect(bareFloorCounts(line('3곳'), page)).toEqual([]);
    expect(bareFloorCounts(line('최소 3곳'), page)).toEqual([
      'no-label count written as a lower bound: [템퍼 최소 3곳]',
    ]);
  });
});

describe('the steady block', () => {
  const question = SITE_AUDIT_FIXTURE.questions[0];
  const fixtureSteady = question?.steady;
  if (question === undefined || fixtureSteady === null || fixtureSteady === undefined) {
    throw new Error('the first fixture question has a steady answer');
  }
  const { shown } = fixtureSteady;
  const route = `/q/${question.questionSlug}/`;

  it('counts the two-week and four-week counts among the question floors', () => {
    const steady = { ...fixtureSteady, shown: { ...shown, inTwoWeeks: 41, inFourWeeks: 43 } };
    const audit = { ...SITE_AUDIT_FIXTURE, questions: [{ ...question, steady }] };
    const { numbers } = pageFloors(audit, route);
    expect(numbers.곳.has(41)).toBe(true);
    expect(numbers.곳.has(43)).toBe(true);
    expect(
      bareFloorCountsInText('두 주 이상 인용한 곳은 41곳', pageFloors(audit, route)),
    ).toHaveLength(1);
    expect(
      bareFloorCountsInText('네 주 이상 인용한 곳은 최소 43곳이에요', pageFloors(audit, route)),
    ).toEqual([]);
  });

  it('reads the address total and the qualifying services as exact', () => {
    const pages = floors({ pages: [3] });
    expect(bareFloorCountsInText('인용한 페이지는 주소 기준 3곳이에요', pages)).toEqual([]);
    expect(bareFloorCountsInText('이 기준을 채운 AI는 3곳이고', pages)).toEqual([]);
    expect(bareFloorCountsInText('인용한 곳은 3곳이에요', pages)).toHaveLength(1);
  });

  it('counts the headline four-week counts among the /about floors', () => {
    const headline = {
      ...SITE_AUDIT_FIXTURE.headline,
      steady: { ...SITE_AUDIT_FIXTURE.headline.steady, inFourWeeks: 47, rowsInFourWeeks: 53 },
    };
    const { numbers } = pageFloors({ ...SITE_AUDIT_FIXTURE, headline }, '/about/');
    expect(numbers.곳.has(47)).toBe(true);
    expect(numbers.곳.has(53)).toBe(true);
  });
});
