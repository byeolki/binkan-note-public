import { describe, expect, it } from 'vitest';
import { loadDerivedSite } from '../../src/contracts/load-derived-site.ts';
import type { QuestionLabel } from '../../src/contracts/types.ts';
import { groupBlocks, openGroupCount, sentenceBlocks } from '../../src/components/answer-view.ts';
import { floorCount } from '../../src/components/label-copy.ts';
import { toDoSteps } from '../../src/components/landing-result.ts';
import { MAX_PICKED_BRANDS, hashFor, pickedFromHash } from '../../src/components/question-pick.ts';
import {
  FLAG_DISCLAIMER,
  brandLines,
  leadBrands,
  questionChange,
  rivalStepLines,
  toDoCount,
  toDoList,
  toggleStepCopy,
} from '../../src/components/question-top.ts';

const site = loadDerivedSite('fixtures/snapshot/site-derived.json');
const questions: QuestionLabel[] = site.audit?.questions ?? [];
const noSitePath = (): null => null;

describe('floor counts', () => {
  it('says "최소" for a count above zero and writes a zero plain', () => {
    expect(floorCount(0, '곳')).toBe('0곳');
    expect(floorCount(3, '쌍')).toBe('최소 3쌍');
  });
});

describe('결제 전에 할 일', () => {
  it('has as many steps as the landing button counts, for every question', () => {
    for (const label of questions) {
      const steps = toDoList(label);
      expect(steps.length, label.questionSlug).toBe(toDoSteps(label));
      expect(toDoCount(label)).toBe(steps.length);
      expect(steps.at(-1)?.kind).toBe('closing');
    }
  });

  it('keeps the contract order of the lead steps', () => {
    for (const label of questions) {
      const order = label.beforePaying
        .map((item) => item.kind)
        .filter((kind, index, all) => kind !== 'copy_question' && all.indexOf(kind) === index)
        .filter((kind) =>
          ['rival_page', 'toggle', 'disclosed_pair', 'most_cited_pages'].includes(kind),
        );
      const kinds = toDoList(label)
        .map((step) => step.kind)
        .filter((kind) => kind !== 'closing');
      expect([...new Set(kinds)]).toEqual(order);
    }
  });

  it('lists each re-ask destination once and carries the question text only', () => {
    for (const label of questions) {
      const closing = toDoList(label).at(-1);
      if (closing?.kind !== 'closing') throw new Error('no closing step');
      const urls = closing.reAsk.map((link) => link.url);
      expect(new Set(urls).size).toBe(urls.length);
      expect(closing.questionText).toBe(label.questionText);
    }
  });
});

