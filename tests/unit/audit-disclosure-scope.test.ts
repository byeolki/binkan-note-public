import { describe, expect, it } from 'vitest';
import {
  pageDisclosures,
  scopedAudit,
  uncountedDisclosureOf,
} from '../../src/analysis/audit/disclosure-scope.ts';
import { pageLabel } from '../../src/analysis/audit/label-class.ts';
import type { DisclosureItem, PageAudit } from '../../src/contracts/types.ts';

const PARTNERS_LINE =
  '이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.';
const PARTNERS: DisclosureItem = {
  rule: 'coupang_partners',
  class: 'label_text',
  quote: PARTNERS_LINE,
};
const COMMISSION: DisclosureItem = {
  rule: 'commission',
  class: 'label_text',
  quote: PARTNERS_LINE,
};
const FEE: DisclosureItem = {
  rule: 'manuscript_fee',
  class: 'label_text',
  quote: '소정의 원고료를 지원받아 작성했습니다.',
};
const BANNER_LINK: DisclosureItem = {
  rule: 'affiliate_link',
  class: 'affiliate_link_only',
  quote: 'https://link.coupang.com/re/AFFSDP?lptag=AF3742148&amp;pageKey=7187172452',
};
const PRODUCT_LINK: DisclosureItem = {
  rule: 'affiliate_link',
  class: 'affiliate_link_only',
  quote: 'https://link.coupang.com/a/eJzKPAwnoy',
};

function audit(url: string, disclosures: DisclosureItem[]): PageAudit {
  return {
    schemaVersion: 2,
    url,
    week: '2026-12-20',
    fetchedAt: '2026-12-21T02:00:00Z',
    outcome: 'fetched',
    httpStatus: 200,
    pageType: 'blog',
    textChars: 4000,
    scriptRendered: false,
    title: '제목',
    contentHash: null,
    language: 'ko',
    publishDate: null,
    stale: false,
    disclosures,
    sellerOwned: [],
    businessBlog: null,
    brandMentions: [],
    bannerImageCandidate: false,
    pairs: [],
  };
}

const NONE = new Set<string>();

describe('pageDisclosures', () => {
  it('drops the site-wide Coupang Partners footer of ajd.co.kr and keeps any other line', () => {
    const page = audit('https://www.ajd.co.kr/contents/basic-tip/detail/x-23511', [
      PARTNERS,
      COMMISSION,
      FEE,
    ]);
    expect(pageDisclosures(page)).toEqual([FEE]);
    const footerOnly = audit('https://www.ajd.co.kr/contents/basic-tip/detail/y-6835', [
      PARTNERS,
      COMMISSION,
    ]);
    expect(pageLabel(scopedAudit(footerOnly), NONE).labelClass).toBe('no_text_label');
  });

  it('drops the tilnote Coupang Partners line that covers a dynamic banner, keeping the link', () => {
    const page = audit('https://tilnote.io/en/pages/6a8dbd7ec6e5775b1196070b', [
      PARTNERS,
      COMMISSION,
      BANNER_LINK,
    ]);
    expect(pageDisclosures(page)).toEqual([BANNER_LINK]);
    expect(pageLabel(scopedAudit(page), NONE).labelClass).toBe('affiliate_link_only');
  });

  it('keeps the line on a tilnote page that links Coupang products by hand', () => {
    const page = audit('https://tilnote.io/en/pages/6a39c7b6478fbed2737ff1be', [
      PARTNERS,
      PRODUCT_LINK,
    ]);
    expect(pageDisclosures(page)).toEqual([PARTNERS, PRODUCT_LINK]);
    expect(pageLabel(scopedAudit(page), NONE).labelClass).toBe('disclosed');
  });

  it('keeps the same line and banner link on any other host', () => {
    const page = audit('https://blog.example/post', [PARTNERS, COMMISSION, BANNER_LINK]);
    expect(pageDisclosures(page)).toEqual([PARTNERS, COMMISSION, BANNER_LINK]);
    const lookalike = audit('https://notajd.co.kr/post', [PARTNERS]);
    expect(pageDisclosures(lookalike)).toEqual([PARTNERS]);
  });

  it('keeps the ajd.co.kr line on a page that stores a Coupang link of its own', () => {
    const handLinked = audit(
      'https://www.ajd.co.kr/contents/basic-tip/detail/정수기_렌탈_가격_비용_비교_:_TOP_7-42093',
      [PARTNERS, { ...PRODUCT_LINK, quote: 'https://link.coupang.com/a/cbd7PR' }],
    );
    expect(pageDisclosures(handLinked)).toEqual(handLinked.disclosures);
    expect(pageLabel(scopedAudit(handLinked), NONE).labelClass).toBe('disclosed');
    expect(uncountedDisclosureOf(handLinked)).toBeNull();
  });

  it("keeps the line on another tilnote author's banner page", () => {
    const otherAuthor = audit('https://tilnote.io/pages/6a00000000000000000000aa', [
      PARTNERS,
      { ...BANNER_LINK, quote: 'https://link.coupang.com/re/AFFSDP?lptag=AF1111111&pageKey=1' },
    ]);
    expect(pageDisclosures(otherAuthor)).toEqual(otherAuthor.disclosures);
    expect(pageLabel(scopedAudit(otherAuthor), NONE).labelClass).toBe('disclosed');
    expect(uncountedDisclosureOf(otherAuthor)).toBeNull();
  });

  it('says why a dropped line was not counted', () => {
    const footer = audit('https://www.ajd.co.kr/contents/basic-tip/detail/y-6835', [PARTNERS]);
    expect(uncountedDisclosureOf(footer)).toBe('site_footer');
    const banner = audit('https://tilnote.io/pages/6ac51b67', [PARTNERS, BANNER_LINK]);
    expect(uncountedDisclosureOf(banner)).toBe('unrelated_banner');
    const noLine = audit('https://www.ajd.co.kr/contents/basic-tip/detail/z-1', []);
    expect(uncountedDisclosureOf(noLine)).toBeNull();
    expect(uncountedDisclosureOf(audit('https://blog.example/post', [PARTNERS]))).toBeNull();
  });

  it('drops a stored consideration line that warns about selling account access', () => {
    const warning: DisclosureItem = {
      rule: 'consideration',
      class: 'label_text',
      quote:
        '다만 가족이 아닌 타인과 계정 정보를 대가를 받고 공유&middot;판매하는 행위는 각 사 이용약관 위반이므로 주의해야 합니다.',
    };
    const page = audit('https://pt1000.tistory.com/391', [warning]);
    expect(pageDisclosures(page)).toEqual([]);
    expect(pageLabel(scopedAudit(page), NONE).labelClass).toBe('no_text_label');
    expect(uncountedDisclosureOf(page)).toBeNull();
  });

  it('keeps a stored consideration line about the post itself', () => {
    const paid: DisclosureItem = {
      rule: 'consideration',
      class: 'label_text',
      quote: '이 글은 업체로부터 소정의 대가를 받고 작성한 후기입니다.',
    };
    const page = audit('https://blog.example/post', [paid, FEE]);
    expect(pageDisclosures(page)).toEqual([paid, FEE]);
    expect(pageLabel(scopedAudit(page), NONE).labelClass).toBe('disclosed');
  });

  it('leaves the stored record untouched', () => {
    const page = audit('https://www.ajd.co.kr/a', [PARTNERS]);
    scopedAudit(page);
    expect(page.disclosures).toEqual([PARTNERS]);
  });
});
