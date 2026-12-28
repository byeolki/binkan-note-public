import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ONE_LIST_CHECKS,
  isCheckedInMainText,
  type OneListCheck,
} from '../../src/components/one-list-checks.ts';
import {
  LANDING_ONE_LIST_MAX_CHARS,
  MIN_LISTED_BRANDS,
  ONE_LIST_NOTE,
  answerCase,
  answerOneListLine,
  caseKey,
  casesByCategory,
  categoryOneListLine,
  chipCase,
  chipOneLists,
  holdingPages,
  holdingPagesText,
  landingOneList,
  landingOneListSentence,
  landingOneListText,
  oneListCases,
  oneListCount,
  oneListLede,
  routeCases,
  shortPageName,
  shownPage,
  type OneListCase,
} from '../../src/components/one-list-view.ts';
import type { QuestionLabel } from '../../src/contracts/types.ts';
import {
  RECORDED_CASE,
  auditWithRecordedCase,
  brandsOnPages,
  oneListAnswer,
  oneListBrand,
  oneListLabel,
  oneListSource,
} from './one-list-helpers.ts';

const graphemes = new Intl.Segmenter('ko', { granularity: 'grapheme' });
const graphemeCount = (text: string): number => Array.from(graphemes.segment(text)).length;

const GPT = 'openai/gpt';
const CLAUDE = 'anthropic/claude';
const PAGE_A = 'https://a.example.com/list';
const PAGE_B = 'https://b.example.com/list';
const PAGE_C = 'https://c.example.com/list';

function check(item: OneListCase, result: OneListCheck['result']): OneListCheck {
  return {
    ...caseKey(item),
    result,
    names: item.names.map((name) => ({ name, foundIn: 'body text' })),
    checkedOn: '2026-12-26',
  };
}

