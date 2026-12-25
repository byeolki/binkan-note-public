import { describe, expect, it } from 'vitest';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import { loadDerivedSite } from '../../src/contracts/load-derived-site.ts';
import type { CopiedPair, QuestionLabel, SiteAudit } from '../../src/contracts/types.ts';
import {
  COPIED_KICKER,
  COPIED_PATH,
  COPIED_SERVICE_NOTE,
  COPIED_STRIKE_KEY,
  COPIED_TITLE,
  copiedCautions,
  copiedLandingLink,
  copiedLede,
  copiedQuestionCount,
  copiedQuestionRows,
  disclosedPairEntries,
  disclosureSentence,
} from '../../src/components/copied-view.ts';
import { disclosureView } from '../../src/components/disclosure-view.ts';
import { compactQuote, disclosureText } from '../../src/components/landing-result.ts';
import {
  COPIED_CARD_MAX_ROWS,
  DESCRIPTION_MAX_CHARS,
  copiedMeta,
  copiedPairTable,
  fitsLead,
  squareCards,
} from '../../src/og/page-meta.ts';

const site = loadDerivedSite('fixtures/snapshot/site-derived.json');
const audit = SITE_AUDIT_FIXTURE;
const EDITION = '2026년 12월 20일 에디션';
const graphemes = new Intl.Segmenter('ko', { granularity: 'grapheme' });
const graphemeCount = (text: string): number => Array.from(graphemes.segment(text)).length;

function pair(id: string, jaccard: number, pageDisclosed: boolean): CopiedPair {
  return {
    id,
    surfaceId: 'openai/gpt',
    url: `https://example.com/${id}`,
    answerSentence: `답변 문장 ${id}`,
    pageSentence: `페이지 문장 ${id}`,
    jaccard,
    pageDisclosed,
  };
}

function labelWith(slug: string, pairs: CopiedPair[]): QuestionLabel {
  const base = audit.questions[0];
  if (base === undefined) throw new Error('the fixture has no question');
  return { ...base, questionSlug: slug, questionText: `${slug} 질문`, pairs, sources: [] };
}

function withoutDisclosedPairs(source: SiteAudit): Pick<SiteAudit, 'questions'> {
  return {
    questions: source.questions.map((label) => ({
      ...label,
      pairs: label.pairs.filter((item) => !item.pageDisclosed),
    })),
  };
}

describe('disclosedPairEntries', () => {
  it('keeps only pairs whose page carries a visible disclosure', () => {
    const entries = disclosedPairEntries(audit);
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.every((entry) => entry.pair.pageDisclosed)).toBe(true);
    const all = audit.questions.flatMap((label) => label.pairs);
    expect(all.some((item) => !item.pageDisclosed)).toBe(true);
    expect(entries).toHaveLength(all.filter((item) => item.pageDisclosed).length);
  });

  it('lists as many pairs as the headline counts on disclosed pages', () => {
    expect(disclosedPairEntries(audit)).toHaveLength(audit.headline.pairsOnDisclosedPages.k);
  });

  it('orders by similarity, then by question slug, then by the label pair order', () => {
    const entries = disclosedPairEntries({
      questions: [
        labelWith('b-question', [pair('p1', 0.6, true), pair('p2', 0.9, false)]),
        labelWith('a-question', [pair('p1', 0.6, true), pair('p2', 0.6, true)]),
        labelWith('c-question', [pair('p1', 0.8, true)]),
      ],
    });
    expect(entries.map((entry) => `${entry.questionSlug}/${entry.pair.id}`)).toEqual([
      'c-question/p1',
      'a-question/p1',
      'a-question/p2',
      'b-question/p1',
    ]);
  });

  it("links the question page and the GenRank question, with the disclosure line's disclosing sentences", () => {
    for (const entry of disclosedPairEntries(audit)) {
      const label = audit.questions.find((item) => item.questionSlug === entry.questionSlug);
      const source = label?.sources.find((item) => item.url === entry.pair.url);
      expect(entry.questionPath).toBe(`/q/${entry.questionSlug}/`);
      expect(entry.genrankUrl).toBe(label?.genrankUrl);
      const line = source === undefined ? undefined : disclosureView(source.disclosures).lines[0];
      expect(entry.disclosure).toEqual(
        line === undefined
          ? null
          : { text: disclosureSentence(disclosureText(line)), isQuote: line.kind === 'quote' },
      );
    }
  });

  it('marks a pair struck only where the question page strikes its sentence', () => {
    const entries = disclosedPairEntries(audit);
    expect(entries.every((entry) => entry.isStruck)).toBe(true);
    const unplaced = disclosedPairEntries({
      questions: audit.questions.map((label) => ({
        ...label,
        answers: label.answers.map((answer) => ({
          ...answer,
          strike: null,
          sentences: answer.sentences.map((sentence) => ({ ...sentence, pairIds: [] })),
        })),
      })),
    });
    expect(unplaced.length).toBe(entries.length);
    expect(unplaced.some((entry) => entry.isStruck)).toBe(false);
  });

  it('is empty when no pair sits on a disclosed page', () => {
    expect(disclosedPairEntries(withoutDisclosedPairs(audit))).toEqual([]);
  });
});

