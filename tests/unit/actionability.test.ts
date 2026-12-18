import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BrandHostMapSchema, type BrandHostMap } from '@contracts/index';
import {
  RANKING_WORDS,
  actionableShare,
  classifyPage,
  type PageInput,
} from '../../src/analysis/actionability.ts';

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

const CATEGORY = [TENPERCENT, PAUL, UNLISTED];

function classify(input: PageInput, brand = TENPERCENT, map = hosts, category = CATEGORY) {
  return classifyPage(input, { brandId: brand, categoryBrandIds: category, brandHosts: map });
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
    expect(classify(page('https://www.catchtable.co.kr/'))).toEqual({
      ruleId: 5,
      label: 'directory_listing',
    });
    expect(classify(page('https://www.spacecloud.kr/space/1'))).toEqual({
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

describe('rule 2 scope', () => {
  const RIVAL = 'eeeeeeee-0000-4000-8000-000000000001';
  const OTHER_CATEGORY = 'eeeeeeee-0000-4000-8000-000000000002';
  const VIDEO_PLATFORM = 'eeeeeeee-0000-4000-8000-000000000003';
  const map: BrandHostMap = {
    schemaVersion: 2,
    brands: {
      ...hosts.brands,
      [RIVAL]: {
        hosts: ['rival.example'],
        pathPrefixes: [{ host: 'www.youtube.com', prefix: '/@rival' }],
      },
      [OTHER_CATEGORY]: { hosts: ['travel.example'], pathPrefixes: [] },
      [VIDEO_PLATFORM]: { hosts: ['youtube.com'], pathPrefixes: [] },
    },
  };
  const category = [TENPERCENT, RIVAL, VIDEO_PLATFORM];

  it('fires only for another covered brand of the same category', () => {
    expect(classify(page('https://rival.example/menu'), TENPERCENT, map, category)).toEqual({
      ruleId: 2,
      label: 'out_of_reach',
    });
    expect(classify(page('https://travel.example/a'), TENPERCENT, map, category).label).toBe(
      'unclassified',
    );
  });

  it('never fires on a platform host through a host entry, only through a path prefix', () => {
    expect(classify(page('https://www.youtube.com/watch?v=1'), TENPERCENT, map, category)).toEqual({
      ruleId: 8,
      label: 'community',
    });
    expect(
      classify(page('https://www.youtube.com/@rival/videos'), TENPERCENT, map, category),
    ).toEqual({ ruleId: 2, label: 'out_of_reach' });
  });
});

describe('place pages', () => {
  it('3: Kakao, Google Maps, naver.me and Catchtable store pages are place pages', () => {
    for (const url of [
      'https://place.map.kakao.com/123456',
      'https://www.google.com/maps/place/somewhere',
      'https://naver.me/xAbC12',
      'https://app.catchtable.co.kr/ct/shop/some_store',
      'https://www.catchtable.co.kr/shop/1',
    ]) {
      expect(classify(page(url, 'directory'))).toEqual({ ruleId: 3, label: 'out_of_reach' });
    }
    expect(classify(page('https://www.google.com/search?q=1', 'portal')).ruleId).toBe(9);
  });

  it('matches the own store across Naver place and map URL shapes by place id', () => {
    for (const url of [
      'https://map.naver.com/p/entry/place/111?entry=pai',
      'https://m.place.naver.com/place/111/home',
      'https://pcmap.place.naver.com/restaurant/111/home',
    ]) {
      expect(classify(page(url, 'directory'), UNLISTED, withOwnPlace)).toEqual({
        ruleId: 5,
        label: 'directory_listing',
      });
    }
    expect(
      classify(page('https://map.naver.com/p/entry/place/1112'), UNLISTED, withOwnPlace),
    ).toEqual({ ruleId: 3, label: 'out_of_reach' });
  });
});

describe('host and keyword data', () => {
  it('reads blogs and Q&A boards typed portal as community', () => {
    for (const url of [
      'https://pluslife100.blogspot.com/2026/01/a.html',
      'https://note.com/someone/n/abc',
      'https://kin.naver.com/qna/detail.naver?d1id=1',
      'https://cafe.daum.net/somecafe/1',
      'https://pann.nate.com/talk/1',
      'https://contents.premium.naver.com/a/b',
    ]) {
      expect(classify(page(url, 'portal'))).toEqual({ ruleId: 8, label: 'community' });
    }
  });

  it('reads Nate articles and news CMS article paths as media', () => {
    expect(classify(page('https://m.view.nate.com/travel/view/365638', 'portal'))).toEqual({
      ruleId: 6,
      label: 'media',
    });
    expect(
      classify(page('https://www.thinkfood.co.kr/news/articleView.html?idxno=1', 'other')),
    ).toEqual({ ruleId: 6, label: 'media' });
  });

  it('reads BEST, 베스트 and 랭킹 titles and comparison hosts as comparison sites', () => {
    for (const title of ['식사빵이 맛있는 베이커리 BEST 10', '빵집 베스트 5', '카페 랭킹']) {
      expect(classify(page('https://metizen.example/a', 'other', title)).ruleId).toBe(7);
    }
    expect(classify(page('https://rank.intoday.kr/440', 'other', 'intoday.kr'))).toEqual({
      ruleId: 7,
      label: 'comparison_site',
    });
    expect(classify(page('https://prod.danawa.com/info/?pcode=1')).ruleId).toBe(7);
    expect(classify(page('https://bestbuy.example/a', 'other', 'bestseller')).label).toBe(
      'unclassified',
    );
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

describe('RANKING_WORDS', () => {
  it('is exported and matches the rule 7 words as whole Latin words only', () => {
    for (const word of ['순위', '비교', '추천', '랭킹', '베스트', 'TOP', 'ranking', 'Best']) {
      expect(RANKING_WORDS.test(word)).toBe(true);
    }
    expect(RANKING_WORDS.test('desktop')).toBe(false);
    expect(RANKING_WORDS.test('bestseller')).toBe(false);
  });
});
