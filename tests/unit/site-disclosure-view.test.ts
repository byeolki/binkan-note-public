import { describe, expect, it } from 'vitest';
import type { DisclosureItem } from '../../src/contracts/types.ts';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import {
  bannerLinkText,
  disclosureView,
  firstHost,
  normalizeQuote,
} from '../../src/components/disclosure-view.ts';
import { pageShareLine, questionRowCounts } from '../../src/components/label-copy.ts';

const COUPANG_LINE =
  '이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.';

function quoteKeys(items: readonly DisclosureItem[]): string[] {
  return disclosureView(items)
    .lines.filter((line) => line.kind === 'quote')
    .map((line) => normalizeQuote(line.text));
}

describe('disclosure lines of one cited page', () => {
  it('shows a line matched by two rules once and keeps both rule names', () => {
    const view = disclosureView([
      { rule: 'coupang_partners', class: 'label_text', quote: COUPANG_LINE },
      { rule: 'commission', class: 'label_text', quote: ` ${COUPANG_LINE.replace(' ', '  ')}` },
    ]);
    expect(view.lines).toEqual([
      { kind: 'quote', text: COUPANG_LINE, rules: ['coupang_partners', 'commission'] },
    ]);
  });

  it('decodes the entities a page kept in its quoted line', () => {
    const view = disclosureView([
      {
        rule: 'consideration',
        class: 'label_text',
        quote: '대가를 받고 공유&middot;판매하는 행위',
      },
    ]);
    expect(view.lines).toEqual([
      { kind: 'quote', text: '대가를 받고 공유·판매하는 행위', rules: ['consideration'] },
    ]);
  });

  it('keeps different lines apart', () => {
    expect(
      quoteKeys([
        { rule: 'sponsored', class: 'label_text', quote: '제품을 협찬받아 작성했습니다.' },
        { rule: 'coupang_partners', class: 'label_text', quote: COUPANG_LINE },
      ]),
    ).toHaveLength(2);
  });

  it('never leaves two equal quotes on any fixture source', () => {
    for (const label of SITE_AUDIT_FIXTURE.questions) {
      for (const source of label.sources) {
        const keys = quoteKeys(source.disclosures);
        expect(new Set(keys).size, source.url).toBe(keys.length);
      }
    }
  });

  it('shows a review-platform banner link as the platform name and host, not the address', () => {
    const view = disclosureView([
      {
        rule: 'platform_reviewnote',
        class: 'banner',
        quote:
          'https://www.reviewnote.co.kr/_next/image?url=https%3A%2F%2Ffirebasestorage.googleapis.com%2Fv0%2Fb%2Fsample',
      },
    ]);
    expect(view.lines).toEqual([
      {
        kind: 'banner_link',
        platform: '리뷰노트',
        host: 'reviewnote.co.kr',
        rules: ['platform_reviewnote'],
      },
    ]);
    const [line] = view.lines;
    if (line?.kind !== 'banner_link') throw new Error('expected a banner link line');
    expect(bannerLinkText(line)).toBe('리뷰 플랫폼 배너 링크: 리뷰노트 (reviewnote.co.kr)');
  });

  it('keeps a banner found in the text as its quoted line', () => {
    const quote = '레뷰를 통해 제품을 제공받았습니다';
    expect(disclosureView([{ rule: 'platform_revu', class: 'banner', quote }]).lines).toEqual([
      { kind: 'quote', text: quote, rules: ['platform_revu'] },
    ]);
  });

  it('falls back to the host for a banner rule it has no name for', () => {
    const view = disclosureView([
      { rule: 'platform_new', class: 'banner', quote: 'https://www.example-review.kr/banner.png' },
    ]);
    const [line] = view.lines;
    if (line?.kind !== 'banner_link') throw new Error('expected a banner link line');
    expect(bannerLinkText(line)).toBe('리뷰 플랫폼 배너 링크: example-review.kr');
  });

  it('shows affiliate links by host only', () => {
    const view = disclosureView([
      {
        rule: 'affiliate_link',
        class: 'affiliate_link_only',
        quote: 'https://link.coupang.com/a/hQTaBjHbIy',
      },
    ]);
    expect(view.lines).toEqual([]);
    expect(view.linkHosts).toEqual([{ host: 'link.coupang.com', rules: ['affiliate_link'] }]);
  });

  it('reads the host of the first web address', () => {
    expect(firstHost('see https://www.revu.net/x and https://b.kr')).toBe('revu.net');
    expect(firstHost('주소 없음')).toBeNull();
  });
});

describe('at-least counts', () => {
  it('drops 최소 when nothing was found and keeps it otherwise', () => {
    expect(questionRowCounts({ pagesCited: 5, disclosed: 0, pairs: 0 })).toContain(
      '협찬·제휴 표시 0곳',
    );
    expect(questionRowCounts({ pagesCited: 5, disclosed: 2, pairs: 0 })).toContain(
      '협찬·제휴 표시 최소 2곳',
    );
    expect(pageShareLine({ k: 0, n: 7 })).toBe('7곳 중 0곳');
    expect(pageShareLine({ k: 3, n: 7 })).toBe('7곳 중 최소 3곳');
  });
});
