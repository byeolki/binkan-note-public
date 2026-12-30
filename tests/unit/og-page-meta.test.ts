import { describe, expect, it } from 'vitest';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import { loadDerivedSite } from '../../src/contracts/load-derived-site.ts';
import { editionLabelFor, editionResponsesLine } from '../../src/components/copy.ts';
import {
  allPageMeta,
  categoryMeta,
  chipBrandsLine,
  changesCardLeads,
  changesMeta,
  DESCRIPTION_MAX_CHARS,
  brandMeta,
  fitDescription,
  fitsLead,
  landingMeta,
  notFoundMeta,
  oneListMeta,
  ogImagePath,
  questionAgreementLine,
  questionPairLine,
  questionDescriptionCandidates,
  ogSquarePath,
  questionLabelMeta,
  squareCards,
  statusMeta,
  withoutAsciiQuotes,
} from '../../src/og/page-meta.ts';
import { cardTree } from '../../src/og/render.ts';
import { LANDING_TITLE, landingFinding } from '../../src/components/landing-finding.ts';
import { silentAllLine } from '../../src/components/answer-words.ts';
import { agreementShortLine, sharedState } from '../../src/components/agreement-view.ts';
import { auditWithRecordedCase } from './one-list-helpers.ts';
import { landingChips } from '../../src/components/landing-result.ts';
import { leadBrands } from '../../src/components/landing-brands.ts';
import type { QuestionAgreement, QuestionLabel, SiteAudit } from '../../src/contracts/types.ts';
import { FIND_ACT_LINE, findSources } from '../../src/components/find-view.ts';

/** The audit with no line to find on the first chip's pages: their disclosures read as links only. */
function withoutFindTargets(source: SiteAudit): SiteAudit {
  const slug = landingChips(source)[0]?.question.questionSlug;
  return {
    ...source,
    questions: source.questions.map((label) =>
      label.questionSlug !== slug
        ? label
        : {
            ...label,
            sources: label.sources.map((item) => ({
              ...item,
              disclosures: item.disclosures.map((disclosure) => ({
                ...disclosure,
                class: 'affiliate_link_only' as const,
              })),
            })),
          },
    ),
  };
}

const site = loadDerivedSite('fixtures/snapshot/site-derived.json');
const audit = SITE_AUDIT_FIXTURE;
// No question is about a chip's name, so the landing shows no chip and falls back to the finding.
const withoutChips = {
  ...audit,
  questions: audit.questions.map((label) => ({
    ...label,
    questionText: `${label.questionSlug} 질문`,
  })),
};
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

  it('gives each question page and /copied/ a square card beside its wide one', () => {
    expect(ogSquarePath('/q/q-best/')).toBe('/og/q/q-best.square.png');
    const squares = squareCards(site, audit);
    expect(squares).toHaveLength(audit.questions.length + 1);
    expect(squares.every((entry) => entry.imagePath.endsWith('.square.png'))).toBe(true);
    expect(squares.at(-1)?.imagePath).toBe('/og/copied.square.png');
    expect(squareCards(site, undefined).map((entry) => entry.imagePath)).toEqual([
      '/og/copied.square.png',
    ]);
  });
});

