import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AUDIT_LABEL_CLASSES, SiteAuditSchema, type SiteAudit } from '@contracts/index';
import { runDerive } from '../../scripts/derive.ts';
import { SNAPSHOT_NOW, writeSnapshotInputs } from '../../fixtures/snapshot/generate-store.ts';
import { AUDIT_PREVIOUS_WEEK, AUDIT_WEEK } from '../../fixtures/snapshot/audit-scenario.ts';

let root: string;

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((name) => statSync(join(dir, name)).isFile())
    .map((name) => relative(dir, join(dir, name)))
    .sort();
}

function derive(out: string) {
  return runDerive([
    '--data-dir',
    join(root, 'store'),
    '--curated',
    join(root, 'curated.json'),
    '--brand-hosts',
    join(root, 'brand-hosts.json'),
    '--now',
    SNAPSHOT_NOW,
    '--out',
    out,
  ]);
}

function siteAudit(): SiteAudit {
  const { site } = derive(join(root, 'out', 'site.json'));
  if (site.audit === undefined) throw new Error('the snapshot store has page audits');
  return site.audit;
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'bn-derive-audit-'));
  writeSnapshotInputs(root);
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('derive with page audits (fixture snapshot store)', () => {
  it('adds a valid source audit for the latest edition', () => {
    const audit = siteAudit();
    expect(audit.week).toBe(AUDIT_WEEK);
    expect(SiteAuditSchema.parse(audit)).toEqual(audit);
    expect(audit.headline.previous?.week).toBe(AUDIT_PREVIOUS_WEEK);
  });

  it('covers every label class, both strikes and a question where the toggle hides nothing', () => {
    const audit = siteAudit();
    const classes = new Set(
      audit.questions.flatMap((question) => question.sources.map((source) => source.labelClass)),
    );
    expect([...classes].sort()).toEqual([...AUDIT_LABEL_CLASSES].sort());
    const answers = audit.questions.flatMap((question) => question.answers);
    expect(answers.some((answer) => answer.strike !== null)).toBe(true);
    expect(
      answers.some(
        (answer) =>
          answer.strike === null && answer.sentences.some((sentence) => sentence.strike !== null),
      ),
    ).toBe(true);
    const cited = audit.questions.filter((question) => question.pagesCited > 0);
    expect(
      cited.some(
        (question) =>
          question.copiedPairs > 0 &&
          question.toggleEffect.sentences + question.toggleEffect.answers === 0,
      ),
    ).toBe(true);
    expect(audit.questions.some((question) => question.previous !== null)).toBe(true);
    expect(audit.headline.byCategory[0]?.purchase).toBe(true);
  });

  it('links every question and answer to its real GenRank question page', () => {
    for (const question of siteAudit().questions) {
      const expected = `https://www.genrank.com/ko-kr/q/${encodeURIComponent(question.questionSlug)}`;
      expect(question.genrankUrl).toBe(expected);
      for (const answer of question.answers) expect(answer.genrankUrl).toBe(expected);
    }
  });

  it('records the weeks each disclosed page was cited by its question, current surfaces only', () => {
    const audit = siteAudit();
    const sources = audit.questions.flatMap((question) => question.sources);
    const disclosed = sources.filter((source) => source.labelClass === 'disclosed');
    expect(disclosed.length).toBeGreaterThan(0);
    for (const source of sources) {
      expect(source.citedWeeks === null).toBe(source.labelClass !== 'disclosed');
    }
    const sleeper = disclosed.find((source) => source.url.includes('sample-sleeper'));
    expect(sleeper?.citedWeeks?.map((entry) => entry.week)).toEqual(['2026-12-06', AUDIT_WEEK]);
    expect(sleeper?.citedWeeksNotes).toEqual(['entity_merge']);
    const mattress = audit.categories.find((category) => category.purchase);
    expect(mattress?.longestRunningDisclosed).toMatchObject({
      url: sleeper?.url,
      weeks: ['2026-12-06', AUDIT_WEEK],
      notes: ['entity_merge'],
    });
  });

  it('adds the brand agreement per question, per category and in the headline', () => {
    const audit = siteAudit();
    const mattress = audit.questions.find(
      (question) => question.questionSlug === 'mattress-best-value',
    );
    expect(mattress?.agreement).toMatchObject({
      surfaces: ['openai/gpt', 'google/gemini-new'],
      pages: 8,
      sharedPages: { k: 1, n: 8 },
      possibleTwinPages: 0,
      disclosedPages: { k: 2, n: 8 },
    });
    expect(mattress?.agreement?.rows.map((row) => row.surfaceId)).toEqual([
      'openai/gpt',
      'serpapi/naver-ai-overview',
      'anthropic/claude',
      'google/gemini-new',
    ]);
    const category = audit.categories.find((entry) => entry.categoryKey === mattress?.categoryKey);
    expect(category?.agreementQuestionSlug).toBe('mattress-best-value');
    expect(audit.headline.agreement.pages).toBe(
      audit.questions.reduce((sum, question) => sum + question.pagesCited, 0),
    );
  });

  it('adds a steady answer where a surface named one brand first and cited pages all eight weeks', () => {
    const audit = siteAudit();
    const steady = new Map(audit.questions.map((question) => [question.questionSlug, question]));
    // The mattress answers exist in two editions only, so no surface spans eight weeks.
    expect(steady.get('mattress-best-value')?.steady).toBeNull();
    // GPT cites nothing in the first week; two surfaces tie on citations and panel order decides.
    expect(steady.get('q-best')?.steady).toMatchObject({
      qualifying: 3,
      shown: {
        surfaceId: 'serpapi/naver-ai-overview',
        brand: { entityId: 'ent-lead' },
        citations: 24,
        addresses: 3,
        inTwoWeeks: 3,
        inFourWeeks: 3,
        longestPage: { url: 'https://blog.naver.com/someone/2230001', labelClass: 'no_text_label' },
        notes: ['panel_change', 'entity_merge'],
        modelChangeWeek: null,
      },
    });
    const shown = audit.questions.flatMap((question) => question.steady ?? []);
    expect(audit.headline.steady).toMatchObject({
      pairs: shown.reduce((sum, entry) => sum + entry.qualifying, 0),
      questions: shown.length,
    });
  });

  it('commits the snapshot with that audit', () => {
    const committed = JSON.parse(readFileSync('fixtures/snapshot/site-derived.json', 'utf8')) as {
      audit?: unknown;
    };
    expect(SiteAuditSchema.parse(committed.audit)).toEqual(siteAudit());
  });

  it('reads the store and writes only the output file', () => {
    const store = join(root, 'store');
    const before = filesUnder(store);
    const out = join(root, 'only', 'site.json');
    derive(out);
    expect(filesUnder(store)).toEqual(before);
    expect(filesUnder(join(root, 'only'))).toEqual(['site.json']);
  });

  it('leaves the audit out when the latest edition has no page audits', () => {
    rmSync(join(root, 'store', 'pageaudit', AUDIT_WEEK), { recursive: true, force: true });
    const { site } = derive(join(root, 'out', 'no-audit.json'));
    expect(site.audit).toBeUndefined();
    writeSnapshotInputs(root);
  });
});

const LABEL_MODULES = [
  'src/analysis/site-audit.ts',
  'src/analysis/label-class.ts',
  'src/analysis/answer-sentences.ts',
  'src/analysis/re-ask.ts',
];

describe('no page text is read', () => {
  it('the label modules fetch nothing and touch no files', () => {
    for (const path of LABEL_MODULES) {
      const source = readFileSync(path, 'utf8');
      expect(source, path).not.toMatch(/\bfetch\(|node:(?:fs|http|https|net)|from 'undici'/u);
    }
  });

  it('the derive CLI reads page audits only, never the pipeline fetcher or page fixtures', () => {
    const source = readFileSync('scripts/derive.ts', 'utf8');
    expect(source).toMatch(/loadPageAudits/u);
    expect(source).not.toMatch(/\bfetch\(|src\/pipeline|fixtures\/pages|node:https?/u);
  });
});
