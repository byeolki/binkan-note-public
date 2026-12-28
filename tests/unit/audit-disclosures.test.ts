import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  detectDisclosures,
  disclosureQuote,
  isVisibleDisclosure,
} from '../../src/analysis/audit/disclosures.ts';
import { contentHtml, naverHeaderLabels, pageText } from '../../src/analysis/audit/html.ts';
import { DISCLOSURE_QUOTE_MAX_CHARS } from '../../src/contracts/types.ts';

const FIXTURES = 'fixtures/pages/audit';
const BODY = '오늘은 매트리스 세 가지를 직접 누워 보고 비교했습니다.';
/** Enough neutral text that a hit placed after it sits in neither the top nor the end of the post. */
const FILLER = '매트리스는 스프링과 폼의 조합에 따라 누웠을 때 느낌이 크게 달라집니다.\n'.repeat(
  40,
);

function rules(text: string, html = ''): string[] {
  return detectDisclosures(text, html).map((hit) => hit.rule);
}

/** A sentence placed in the middle of a long post, away from the head and the tail. */
function mid(sentence: string): string {
  return `${FILLER}${sentence}\n${FILLER}${FILLER}`;
}

describe('text rules', () => {
  const positives: [string, string][] = [
    ['coupang_partners', '이 포스팅은 쿠팡 파트너스 활동의 일환으로 수수료를 받을 수 있습니다.'],
    [
      'shopping_connect',
      '이 글에는 쇼핑 커넥트 상품이 포함되어 있으며 크리에이터는 수수료를 받습니다.',
    ],
    ['experience_group', '이 후기는 체험단으로 선정되어 작성했습니다.'],
    ['manuscript_fee', '본 포스팅은 원고료를 받아 작성되었습니다.'],
    ['commission', '링크를 통해 구매하시면 소정의 수수료를 받을 수 있습니다.'],
    ['affiliate_marketing', '이 글은 제휴 마케팅의 일환으로 작성되었습니다.'],
    ['provided_by_company', '업체로부터 제품을 제공받아 작성한 글입니다.'],
    ['product_provided', '제품을 무상으로 제공받아 사용해 보았습니다.'],
    ['course_pass_provided', '수강권을 무료로 제공받아 들어 보았습니다.'],
    ['sponsored', '브랜드에서 협찬을 받아 작성한 리뷰입니다.'],
    ['paid_ad', '이 글은 유료 광고를 포함하고 있습니다.'],
    ['consideration', '소정의 대가를 받고 작성한 글입니다.'],
    ['free_provided', '무상으로 제공받은 제품을 한 달간 써 봤습니다.'],
  ];

  it.each(positives)('%s fires on its disclosure sentence', (rule, sentence) => {
    expect(rules(`${BODY}\n${sentence}`)).toContain(rule);
  });

  it('is spacing-tolerant', () => {
    expect(rules('쿠 팡 파트 너스 활동으로 수수료를 받습니다.')).toEqual(['coupang_partners']);
  });

  it('skips a hit with a self-paid or "not sponsored" marker nearby', () => {
    expect(rules(`${BODY}\n내돈내산 후기이며 협찬을 받은 글이 아닙니다.`)).toEqual([]);
    expect(rules(`${BODY}\n업체로부터 제공받지 않고 직접 구매했습니다.`)).toEqual([]);
  });

  it('needs the programme context for coupang_partners and commission', () => {
    expect(rules(`${BODY}\n쿠팡 파트너스라는 이름을 들어 본 적이 있나요?`)).toEqual([]);
    expect(rules(`${BODY}\n서류 발급 시 소정의 수수료가 부과됩니다.`)).toEqual([]);
  });

  it('keeps post-level rules to post-subject sentences or the top and end of the post', () => {
    expect(rules(mid('작년에 받았던 무상으로 제공받아 쓰던 물건 이야기도 해 보죠.'))).toEqual([]);
    expect(rules(mid('본 포스팅은 무상으로 제공받아 작성했습니다.'))).toEqual(['free_provided']);
    expect(rules(`${FILLER}${FILLER}무상으로 제공받은 제품입니다.`)).toEqual(['free_provided']);
  });

  it('reports one hit per rule', () => {
    const text = `${BODY}\n원고료를 받아 작성했습니다.\n원고료를 받아 작성했습니다.`;
    expect(rules(text).filter((rule) => rule === 'manuscript_fee')).toHaveLength(1);
  });
});

describe('consideration skips', () => {
  it('does not flag a warning about selling account access', () => {
    const warning =
      '다만 가족이 아닌 타인과 계정 정보를 대가를 받고 공유·판매하는 행위는 각 사 이용약관 위반이므로 주의해야 합니다.';
    expect(rules(`${BODY}\n${warning}`)).toEqual([]);
  });

  it('still flags a post that says it was written for consideration', () => {
    expect(rules(`${BODY}\n이 글은 업체로부터 소정의 대가를 받고 작성한 후기입니다.`)).toEqual([
      'consideration',
    ]);
  });
});

describe('news-footer skips for manuscript_fee', () => {
  it('does not flag the donation footer (원고료로 응원)', () => {
    const text = readFileSync(`${FIXTURES}/news-footer-donation.txt`, 'utf8');
    expect(rules(text)).toEqual([]);
  });

  it('does not flag the tip-off footer (기사제보, 기사화될 경우 원고료를 드립니다)', () => {
    const text = readFileSync(`${FIXTURES}/news-footer-tipoff.txt`, 'utf8');
    expect(rules(text)).toEqual([]);
  });

  it('tries the next 원고료 on the page after a skipped footer line', () => {
    const footer = readFileSync(`${FIXTURES}/news-footer-donation.txt`, 'utf8');
    const hits = detectDisclosures(`${footer}\n본 포스팅은 원고료를 받아 작성되었습니다.`, '');
    expect(hits).toEqual([
      {
        rule: 'manuscript_fee',
        class: 'label_text',
        quote: '본 포스팅은 원고료를 받아 작성되었습니다.',
      },
    ]);
  });
});

