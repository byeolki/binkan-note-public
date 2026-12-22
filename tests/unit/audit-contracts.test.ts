import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AUDIT_LABEL_CLASSES,
  AUDIT_LABEL_TEXT_KO,
  PageAuditSchema,
  SiteAuditSchema,
  disclosureClassOfRule,
  loadPageAudits,
  maskContactDetails,
  normalizeAuditUrl,
  pageAuditFileName,
  pageAuditPath,
  staleBefore,
  type PageAudit,
  type QuestionLabel,
  type SiteAudit,
} from '@contracts/index';
import {
  AUDIT_FIXTURE_WEEK,
  PAGE_AUDITS_FIXTURE,
  SITE_AUDIT_FIXTURE,
} from '@contracts/fixtures/audit';

function auditAt(index: number): PageAudit {
  const audit = PAGE_AUDITS_FIXTURE[index];
  if (audit === undefined) throw new Error(`no fixture audit ${String(index)}`);
  return audit;
}

const FETCHED = auditAt(0);
const UNREACHABLE = PAGE_AUDITS_FIXTURE.find((audit) => audit.outcome === 'unreachable') ?? FETCHED;

function questionAt(index: number): QuestionLabel {
  const question = SITE_AUDIT_FIXTURE.questions[index];
  if (question === undefined) throw new Error(`no fixture question ${String(index)}`);
  return question;
}

function withQuestion(index: number, question: QuestionLabel): SiteAudit {
  const questions = SITE_AUDIT_FIXTURE.questions.map((q, i) => (i === index ? question : q));
  return { ...SITE_AUDIT_FIXTURE, questions };
}

describe('PageAuditSchema', () => {
  it('accepts every fixture audit', () => {
    for (const audit of PAGE_AUDITS_FIXTURE) expect(PageAuditSchema.parse(audit)).toEqual(audit);
  });

  it('rejects page text and any other unknown field', () => {
    expect(() => PageAuditSchema.parse({ ...FETCHED, text: '본문 전체' })).toThrow();
  });

  it('pairs outcome and reason', () => {
    expect(() => PageAuditSchema.parse({ ...FETCHED, reason: 'timeout' })).toThrow();
    expect(() => PageAuditSchema.parse({ ...UNREACHABLE, reason: 'robots' })).toThrow();
    expect(() => PageAuditSchema.parse({ ...UNREACHABLE, reason: undefined })).toThrow();
    expect(
      PageAuditSchema.parse({ ...UNREACHABLE, outcome: 'not_checked', reason: 'robots' }).reason,
    ).toBe('robots');
  });

  it('keeps text evidence on fetched pages only, but allows host-level seller matches', () => {
    expect(() =>
      PageAuditSchema.parse({ ...UNREACHABLE, disclosures: FETCHED.disclosures }),
    ).toThrow();
    expect(() => PageAuditSchema.parse({ ...UNREACHABLE, pairs: FETCHED.pairs })).toThrow();
    expect(() => PageAuditSchema.parse({ ...UNREACHABLE, textChars: 10 })).toThrow();
    expect(() => PageAuditSchema.parse({ ...UNREACHABLE, scriptRendered: true })).toThrow();
    const hostMatch = { entityId: 'e1', name: '슬립랩', signal: 'website' as const };
    expect(PageAuditSchema.parse({ ...UNREACHABLE, sellerOwned: [hostMatch] }).sellerOwned).toEqual(
      [hostMatch],
    );
    expect(() =>
      PageAuditSchema.parse({
        ...UNREACHABLE,
        sellerOwned: [{ ...hostMatch, signal: 'blog_name' }],
      }),
    ).toThrow();
  });

  it('allows values a converted record did not capture to be null', () => {
    const converted = {
      ...FETCHED,
      fetchedAt: null,
      textChars: null,
      title: null,
      contentHash: null,
      language: null,
      brandMentions: null,
    };
    expect(PageAuditSchema.parse(converted)).toEqual(converted);
  });

  it('requires the class implied by the rule', () => {
    expect(disclosureClassOfRule('platform_revu')).toBe('banner');
    expect(disclosureClassOfRule('affiliate_link')).toBe('affiliate_link_only');
    expect(disclosureClassOfRule('shopping_connect')).toBe('label_text');
    const wrong = { rule: 'platform_revu', class: 'label_text', quote: '레뷰' };
    expect(() => PageAuditSchema.parse({ ...FETCHED, disclosures: [wrong] })).toThrow();
  });

  it('caps quotes at 120 characters and paired sentences at 200', () => {
    const item = { rule: 'sponsored', class: 'label_text', quote: '가'.repeat(121) };
    expect(() => PageAuditSchema.parse({ ...FETCHED, disclosures: [item] })).toThrow();
    const [pair] = FETCHED.pairs;
    expect(() =>
      PageAuditSchema.parse({ ...FETCHED, pairs: [{ ...pair, pageSentence: '가'.repeat(201) }] }),
    ).toThrow();
    expect(() =>
      PageAuditSchema.parse({ ...FETCHED, pairs: [{ ...pair, jaccard: 0.49 }] }),
    ).toThrow();
  });

  it('keeps at most three pairs per page per answer', () => {
    const [pair] = FETCHED.pairs;
    if (pair === undefined) throw new Error('fixture pair missing');
    const pairs = [0, 1, 2, 3].map((answerSentenceIndex) => ({ ...pair, answerSentenceIndex }));
    expect(() => PageAuditSchema.parse({ ...FETCHED, pairs })).toThrow();
    expect(PageAuditSchema.parse({ ...FETCHED, pairs: pairs.slice(0, 3) }).pairs).toHaveLength(3);
  });

  it('rejects unmasked phone numbers and e-mail addresses in quotes', () => {
    for (const quote of [
      '문의 010-1234-5678 로 연락',
      '제보 news@example.co.kr',
      '대표 1588-1234',
    ]) {
      const item = { rule: 'sponsored', class: 'label_text', quote };
      expect(() => PageAuditSchema.parse({ ...FETCHED, disclosures: [item] })).toThrow();
      const masked = { ...item, quote: maskContactDetails(quote) };
      expect(PageAuditSchema.parse({ ...FETCHED, disclosures: [masked] }).disclosures).toEqual([
        masked,
      ]);
    }
    expect(maskContactDetails('문의 02-123-4567, a.b@c.kr')).toBe('문의 ***, ***');
  });

  it('derives stale from the publish date and the week', () => {
    expect(staleBefore(AUDIT_FIXTURE_WEEK)).toBe('2024-12-20');
    expect(
      PageAuditSchema.parse({ ...FETCHED, publishDate: '2024-12-19', stale: true }).stale,
    ).toBe(true);
    expect(() =>
      PageAuditSchema.parse({ ...FETCHED, publishDate: '2024-12-20', stale: true }),
    ).toThrow();
    expect(() => PageAuditSchema.parse({ ...FETCHED, publishDate: null, stale: true })).toThrow();
  });
});

