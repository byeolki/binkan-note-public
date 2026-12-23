import { describe, expect, it } from 'vitest';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import { loadDerivedSite } from '../../src/contracts/load-derived-site.ts';
import { editionLabelFor, runRequestsLine } from '../../src/components/copy.ts';
import {
  allPageMeta,
  categoryMeta,
  changesCardLeads,
  changesMeta,
  DESCRIPTION_MAX_CHARS,
  brandMeta,
  fitDescription,
  fitsLead,
  landingMeta,
  notFoundMeta,
  ogImagePath,
  questionDescriptionCandidates,
  ogSquarePath,
  questionLabelMeta,
  squareCards,
  statusMeta,
} from '../../src/og/page-meta.ts';
import { cardTree } from '../../src/og/render.ts';
import { LANDING_TITLE, landingFinding } from '../../src/components/landing-finding.ts';
import { silentAllLine } from '../../src/components/answer-words.ts';

const site = loadDerivedSite('fixtures/snapshot/site-derived.json');
const audit = SITE_AUDIT_FIXTURE;
const graphemes = new Intl.Segmenter('ko', { granularity: 'grapheme' });
const graphemeCount = (text: string): number => Array.from(graphemes.segment(text)).length;
const BANNED_IN_TITLES = /감사|점검|진단|리포트|노출|가시성|언급률/;

function treeText(node: unknown): string {
  if (typeof node === 'string') return node;
  if (node === null || typeof node !== 'object') return '';
  const children = (node as { props?: { children?: unknown } }).props?.children;
  return Array.isArray(children) ? children.map(treeText).join(' ') : treeText(children);
}

/** The text of every box the card draws as one unbreakable word. */
function unbreakableWords(node: unknown): string[] {
  if (node === null || typeof node !== 'object') return [];
  const props = (node as { props?: { style?: Record<string, unknown>; children?: unknown } }).props;
  const children = props?.children;
  if (props?.style?.['whiteSpace'] === 'nowrap' && typeof children === 'string') return [children];
  return Array.isArray(children) ? children.flatMap(unbreakableWords) : unbreakableWords(children);
}

describe('share card line breaks', () => {
  it('keeps a closing mark with its word and a number with its counter', () => {
    const label = site.audit?.questions.find((question) => question.questionText.endsWith('?'));
    if (label === undefined) throw new Error('fixture has no question ending in a question mark');
    const card = questionLabelMeta(label, site.audit?.categories[0]).card;
    const words = unbreakableWords(cardTree(card, 'square'));
    const lastWord = label.questionText.split(' ').at(-1) ?? '';
    expect(words).toContain(lastWord);
    expect(words.some((word) => /^\d+개가$/u.test(word))).toBe(true);
    expect(words.filter((word) => /^[?.,!·]/u.test(word))).toEqual([]);
  });
});

describe('share card paths', () => {
  it('maps each page route to one PNG under /og/', () => {
    expect(ogImagePath('/')).toBe('/og/index.png');
    expect(ogImagePath('/q/q-best/')).toBe('/og/q/q-best.png');
    expect(ogImagePath('/c/cafes/')).toBe('/og/c/cafes.png');
  });

  it('gives each question page a square card beside its wide one', () => {
    expect(ogSquarePath('/q/q-best/')).toBe('/og/q/q-best.square.png');
    const squares = squareCards(audit);
    expect(squares).toHaveLength(audit.questions.length);
    expect(squares.every((entry) => entry.imagePath.endsWith('.square.png'))).toBe(true);
    expect(squareCards(undefined)).toEqual([]);
  });
});