describe('Naver 쇼핑 커넥트 header label', () => {
  const html = readFileSync(`${FIXTURES}/naver-shopping-connect.html`, 'utf8');
  const content = contentHtml(html);

  it('is outside the content slice, so the body alone has no label', () => {
    expect(rules(pageText(content), content)).toEqual([]);
  });

  it('counts as label_text once the header is read before the body', () => {
    const hits = detectDisclosures(`${naverHeaderLabels(html)}\n${pageText(content)}`, content);
    expect(hits).toEqual([
      {
        rule: 'shopping_connect',
        class: 'label_text',
        quote:
          '이 글에는 쇼핑 커넥트 상품이 포함되어 있으며, 상품 판매 시 크리에이터는 수수료를 받습니다.',
      },
    ]);
  });
});

describe('review platforms and affiliate links', () => {
  it('reads a platform name beside a sponsorship word as a banner', () => {
    expect(detectDisclosures(`${BODY}\n레뷰 협찬 리뷰`, '')).toEqual([
      { rule: 'platform_revu', class: 'banner', quote: '레뷰 협찬 리뷰' },
    ]);
    expect(rules(`${BODY}\n이 글은 레뷰를 통해 제품을 제공받아 작성했습니다.`)).toContain(
      'platform_revu',
    );
    expect(rules(`${BODY}\n협찬: 리뷰노트`)).toEqual(['platform_reviewnote']);
    expect(rules(`${BODY}\n강남맛집 체험단 협찬으로 방문했어요`)).toEqual([
      'platform_gangnam_matzip',
    ]);
  });

  it('does not take a platform name without a sponsorship word after it', () => {
    // A sidebar ad card of the platform itself: 협찬 comes before the name, as an invitation.
    expect(rules(`${BODY}\n추천 클래스\n협찬의 즐거움, 레뷰로 초대합니다.\n${BODY}`)).toEqual([]);
    // An anime title that contains the platform name, on an encyclopedia page.
    expect(
      rules(`${BODY}\n행사 부스에서 레뷰스타, 소드 아트 온라인 등을 상영했다.\n${BODY}`),
    ).toEqual([]);
    expect(rules(`${BODY}\n레뷰 체험단 리뷰`)).toEqual([]);
  });

  it('does not take a platform name inside a hashtag', () => {
    expect(rules(`${BODY}\n#강남맛집 #강남마라탕 #마라탕맛집`)).toEqual([]);
    expect(rules(`${BODY}\n#강남맛집협찬 #레뷰협찬`)).toEqual([]);
  });

  it('reads a platform link or banner image link in the markup', () => {
    const html = '<a href="https://www.reviewnote.co.kr/campaign/1"><img src="b.png"></a>';
    expect(rules(BODY, html)).toEqual(['platform_reviewnote']);
  });

  it('does not take 미블 or 티블 inside a longer word', () => {
    expect(rules(`${BODY}\n미블라인드 티블레이드`)).toEqual([]);
  });

  it('marks a page with affiliate links only as affiliate_link_only', () => {
    const html = readFileSync(`${FIXTURES}/links-only.html`, 'utf8');
    const content = contentHtml(html);
    const hits = detectDisclosures(pageText(content), content);
    expect(hits).toEqual([
      {
        rule: 'affiliate_link',
        class: 'affiliate_link_only',
        quote: 'https://link.coupang.com/a/sample123',
      },
    ]);
    expect(hits.some(isVisibleDisclosure)).toBe(false);
  });

  it('finds no affiliate link on an ordinary shop link', () => {
    expect(rules(BODY, '<a href="https://www.coupang.com/vp/products/1">상품</a>')).toEqual([]);
  });
});

describe('disclosureQuote', () => {
  it('quotes the line holding the hit', () => {
    const text = `${BODY}\n※ 쿠팡 파트너스 활동으로 수수료를 받습니다.\n다음 줄`;
    expect(disclosureQuote(text, text.indexOf('쿠팡'))).toBe(
      '※ 쿠팡 파트너스 활동으로 수수료를 받습니다.',
    );
  });

  it('falls back to the sentence, then a window, when the line is long', () => {
    const long = '토퍼의 밀도와 두께를 비교한 표를 아래에 정리해 두었으니 참고해 주세요. '.repeat(
      4,
    );
    const text = `${long}이 포스팅은 쿠팡 파트너스 활동의 일환입니다. ${long}`;
    expect(disclosureQuote(text, text.indexOf('쿠팡'))).toBe(
      '이 포스팅은 쿠팡 파트너스 활동의 일환입니다.',
    );
    const runOn = `${'가'.repeat(300)}쿠팡파트너스${'나'.repeat(300)}`;
    const quote = disclosureQuote(runOn, runOn.indexOf('쿠팡'));
    expect(quote).toHaveLength(DISCLOSURE_QUOTE_MAX_CHARS);
    expect(quote).toContain('쿠팡파트너스');
  });

  it('masks phone numbers and e-mail addresses, also next to a cut', () => {
    const text = `문의 010-1234-5678, help@example.com 이 글은 협찬을 받아 작성했습니다.${'다'.repeat(200)}`;
    const quote = disclosureQuote(text, text.indexOf('협찬'));
    expect(quote).not.toMatch(/\d{3,}|@/);
    expect(quote).toContain('***');
    expect(quote.length).toBeLessThanOrEqual(DISCLOSURE_QUOTE_MAX_CHARS);
  });
});