describe('holdingPages', () => {
  it('never counts an answer that names fewer than the threshold', () => {
    expect(MIN_LISTED_BRANDS).toBe(4);
    const label = oneListLabel({
      slug: 'three',
      answers: [oneListAnswer(GPT, [PAGE_A])],
      brands: brandsOnPages(3, [GPT], [[PAGE_A, 'no_text_label']]),
      sources: [oneListSource(PAGE_A)],
    });
    expect(holdingPages(label, label.answers[0] ?? oneListAnswer(GPT, []))).toEqual([]);
    expect(oneListCases([label])).toEqual([]);
  });

  it('counts four names all on one read page', () => {
    const label = oneListLabel({
      slug: 'four',
      answers: [oneListAnswer(GPT, [PAGE_A])],
      brands: brandsOnPages(4, [GPT], [[PAGE_A, 'no_text_label']]),
      sources: [oneListSource(PAGE_A)],
    });
    const [item] = oneListCases([label]);
    expect(item?.names).toEqual(['브랜드1', '브랜드2', '브랜드3', '브랜드4']);
    expect(item?.pages.map((page) => page.url)).toEqual([PAGE_A]);
    expect(item?.isFirstCitation).toBe(true);
  });

  it('counts any read class, own and disclosed pages included', () => {
    const brands = [
      oneListBrand('가', [GPT], [[PAGE_A, 'own']]),
      oneListBrand('나', [GPT], [[PAGE_A, 'disclosed']]),
      oneListBrand('다', [GPT], [[PAGE_A, 'other_brand']]),
      oneListBrand('라', [GPT], [[PAGE_A, 'no_text_label']]),
    ];
    const label = oneListLabel({
      slug: 'classes',
      answers: [oneListAnswer(GPT, [PAGE_A])],
      brands,
      sources: [oneListSource(PAGE_A)],
    });
    expect(oneListCases([label])).toHaveLength(1);
  });

  it('does not count a page that names all but one', () => {
    const brands = [
      ...brandsOnPages(3, [GPT], [[PAGE_A, 'no_text_label']]),
      oneListBrand('빠진브랜드', [GPT], [[PAGE_B, 'no_text_label']]),
    ];
    const label = oneListLabel({
      slug: 'missing-one',
      answers: [oneListAnswer(GPT, [PAGE_A, PAGE_B])],
      brands,
      sources: [oneListSource(PAGE_A), oneListSource(PAGE_B)],
    });
    expect(oneListCases([label])).toEqual([]);
  });

  it('never counts a page that was not read', () => {
    const brands = [
      ...brandsOnPages(3, [GPT], [[PAGE_A, 'no_text_label']]),
      oneListBrand('못읽음', [GPT], [[PAGE_A, 'not_read']]),
    ];
    const label = oneListLabel({
      slug: 'not-read',
      answers: [oneListAnswer(GPT, [PAGE_A])],
      brands,
      sources: [oneListSource(PAGE_A)],
    });
    expect(oneListCases([label])).toEqual([]);
  });

  it('skips a cited URL the sources do not list and reads a twin URL as its page', () => {
    const twin = 'https://a.example.com/list?ref=twin';
    const label = oneListLabel({
      slug: 'twins',
      answers: [oneListAnswer(GPT, ['https://gone.example.com/', twin])],
      brands: brandsOnPages(4, [GPT], [[PAGE_A, 'no_text_label']]),
      sources: [oneListSource(PAGE_A, { twinUrls: [twin] })],
    });
    const [item] = oneListCases([label]);
    expect(item?.pages.map((page) => page.url)).toEqual([PAGE_A]);
    expect(item?.isFirstCitation).toBe(false);
  });

  it('counts a page once when the answer cites it under two URLs', () => {
    const twin = 'https://a.example.com/list?ref=twin';
    const label = oneListLabel({
      slug: 'cited-twice',
      answers: [oneListAnswer(GPT, [PAGE_A, twin])],
      brands: brandsOnPages(4, [GPT], [[PAGE_A, 'no_text_label']]),
      sources: [oneListSource(PAGE_A, { twinUrls: [twin] })],
    });
    const [item] = oneListCases([label]);
    expect(item?.pages.map((page) => page.url)).toEqual([PAGE_A]);
    expect(item?.isFirstCitation).toBe(true);
  });

  it('shows the first holding page in the answer citation order', () => {
    const label = oneListLabel({
      slug: 'order',
      answers: [oneListAnswer(GPT, [PAGE_C, PAGE_B, PAGE_A])],
      brands: brandsOnPages(
        4,
        [GPT],
        [
          [PAGE_A, 'no_text_label'],
          [PAGE_B, 'no_text_label'],
        ],
      ),
      sources: [oneListSource(PAGE_A), oneListSource(PAGE_B), oneListSource(PAGE_C)],
    });
    const [item] = oneListCases([label]);
    if (item === undefined) throw new Error('expected a case');
    expect(shownPage(item).url).toBe(PAGE_B);
    expect(item.pages.map((page) => page.url)).toEqual([PAGE_B, PAGE_A]);
    expect(item.isFirstCitation).toBe(false);
  });

  it('reads each answer with its own brand list', () => {
    const brands = [
      ...brandsOnPages(4, [GPT, CLAUDE], [[PAGE_A, 'no_text_label']]),
      oneListBrand('클로드만', [CLAUDE], [[PAGE_B, 'no_text_label']]),
    ];
    const label = oneListLabel({
      slug: 'per-answer',
      answers: [oneListAnswer(GPT, [PAGE_A]), oneListAnswer(CLAUDE, [PAGE_A])],
      brands,
      sources: [oneListSource(PAGE_A), oneListSource(PAGE_B)],
    });
    expect(oneListCases([label]).map((item) => item.surfaceId)).toEqual([GPT]);
  });
});