describe('page meta', () => {
  const metas = allPageMeta(site, audit);

  it('covers the landing, about, status, changes, 404 and every category, question and brand page once', () => {
    expect(metas).toHaveLength(
      5 + audit.categories.length + audit.questions.length + site.worklists.length,
    );
    expect(new Set(metas.map((meta) => meta.imagePath)).size).toBe(metas.length);
  });

  it('gives every page its own title and description', () => {
    // A brand named in two categories shares its card title; the kicker names the category.
    const headings = metas.map((meta) => `${meta.card.kicker} ${meta.card.title}`);
    expect(new Set(headings).size).toBe(metas.length);
    expect(new Set(metas.map((meta) => meta.description)).size).toBe(metas.length);
    expect(metas.map((meta) => meta.route)).toContain('/changes/');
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

  it('builds the landing card and description from the finding', () => {
    const { card, description, title } = landingMeta(site, audit);
    const finding = landingFinding(audit);
    if (finding === undefined) throw new Error('the fixture has a finding');
    expect(card.title).toBe('협찬 성분표');
    const silentAll = silentAllLine(audit.headline.answersSilentOnDisclosure);
    if (silentAll === null) throw new Error('the fixture has silent answers');
    expect(card.leads).toEqual([finding.sentence, silentAll]);
    expect(fitsLead(silentAll)).toBe(true);
    expect(silentAll).toContain(`${String(audit.headline.answersSilentOnDisclosure.n)}개 중 최소`);
    expect(silentAll.startsWith('전체 분야에서 ')).toBe(true);
    expect(card.isDerived).toBe(true);
    expect(card.editionLabel).toBe(editionLabelFor(audit.week));
    expect(card.facts).toBeUndefined();
    expect(title).toBe(LANDING_TITLE);
    expect(description).toContain(finding.sentence);
    expect(description).toContain(silentAll);
    expect(graphemeCount(description)).toBeLessThanOrEqual(DESCRIPTION_MAX_CHARS);
    expect(card.leads.join(' ')).not.toMatch(/Gemini|ChatGPT/);
  });

  it('draws the source and the edition on the landing card', () => {
    const { card } = landingMeta(site, audit);
    const text = treeText(cardTree(card));
    expect(text).toContain('출처: GenRank.com');
    expect(text).toContain(card.editionLabel);
  });

  it('gives every card without a label a second fact', () => {
    for (const meta of metas.filter((item) => item.card.facts === undefined)) {
      expect(meta.card.leads.length, meta.route).toBeGreaterThanOrEqual(2);
    }
  });

  it('draws the label on a question card and never an answer sentence', () => {
    const label = audit.questions[0];
    if (label === undefined) throw new Error('fixture has no question');
    const meta = questionLabelMeta(label, audit.categories[0]);
    const lines = meta.card.facts?.lines ?? [];
    expect(
      lines.filter((line) => !line.isSub && line.key !== 'stale').map((line) => line.key),
    ).toEqual([...label.rows.map((row) => row.labelClass), 'pairs']);
    const counts = lines.map((line) => line.count);
    expect(counts.at(-1)).toMatch(new RegExp(`${String(label.copiedPairs)}쌍$`));
    const text = `${treeText(cardTree(meta.card))} ${treeText(cardTree(meta.card, 'square'))} ${meta.description} ${meta.imageAlt}`;
    for (const answer of label.answers) {
      for (const sentence of answer.sentences) expect(text).not.toContain(sentence.text);
    }
    expect(treeText(cardTree(meta.card))).toContain('출처: GenRank.com');
  });

  it('names the answers with citations in the question lead when one answer cites nothing', () => {
    const label = audit.questions[0];
    if (label === undefined) throw new Error('fixture has no question');
    const first = label.answers[0];
    if (first === undefined) throw new Error('fixture question has no answer');
    const withUncited = {
      ...label,
      answers: [...label.answers, { ...first, surfaceId: 'uncited', citedUrls: [], sentences: [] }],
    };
    const meta = questionLabelMeta(withUncited, audit.categories[0]);
    const citing = withUncited.answers.filter((answer) => answer.citedUrls.length > 0).length;
    expect(citing).toBe(withUncited.answers.length - 1);
    expect(meta.card.facts?.totalNote).toBe(`AI 답변 ${String(withUncited.answers.length)}개`);
    expect(meta.card.leads[0]).toMatch(new RegExp(`^인용이 있는 AI 답변 ${String(citing)}개 중 `));
    expect(meta.imageAlt).not.toMatch(/(?<!인용이 있는 )AI 답변 \d+개 중/);
  });

  it('states the cited page count on question and category cards', () => {
    const label = audit.questions[0];
    const category = audit.categories[0];
    if (label === undefined || category === undefined) throw new Error('fixture is empty');
    const questionCard = questionLabelMeta(label, category).card;
    expect(questionCard.facts?.pagesCited).toBe(label.pagesCited);
    expect(treeText(cardTree(questionCard))).toContain(`인용 페이지 ${String(label.pagesCited)}곳`);
    const categoryCard = categoryMeta(category).card;
    expect(categoryCard.facts?.pagesCited).toBe(category.pagesCited);
    expect(treeText(cardTree(categoryCard))).toContain(
      `인용 페이지 ${String(category.pagesCited)}곳`,
    );
  });

  it('ends every /changes/ card lead at a sentence end, within the length the card draws', () => {
    const leads = changesMeta(site, audit).card.leads;
    expect(leads).toHaveLength(2);
    for (const lead of leads) {
      expect(fitsLead(lead), lead).toBe(true);
      expect(lead, lead).toMatch(/요\.$/u);
    }
  });

  it('drops the previous edition from the /changes/ lead rather than cut it', () => {
    const summary = { questions: 9999, changed: 9999, more: 1, fewer: 1, same: 1 };
    const big = { n: 99_999, k: 99_999 };
    const headline = {
      ...audit.headline,
      answersCitingDisclosed: big,
      previous:
        audit.headline.previous === null
          ? null
          : { ...audit.headline.previous, answersCitingDisclosed: big },
    };
    const leads = changesCardLeads(summary, headline);
    expect(leads.every(fitsLead)).toBe(true);
    expect(leads[1]).not.toContain('지난 에디션');
    expect(leads[1]).toMatch(/인용했어요\.$/u);
    const fitting = changesCardLeads(summary, audit.headline)[1] ?? '';
    if (audit.headline.previous !== null) expect(fitting).toContain('지난 에디션에는');
  });

  it('falls back to a plain landing card without an audit', () => {
    expect(landingMeta(site, undefined).card.isDerived).toBe(false);
    expect(allPageMeta(site, undefined)).toHaveLength(5 + site.worklists.length);
  });

  it('words the status card request count as the page does', () => {
    const count = site.manifest.provenance.requestCount;
    expect(statusMeta(site).card.leads.join(' ')).toContain(runRequestsLine(count));
  });

  it('keeps every description within the length a search result shows', () => {
    for (const meta of metas) {
      expect(graphemeCount(meta.description), meta.route).toBeLessThanOrEqual(
        DESCRIPTION_MAX_CHARS,
      );
    }
  });

  it('leaves the result definition to the landing title and describes the finding', () => {
    const finding = landingFinding(audit);
    if (finding === undefined) throw new Error('the fixture has a finding');
    const { description, title } = landingMeta(site, audit);
    expect(title).toBe(LANDING_TITLE);
    expect(description.startsWith(finding.sentence)).toBe(true);
    expect(description).toMatch(/자체 계산이에요\.$/u);
  });

  it('names the edition in the /changes/ description and labels the counts as our calculation', () => {
    const { description } = changesMeta(site, audit);
    expect(description.startsWith(`${editionLabelFor(audit.week)}:`)).toBe(true);
    expect(description).toMatch(/자체 계산이에요\.$/u);
  });

  it('shortens a question description around a long question text and keeps the text whole', () => {
    const label = audit.questions[0];
    if (label === undefined) throw new Error('fixture has no question');
    const questionText = `${'아주 긴 질문 문장 '.repeat(6)}어디야?`;
    const { description } = questionLabelMeta({ ...label, questionText }, audit.categories[0]);
    expect(graphemeCount(description)).toBeLessThanOrEqual(DESCRIPTION_MAX_CHARS);
    expect(description).toContain(`「${questionText}」`);
    expect(description).toMatch(/자체 계산이에요\.$/u);
  });

  it('says only the direction of the found count in the /changes/ description', () => {
    const { description } = changesMeta(site, audit);
    expect(description).toContain('늘어난 질문');
    expect(description).toContain('찾은 표시 페이지가 늘어난 질문');
  });

  it('takes the shortest question description, uncut, when no candidate fits', () => {
    const label = audit.questions[0];
    if (label === undefined) throw new Error('fixture has no question');
    const questionText = `${'아주 아주 긴 질문 문장 '.repeat(12)}어디야?`;
    const long = { ...label, questionText };
    const candidates = questionDescriptionCandidates(long);
    const shortest = candidates.at(-1) ?? '';
    expect(candidates.every((text) => graphemeCount(text) > DESCRIPTION_MAX_CHARS)).toBe(true);
    expect(candidates.every((text) => graphemeCount(shortest) <= graphemeCount(text))).toBe(true);
    const { description } = questionLabelMeta(long, audit.categories[0]);
    expect(description).toBe(shortest);
    expect(description).toContain(`「${questionText}」`);
  });

  it('shortens a brand description around a long brand name and keeps the name whole', () => {
    const worklist = site.worklists[0];
    if (worklist === undefined) throw new Error('fixture has no worklist');
    const name = '아주 긴 브랜드 이름 '.repeat(8).trim();
    const long = { ...worklist, brand: { ...worklist.brand, name } };
    const { description } = brandMeta(long, audit);
    expect(graphemeCount(description)).toBeLessThanOrEqual(DESCRIPTION_MAX_CHARS);
    expect(description).toContain(name);
    expect(description).toContain(worklist.category.nameKo);
  });

  it('gives the 404 page its own card and description, apart from the landing', () => {
    const notFound = notFoundMeta(site, audit);
    const landing = landingMeta(site, audit);
    expect(notFound.imagePath).toBe('/og/404.png');
    expect(notFound.imagePath).not.toBe(landing.imagePath);
    expect(notFound.description).not.toBe(landing.description);
    expect(notFound.card.title).toBe('페이지를 찾을 수 없음');
    expect(notFound.card.editionLabel).toBe(editionLabelFor(audit.week));
    expect(treeText(cardTree(notFound.card))).toContain('출처: GenRank.com');
  });

  it('tells a 404 visitor there are no labels yet when the build has none', () => {
    for (const empty of [undefined, { ...audit, questions: [] }]) {
      const { card } = notFoundMeta(site, empty);
      expect(card.leads).toContain('이번 에디션의 성분표는 아직 없어요.');
      expect(card.leads.join(' ')).not.toMatch(/질문 0개/u);
      expect(card.isDerived).toBe(false);
    }
    expect(notFoundMeta(site, audit).card.isDerived).toBe(true);
  });
});

describe('fitDescription', () => {
  it('takes the first candidate that fits and the shortest when none does', () => {
    const long = '가'.repeat(DESCRIPTION_MAX_CHARS + 1);
    const exact = '나'.repeat(DESCRIPTION_MAX_CHARS);
    expect(fitDescription([long, exact, '다'])).toBe(exact);
    expect(fitDescription([long, `${long}라`])).toBe(long);
  });
});
