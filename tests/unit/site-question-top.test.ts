import { describe, expect, it } from 'vitest';
import { loadDerivedSite } from '../../src/contracts/load-derived-site.ts';
import type { QuestionLabel } from '../../src/contracts/types.ts';
import { groupBlocks, openGroupCount, sentenceBlocks } from '../../src/components/answer-view.ts';
import { toDoSteps } from '../../src/components/landing-result.ts';
import { MAX_PICKED_BRANDS, hashFor, pickedFromHash } from '../../src/components/question-pick.ts';
import {
  FLAG_DISCLAIMER,
  brandLines,
  floorCount,
  leadBrands,
  questionChange,
  toDoCount,
  toDoList,
} from '../../src/components/question-top.ts';

const site = loadDerivedSite('fixtures/snapshot/site-derived.json');
const questions: QuestionLabel[] = site.audit?.questions ?? [];
const noSitePath = (): null => null;

describe('floor counts', () => {
  it('says "최소" unless a zero has every page read', () => {
    expect(floorCount(0, 0, '곳')).toBe('0곳');
    expect(floorCount(0, 2, '곳')).toBe('최소 0곳');
    expect(floorCount(3, 0, '쌍')).toBe('최소 3쌍');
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

describe('brand lines', () => {
  it('puts the flagged sentence and its reason only on rows where every naming page is disclosed or own', () => {
    for (const label of questions) {
      const lines = brandLines(label, noSitePath);
      expect(lines).toHaveLength(label.brandSupport.length);
      label.brandSupport.forEach((brand, index) => {
        const line = lines[index];
        expect(line?.flag !== null, brand.nameKo).toBe(brand.allNamingPagesDisclosedOrOwn);
        expect(line?.countLine).toMatch(/^이 브랜드 이름이 나온 인용 페이지 최소 \d+곳/);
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
