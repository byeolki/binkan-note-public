import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BrandHostMapSchema, type BrandHostMap } from '@contracts/index';
import { actionableShare, classifyPage, type PageInput } from '../../src/analysis/actionability.ts';

const TENPERCENT = '0931c0a3-e704-42fa-aebf-7c4d1cee0a5b';
const PAUL = 'a07d6819-1ceb-4a02-ac8f-af1dd20cb9bf';
const UNLISTED = 'ffffffff-0000-4000-8000-000000000000';

const hosts: BrandHostMap = BrandHostMapSchema.parse(
  JSON.parse(readFileSync('fixtures/raw/config/brand-hosts.json', 'utf8')),
);
const withOwnPlace: BrandHostMap = {
  schemaVersion: 2,
  brands: {
    ...hosts.brands,
    [UNLISTED]: {
      hosts: [],
      pathPrefixes: [{ host: 'm.place.naver.com', prefix: '/restaurant/111' }],
    },
  },
};

function page(
  url: string,
  genrankType: string | null = null,
  title: string | null = null,
): PageInput {
  return { url, genrankType, title };
}

function classify(input: PageInput, brand = TENPERCENT, map = hosts) {
  return classifyPage(input, brand, map);
}

describe('actionability rules', () => {
  it('1: own website and platform-hosted own site', () => {
    expect(classify(page('https://www.tenpercent-coffee.example/menu'))).toEqual({
      ruleId: 1,
      label: 'own_site',
    });
    expect(classify(page('https://m.blog.naver.com/sample-tenpercent/223', 'portal'))).toEqual({
      ruleId: 1,
      label: 'own_site',
    });
    expect(classify(page('https://instagram.com/sample_paul/p/1', 'social'), PAUL)).toEqual({
      ruleId: 1,
      label: 'own_site',
    });
  });

  it('1: a brand without a brand-hosts entry never matches rule 1', () => {
    expect(classify(page('https://smartstore.naver.com/some-store'), UNLISTED).ruleId).not.toBe(1);
  });

  it('1: a path prefix must match a whole path segment', () => {
    expect(classify(page('https://blog.naver.com/sample-tenpercent2/1', 'portal'))).toEqual({
      ruleId: 8,
      label: 'community',
    });
  });

  it('2: another indexed brand and genrank.com are out of reach, beating the type', () => {
    expect(
      classify(page('https://smartstore.naver.com/sample-paul-store/products/9', 'shopping')),
    ).toEqual({
      ruleId: 2,
      label: 'out_of_reach',
    });
    expect(
      classify(page('https://www.genrank.com/ko-kr/c/places-cafes', 'other', 'TOP 순위')),
    ).toEqual({
      ruleId: 2,
      label: 'out_of_reach',
    });
  });

  it('3: another store place page is out of reach; the own place page is a listing', () => {
    expect(classify(page('https://m.place.naver.com/restaurant/222', 'directory'))).toEqual({
      ruleId: 3,
      label: 'out_of_reach',
    });
    expect(
      classify(
        page('https://m.place.naver.com/restaurant/111/home', 'directory'),
        UNLISTED,
        withOwnPlace,
      ),
    ).toEqual({ ruleId: 5, label: 'directory_listing' });
  });

  it('4: review platforms', () => {
    expect(classify(page('https://www.hwahae.co.kr/goods/1', 'directory'))).toEqual({
      ruleId: 4,
      label: 'review_platform',
    });
  });

  it('5: directory type or listing host', () => {
    expect(classify(page('https://www.catchtable.co.kr/shop/1'))).toEqual({
      ruleId: 5,
      label: 'directory_listing',
    });
    expect(classify(page('https://dir.example/x', 'directory'))).toEqual({
      ruleId: 5,
      label: 'directory_listing',
    });
  });

  it('6: media type or news host, including v.daum.net', () => {
    expect(classify(page('https://v.daum.net/v/2026'))).toEqual({ ruleId: 6, label: 'media' });
    expect(classify(page('https://n.news.naver.com/article/1', 'portal'))).toEqual({
      ruleId: 6,
      label: 'media',
    });
    expect(classify(page('https://zdnet.co.kr/view/?no=1', 'media'))).toEqual({
      ruleId: 6,
      label: 'media',
    });
  });

  it('7: other or shopping pages about rankings', () => {
    expect(classify(page('https://jumpo.shop/franchise-ranking/coffee/', 'other'))).toEqual({
      ruleId: 7,
      label: 'comparison_site',
    });
    expect(classify(page('https://a.example/x', 'shopping', '카페 브랜드 추천'))).toEqual({
      ruleId: 7,
      label: 'comparison_site',
    });
    expect(classify(page('https://laptop.example/stop', 'other')).label).toBe('unclassified');
  });

  it('8: blog hosts beat the portal type, tistory included', () => {
    expect(classify(page('https://blog.naver.com/someone/1', 'portal'))).toEqual({
      ruleId: 8,
      label: 'community',
    });
    expect(classify(page('https://alltact.tistory.com/804', 'portal'))).toEqual({
      ruleId: 8,
      label: 'community',
    });
    expect(classify(page('https://forum.example/t/1', 'community'))).toEqual({
      ruleId: 8,
      label: 'community',
    });
  });

  it('9 and 10: portal, reference and public types are out of reach', () => {
    expect(classify(page('https://search.example/?q=1', 'portal'))).toEqual({
      ruleId: 9,
      label: 'out_of_reach',
    });
    expect(classify(page('https://ko.wikipedia.org/wiki/x', 'reference'))).toEqual({
      ruleId: 10,
      label: 'out_of_reach',
    });
    expect(classify(page('https://www.ftc.go.kr/x', 'public'))).toEqual({
      ruleId: 10,
      label: 'out_of_reach',
    });
  });

  it('11: no type and no host rule is unclassified, never out of reach', () => {
    expect(classify(page('https://unknown.example/a'))).toEqual({
      ruleId: 11,
      label: 'unclassified',
    });
    expect(classify(page('not a url'))).toEqual({ ruleId: 11, label: 'unclassified' });
  });
});

describe('actionable share', () => {
  it('leaves unclassified pages out of n', () => {
    expect(
      actionableShare(['own_site', 'community', 'out_of_reach', 'unclassified', 'media']),
    ).toEqual({
      k: 3,
      n: 4,
    });
    expect(actionableShare(['unclassified'])).toEqual({ k: 0, n: 0 });
  });
});
