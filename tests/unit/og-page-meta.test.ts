import { describe, expect, it } from 'vitest';
import { loadDerivedSite } from '../../src/contracts/load-derived-site.ts';
import { runRequestsLine } from '../../src/components/copy.ts';
import {
  actionsMeta,
  allPageMeta,
  ogImagePath,
  questionMeta,
  statusMeta,
} from '../../src/og/page-meta.ts';

const site = loadDerivedSite('fixtures/snapshot/site-derived.json');

describe('share card paths', () => {
  it('maps each page route to one PNG under /og/', () => {
    expect(ogImagePath('/')).toBe('/og/index.png');
    expect(ogImagePath('/brands/')).toBe('/og/brands.png');
    expect(ogImagePath('/b/ent-a/cafes/q/q-best/')).toBe('/og/b/ent-a/cafes/q/q-best.png');
  });
});

describe('page meta', () => {
  const metas = allPageMeta(site);

  it('covers the landing, brands, about, status and every audit, checklist and question page once', () => {
    const questions = site.worklists.reduce((sum, worklist) => sum + worklist.grid.length, 0);
    expect(metas).toHaveLength(4 + site.worklists.length * 2 + questions);
    expect(new Set(metas.map((meta) => meta.imagePath)).size).toBe(metas.length);
  });

  it('labels every card with the edition and keeps each text non-empty', () => {
    for (const meta of metas) {
      expect(meta.card.editionLabel).toMatch(/^\d{4}년 \d{1,2}월 \d{1,2}일 에디션$/);
      expect(meta.description.length).toBeGreaterThan(20);
      expect(meta.card.title).not.toBe('');
      expect(meta.imageAlt).toContain(meta.card.title);
    }
  });

  it('puts the question text and the gap counts on a gap question card', () => {
    const worklist = site.worklists.find((item) => item.gaps.length > 0);
    if (worklist === undefined) throw new Error('fixture has no worklist with a gap');
    const gap = worklist.gaps[0];
    const row = worklist.grid.find((item) => item.questionSlug === gap?.question.slug);
    if (gap === undefined || row === undefined) throw new Error('gap question is not in the grid');
    const meta = questionMeta(site, worklist, row);
    expect(meta.card.title).toBe(row.questionText);
    expect(meta.card.fact).toContain(
      `답변 ${String(gap.brandRate.n)}개 중 ${String(gap.brandRate.k)}개`,
    );
    expect(meta.card.isDerived).toBe(true);
    expect(meta.description).toContain(row.questionText);
  });

  it('words the status card request count as the page does', () => {
    const count = site.manifest.provenance.requestCount;
    expect(runRequestsLine(count)).toBe(`이번 실행 API 요청 ${String(count)}회`);
    expect(statusMeta(site).card.fact).toContain(runRequestsLine(count));
  });

  it('names the category in every checklist description', () => {
    for (const worklist of site.worklists) {
      expect(actionsMeta(worklist).description).toContain(
        `${worklist.brand.name}, ${worklist.category.nameKo}`,
      );
    }
  });
});