describe('page meta', () => {
  const metas = allPageMeta(site, audit);

  it('covers the landing, about, status, changes, copied, 404, /genrank-cited/, /one-list/ and every category, question and brand page once', () => {
    expect(metas).toHaveLength(
      8 + audit.categories.length + audit.questions.length + site.worklists.length,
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

  it('leads the landing description and card with the act, then the first chip question and its count', () => {
    const chip = landingChips(audit)[0];
    if (chip === undefined) throw new Error('the fixture has a chip');
    expect(findSources(chip.question, null).length).toBeGreaterThan(0);
    const { n, k } = chip.question.counts.disclosedPages;
    const count = `「${chip.question.questionText}」 질문의 인용 페이지 ${String(n)}곳 중 최소 ${String(k)}곳에 협찬·제휴 표시가 있어요.`;
    const { card, description, imageAlt, title } = landingMeta(site, auditWithRecordedCase());
    expect(title).toBe(LANDING_TITLE);
    expect(description).toBe(
      `협찬 성분표: ${FIND_ACT_LINE} ${count} 수치는 AI 답변과 인용 페이지로 한 자체 계산이에요. 출처: GenRank.com`,
    );
    expect(card.leads).toEqual([FIND_ACT_LINE, count]);
    expect(imageAlt).toBe(`협찬 성분표: ${FIND_ACT_LINE} ${count}`);
    for (const lead of card.leads) expect(fitsLead(lead)).toBe(true);
    for (const text of [description, imageAlt, title]) {
      expect(text).not.toMatch(/['"]/u);
      expect(text).not.toMatch(/숨은|숨긴/u);
    }
    expect(graphemeCount(description)).toBeLessThanOrEqual(DESCRIPTION_MAX_CHARS);
    const named = leadBrands(chip.question)?.brands ?? [];
    for (const brand of named) expect(card.leads.join(' ')).not.toContain(brand.name);
  });

  it('leads the landing with the count and the two-brand row when the first chip has no line to find', () => {
    const recorded = withoutFindTargets(auditWithRecordedCase());
    const chip = landingChips(recorded)[0];
    if (chip === undefined) throw new Error('the fixture has a chip');
    expect(findSources(chip.question, null)).toEqual([]);
    const { n, k } = chip.question.counts.disclosedPages;
    const count = `「${chip.question.questionText}」 질문의 인용 페이지 ${String(n)}곳 중 최소 ${String(k)}곳에 협찬·제휴 표시가 있어요.`;
    const brands = chipBrandsLine(chip);
    if (brands === null) throw new Error('the fixture chip names brands');
    const { card, description, imageAlt, title } = landingMeta(site, recorded);
    expect(title).toBe(LANDING_TITLE);
    expect(description).toBe(
      `협찬 성분표: ${count} ${brands.slice(0, -1)}(자체 계산). 출처: GenRank.com`,
    );
    expect(card.leads).toEqual([count, brands]);
    expect(imageAlt).toBe(`협찬 성분표: ${count} ${brands}`);
  });

  it('keeps the two-brand sentence when only one lead brand count is 0', () => {
    const chip = landingChips(auditWithRecordedCase())[0];
    if (chip === undefined) throw new Error('the fixture has a chip');
    const counts = leadBrands(chip.question)?.brands.map((brand) => brand.noTextLabel);
    expect(counts).toEqual([0, 1]);
    expect(chipBrandsLine(chip)).toBe(
      '표시 있는 글과 자기 페이지를 빼면 AI가 가장 많이 말한 두 브랜드가 나오는 인용 페이지는 0곳, 1곳이에요.',
    );
  });

  it('leaves the two-brand sentence out of the landing meta when both lead brand counts are 0', () => {
    const recorded = withoutFindTargets(auditWithRecordedCase());
    const first = landingChips(recorded)[0];
    if (first === undefined) throw new Error('the fixture has a chip');
    // The pages move to another brand's class so each brand's counts still add up to named.
    const zeroed = {
      ...recorded,
      questions: recorded.questions.map((label) =>
        label.questionSlug !== first.question.questionSlug
          ? label
          : {
              ...label,
              brandSupport: label.brandSupport.map((brand) => ({
                ...brand,
                counts: {
                  ...brand.counts,
                  otherBrand: brand.counts.otherBrand + brand.counts.noTextLabel,
                  noTextLabel: 0,
                },
              })),
            },
      ),
    };
    const chip = landingChips(zeroed)[0];
    if (chip === undefined) throw new Error('the zeroed fixture keeps its chip');
    expect(leadBrands(chip.question)?.brands.map((brand) => brand.noTextLabel)).toEqual([0, 0]);
    expect(chipBrandsLine(chip)).toBeNull();
    const { n, k } = chip.question.counts.disclosedPages;
    const count = `「${chip.question.questionText}」 질문의 인용 페이지 ${String(n)}곳 중 최소 ${String(k)}곳에 협찬·제휴 표시가 있어요.`;
    const { card, description, imageAlt } = landingMeta(site, zeroed);
    expect(description).toBe(
      `협찬 성분표: ${count} 수치는 AI 답변과 인용 페이지로 한 자체 계산이에요. 출처: GenRank.com`,
    );
    expect(card.leads).toEqual([count, '표시를 못 찾았다고 협찬이 없던 건 아니에요.']);
    for (const text of [description, imageAlt, ...card.leads])
      expect(text).not.toContain('0곳, 0곳');
    expect(description).not.toMatch(/['"]/u);
    expect(graphemeCount(description)).toBeLessThanOrEqual(DESCRIPTION_MAX_CHARS);
  });

  it('does not lead the landing with the agreement count when the first chip has no case', () => {
    const { description, title } = landingMeta(site, audit);
    expect(title).toBe(LANDING_TITLE);
    expect(title).not.toContain('함께 인용');
    expect(description).not.toContain('함께 인용');
  });

  it('gives /one-list/ its title, description and card from the edition count', () => {
    const meta = oneListMeta(site, auditWithRecordedCase());
    expect(meta.route).toBe('/one-list/');
    expect(meta.title).toBe('한 글에 다 있는 추천 목록');
    expect(meta.imagePath).toBe('/og/one-list.png');
    expect(
      meta.description.startsWith(
        `협찬 성분표: ${editionLabelFor(audit.week)}에서 브랜드를 4곳 이상`,
      ),
    ).toBe(true);
    expect(meta.description).toContain('(자체 계산)');
    expect(graphemeCount(meta.description)).toBeLessThanOrEqual(DESCRIPTION_MAX_CHARS);
    expect(meta.card.leads[0]).toBe(
      '브랜드를 4곳 이상 꼽은 답변 1개 중 최소 1개는 꼽은 이름이 인용한 글 한 편에 모두 나와요.',
    );
    for (const lead of meta.card.leads) expect(fitsLead(lead)).toBe(true);
    expect(oneListMeta(site, audit).card.leads).toEqual([
      '브랜드를 4곳 이상 꼽은 AI 답변 0개를 봤어요.',
      '꼽은 이름이 인용한 글 한 편에 모두 나오는 답변은 찾지 못했어요.',
    ]);
  });

  it('builds the landing card and description from the finding without a chip', () => {
    expect(landingChips(withoutChips)).toEqual([]);
    const { card, description, title } = landingMeta(site, withoutChips);
    const finding = landingFinding(withoutChips);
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
    expect(allPageMeta(site, undefined)).toHaveLength(8 + site.worklists.length);
  });

  it('words the status card response count as the page does and ends each fact with a full stop', () => {
    const count = site.manifest.provenance.requestCount;
    const leads = statusMeta(site).card.leads;
    expect(leads.join(' ')).toContain(`${editionResponsesLine(count)}.`);
    for (const lead of leads) expect(lead).toMatch(/\.$/u);
  });

  describe('status card state', () => {
    const FINAL = '2027-01-03';
    const DAY_MS = 86_400_000;
    const liveSite = (week: string, days: number, newerRunAtBuild: string | null = null) => ({
      ...site,
      manifest: {
        ...site.manifest,
        dataMode: 'live' as const,
        latestWeek: week,
        generatedAt: new Date(Date.parse(`${week}T12:00:00+09:00`) + days * DAY_MS).toISOString(),
        newerRunAtBuild,
      },
    });
    const stateTexts = (meta: ReturnType<typeof statusMeta>): string[] => [
      meta.description,
      ...meta.card.leads,
    ];

    it.each([1, 10, 30])('says 수집 종료 on the final edition at %i days', (days) => {
      const meta = statusMeta(liveSite(FINAL, days), FINAL);
      for (const text of stateTexts(meta)) {
        expect(text).not.toContain('갱신 지연');
        expect(text).not.toContain('최신');
      }
      expect(meta.description).toContain('데이터 상태: 수집 종료.');
      expect(meta.card.leads[0]).toMatch(/^수집 종료 · /u);
      for (const lead of meta.card.leads) expect(fitsLead(lead)).toBe(true);
    });

    it('keeps the late and current labels without a final week', () => {
      expect(statusMeta(liveSite(FINAL, 1), null).card.leads[0]).toMatch(/^최신 · /u);
      expect(statusMeta(liveSite(FINAL, 12), null).card.leads[0]).toMatch(
        /^갱신 지연 \(12일\) · /u,
      );
      expect(statusMeta(liveSite(FINAL, 1, '2027-01-10'), null).card.leads[0]).toMatch(
        /^더 새로운 에디션 미반영 · /u,
      );
    });

    it('keeps the sample label as its dates give it, whatever the final week', () => {
      const sample = {
        ...site,
        manifest: { ...liveSite(FINAL, 12).manifest, dataMode: 'sample' as const },
      };
      expect(statusMeta(sample, FINAL).card.leads[0]).toMatch(/^갱신 지연 \(12일\) · /u);
    });
  });

  it('keeps every description within the length a search result shows', () => {
    for (const meta of metas) {
      expect(graphemeCount(meta.description), meta.route).toBeLessThanOrEqual(
        DESCRIPTION_MAX_CHARS,
      );
    }
  });

  it('leaves the result definition to the landing title and describes the finding', () => {
    const finding = landingFinding(withoutChips);
    if (finding === undefined) throw new Error('the fixture has a finding');
    const { description, title } = landingMeta(site, withoutChips);
    expect(title).toBe(LANDING_TITLE);
    expect(description.startsWith(finding.sentence)).toBe(true);
    expect(description).toMatch(/자체 계산이에요\.$/u);
  });

  it('names the edition in the /changes/ description and labels the counts as our calculation', () => {
    const { description } = changesMeta(site, audit);
    expect(description.startsWith(`협찬 성분표 ${editionLabelFor(audit.week)}:`)).toBe(true);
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

  it('writes every description and image text without an ASCII quote mark, from a letter, within the limit', () => {
    const quoted = {
      ...audit,
      questions: audit.questions.map((label) => ({
        ...label,
        questionText: `${label.questionText} "quoted" kid's`,
      })),
    };
    const all = [
      ...metas,
      ...allPageMeta(site, auditWithRecordedCase()),
      ...allPageMeta(site, quoted),
    ];
    for (const meta of all) {
      for (const text of [meta.description, meta.imageAlt]) {
        expect(text, meta.route).not.toMatch(/['"]/u);
        expect(text.trim(), meta.route).not.toBe('');
      }
      expect(meta.description, meta.route).toMatch(/^(?:협찬 성분표|\p{L})/u);
      // An image text opens with the card title, which may be a question that opens with a number.
      expect(meta.imageAlt, meta.route).toMatch(/^[\p{L}\p{N}]/u);
      expect(graphemeCount(meta.description), meta.route).toBeLessThanOrEqual(
        DESCRIPTION_MAX_CHARS,
      );
      for (const text of [meta.card.kicker, meta.card.title, ...meta.card.leads]) {
        expect(text, meta.route).not.toMatch(/['"]/u);
      }
    }
  });

  it('labels every description that states a derived count as our calculation', () => {
    for (const meta of [...metas, ...allPageMeta(site, auditWithRecordedCase())]) {
      if (!meta.card.isDerived || !/\d/u.test(meta.description)) continue;
      expect(meta.description, meta.route).toContain('자체 계산');
    }
  });

  it('turns quoted spans into corner brackets and lone marks into typographic ones', () => {
    expect(withoutAsciiQuotes(`'질문'에 "브랜드"를`)).toBe('「질문」에 「브랜드」를');
    expect(withoutAsciiQuotes("Kid's 매트리스")).toBe('Kid\u2019s 매트리스');
    expect(withoutAsciiQuotes('5" 두께')).toBe('5\u201d 두께');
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

describe('the agreement on a question card', () => {
  const base = audit.questions.find((label) => label.agreement !== null);
  if (base?.agreement === undefined || base.agreement === null) {
    throw new Error('fixture has no question with an agreement');
  }
  const baseLabel: QuestionLabel = base;
  const baseAgreement: QuestionAgreement = base.agreement;
  const fourSurfaces = ['s1', 's2', 's3', 's4'];
  const fourRows = fourSurfaces.map((surfaceId) => ({
    surfaceId,
    namesBrand: true,
    firstBrand: baseAgreement.brand,
    pages: [{ url: `https://example.com/${surfaceId}`, labelClass: 'no_text_label' as const }],
  }));

  const unpairedAnswers = baseLabel.answers.map((answer) => ({
    ...answer,
    sentences: answer.sentences.map((sentence) => ({ ...sentence, pairIds: [] })),
  }));

  /** The base question with `change` applied to its agreement and no near-copy pair. */
  function withAgreement(
    change: Partial<QuestionAgreement>,
  ): QuestionLabel & { agreement: QuestionAgreement } {
    const agreement: QuestionAgreement = {
      ...baseAgreement,
      surfaces: fourSurfaces,
      rows: fourRows,
      possibleTwinPages: 0,
      ...change,
    };
    return { ...baseLabel, answers: unpairedAnswers, copiedPairs: 0, agreement };
  }

  /** The label with one answer sentence paired to a cited page's sentence. */
  function withOnePair<T extends QuestionLabel>(label: T): T {
    const pairedAnswer = label.answers.findIndex((answer) => answer.sentences.length > 0);
    if (pairedAnswer < 0) throw new Error('fixture question has no answer sentence');
    return {
      ...label,
      copiedPairs: 1,
      answers: label.answers.map((answer, index) =>
        index === pairedAnswer
          ? {
              ...answer,
              sentences: answer.sentences.map((sentence, at) =>
                at === 0 ? { ...sentence, pairIds: ['pair-1'] } : sentence,
              ),
            }
          : answer,
      ),
    };
  }

  function tied(nameKo: string) {
    return { ...baseAgreement.brand, entityId: `tied-${nameKo}`, nameKo, surfaces: fourSurfaces };
  }

  function cardOf(label: QuestionLabel) {
    return questionLabelMeta(label, audit.categories[0]);
  }

  it('replaces the pair line with the landing sentence when four services agree on few pages', () => {
    const label = withAgreement({ sharedPages: { k: 2, n: 8 } });
    const line = questionAgreementLine(label, []);
    expect(line).toBe(
      'AI 네 곳이 모두 슬립랩을 말했고, 두 곳 이상이 함께 인용한 페이지는 최소 2곳이에요.',
    );
    const meta = cardOf(label);
    expect(meta.card.leads).toHaveLength(2);
    expect(meta.card.leads[0]).toMatch(/^인용이 있는 AI 답변 /u);
    expect(meta.card.leads[1]).toBe(line);
    expect(meta.card.leads.join(' ')).not.toContain('질문에서는');
    expect(meta.card.isDerived).toBe(true);
    expect(meta.description).toContain(line);
    expect(graphemeCount(meta.description)).toBeLessThanOrEqual(DESCRIPTION_MAX_CHARS);
    expect(treeText(cardTree(meta.card))).toContain('출처: GenRank.com');
    expect(treeText(cardTree(meta.card))).toContain(editionLabelFor(label.week));
  });

  it('states a zero only with a hand check of the same question, edition and page count', () => {
    const label = withAgreement({ sharedPages: { k: 0, n: 8 } });
    const check = { week: label.week, questionSlug: label.questionSlug, pages: 8 };
    expect(sharedState(label, [check]).kind).toBe('checked_zero');
    expect(questionAgreementLine(label, [check])).toBe(
      'AI 네 곳이 모두 슬립랩을 말했지만, 두 곳 이상이 함께 인용한 페이지는 0곳이에요.',
    );
    expect(questionAgreementLine(label, [{ ...check, pages: 9 }])).toBeNull();
    expect(questionAgreementLine(label, [])).toBeNull();
  });

  it('keeps a found near-copy pair on the card over a lower-bound agreement', () => {
    const label = withOnePair(withAgreement({ sharedPages: { k: 1, n: 8 } }));
    expect(questionAgreementLine(label, [])).toBeNull();
    const meta = cardOf(label);
    expect(meta.card.leads[1]).toBe('답변 문장 최소 1개가 인용\u00a0페이지 문장과 거의 같아요.');
    const plain = questionLabelMeta({ ...label, agreement: null }, audit.categories[0]);
    expect(meta.description).toBe(plain.description);
  });

  it('keeps a stored pair that no answer sentence carries, and states it as the label row does', () => {
    const label = { ...withAgreement({ sharedPages: { k: 1, n: 8 } }), copiedPairs: 2 };
    expect(questionAgreementLine(label, [])).toBeNull();
    expect(questionPairLine(label)).toBe('인용\u00a0페이지와 거의 같은 문장 최소 2쌍을 찾았어요.');
    const meta = cardOf(label);
    expect(meta.card.leads[1]).toBe(questionPairLine(label));
    expect(meta.card.leads.join(' ')).not.toContain('찾지 못했어요');
  });

  it('says no pair was found only when the label counts no pair', () => {
    const label = withAgreement({ sharedPages: { k: 9, n: 20 } });
    expect(questionPairLine(label)).toBe('인용 페이지 문장과 거의 같은 답변 문장은 찾지 못했어요.');
    expect(questionPairLine(withOnePair(label))).toBe(
      '답변 문장 최소 1개가 인용\u00a0페이지 문장과 거의 같아요.',
    );
  });

  it('states a hand-checked zero even when a near-copy pair was found', () => {
    const label = withOnePair(withAgreement({ sharedPages: { k: 0, n: 8 } }));
    const check = { week: label.week, questionSlug: label.questionSlug, pages: 8 };
    expect(questionAgreementLine(label, [check])).toBe(
      'AI 네 곳이 모두 슬립랩을 말했지만, 두 곳 이상이 함께 인용한 페이지는 0곳이에요.',
    );
  });

  it('keeps the pair line when fewer than four services name the brand or many pages are shared', () => {
    const three = withAgreement({
      surfaces: fourSurfaces.slice(0, 3),
      sharedPages: { k: 1, n: 8 },
    });
    const many = withAgreement({ sharedPages: { k: 3, n: 8 } });
    const noPages = withAgreement({ pages: 0, sharedPages: { k: 0, n: 0 } });
    for (const label of [three, many, noPages]) {
      expect(questionAgreementLine(label, [])).toBeNull();
      const plain = questionLabelMeta({ ...label, agreement: null }, audit.categories[0]);
      expect(cardOf(label).card.leads).toEqual(plain.card.leads);
      expect(cardOf(label).description).toBe(plain.description);
    }
  });

  it('keeps the pair line for an agreement the landing would not show', () => {
    const twins = withAgreement({ sharedPages: { k: 1, n: 8 }, possibleTwinPages: 1 });
    expect(questionAgreementLine(twins, [])).toBeNull();
    expect(questionAgreementLine({ ...twins, agreement: null }, [])).toBeNull();
    expect(cardOf(twins).card.leads[1]).toMatch(/인용\u00a0페이지 문장과|찾지 못했어요/u);
  });

  it('names tied brands when they fit a card lead, and keeps the pair line when they do not', () => {
    const short = withAgreement({ sharedPages: { k: 1, n: 8 }, tiedBrands: [tied('드림폼')] });
    expect(questionAgreementLine(short, [])).toBe(
      agreementShortLine(short.agreement, { kind: 'some', pages: 1 }),
    );
    expect(questionAgreementLine(short, [])).toContain('슬립랩·드림폼');
    const long = withAgreement({
      sharedPages: { k: 1, n: 8 },
      tiedBrands: [
        tied('아주 긴 이름의 매트리스 브랜드'),
        tied('또 다른 아주 긴 이름의 브랜드'),
        tied('세 번째로 긴 이름의 브랜드'),
      ],
    });
    expect(fitsLead(agreementShortLine(long.agreement, { kind: 'some', pages: 1 }))).toBe(false);
    expect(questionAgreementLine(long, [])).toBeNull();
  });

  it('keeps the pair line when the joined brand names are too wide for the square card', () => {
    const wide = withAgreement({
      sharedPages: { k: 1, n: 8 },
      tiedBrands: [tied('배달의민족'), tied('쿠팡이츠')],
    });
    const line = agreementShortLine(wide.agreement, { kind: 'some', pages: 1 });
    expect(fitsLead(line)).toBe(true);
    expect(line).toContain('슬립랩·배달의민족·쿠팡이츠를');
    expect(questionAgreementLine(wide, [])).toBeNull();
  });

  it('keeps the pair line when tied brands are named by different services', () => {
    const apart = withAgreement({
      sharedPages: { k: 1, n: 8 },
      tiedBrands: [
        {
          ...baseAgreement.brand,
          entityId: 'tied',
          nameKo: '드림폼',
          surfaces: ['s1', 's2', 's3', 's5'],
        },
      ],
    });
    expect(agreementShortLine(apart.agreement, { kind: 'some', pages: 1 })).toContain('각각');
    expect(questionAgreementLine(apart, [])).toBeNull();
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