describe('oneListCount', () => {
  const holding = oneListLabel({
    slug: 'q-holding',
    categoryKey: 'cat-a',
    answers: [oneListAnswer(GPT, [PAGE_A]), oneListAnswer(CLAUDE, [PAGE_B])],
    brands: brandsOnPages(4, [GPT, CLAUDE], [[PAGE_A, 'no_text_label']]),
    sources: [oneListSource(PAGE_A), oneListSource(PAGE_B)],
  });
  const uncited = oneListLabel({
    slug: 'q-uncited',
    categoryKey: 'cat-b',
    answers: [oneListAnswer(GPT, []), oneListAnswer(CLAUDE, [PAGE_C])],
    brands: brandsOnPages(5, [GPT, CLAUDE], [[PAGE_C, 'no_text_label']]),
    sources: [oneListSource(PAGE_C)],
  });
  const few = oneListLabel({
    slug: 'q-few',
    categoryKey: 'cat-b',
    answers: [oneListAnswer(GPT, [PAGE_C])],
    brands: brandsOnPages(2, [GPT], [[PAGE_C, 'no_text_label']]),
    sources: [oneListSource(PAGE_C)],
  });
  const questions = [holding, uncited, few];
  const cases = oneListCases(questions);

  it('counts listing answers with a citation, holding answers and questions', () => {
    expect(oneListCount(questions, cases)).toEqual({
      listing: 3,
      holding: 2,
      questions: 3,
      questionsWithCase: 2,
    });
  });

  it('adds category counts up to the edition count', () => {
    const byCategory = ['cat-a', 'cat-b'].map((key) => {
      const inCategory = questions.filter((label) => label.categoryKey === key);
      return oneListCount(inCategory, cases);
    });
    const sum = (pick: (count: (typeof byCategory)[number]) => number): number =>
      byCategory.reduce((total, count) => total + pick(count), 0);
    const edition = oneListCount(questions, cases);
    expect(sum((count) => count.listing)).toBe(edition.listing);
    expect(sum((count) => count.holding)).toBe(edition.holding);
    expect(sum((count) => count.questions)).toBe(edition.questions);
    expect(sum((count) => count.questionsWithCase)).toBe(edition.questionsWithCase);
  });

  it('groups cases by category in the given order and leaves empty groups out', () => {
    const groups = casesByCategory(
      [
        { categoryKey: 'cat-b', nameKo: '나' },
        { categoryKey: 'cat-empty', nameKo: '빈' },
        { categoryKey: 'cat-a', nameKo: '가' },
      ],
      cases,
    );
    expect(groups.map((group) => [group.categoryKey, group.cases.length])).toEqual([
      ['cat-b', 1],
      ['cat-a', 1],
    ]);
  });
});