describe('page audit storage', () => {
  let dir: string | null = null;
  afterEach(() => {
    if (dir !== null) rmSync(dir, { recursive: true, force: true });
    dir = null;
  });

  function writeAudits(audits: readonly PageAudit[]): string {
    const root = mkdtempSync(join(tmpdir(), 'bn-pa-'));
    dir = root;
    mkdirSync(join(root, AUDIT_FIXTURE_WEEK));
    for (const audit of audits) {
      writeFileSync(join(root, pageAuditPath(audit.week, audit.url)), JSON.stringify(audit));
    }
    return root;
  }

  it('normalizes the url before hashing it', () => {
    expect(normalizeAuditUrl(' HTTPS://Blog.Example:443/p?a=1#top ')).toBe(
      'https://blog.example/p?a=1',
    );
    expect(normalizeAuditUrl('not a url')).toBe('not a url');
    expect(pageAuditFileName('https://blog.example/p#x')).toBe(
      pageAuditFileName('https://BLOG.example/p'),
    );
    expect(pageAuditPath(AUDIT_FIXTURE_WEEK, 'https://example.com/')).toMatch(
      /^2026-12-20\/[0-9a-f]{40}\.json$/,
    );
  });

  it("loads one edition's audits and looks them up by any form of the url", () => {
    const root = writeAudits(PAGE_AUDITS_FIXTURE);
    const store = loadPageAudits(root, AUDIT_FIXTURE_WEEK);
    expect(store.week).toBe(AUDIT_FIXTURE_WEEK);
    expect(store.all()).toHaveLength(PAGE_AUDITS_FIXTURE.length);
    expect(store.get(`${FETCHED.url}#comments`)?.disclosures).toEqual(FETCHED.disclosures);
    expect(store.get('https://unknown.example/')).toBeNull();
    expect(loadPageAudits(root, '2026-12-13').all()).toEqual([]);
  });

  it('rejects a file whose name is not the sha1 of its url', () => {
    const root = writeAudits([]);
    writeFileSync(join(root, AUDIT_FIXTURE_WEEK, 'a.json'), JSON.stringify(FETCHED));
    expect(() => loadPageAudits(root, AUDIT_FIXTURE_WEEK)).toThrow(/file name/);
  });

  it('rejects an audit filed under another week', () => {
    const root = writeAudits([]);
    mkdirSync(join(root, '2026-12-13'));
    writeFileSync(join(root, pageAuditPath('2026-12-13', FETCHED.url)), JSON.stringify(FETCHED));
    expect(() => loadPageAudits(root, '2026-12-13')).toThrow(/week/);
  });
});

