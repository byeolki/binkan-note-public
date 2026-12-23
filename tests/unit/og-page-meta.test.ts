import { describe, expect, it } from 'vitest';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import { loadDerivedSite } from '../../src/contracts/load-derived-site.ts';
import { runRequestsLine } from '../../src/components/copy.ts';
import {
  allPageMeta,
  categoryMeta,
  landingMeta,
  ogImagePath,
  questionLabelMeta,
  statusMeta,
} from '../../src/og/page-meta.ts';
import { cardTree } from '../../src/og/render.ts';

const site = loadDerivedSite('fixtures/snapshot/site-derived.json');
const audit = SITE_AUDIT_FIXTURE;
const BANNED_IN_TITLES = /감사|점검|진단|리포트|노출|가시성|언급률/;

function treeText(node: unknown): string {
  if (typeof node === 'string') return node;
  if (node === null || typeof node !== 'object') return '';
  const children = (node as { props?: { children?: unknown } }).props?.children;
  return Array.isArray(children) ? children.map(treeText).join(' ') : treeText(children);
}

describe('share card paths', () => {
  it('maps each page route to one PNG under /og/', () => {
    expect(ogImagePath('/')).toBe('/og/index.png');
    expect(ogImagePath('/q/q-best/')).toBe('/og/q/q-best.png');
    expect(ogImagePath('/c/cafes/')).toBe('/og/c/cafes.png');
  });
});

describe('page meta', () => {
  const metas = allPageMeta(site, audit);

  it('covers the landing, about, status and every category, question and brand page once', () => {
    expect(metas).toHaveLength(
      3 + audit.categories.length + audit.questions.length + site.worklists.length,
    );
    expect(new Set(metas.map((meta) => meta.imagePath)).size).toBe(metas.length);
  });

  it('labels every card with the edition and keeps banned title words out', () => {
    for (const meta of metas) {
      expect(meta.card.editionLabel).toMatch(/^\d{4}년 \d{1,2}월 \d{1,2}일 에디션$/);
      expect(meta.description.length).toBeGreaterThan(20);
      expect(meta.imageAlt).toContain(meta.card.title);
      expect(meta.card.title).not.toMatch(BANNED_IN_TITLES);
      expect(meta.description).not.toMatch(BANNED_IN_TITLES);
    }
  });

  it('puts the headline answer count and the total pairs on the landing card', () => {
    const { card } = landingMeta(site, audit);
    expect(card.title).toBe('협찬 성분표');
    expect(card.fact).toContain('인용이 있는 AI 답변 4개 중 적어도 2개');
    expect(card.fact).toContain('4쌍');
    expect(card.fact).not.toMatch(/Gemini|ChatGPT/);
  });

  it('draws the label on a question card and never an answer sentence', () => {
    const label = audit.questions[0];
    if (label === undefined) throw new Error('fixture has no question');
    const meta = questionLabelMeta(label, audit.categories[0]);
    expect(meta.card.rows?.map((row) => row.value)).toEqual([
      ...label.rows.map((row) => `${String(row.pages)}개`),
      `${String(label.copiedPairs)}쌍`,
    ]);
    const text = `${treeText(cardTree(meta.card))} ${meta.description} ${meta.imageAlt}`;
    for (const answer of label.answers) {
      for (const sentence of answer.sentences) expect(text).not.toContain(sentence.text);
    }
    expect(treeText(cardTree(meta.card))).toContain('출처: GenRank.com');
  });

  it('states the cited page count on question and category cards', () => {
    const label = audit.questions[0];
    const category = audit.categories[0];
    if (label === undefined || category === undefined) throw new Error('fixture is empty');
    const questionCard = questionLabelMeta(label, category).card;
    expect(questionCard.pagesLine).toBe(`인용 페이지 ${String(label.pagesCited)}개`);
    expect(treeText(cardTree(questionCard))).toContain(questionCard.pagesLine);
    const categoryCard = categoryMeta(category).card;
    expect(categoryCard.pagesLine).toBe(`인용 페이지 ${String(category.pagesCited)}개`);
    expect(treeText(cardTree(categoryCard))).toContain(categoryCard.pagesLine);
  });

  it('falls back to a plain landing card without an audit', () => {
    expect(landingMeta(site, undefined).card.isDerived).toBe(false);
    expect(allPageMeta(site, undefined)).toHaveLength(3 + site.worklists.length);
  });

  it('words the status card request count as the page does', () => {
    const count = site.manifest.provenance.requestCount;
    expect(statusMeta(site).card.fact).toContain(runRequestsLine(count));
  });
});
