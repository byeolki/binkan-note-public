import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AUDIT_LABEL_CLASSES,
  AUDIT_LABEL_TEXT_KO,
  PageAuditSchema,
  SiteAuditSchema,
  allNamingPagesDisclosedOrOwn,
  compareBrandSupport,
  disclosureClassOfRule,
  isLeadCandidate,
  isSponsorshipRule,
  questionCountsOf,
  questionChanged,
  questionDeltas,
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

  it('finds a source by a twin URL an answer cited, and only then', () => {
    const question = questionAt(0);
    const gpt = question.answers[0];
    const banner = question.sources.find(
      (source) => source.labelClass === 'disclosed' && source.citedBy.length === 1,
    );
    if (gpt === undefined || banner === undefined) throw new Error('fixture answer missing');
    const twin = `${banner.url}?viewType=pc`;
    const answers = [
      { ...gpt, citedUrls: gpt.citedUrls.map((url) => (url === banner.url ? twin : url)) },
      ...question.answers.slice(1),
    ];
    const withTwin = (twinUrls: string[]) => ({
      ...question,
      answers,
      sources: question.sources.map((source) =>
        source.url === banner.url ? { ...source, twinUrls } : source,
      ),
    });
    expect(() => SiteAuditSchema.parse(withQuestion(0, withTwin([twin])))).not.toThrow();
    expect(() => SiteAuditSchema.parse(withQuestion(0, withTwin([])))).toThrow();
    expect(() => SiteAuditSchema.parse(withQuestion(0, withTwin([banner.url])))).toThrow();
  });

  it('keeps an uncounted disclosure line off disclosed pages', () => {
    const question = questionAt(0);
    const reasons = question.sources.map((source) => source.uncountedDisclosure);
    expect(reasons).toContain('unrelated_banner');
    const sources = question.sources.map((source) =>
      source.labelClass === 'disclosed'
        ? { ...source, uncountedDisclosure: 'site_footer' as const }
        : source,
    );
    expect(() => SiteAuditSchema.parse(withQuestion(0, { ...question, sources }))).toThrow();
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

describe('SiteAuditSchema brand support and before-paying list', () => {
  const mattress = questionAt(0);
  const cafe = questionAt(1);

  function brandAt(question: QuestionLabel, index: number) {
    const brand = question.brandSupport[index];
    if (brand === undefined) throw new Error(`no brand ${String(index)}`);
    return brand;
  }

  function withBrand(index: number, brand: QuestionLabel['brandSupport'][number]) {
    const brandSupport = mattress.brandSupport.map((entry, i) => (i === index ? brand : entry));
    return withQuestion(0, { ...mattress, brandSupport });
  }

  it('flags a brand only with N >= 2, K >= 1, M = 0 and O = 0', () => {
    expect(allNamingPagesDisclosedOrOwn(brandAt(mattress, 0).counts)).toBe(true);
    const counts = { named: 2, disclosed: 1, otherBrand: 0, noTextLabel: 0 };
    expect(allNamingPagesDisclosedOrOwn(counts)).toBe(true);
    expect(allNamingPagesDisclosedOrOwn({ ...counts, named: 1 })).toBe(false);
    expect(allNamingPagesDisclosedOrOwn({ ...counts, disclosed: 0 })).toBe(false);
    expect(allNamingPagesDisclosedOrOwn({ ...counts, noTextLabel: 1 })).toBe(false);
    expect(allNamingPagesDisclosedOrOwn({ ...counts, otherBrand: 1 })).toBe(false);
    const ownOnly = {
      ...brandAt(mattress, 0),
      counts: { named: 2, disclosed: 0, own: 2, otherBrand: 0, noTextLabel: 0, notRead: 0 },
      pages: [
        {
          url: 'https://www.sleeplab.example/a',
          pageClass: 'own' as const,
          namedInDisclosure: null,
        },
        {
          url: 'https://www.sleeplab.example/b',
          pageClass: 'own' as const,
          namedInDisclosure: null,
        },
      ],
    };
    expect(allNamingPagesDisclosedOrOwn(ownOnly.counts)).toBe(false);
  });

  it('rejects a flag or counts that do not match the pages', () => {
    const flagged = brandAt(mattress, 0);
    expect(() =>
      SiteAuditSchema.parse(
        withBrand(1, { ...brandAt(mattress, 1), allNamingPagesDisclosedOrOwn: true }),
      ),
    ).toThrow();
    expect(() =>
      SiteAuditSchema.parse(
        withBrand(0, { ...flagged, counts: { ...flagged.counts, named: 4, notRead: 0 } }),
      ),
    ).toThrow();
    expect(() =>
      SiteAuditSchema.parse(withBrand(0, { ...flagged, pages: flagged.pages.slice(1) })),
    ).toThrow();
  });

  it('keeps namedInDisclosure to sponsorship lines on disclosed pages', () => {
    const flagged = brandAt(mattress, 0);
    const misplaced = flagged.pages.map((page) =>
      page.pageClass === 'own'
        ? { ...page, namedInDisclosure: { rule: 'sponsored', quote: '슬립랩 협찬' } }
        : page,
    );
    expect(() => SiteAuditSchema.parse(withBrand(0, { ...flagged, pages: misplaced }))).toThrow();
    const affiliate = flagged.pages.map((page, i) =>
      i === 0
        ? { ...page, namedInDisclosure: { rule: 'coupang_partners', quote: '쿠팡 파트너스' } }
        : page,
    );
    expect(() => SiteAuditSchema.parse(withBrand(0, { ...flagged, pages: affiliate }))).toThrow();
    expect(isSponsorshipRule('platform_revu')).toBe(true);
    expect(isSponsorshipRule('commission')).toBe(false);
  });

  it('orders brands named by two or more surfaces first, then by N, then by name', () => {
    const reversed = [...mattress.brandSupport].reverse();
    expect(() =>
      SiteAuditSchema.parse(withQuestion(0, { ...mattress, brandSupport: reversed })),
    ).toThrow();
    const a = { namedBy: ['x'], counts: { named: 3 }, nameKo: '나', entityId: 'b' };
    const b = { namedBy: ['x'], counts: { named: 3 }, nameKo: '가', entityId: 'a' };
    const c = { namedBy: ['x', 'y'], counts: { named: 0 }, nameKo: '다', entityId: 'c' };
    const sorted = [a, b, c].sort((left, right) =>
      compareBrandSupport(
        left as Parameters<typeof compareBrandSupport>[0],
        right as Parameters<typeof compareBrandSupport>[1],
      ),
    );
    expect(sorted.map((brand) => brand.entityId)).toEqual(['c', 'a', 'b']);
  });

  it('keeps every question with a non-empty list ending with the question text', () => {
    for (const question of SITE_AUDIT_FIXTURE.questions) {
      expect(question.beforePaying.length).toBeGreaterThan(0);
      expect(question.beforePaying).toContainEqual({
        kind: 'copy_question',
        text: question.questionText,
      });
    }
    const withoutCopy = cafe.beforePaying.filter((item) => item.kind !== 'copy_question');
    expect(() =>
      SiteAuditSchema.parse(withQuestion(1, { ...cafe, beforePaying: withoutCopy })),
    ).toThrow();
  });

  it('keeps the fixed order and the conditional items', () => {
    const reordered = [...mattress.beforePaying].reverse();
    expect(() =>
      SiteAuditSchema.parse(withQuestion(0, { ...mattress, beforePaying: reordered })),
    ).toThrow();
    const noToggle = mattress.beforePaying.filter((item) => item.kind !== 'toggle');
    expect(() =>
      SiteAuditSchema.parse(withQuestion(0, { ...mattress, beforePaying: noToggle })),
    ).toThrow();
    const noMostCited = cafe.beforePaying.filter((item) => item.kind !== 'most_cited_pages');
    expect(() =>
      SiteAuditSchema.parse(withQuestion(1, { ...cafe, beforePaying: noMostCited })),
    ).toThrow();
    const wrongPair = mattress.beforePaying.map((item) =>
      item.kind === 'disclosed_pair' ? { ...item, pairId: 'p3' } : item,
    );
    expect(() =>
      SiteAuditSchema.parse(withQuestion(0, { ...mattress, beforePaying: wrongPair })),
    ).toThrow();
  });

  it('picks rival pages for flagged brands among pages with no text label', () => {
    const rivalOnDisclosed = mattress.beforePaying.map((item) =>
      item.kind === 'rival_page'
        ? { ...item, url: 'https://blog.naver.com/sample-sleeper/224000000001' }
        : item,
    );
    expect(() =>
      SiteAuditSchema.parse(withQuestion(0, { ...mattress, beforePaying: rivalOnDisclosed })),
    ).toThrow();
    const forUnflagged = mattress.beforePaying.map((item) =>
      item.kind === 'rival_page' ? { ...item, forEntityIds: ['e-dreamfoam'] } : item,
    );
    expect(() =>
      SiteAuditSchema.parse(withQuestion(0, { ...mattress, beforePaying: forUnflagged })),
    ).toThrow();
  });

  it('checks the per-question counts against the answers, pairs and rows', () => {
    expect(questionCountsOf(mattress)).toEqual(mattress.counts);
    const counts = { ...mattress.counts, pairs: { k: 3, n: 3 } };
    expect(() => SiteAuditSchema.parse(withQuestion(0, { ...mattress, counts }))).toThrow();
  });
});

describe('SiteAuditSchema lead pair and changed questions', () => {
  const lead = SITE_AUDIT_FIXTURE.headline.leadPair;

  function withHeadline(headline: Partial<SiteAudit['headline']>): SiteAudit {
    return { ...SITE_AUDIT_FIXTURE, headline: { ...SITE_AUDIT_FIXTURE.headline, ...headline } };
  }

  it('requires a lead pair of its question with a long enough answer sentence', () => {
    if (lead === null) throw new Error('fixture lead pair missing');
    expect(isLeadCandidate(lead.pair)).toBe(true);
    expect(isLeadCandidate({ answerSentence: '짧은 문장입니다.' })).toBe(false);
    expect(() => SiteAuditSchema.parse(withHeadline({ leadPair: null }))).toThrow();
    expect(() =>
      SiteAuditSchema.parse(
        withHeadline({ leadPair: { ...lead, pair: { ...lead.pair, jaccard: 0.5 } } }),
      ),
    ).toThrow();
    expect(() =>
      SiteAuditSchema.parse(withHeadline({ leadPair: { ...lead, onDisclosedPage: false } })),
    ).toThrow();
  });

  it('lists changed questions exactly, and none without a previous edition', () => {
    const [changed] = SITE_AUDIT_FIXTURE.changedQuestions;
    if (changed === undefined) throw new Error('fixture change missing');
    expect(questionDeltas(questionAt(0), 1)).toEqual(changed.deltas);
    expect(questionDeltas(questionAt(1), 0)).toBeNull();
    expect(() => SiteAuditSchema.parse({ ...SITE_AUDIT_FIXTURE, changedQuestions: [] })).toThrow(
      /changedQuestions/,
    );
    expect(() =>
      SiteAuditSchema.parse({
        ...SITE_AUDIT_FIXTURE,
        changedQuestions: [{ ...changed, deltas: { ...changed.deltas, pairs: 2 } }],
      }),
    ).toThrow(/changedQuestions/);
    expect(() =>
      SiteAuditSchema.parse({
        ...withHeadline({ previous: null, newDisclosedPages: null }),
        questions: SITE_AUDIT_FIXTURE.questions.map((question) => ({
          ...question,
          previous: null,
        })),
      }),
    ).toThrow();
    expect(() =>
      SiteAuditSchema.parse({
        ...withHeadline({ previous: null, newDisclosedPages: null }),
        questions: SITE_AUDIT_FIXTURE.questions.map((question) => ({
          ...question,
          previous: null,
        })),
        changedQuestions: [],
      }),
    ).not.toThrow();
  });

  it('checks new disclosed pages against the counts they imply', () => {
    const [changed] = SITE_AUDIT_FIXTURE.changedQuestions;
    if (changed === undefined) throw new Error('fixture change missing');
    const withNew = (k: number, n = changed.deltas.newDisclosedPages.n) => ({
      ...SITE_AUDIT_FIXTURE,
      changedQuestions: [
        { ...changed, deltas: { ...changed.deltas, newDisclosedPages: { k, n } } },
      ],
    });
    // Current 2 disclosed pages, previous 1, net +1: one new page and none lost, or two new and
    // the previous one lost.
    expect(() => SiteAuditSchema.parse(withNew(1))).not.toThrow();
    expect(() => SiteAuditSchema.parse(withNew(2))).not.toThrow();
    // Net +1 needs at least one new page; n is the current disclosed pages.
    expect(() => SiteAuditSchema.parse(withNew(0))).toThrow(/changedQuestions/);
    expect(() => SiteAuditSchema.parse(withNew(1, 3))).toThrow(/changedQuestions/);
  });

  it('lists a question whose disclosed pages were swapped while the net counts stayed', () => {
    const question = questionAt(0);
    const { previous } = question;
    if (previous === null) throw new Error('fixture previous missing');
    const steady: QuestionLabel = {
      ...question,
      previous: {
        ...previous,
        answersCitingDisclosed: { ...question.counts.answersCitingDisclosed },
        pairs: { ...question.counts.pairs },
        rows: previous.rows.map((row) =>
          row.labelClass === 'disclosed'
            ? { ...row, pages: 2 }
            : row.labelClass === 'no_text_label'
              ? { ...row, pages: row.pages - 1 }
              : row,
        ),
        disclosedPages: { k: 2, n: previous.disclosedPages.n },
      },
    };
    const deltas = questionDeltas(steady, 1);
    expect(deltas).toEqual({
      answersCitingDisclosed: 0,
      pairs: 0,
      disclosedPages: 0,
      newDisclosedPages: { k: 1, n: 2 },
    });
    if (deltas === null) throw new Error('deltas missing');
    expect(questionChanged(deltas)).toBe(true);
    expect(questionChanged({ ...deltas, newDisclosedPages: { k: 0, n: 2 } })).toBe(false);
    const audit = (changedQuestions: SiteAudit['changedQuestions']) => ({
      ...SITE_AUDIT_FIXTURE,
      questions: SITE_AUDIT_FIXTURE.questions.map((label, i) => (i === 0 ? steady : label)),
      changedQuestions,
    });
    const listed = { questionSlug: steady.questionSlug, categoryKey: steady.categoryKey, deltas };
    expect(() => SiteAuditSchema.parse(audit([listed]))).not.toThrow();
    // The page sets are not in the contract, so the schema cannot see a missing swap entry; the
    // derive tests cover that the derive lists it.
    expect(() => SiteAuditSchema.parse(audit([]))).not.toThrow();
    expect(() =>
      SiteAuditSchema.parse(
        audit([{ ...listed, deltas: { ...deltas, newDisclosedPages: { k: 0, n: 2 } } }]),
      ),
    ).toThrow(/changedQuestions/);
  });

  it('keeps the previous brand count nullable', () => {
    expect(SITE_AUDIT_FIXTURE.headline.previous?.brandsAllNamingPagesDisclosed).toBeNull();
  });
});

describe('SiteAuditSchema answers silent on disclosure', () => {
  const MENTION_ANSWER = 1;
  const SILENT_ANSWER = 0;

  function withAnswer(index: number, patch: Partial<QuestionLabel['answers'][number]>): SiteAudit {
    const question = questionAt(0);
    const answers = question.answers.map((answer, i) =>
      i === index ? { ...answer, ...patch } : answer,
    );
    return withQuestion(0, { ...question, answers });
  }

  it('keeps word mentions that quote their own sentence on an answer citing a disclosed page', () => {
    expect(questionAt(0).answers[MENTION_ANSWER]?.disclosureWordMentions).toHaveLength(2);
    expect(() => SiteAuditSchema.parse(SITE_AUDIT_FIXTURE)).not.toThrow();
  });

  it('rejects a quote that is not the sentence at its index or lacks the word', () => {
    const quote = questionAt(0).answers[MENTION_ANSWER]?.sentences[4]?.text ?? '';
    const elsewhere = [{ sentenceIndex: 0, word: '광고', quote }];
    expect(() =>
      SiteAuditSchema.parse(withAnswer(MENTION_ANSWER, { disclosureWordMentions: elsewhere })),
    ).toThrow();
    const outside = [{ sentenceIndex: 99, word: '광고', quote }];
    expect(() =>
      SiteAuditSchema.parse(withAnswer(MENTION_ANSWER, { disclosureWordMentions: outside })),
    ).toThrow();
    const absent = [{ sentenceIndex: 4, word: '협찬', quote }];
    expect(() =>
      SiteAuditSchema.parse(withAnswer(MENTION_ANSWER, { disclosureWordMentions: absent })),
    ).toThrow();
  });

  it('requires mentions exactly on answers citing a disclosed page', () => {
    expect(() =>
      SiteAuditSchema.parse(withAnswer(SILENT_ANSWER, { disclosureWordMentions: null })),
    ).toThrow();
    const naver = questionAt(0).answers.findIndex((answer) => answer.surfaceId.includes('naver'));
    expect(() =>
      SiteAuditSchema.parse(withAnswer(naver, { disclosureWordMentions: [] })),
    ).toThrow();
  });

  it('checks the counts per category, overall and per surface against the answers', () => {
    expect(() =>
      SiteAuditSchema.parse(withAnswer(MENTION_ANSWER, { disclosureWordMentions: [] })),
    ).toThrow();
    const { headline } = SITE_AUDIT_FIXTURE;
    const shifted = headline.answersSilentOnDisclosureBySurface.map((surface, i) =>
      i === 0
        ? { ...surface, count: { k: 1, n: 1 } }
        : i === 1
          ? { ...surface, count: { k: 0, n: 1 } }
          : surface,
    );
    expect(() =>
      SiteAuditSchema.parse({
        ...SITE_AUDIT_FIXTURE,
        headline: { ...headline, answersSilentOnDisclosureBySurface: shifted },
      }),
    ).toThrow();
    const categories = SITE_AUDIT_FIXTURE.categories.map((category, i) =>
      i === 0 ? { ...category, answersSilentOnDisclosure: { k: 2, n: 2 } } : category,
    );
    expect(() => SiteAuditSchema.parse({ ...SITE_AUDIT_FIXTURE, categories })).toThrow();
  });
});

describe('SiteAuditSchema cited weeks of disclosed pages', () => {
  const SPONSORED_SOURCE = 1;

  function withSource(patch: Partial<QuestionLabel['sources'][number]>): SiteAudit {
    const question = questionAt(0);
    const sources = question.sources.map((source, i) =>
      i === SPONSORED_SOURCE ? { ...source, ...patch } : source,
    );
    return withQuestion(0, { ...question, sources });
  }

  function withFootprint(
    patch: Partial<NonNullable<SiteAudit['categories'][number]['longestRunningDisclosed']>> | null,
  ): SiteAudit {
    const categories = SITE_AUDIT_FIXTURE.categories.map((category, i) => {
      if (i !== 0) return category;
      const footprint = category.longestRunningDisclosed;
      if (patch === null || footprint === null)
        return { ...category, longestRunningDisclosed: null };
      return { ...category, longestRunningDisclosed: { ...footprint, ...patch } };
    });
    return { ...SITE_AUDIT_FIXTURE, categories };
  }

  it('sets the record exactly on disclosed pages', () => {
    const sources = questionAt(0).sources;
    expect(sources[SPONSORED_SOURCE]?.labelClass).toBe('disclosed');
    for (const source of sources) {
      expect(source.citedWeeks === null).toBe(source.labelClass !== 'disclosed');
    }
    expect(() => SiteAuditSchema.parse(withSource({ citedWeeks: null }))).toThrow();
    expect(() => SiteAuditSchema.parse(withSource({ citedWeeksNotes: null }))).toThrow();
    const question = questionAt(0);
    const noLabel = question.sources.map((source, i) =>
      i === 0 ? { ...source, citedWeeks: [], citedWeeksNotes: [] } : source,
    );
    expect(() =>
      SiteAuditSchema.parse(withQuestion(0, { ...question, sources: noLabel })),
    ).toThrow();
  });

  it('keeps weeks oldest first, one answer per surface, ending in this edition', () => {
    const weeks = questionAt(0).sources[SPONSORED_SOURCE]?.citedWeeks ?? [];
    expect(() => SiteAuditSchema.parse(withSource({ citedWeeks: [...weeks].reverse() }))).toThrow();
    expect(() => SiteAuditSchema.parse(withSource({ citedWeeks: weeks.slice(0, -1) }))).toThrow();
    const miscounted = weeks.map((entry, i) => (i === 0 ? { ...entry, answers: 2 } : entry));
    expect(() => SiteAuditSchema.parse(withSource({ citedWeeks: miscounted }))).toThrow();
    const otherSurfaces = weeks.map((entry, i) =>
      i === weeks.length - 1 ? { ...entry, answers: 1, surfaces: ['openai/gpt-5.5'] } : entry,
    );
    expect(() => SiteAuditSchema.parse(withSource({ citedWeeks: otherSurfaces }))).toThrow();
  });

  it('points each category with a disclosed page at its longest record', () => {
    expect(SITE_AUDIT_FIXTURE.categories[1]?.longestRunningDisclosed).toBeNull();
    expect(() => SiteAuditSchema.parse(withFootprint(null))).toThrow();
    expect(() =>
      SiteAuditSchema.parse(
        withFootprint({ url: 'https://blog.naver.com/sample-diary/224000000003' }),
      ),
    ).toThrow();
    expect(() => SiteAuditSchema.parse(withFootprint({ weeks: ['2026-12-20'] }))).toThrow();
    expect(() => SiteAuditSchema.parse(withFootprint({ answers: 3 }))).toThrow();
    expect(() =>
      SiteAuditSchema.parse(withFootprint({ questionSlug: 'cafe-study-quiet' })),
    ).toThrow();
  });
});