describe('SiteAuditSchema and the fixture', () => {
  it('accepts the fixture', () => {
    expect(SiteAuditSchema.parse(SITE_AUDIT_FIXTURE)).toEqual(SITE_AUDIT_FIXTURE);
  });

  it('covers every label class, both strike cases and a zero-effect question', () => {
    const classes = new Set(
      SITE_AUDIT_FIXTURE.questions.flatMap((q) => q.sources.map((s) => s.labelClass)),
    );
    expect([...classes].sort()).toEqual([...AUDIT_LABEL_CLASSES].sort());
    const answers = SITE_AUDIT_FIXTURE.questions.flatMap((q) => q.answers);
    expect(answers.some((a) => a.strike?.kind === 'all_cited_disclosed')).toBe(true);
    expect(
      answers.some(
        (a) =>
          a.strike === null && a.sentences.some((s) => s.strike === 'paired_with_disclosed_page'),
      ),
    ).toBe(true);
    expect(
      SITE_AUDIT_FIXTURE.questions.some(
        (q) => q.toggleEffect.sentences + q.toggleEffect.answers + q.toggleEffect.pages === 0,
      ),
    ).toBe(true);
    const reasons = SITE_AUDIT_FIXTURE.questions
      .flatMap((q) => q.sources)
      .map((s) => s.notCheckedReason);
    expect(reasons).toContain('script_rendered');
    expect(reasons).toContain('not_korean');
  });

  it('has wording for every label class', () => {
    expect(Object.keys(AUDIT_LABEL_TEXT_KO).sort()).toEqual([...AUDIT_LABEL_CLASSES].sort());
    expect(AUDIT_LABEL_TEXT_KO.no_text_label).toContain('이미지');
  });

  it('requires complete label rows that sum to the pages cited', () => {
    const question = questionAt(0);
    const short = { ...question, rows: question.rows.slice(0, 5) };
    expect(() => SiteAuditSchema.parse(withQuestion(0, short))).toThrow();
    const swapped = { ...question, pagesCited: question.pagesCited + 1 };
    expect(() => SiteAuditSchema.parse(withQuestion(0, swapped))).toThrow();
  });

  it('strikes a sentence only on a pair with a disclosed page', () => {
    const question = questionAt(0);
    const pairs = question.pairs.map((pair) => ({ ...pair, pageDisclosed: false }));
    expect(() => SiteAuditSchema.parse(withQuestion(0, { ...question, pairs }))).toThrow();
  });

  it('strikes an answer exactly when every cited page is disclosed', () => {
    const question = questionAt(0);
    const answers = question.answers.map((answer) => ({ ...answer, strike: null }));
    const toggleEffect = { ...question.toggleEffect, answers: 0 };
    expect(() =>
      SiteAuditSchema.parse(withQuestion(0, { ...question, answers, toggleEffect })),
    ).toThrow();
  });

  it('requires the toggle effect to match the marks and rows', () => {
    const question = questionAt(0);
    for (const toggleEffect of [
      { ...question.toggleEffect, sentences: 2 },
      { ...question.toggleEffect, answers: 0 },
      { ...question.toggleEffect, pages: 1 },
    ]) {
      expect(() => SiteAuditSchema.parse(withQuestion(0, { ...question, toggleEffect }))).toThrow();
    }
  });

  it('sets a not-checked reason exactly on not_checked sources', () => {
    const question = questionAt(1);
    const sources = question.sources.map((s) => ({ ...s, notCheckedReason: null }));
    expect(() => SiteAuditSchema.parse(withQuestion(1, { ...question, sources }))).toThrow();
  });

  it('keeps previous counts on an earlier edition', () => {
    const question = questionAt(0);
    if (question.previous === null) throw new Error('fixture previous missing');
    const previous = { ...question.previous, week: AUDIT_FIXTURE_WEEK };
    expect(() => SiteAuditSchema.parse(withQuestion(0, { ...question, previous }))).toThrow();
  });

  it('lists purchase categories first and pairs previous with new pages', () => {
    const byCategory = [...SITE_AUDIT_FIXTURE.headline.byCategory].reverse();
    expect(() =>
      SiteAuditSchema.parse({
        ...SITE_AUDIT_FIXTURE,
        headline: { ...SITE_AUDIT_FIXTURE.headline, byCategory },
      }),
    ).toThrow();
    expect(() =>
      SiteAuditSchema.parse({
        ...SITE_AUDIT_FIXTURE,
        headline: { ...SITE_AUDIT_FIXTURE.headline, newDisclosedPages: null },
      }),
    ).toThrow();
  });

  it('requires one week across the audit', () => {
    expect(() => SiteAuditSchema.parse({ ...SITE_AUDIT_FIXTURE, week: '2026-12-13' })).toThrow();
  });
});