describe('disclosureSentence', () => {
  it('keeps the first sentence as written, without leading pictographs or enclosing marks', () => {
    expect(
      disclosureSentence(
        '📢 이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다. 구매자에게 추가 비용은 없습니다.',
      ),
    ).toBe('이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.');
    expect(disclosureSentence('“이 글에는 쿠팡 파트너스 제휴링크가 포함되어 있습니다.”')).toBe(
      '이 글에는 쿠팡 파트너스 제휴링크가 포함되어 있습니다.',
    );
    expect(disclosureSentence('※ 쿠팡 파트너스 활동으로 수수료를 받아요')).toBe(
      '※ 쿠팡 파트너스 활동으로 수수료를 받아요',
    );
  });

  it('does not end a sentence inside an address', () => {
    expect(disclosureSentence('Booking.com 제휴 링크가 있어요. 그 밖의 문장.')).toBe(
      'Booking.com 제휴 링크가 있어요.',
    );
  });

  it('keeps leading sentences until one holds the disclosure', () => {
    const line =
      '직수정수기 렌탈 및 최신 혜택을 정리해드립니다. 일부 제휴 링크를 통해 수익이 발생할 수 있으나 이용자에게 추가 비용은 발생하지 않습니다.';
    expect(disclosureSentence(line)).toBe(line);
  });

  it('never stops at a numbering or abbreviation stub', () => {
    const numbered = '1. 이 포스팅은 쿠팡 파트너스 활동의 일환으로 수수료를 받습니다.';
    expect(disclosureSentence(numbered)).toBe(numbered);
    expect(
      disclosureSentence(
        'Ver. 2 안내: 이 글은 쿠팡 파트너스 활동으로 수수료를 받습니다. 다음 문장.',
      ),
    ).toBe('Ver. 2 안내: 이 글은 쿠팡 파트너스 활동으로 수수료를 받습니다.');
    const city = 'St. Louis 매장 후기이며 제휴 링크가 포함되어 있습니다.';
    expect(disclosureSentence(city)).toBe(city);
  });

  it('keeps the whole line when no run of sentences holds a disclosure', () => {
    expect(disclosureSentence('리뷰 플랫폼 배너 링크: 강남맛집 (강남맛집.net)')).toBe(
      '리뷰 플랫폼 배너 링크: 강남맛집 (강남맛집.net)',
    );
  });

  it('falls back to the compact form when the first sentence would fill a row', () => {
    const long = `${'아주 긴 제휴 안내 문장이 이어져요 '.repeat(8)}끝.`;
    expect(disclosureSentence(long)).toBe(compactQuote(long));
  });
});

describe('copiedCautions', () => {
  it('keys the strike first and names the services last', () => {
    const cautions = copiedCautions(disclosedPairEntries(audit));
    expect(cautions[0]).toBe(COPIED_STRIKE_KEY);
    expect(cautions.at(-1)).toBe(COPIED_SERVICE_NOTE);
  });

  it('leaves the strike key out when no row is struck', () => {
    const entries = disclosedPairEntries(audit).map((entry) => ({ ...entry, isStruck: false }));
    expect(copiedCautions(entries)).not.toContain(COPIED_STRIKE_KEY);
  });
});

describe('copiedLandingLink', () => {
  it('holds the count inside the link', () => {
    expect(copiedLandingLink(8)).toBe(`${COPIED_TITLE} 최소 8쌍 모아 보기`);
  });

  it('states a zero as a fact', () => {
    expect(copiedLandingLink(0)).toBe(`${COPIED_TITLE}: 이번 에디션은 0쌍`);
  });
});