describe('hand checks', () => {
  const label = oneListLabel({
    slug: 'checked',
    answers: [oneListAnswer(GPT, [PAGE_A]), oneListAnswer(CLAUDE, [PAGE_B])],
    brands: [
      ...brandsOnPages(
        4,
        [GPT, CLAUDE],
        [
          [PAGE_A, 'no_text_label'],
          [PAGE_B, 'no_text_label'],
        ],
      ),
      oneListBrand('추가', [GPT], [[PAGE_A, 'no_text_label']]),
    ],
    sources: [oneListSource(PAGE_A), oneListSource(PAGE_B)],
  });
  const [gpt, claude] = oneListCases([label]);
  if (gpt === undefined || claude === undefined) throw new Error('expected two cases');

  it('leaves a case with a name outside the main text off the route and the question page', () => {
    const checks = [check(gpt, 'outside_main_text')];
    expect(routeCases([label], checks).map((item) => item.surfaceId)).toEqual([CLAUDE]);
    expect(answerCase(label, { surfaceId: GPT }, checks)).toBeUndefined();
    expect(answerCase(label, { surfaceId: CLAUDE }, checks)?.surfaceId).toBe(CLAUDE);
  });

  it('keeps an unopened or unchecked case on the route but never on a chip', () => {
    const checks = [check(gpt, 'not_opened')];
    expect(routeCases([label], checks)).toHaveLength(2);
    expect(chipCase(routeCases([label], checks), label.categoryKey, checks)).toBeUndefined();
  });

  it('picks the chip case with the most names among checked ones', () => {
    const checks = [check(gpt, 'main_text'), check(claude, 'main_text')];
    expect(chipCase(oneListCases([label]), label.categoryKey, checks)?.surfaceId).toBe(GPT);
    expect(chipCase(oneListCases([label]), 'other-category', checks)).toBeUndefined();
  });

  it('never picks a checked case whose question is not about the chip subject', () => {
    const delivery = oneListLabel({
      slug: 'baby-food-delivery',
      categoryKey: 'services-food',
      questionText: '이유식 배달 업체 추천해 줘',
      answers: [oneListAnswer(GPT, [PAGE_A])],
      brands: brandsOnPages(5, [GPT], [[PAGE_A, 'no_text_label']]),
      sources: [oneListSource(PAGE_A)],
    });
    const mealKit = oneListLabel({
      slug: 'meal-kit',
      categoryKey: 'services-food',
      questionText: '가성비 좋은 밀키트 서비스는?',
      answers: [oneListAnswer(GPT, [PAGE_A])],
      brands: brandsOnPages(4, [GPT], [[PAGE_A, 'no_text_label']]),
      sources: [oneListSource(PAGE_A)],
    });
    const onlyDelivery = oneListCases([delivery]);
    const deliveryChecks = onlyDelivery.map((item) => check(item, 'main_text'));
    expect(chipCase(onlyDelivery, 'services-food', deliveryChecks)).toBeUndefined();
    const both = oneListCases([delivery, mealKit]);
    const checks = both.map((item) => check(item, 'main_text'));
    expect(chipCase(both, 'services-food', checks)?.questionSlug).toBe('meal-kit');
  });

  it('picks a first citation before more names, then more names, then question order', () => {
    const moreNamesNotFirst = oneListLabel({
      slug: 'more-names-not-first',
      answers: [oneListAnswer(GPT, [PAGE_C, PAGE_A])],
      brands: brandsOnPages(6, [GPT], [[PAGE_A, 'no_text_label']]),
      sources: [oneListSource(PAGE_A), oneListSource(PAGE_C)],
    });
    const later = oneListLabel({
      slug: 'later',
      answers: [oneListAnswer(GPT, [PAGE_A])],
      brands: brandsOnPages(4, [GPT], [[PAGE_A, 'no_text_label']]),
      sources: [oneListSource(PAGE_A)],
    });
    const earlier = oneListLabel({
      slug: 'earlier',
      answers: [oneListAnswer(GPT, [PAGE_A])],
      brands: brandsOnPages(4, [GPT], [[PAGE_A, 'no_text_label']]),
      sources: [oneListSource(PAGE_A)],
    });
    const moreNamesFirst = oneListLabel({
      slug: 'more-names-first',
      answers: [oneListAnswer(GPT, [PAGE_A])],
      brands: brandsOnPages(5, [GPT], [[PAGE_A, 'no_text_label']]),
      sources: [oneListSource(PAGE_A)],
    });
    const pick = (labels: QuestionLabel[]): string | undefined => {
      const cases = oneListCases(labels);
      const checks = cases.map((item) => check(item, 'main_text'));
      return chipCase(cases, earlier.categoryKey, checks)?.questionSlug;
    };
    expect(pick([moreNamesNotFirst, earlier, later])).toBe('earlier');
    expect(pick([moreNamesNotFirst, earlier, moreNamesFirst])).toBe('more-names-first');
    expect(pick([moreNamesNotFirst])).toBe('more-names-not-first');
  });

  it('does not count a check whose names differ from the case', () => {
    const recorded = check(gpt, 'main_text');
    const withNewName = { ...recorded, names: recorded.names.slice(1) };
    expect(isCheckedInMainText([recorded], caseKey(gpt))).toBe(true);
    expect(isCheckedInMainText([withNewName], caseKey(gpt))).toBe(false);
    const reordered = { ...recorded, names: recorded.names.toReversed() };
    expect(isCheckedInMainText([reordered], caseKey(gpt))).toBe(true);
  });

  it('fails the landing build for an edition with chip cases and no record entry for its week', () => {
    const chips = [{ categoryKey: label.categoryKey }];
    const otherWeek = { ...check(gpt, 'main_text'), week: '2026-12-13' };
    expect(() => chipOneLists([label], chips, [otherWeek], () => 'GPT')).toThrow(
      `one-list hand-check record has no entry for week ${label.week}`,
    );
    expect(chipOneLists([label], [{ categoryKey: 'other' }], [otherWeek], () => 'GPT')).toEqual([
      null,
    ]);
    expect(chipOneLists([label], chips, [check(gpt, 'not_opened')], () => 'GPT')).toEqual([null]);
  });
});

