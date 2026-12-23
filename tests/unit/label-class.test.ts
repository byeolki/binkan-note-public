import { describe, expect, it } from 'vitest';
import type { DisclosureItem, PageAudit, PageAuditReason } from '@contracts/index';
import { pageLabel } from '../../src/analysis/audit/label-class.ts';
import { labelRows, wasRead } from '../../src/analysis/label-class.ts';

/** The classifier derive uses, with ids already resolved to keepers by the caller. */
function classifyPage(
  audit: PageAudit | null,
  named: ReadonlySet<string>,
  keeperOf: (id: string) => string,
) {
  if (audit === null) return pageLabel(null, named);
  const sellerOwned = audit.sellerOwned.map((m) => ({ ...m, entityId: keeperOf(m.entityId) }));
  return pageLabel({ ...audit, sellerOwned }, named);
}

const WEEK = '2026-12-13';
const SAME = (id: string) => id;

const LABEL: DisclosureItem = {
  rule: 'sponsored',
  class: 'label_text',
  quote: '제품을 협찬받아 작성했습니다.',
};
const NAVER_CONNECT: DisclosureItem = {
  rule: 'naver_shopping_connect',
  class: 'label_text',
  quote: '쇼핑 커넥트 활동의 일환으로 판매 수수료를 받습니다.',
};
const BANNER: DisclosureItem = { rule: 'platform_revu', class: 'banner', quote: '레뷰 체험단' };
const LINK: DisclosureItem = {
  rule: 'affiliate_link',
  class: 'affiliate_link_only',
  quote: 'https://link.coupang.com/a/x1',
};
const SELLER = { entityId: 'ent-a', name: '에이침대', signal: 'blog_name' } as const;

function fetched(fields: Partial<PageAudit> = {}): PageAudit {
  return {
    schemaVersion: 2,
    url: 'https://blog.example/post',
    week: WEEK,
    fetchedAt: '2026-12-14T00:00:00Z',
    outcome: 'fetched',
    httpStatus: 200,
    pageType: 'blog',
    textChars: 1200,
    scriptRendered: false,
    title: null,
    contentHash: null,
    language: 'ko',
    publishDate: null,
    stale: false,
    disclosures: [],
    sellerOwned: [],
    businessBlog: null,
    brandMentions: [],
    bannerImageCandidate: false,
    pairs: [],
    ...fields,
  };
}

function notFetched(outcome: 'unreachable' | 'not_checked', reason: PageAuditReason) {
  return fetched({
    outcome,
    reason,
    httpStatus: null,
    textChars: null,
    language: null,
    brandMentions: null,
  });
}

const NAMED = new Set(['ent-a']);
const NONE = new Set<string>();

describe('classifyPage precedence (first match wins)', () => {
  it('puts a visible label above a seller match and an affiliate link', () => {
    const audit = fetched({ disclosures: [LINK, LABEL], sellerOwned: [SELLER] });
    expect(classifyPage(audit, NAMED, SAME).labelClass).toBe('disclosed');
  });

  it('counts a review-platform banner and the Naver 쇼핑 커넥트 label as disclosed', () => {
    expect(classifyPage(fetched({ disclosures: [BANNER] }), NONE, SAME).labelClass).toBe(
      'disclosed',
    );
    expect(classifyPage(fetched({ disclosures: [NAVER_CONNECT] }), NONE, SAME).labelClass).toBe(
      'disclosed',
    );
  });

  it('puts a brand-name match above an affiliate link and shows the matched name', () => {
    const audit = fetched({ disclosures: [LINK], sellerOwned: [SELLER] });
    expect(classifyPage(audit, NAMED, SAME)).toEqual({
      labelClass: 'brand_side',
      notCheckedReason: null,
      brandNames: ['에이침대'],
    });
  });

  it('needs the matched brand to be named by a citing answer, after id merges', () => {
    const audit = fetched({ sellerOwned: [{ ...SELLER, entityId: 'ent-old' }] });
    expect(classifyPage(audit, NAMED, SAME).labelClass).toBe('no_text_label');
    const merged = (id: string) => (id === 'ent-old' ? 'ent-a' : id);
    expect(classifyPage(audit, NAMED, merged).labelClass).toBe('brand_side');
  });

  it('puts an affiliate link without a label above no label', () => {
    expect(classifyPage(fetched({ disclosures: [LINK] }), NONE, SAME).labelClass).toBe(
      'affiliate_link_only',
    );
    expect(classifyPage(fetched(), NONE, SAME).labelClass).toBe('no_text_label');
  });

  it('never calls a script-rendered or non-Korean page no_text_label', () => {
    expect(classifyPage(fetched({ scriptRendered: true }), NONE, SAME)).toEqual({
      labelClass: 'not_checked',
      notCheckedReason: 'script_rendered',
      brandNames: [],
    });
    expect(classifyPage(fetched({ language: 'other' }), NONE, SAME).notCheckedReason).toBe(
      'not_korean',
    );
  });

  it('reads a page whose language was not captured (records from the first page audit)', () => {
    expect(classifyPage(fetched({ language: null }), NONE, SAME).labelClass).toBe('no_text_label');
  });

  it('maps fetch failures to unreachable and skips to not_checked with the reason', () => {
    expect(classifyPage(notFetched('unreachable', 'timeout'), NONE, SAME).labelClass).toBe(
      'unreachable',
    );
    for (const reason of ['robots', 'policy', 'not_html', 'too_large'] as const) {
      expect(classifyPage(notFetched('not_checked', reason), NONE, SAME)).toEqual({
        labelClass: 'not_checked',
        notCheckedReason: reason,
        brandNames: [],
      });
    }
  });

  it('keeps a host match on a page that did not open as brand_side', () => {
    const audit = {
      ...notFetched('unreachable', 'http_error'),
      sellerOwned: [{ ...SELLER, signal: 'website' as const }],
    };
    expect(classifyPage(audit, NAMED, SAME).labelClass).toBe('brand_side');
  });

  it('gives a page without an audit not_checked / no_audit', () => {
    expect(classifyPage(null, NAMED, SAME)).toEqual({
      labelClass: 'not_checked',
      notCheckedReason: 'no_audit',
      brandNames: [],
    });
  });
});

describe('labelRows', () => {
  it('lists all six classes in display order and sums to the pages given', () => {
    const rows = labelRows(['not_checked', 'disclosed', 'disclosed', 'no_text_label']);
    expect(rows).toEqual([
      { labelClass: 'disclosed', pages: 2 },
      { labelClass: 'brand_side', pages: 0 },
      { labelClass: 'affiliate_link_only', pages: 0 },
      { labelClass: 'no_text_label', pages: 1 },
      { labelClass: 'unreachable', pages: 0 },
      { labelClass: 'not_checked', pages: 1 },
    ]);
  });
});

describe('wasRead', () => {
  it('is true only for fetched Korean pages that did not need scripts', () => {
    expect(wasRead(fetched())).toBe(true);
    expect(wasRead(fetched({ scriptRendered: true }))).toBe(false);
    expect(wasRead(fetched({ language: 'other' }))).toBe(false);
    expect(wasRead(notFetched('unreachable', 'timeout'))).toBe(false);
    expect(wasRead(null)).toBe(false);
  });
});
