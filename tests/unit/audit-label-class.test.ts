import { describe, expect, it } from 'vitest';
import { pageLabel } from '../../src/analysis/audit/label-class.ts';
import { PageAuditSchema } from '../../src/contracts/audit-schemas.ts';
import { PAGE_AUDITS_FIXTURE, SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import type { DisclosureItem, PageAudit } from '../../src/contracts/types.ts';

const BRAND = 'entity-brand';
const NAMED = new Set([BRAND]);
const LABEL: DisclosureItem = {
  rule: 'sponsored',
  class: 'label_text',
  quote: '협찬을 받아 작성했습니다.',
};
const BANNER: DisclosureItem = { rule: 'platform_revu', class: 'banner', quote: '레뷰' };
const LINK: DisclosureItem = {
  rule: 'affiliate_link',
  class: 'affiliate_link_only',
  quote: 'https://link.coupang.com/a/x',
};

const FETCHED: PageAudit = {
  schemaVersion: 2,
  url: 'https://blog.naver.com/sample/1',
  week: '2026-12-20',
  fetchedAt: '2026-12-21T02:00:00Z',
  outcome: 'fetched',
  httpStatus: 200,
  pageType: 'blog',
  textChars: 1200,
  scriptRendered: false,
  title: '샘플',
  contentHash: 'a'.repeat(40),
  language: 'ko',
  publishDate: null,
  stale: false,
  disclosures: [],
  sellerOwned: [],
  businessBlog: null,
  brandMentions: [],
  bannerImageCandidate: false,
  pairs: [],
};

const UNFETCHED: Omit<PageAudit, 'outcome'> = {
  ...FETCHED,
  fetchedAt: null,
  httpStatus: null,
  textChars: null,
  title: null,
  contentHash: null,
  language: null,
};

function audit(overrides: Partial<PageAudit>): PageAudit {
  return PageAuditSchema.parse({ ...FETCHED, ...overrides });
}

function unfetched(
  overrides: Pick<PageAudit, 'outcome' | 'reason'> & Partial<PageAudit>,
): PageAudit {
  return PageAuditSchema.parse({ ...UNFETCHED, ...overrides });
}

const SELLER = { entityId: BRAND, name: '샘플침대', signal: 'website' } as const;

describe('pageLabel', () => {
  it('puts a visible label or banner first, even on a brand-side page', () => {
    expect(pageLabel(audit({ disclosures: [LABEL, LINK] }), NAMED).labelClass).toBe('disclosed');
    expect(pageLabel(audit({ disclosures: [BANNER], sellerOwned: [SELLER] }), NAMED)).toEqual({
      labelClass: 'disclosed',
      notCheckedReason: null,
      brandNames: ['샘플침대'],
    });
  });

  it('counts the Naver 쇼핑 커넥트 label as disclosed', () => {
    const item: DisclosureItem = {
      rule: 'shopping_connect',
      class: 'label_text',
      quote: '쇼핑 커넥트',
    };
    expect(pageLabel(audit({ disclosures: [item] }), NAMED).labelClass).toBe('disclosed');
  });

  it('makes a page brand-side only for a brand the citing answers name', () => {
    expect(pageLabel(audit({ sellerOwned: [SELLER], disclosures: [LINK] }), NAMED)).toEqual({
      labelClass: 'brand_side',
      notCheckedReason: null,
      brandNames: ['샘플침대'],
    });
    expect(pageLabel(audit({ sellerOwned: [SELLER] }), new Set(['other'])).labelClass).toBe(
      'no_text_label',
    );
  });

  it('does not make a self-declared business blog brand-side', () => {
    const page = audit({ businessBlog: { name: '샘플퍼니 공식', inCategory: true } });
    expect(pageLabel(page, NAMED).labelClass).toBe('no_text_label');
  });

  it('keeps affiliate-link-only pages apart from visible labels', () => {
    expect(pageLabel(audit({ disclosures: [LINK] }), NAMED).labelClass).toBe('affiliate_link_only');
  });

  it('never reports a script-rendered or non-Korean page as having no label', () => {
    expect(pageLabel(audit({ scriptRendered: true, textChars: 40 }), NAMED)).toEqual({
      labelClass: 'not_checked',
      notCheckedReason: 'script_rendered',
      brandNames: [],
    });
    expect(pageLabel(audit({ language: 'other' }), NAMED).notCheckedReason).toBe('not_korean');
  });

  it('reads a converted record without a language as read in Korean', () => {
    expect(pageLabel(audit({ language: null }), NAMED).labelClass).toBe('no_text_label');
  });

  it('classifies pages without text', () => {
    expect(
      pageLabel(unfetched({ outcome: 'unreachable', reason: 'timeout' }), NAMED).labelClass,
    ).toBe('unreachable');
    expect(pageLabel(unfetched({ outcome: 'not_checked', reason: 'robots' }), NAMED)).toEqual({
      labelClass: 'not_checked',
      notCheckedReason: 'robots',
      brandNames: [],
    });
    expect(pageLabel(null, NAMED)).toEqual({
      labelClass: 'not_checked',
      notCheckedReason: 'no_audit',
      brandNames: [],
    });
  });

  it('lets a website match make a blocked page brand-side', () => {
    const page = unfetched({ outcome: 'not_checked', reason: 'robots', sellerOwned: [SELLER] });
    expect(pageLabel(page, NAMED).labelClass).toBe('brand_side');
  });

  it('agrees with every source of the contract fixture', () => {
    const named = new Set(
      PAGE_AUDITS_FIXTURE.flatMap((page) => page.sellerOwned.map((m) => m.entityId)),
    );
    const byUrl = new Map(PAGE_AUDITS_FIXTURE.map((page) => [page.url, page]));
    const sources = SITE_AUDIT_FIXTURE.questions.flatMap((question) => question.sources);
    expect(sources.length).toBeGreaterThan(0);
    for (const source of sources) {
      const label = pageLabel(byUrl.get(source.url) ?? null, named);
      expect({
        url: source.url,
        labelClass: label.labelClass,
        reason: label.notCheckedReason,
      }).toEqual({
        url: source.url,
        labelClass: source.labelClass,
        reason: source.notCheckedReason,
      });
    }
  });
});
