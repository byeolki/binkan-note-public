import { describe, expect, it } from 'vitest';
import { loadDerivedSite } from '../../src/contracts/load-derived-site.ts';
import {
  changeEntries,
  changesLede,
  changesNoneLine,
  changesSummary,
  escapeXml,
  rssDate,
  rssItems,
  rssXml,
} from '../../src/components/changes-view.ts';

const site = loadDerivedSite('fixtures/snapshot/site-derived.json');
const audit = site.audit;
if (audit === undefined) throw new Error('fixture has no audit');

describe('/changes/', () => {
  it('keeps the order of changedQuestions', () => {
    expect(changeEntries(audit).map((entry) => entry.slug)).toEqual(
      audit.changedQuestions.map((entry) => entry.questionSlug),
    );
  });

  it('never writes a difference of two lower bounds as an exact number', () => {
    const lede = changesLede(changesSummary(audit));
    expect(lede).toMatch(/^질문 \d+개 중 \d+개에서/);
    for (const entry of changeEntries(audit)) {
      for (const row of entry.change.rows) {
        expect(`${row.before} ${row.after}`).not.toMatch(/[+-]\d/);
      }
    }
  });
});

describe('/changes/ without a previous edition', () => {
  it('promises the first comparison on the next edition', () => {
    expect(changesNoneLine('2026-12-13', '2026-12-20')).toBe(
      '2026년 12월 13일 에디션은 견줄 지난 에디션 기록이 없어요. 다음 에디션 12월 20일부터 바뀐 질문을 보여 줘요.',
    );
  });

  it('promises nothing on the final edition', () => {
    expect(changesNoneLine('2026-12-13', null)).toBe(
      '2026년 12월 13일 에디션은 견줄 지난 에디션 기록이 없어요.',
    );
  });
});

describe('the feed', () => {
  it('escapes markup and dates an edition at KST midnight', () => {
    expect(escapeXml(`<a href="x">&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&amp;&apos;&lt;/a&gt;',
    );
    expect(rssDate('2026-12-13')).toBe('Sat, 12 Dec 2026 15:00:00 GMT');
  });

  it('holds an item per edition and per changed question, each with a unique guid', () => {
    const items = rssItems(audit);
    const editions = audit.headline.previous === null ? 1 : 2;
    expect(items).toHaveLength(editions + audit.changedQuestions.length);
    expect(new Set(items.map((item) => item.guid)).size).toBe(items.length);
    for (const item of items) expect(item.description).toContain('출처: GenRank.com');
  });

  it("writes every lower bound of an edition item with '최소'", () => {
    const editions = rssItems(audit).filter((item) => item.guid.startsWith('edition-'));
    expect(editions.length).toBeGreaterThan(0);
    for (const item of editions) {
      expect(item.title).toMatch(/답변 \d+개 중 최소 \d+개/u);
      expect(item.description).toMatch(/답변 \d+개 중 최소 \d+개/u);
      expect(item.description).toMatch(/거의 같은 경우 최소 \d+쌍/u);
      expect(item.description).not.toContain('적어도');
    }
  });

  it('writes absolute links and a self link when the site address is known', () => {
    const xml = rssXml({
      audit,
      absolute: (path) => new URL(path, 'https://example.org').href,
      selfUrl: 'https://example.org/rss.xml',
    });
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('<rss version="2.0"');
    expect(xml).toContain('<atom:link href="https://example.org/rss.xml"');
    expect(xml).toContain('<link>https://example.org/changes/</link>');
    expect(xml).not.toMatch(/<link>\//);
  });

  it('keeps the channel and no items before the first audited edition', () => {
    const xml = rssXml({ audit: undefined, absolute: (path) => path, selfUrl: null });
    expect(xml).toContain('<channel>');
    expect(xml).not.toContain('<item>');
    expect(xml).not.toContain('atom:link');
  });
});