describe('copiedLede', () => {
  it('states the lower-bound count, the edition and the questions the pairs come from', () => {
    const entries = disclosedPairEntries(audit);
    const lede = copiedLede(EDITION, entries);
    expect(lede).toContain(EDITION);
    expect(lede).toContain(`최소 ${String(entries.length)}쌍`);
    expect(lede).toContain(
      `질문 ${String(copiedQuestionCount(entries))}개에서 나왔고, 유사도가 높은 순이에요.`,
    );
  });

  it('says plainly when none were found', () => {
    expect(copiedLede(EDITION, [])).toBe(
      `${EDITION}의 AI 답변에서는 협찬·제휴 표시가 있는 인용 페이지의 문장과 거의 같은 답변 문장을 찾지 못했어요.`,
    );
  });
});

describe('copiedMeta', () => {
  it('leads the title, description and card with the count, then the strongest pair', () => {
    const meta = copiedMeta(site, audit);
    const [strongest] = disclosedPairEntries(audit);
    expect(meta.route).toBe(COPIED_PATH);
    expect(meta.title).toBe(COPIED_TITLE);
    expect(meta.imagePath).toBe('/og/copied.png');
    expect(graphemeCount(meta.description)).toBeLessThanOrEqual(DESCRIPTION_MAX_CHARS);
    const count = `최소 ${String(audit.headline.pairsOnDisclosedPages.k)}쌍`;
    expect(meta.description).toContain(count);
    expect(meta.card.leads[0]).toContain(count);
    expect(meta.card.leads[1]).toContain(strongest?.pair.jaccard.toFixed(2));
    expect(meta.card.leads[1]).toContain('1이면 같은 문장');
    expect(meta.card.leads.every(fitsLead)).toBe(true);
    expect(meta.card.isDerived).toBe(true);
    expect(meta.card.kicker).toBe(COPIED_KICKER);
  });

  it('keeps answer and page sentences off the card', () => {
    const { card, imageAlt } = copiedMeta(site, audit);
    const table = copiedPairTable(audit);
    const tableText = (table?.rows ?? []).flatMap((row) => [row.question, row.value]);
    for (const entry of disclosedPairEntries(audit)) {
      const text = [card.title, card.kicker, ...card.leads, imageAlt, ...tableText].join(' ');
      expect(text).not.toContain(entry.pair.answerSentence);
      expect(text).not.toContain(entry.pair.pageSentence);
    }
  });

  it('says none were found when the edition has no such pair', () => {
    const { card, description } = copiedMeta(site, {
      ...audit,
      ...withoutDisclosedPairs(audit),
    });
    expect(card.leads[0]).toContain('찾지 못했어요');
    expect(description).toContain('찾지 못했어요');
    expect(graphemeCount(description)).toBeLessThanOrEqual(DESCRIPTION_MAX_CHARS);
  });

  it('says the labels are not ready without an audit', () => {
    expect(copiedMeta(site, undefined).card.leads).toEqual(['이번 에디션의 성분표는 아직 없어요.']);
  });
});

describe('copiedPairTable', () => {
  it('lists each question once, with its pairs and highest similarity, adding up to the total', () => {
    const entries = disclosedPairEntries(audit);
    const table = copiedPairTable(audit);
    expect(table?.total).toBe(`최소 ${String(entries.length)}쌍`);
    const rows = copiedQuestionRows(entries);
    expect(table?.rows.map((row) => row.question)).toEqual(rows.map((row) => row.questionText));
    expect(rows.reduce((sum, row) => sum + row.pairs, 0)).toBe(entries.length);
  });

  it('sums the questions past the row cap into one row', () => {
    const many = Array.from({ length: COPIED_CARD_MAX_ROWS + 2 }, (_, index) =>
      labelWith(`q${String(index)}`, [pair('p1', 0.9 - index / 100, true)]),
    );
    const table = copiedPairTable({ ...audit, questions: many });
    expect(table?.rows).toHaveLength(COPIED_CARD_MAX_ROWS);
    expect(table?.rows.at(-1)).toEqual({ question: '다른 질문 3개', value: '최소 3쌍 · 0.86' });
  });

  it('is drawn on the square card only, and not when there is no pair', () => {
    expect(copiedMeta(site, audit).card.pairTable).toBeUndefined();
    expect(squareCards(site, audit).at(-1)?.card.pairTable).toBeDefined();
    expect(copiedPairTable({ ...audit, ...withoutDisclosedPairs(audit) })).toBeUndefined();
    expect(copiedPairTable(undefined)).toBeUndefined();
  });
});