describe("the '협찬 빼고 보기' step", () => {
  const STRIKE = /줄을 [그긋]|줄이 그/u;
  const FOLD = '접';

  it('only folds pages when nothing is struck, and says no sentence is struck', () => {
    const copy = toggleStepCopy({ sentences: 0, answers: 0, pages: 3 });
    expect(copy.what).toContain('이 질문의 인용 페이지 가운데 협찬·제휴 표시를 찾은 3곳을');
    expect(copy.what).not.toContain('답변마다');
    expect(copy.what).toContain('줄을 긋는 문장이 없어요');
    expect(copy.off).toBe('꺼짐 · 켜면 아래 인용 페이지 목록에서 표시를 찾은 3곳이 접혀요');
    expect(copy.on).toBe('켜짐 · 아래 인용 페이지 목록에서 표시를 찾은 3곳을 접었어요');
    expect(copy.off).not.toMatch(STRIKE);
    expect(copy.on).not.toMatch(STRIKE);
  });

  it('names whole answers, not near-identical sentences, when only answers are struck', () => {
    const copy = toggleStepCopy({ sentences: 0, answers: 2, pages: 0 });
    expect(copy.what).toBe(
      '인용한 페이지가 모두 협찬·제휴 표시가 있는 답변 2개 전체에 줄을 긋고 답변을 다시 읽어 보세요.',
    );
    expect(copy.what).not.toContain('거의 같은');
    expect(copy.off).toBe('꺼짐 · 켜면 아래 답변 2개 전체에 줄이 그어져요');
    expect(copy.on).toBe('켜짐 · 아래 답변 2개 전체에 줄을 그었어요');
  });

  it('names the near-identical sentences when only sentences are struck', () => {
    const copy = toggleStepCopy({ sentences: 1, answers: 0, pages: 0 });
    expect(copy.what).toBe(
      '표시가 있는 페이지와 거의 같은 문장 1개에 줄을 긋고 답변을 다시 읽어 보세요.',
    );
    expect(copy.on).toBe('켜짐 · 아래 답변 문장 1개에 줄을 그었어요');
    expect(copy.off).not.toContain(FOLD);
  });

  it('names sentences and folded pages together', () => {
    const copy = toggleStepCopy({ sentences: 2, answers: 0, pages: 1 });
    expect(copy.what).toContain('거의 같은 문장 2개에 줄을 긋고');
    expect(copy.what).toContain('표시를 찾은 1곳을 접은 뒤');
    expect(copy.off).toBe(
      '꺼짐 · 켜면 아래 답변 문장 2개에 줄이 그어지고 표시를 찾은 인용 페이지 1곳이 접혀요',
    );
    expect(copy.on).toBe(
      '켜짐 · 아래 답변 문장 2개에 줄을 긋고 표시를 찾은 인용 페이지 1곳을 접었어요',
    );
  });

  it('names answers and folded pages together', () => {
    const copy = toggleStepCopy({ sentences: 0, answers: 1, pages: 2 });
    expect(copy.what).toContain('답변 1개 전체에 줄을 긋고');
    expect(copy.what).not.toContain('거의 같은');
    expect(copy.on).toBe(
      '켜짐 · 아래 답변 1개 전체에 줄을 긋고 표시를 찾은 인용 페이지 2곳을 접었어요',
    );
  });

  it('names answers struck whole apart from sentences in the other answers', () => {
    const copy = toggleStepCopy({ sentences: 1, answers: 1, pages: 0 });
    expect(copy.what).toContain(
      '답변 1개 전체와 다른 답변에서 표시가 있는 페이지와 거의 같은 문장 1개',
    );
    expect(copy.on).toBe('켜짐 · 아래 답변 1개 전체와 다른 답변의 문장 1개에 줄을 그었어요');
  });

  it('names all three when the switch does all three', () => {
    const copy = toggleStepCopy({ sentences: 1, answers: 1, pages: 2 });
    expect(copy.off).toBe(
      '꺼짐 · 켜면 아래 답변 1개 전체와 다른 답변의 문장 1개에 줄이 그어지고 표시를 찾은 인용 페이지 2곳이 접혀요',
    );
    expect(copy.on).toContain('2곳을 접었어요');
  });

  it('gives every question with the step its own copy from its effect', () => {
    for (const label of questions) {
      for (const step of toDoList(label)) {
        if (step.kind !== 'toggle') continue;
        expect(step.copy).toEqual(toggleStepCopy(label.toggleEffect));
        const strikes = label.toggleEffect.sentences + label.toggleEffect.answers > 0;
        expect(STRIKE.test(step.copy.on), label.questionSlug).toBe(strikes);
      }
    }
  });
});

describe('the rival-page step', () => {
  it('keeps the flagged sentence to read pages and puts unread pages aside', () => {
    const [line] = rivalStepLines([{ name: '포근침대', named: 2, notRead: 3 }]);
    expect(line).toBe(
      '읽은 인용 페이지 가운데 포근침대 이름이 나온 2곳 모두 협찬·제휴 표시가 있거나 그 브랜드 쪽 페이지였어요 (읽지 못한 3곳 제외).',
    );
  });

  it('leaves the unread note out when every page was read', () => {
    expect(rivalStepLines([{ name: '포근침대', named: 2, notRead: 0 }])).toEqual([
      '읽은 인용 페이지 가운데 포근침대 이름이 나온 2곳 모두 협찬·제휴 표시가 있거나 그 브랜드 쪽 페이지였어요.',
    ]);
  });

  it('carries the counts of the brand rows it was picked for', () => {
    for (const label of questions) {
      for (const step of toDoList(label)) {
        if (step.kind !== 'rival_page') continue;
        expect(step.flagged.length, label.questionSlug).toBeGreaterThan(0);
        for (const brand of step.flagged) {
          const support = label.brandSupport.find((item) => item.nameKo === brand.name);
          expect(support?.counts.named).toBe(brand.named);
          expect(support?.counts.notRead).toBe(brand.notRead);
        }
      }
    }
  });
});