describe('copy', () => {
  it('writes the route sentence with the edition, the four counts and our calculation', () => {
    const lede = oneListLede('2026년 12월 20일 에디션', {
      listing: 364,
      holding: 53,
      questions: 86,
      questionsWithCase: 34,
    });
    expect(lede).toBe(
      '2026년 12월 20일 에디션에서 브랜드를 4곳 이상 꼽은 AI 답변 364개 중 최소 53개는 꼽은 이름이 인용한 글 한 편에 모두 나와요(자체 계산). 질문 86개 중 34개에서 이런 답변이 있었어요.',
    );
  });

  it('does not print a zero as a lower bound', () => {
    const count = { listing: 12, holding: 0, questions: 3, questionsWithCase: 0 };
    expect(oneListLede('2026년 12월 20일 에디션', count)).toContain('찾지 못했어요(자체 계산)');
    expect(oneListLede('2026년 12월 20일 에디션', count)).not.toContain('0개');
    expect(categoryOneListLine(count)).toBeNull();
    expect(categoryOneListLine({ ...count, holding: 2 })).toBe(
      '이 분야에서 브랜드를 4곳 이상 꼽은 답변 12개 중 최소 2개는 꼽은 이름이 인용한 글 한 편에 모두 있어요(자체 계산).',
    );
  });

  it('names the list and the number of holding pages under an answer', () => {
    const names = ['지누스', '템퍼', '시몬스', '씰리', '에이스침대'];
    const page = oneListSource(PAGE_A);
    expect(answerOneListLine({ names, pages: [page] })).toBe(
      '이 답변이 꼽은 5곳(지누스, 템퍼, 시몬스, 씰리, 에이스침대)은 이 답변이 인용한 글 한 편에 모두 나와요.',
    );
    expect(answerOneListLine({ names, pages: [page, page, page] })).toMatch(
      /나와요\. 이런 글이 최소 3곳 있어요\.$/u,
    );
    // Unread pages and missed spellings can only add holding pages.
    expect(holdingPagesText(2)).toBe('이런 글이 최소 2곳 있어요');
    expect(ONE_LIST_NOTE).toBe(
      '이름이 모두 나온다는 것만 셌어요(자체 계산). 이 글을 그대로 옮겼다는 뜻은 아니에요.',
    );
  });

  it('cuts a stored title at its run-on and at a space within the limit', () => {
    const source = { title: RECORDED_CASE.title, domain: 'brikorea.com' };
    expect(shortPageName(source, 80)).toBe(
      '[브랜드평판] 매트리스 브랜드 2025년 7월 빅데이터 분석결과',
    );
    expect(shortPageName(source, 17)).toBe('[브랜드평판] 매트리스 브랜드…');
    expect(shortPageName(source, 16)).toBe('[브랜드평판] 매트리스…');
    for (const max of [8, 12, 16, 17, 30]) {
      expect(graphemeCount(shortPageName(source, max)), String(max)).toBeLessThanOrEqual(max);
    }
    expect(shortPageName({ title: '띄어쓰기없는아주긴제목', domain: 'x.example' }, 6)).toBe(
      '띄어쓰기없…',
    );
    expect(shortPageName({ title: null, domain: 'example.com' }, 20)).toBe('example.com');
  });

  it('keeps the landing line within its budget and drops a title too short to say anything', () => {
    const [item] = oneListCases(auditWithRecordedCase().questions.slice(-1));
    if (item === undefined) throw new Error('expected the recorded case');
    const line = landingOneList(item, '구글 AI 개요');
    expect(landingOneListSentence(line)).toBe(
      "'허리가 안 좋은 사람에게 좋은 매트리스 브랜드는?'에 구글 AI 개요가 꼽은 브랜드 5곳은 인용한 글 한 편에 다 나와요: [브랜드평판] 매트리스…",
    );
    expect(graphemeCount(landingOneListText(line))).toBeLessThanOrEqual(LANDING_ONE_LIST_MAX_CHARS);
    expect(line.href).toBe('/one-list/#mattress-brands-back-pain--serpapi-google-ai-overview');
    const long = { ...item, questionText: `${'아주 긴 질문 문장 '.repeat(5)}어디야?` };
    const cut = landingOneList(long, '구글 AI 개요');
    expect(cut.title).toBeNull();
    expect(landingOneListText(cut)).toMatch(/다 나와요 \(보기\) 자체 계산$/u);
  });

  it('gives each chip the line of its checked case and nothing to a chip without one', () => {
    const audit = auditWithRecordedCase();
    const lines = chipOneLists(
      audit.questions,
      [{ categoryKey: 'products-home-mattresses' }, { categoryKey: 'places-cafes' }],
      ONE_LIST_CHECKS,
      () => '구글 AI 개요',
    );
    expect(lines[0]?.item.questionSlug).toBe(RECORDED_CASE.slug);
    expect(lines[1]).toBeNull();
  });
});