describe('brand lines', () => {
  it('puts the flagged sentence and its reason only on rows where every naming page is disclosed or own', () => {
    for (const label of questions) {
      const lines = brandLines(label, noSitePath);
      expect(lines).toHaveLength(label.brandSupport.length);
      label.brandSupport.forEach((brand, index) => {
        const line = lines[index];
        expect(line?.flag !== null, brand.nameKo).toBe(brand.allNamingPagesDisclosedOrOwn);
        expect(line?.countLine).toMatch(/^이 브랜드 이름이 나온 인용 페이지 (최소 [1-9]\d*|0)곳/);
        expect(line?.countLine).not.toContain('읽지 못');
      });
    }
    expect(FLAG_DISCLAIMER).toContain('협찬이라는 뜻은 아니에요');
  });

  it('keeps the keys unique and leads with brands named by two or more services', () => {
    for (const label of questions) {
      const lines = brandLines(label, noSitePath);
      expect(new Set(lines.map((line) => line.key)).size).toBe(lines.length);
      const { lead, rest } = leadBrands(lines);
      expect(lead.length + rest.length).toBe(lines.length);
      if (lines.some((line) => line.isLead)) expect(lead.every((line) => line.isLead)).toBe(true);
    }
  });
});

describe('the brand choice in the hash', () => {
  const keys = ['aaaa1111', 'bbbb2222', 'cccc3333'];

  it('reads known keys only, at most two, and survives a broken escape', () => {
    expect(pickedFromHash('#b=aaaa1111,zzzz', keys)).toEqual(['aaaa1111']);
    expect(pickedFromHash('#b=aaaa1111,bbbb2222,cccc3333', keys)).toHaveLength(MAX_PICKED_BRANDS);
    expect(pickedFromHash('#b=%E0', keys)).toEqual([]);
    expect(pickedFromHash('#answers', keys)).toEqual([]);
  });

  it('writes a hash that reads back the same', () => {
    const picked = ['bbbb2222', 'aaaa1111'];
    expect(pickedFromHash(hashFor(picked), keys)).toEqual(picked);
    expect(hashFor([])).toBe('');
  });
});

describe('the per-question change', () => {
  it('names both editions and is absent without a previous edition', () => {
    const label = questions.find((item) => item.previous !== null);
    if (label === undefined) throw new Error('fixture has no previous edition');
    const change = questionChange(label, undefined, '2026-12-20');
    expect(change?.rows.map((row) => row.key)).toEqual([
      'disclosedPages',
      'answersCitingDisclosed',
      'pairs',
    ]);
    expect(change?.summary).toMatch(/\d+월 \d+일 → \d+월 \d+일 에디션/);
    expect(questionChange({ ...label, previous: null }, undefined, '2026-12-20')).toBeNull();
  });
});

describe('answer paragraphs and lists', () => {
  it('groups bullet runs into one list and opens a heading with the block after it', () => {
    const groups = groupBlocks(
      sentenceBlocks([
        { text: '예산별 추천' },
        { text: '- 첫째 항목이에요.' },
        { text: '- 둘째 항목이에요.' },
        { text: '이어지는 설명이에요.' },
        { text: '정리' },
        { text: '마지막 문단이에요.' },
      ]),
    );
    expect(groups.map((group) => group.kind)).toEqual(['heading', 'list', 'heading', 'paragraph']);
    const list = groups[1];
    // A sentence after a bullet continues that item, as the answer's own list reads.
    expect(list?.kind === 'list' ? list.blocks.map((block) => block.sentences) : []).toEqual([
      [1],
      [2, 3],
    ]);
    expect(openGroupCount(groups)).toBe(2);
    expect(openGroupCount(groups.slice(1))).toBe(1);
  });
});