describe('the hand-check record', () => {
  it('records at least four names and a web address per entry, and the README case in main text', () => {
    for (const entry of ONE_LIST_CHECKS) {
      expect(entry.names.length, entry.questionSlug).toBeGreaterThanOrEqual(MIN_LISTED_BRANDS);
      expect(new URL(entry.url).protocol).toMatch(/^https?:$/u);
    }
    expect(
      isCheckedInMainText(ONE_LIST_CHECKS, {
        week: RECORDED_CASE.week,
        questionSlug: RECORDED_CASE.slug,
        surfaceId: RECORDED_CASE.surfaceId,
        url: RECORDED_CASE.url,
        names: RECORDED_CASE.names,
      }),
    ).toBe(true);
  });

  it('records the case the README names', () => {
    const readmeCase = {
      week: '2026-12-27',
      questionSlug: 'education-best-general-2',
      surfaceId: 'serpapi/naver-ai-mode',
      url: 'https://blog.naver.com/sejong3831779/224505199057',
      names: ['메가스터디', '대성마이맥', '이투스', 'EBSi'],
    };
    expect(isCheckedInMainText(ONE_LIST_CHECKS, readmeCase)).toBe(true);
    const readme = readFileSync('README.md', 'utf8');
    const item = readme.split('\n').find((line) => line.includes('한 글에 다 있는 목록'));
    expect(item).toBeDefined();
    expect(item).toContain("'고등학생 인강 사이트 어디가 좋아?'에 네이버 AI탭이 꼽은 4곳");
    expect(item).toContain(
      '고등 인강 추천 & 사이트 비교 총정리! 메가스터디·대성마이맥·이투스·EBSi 선택법',
    );
    expect(item).toContain('/one-list/');
  });
});
