import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  blogIdentity,
  brandMentions,
  businessBlog,
  hostOf,
  sellerMatches,
  sellerSignal,
  type BlogIdentity,
  type SellerEntity,
} from '../../src/analysis/audit/seller.ts';

function entity(overrides: Partial<SellerEntity> & { name: string }): SellerEntity {
  return {
    id: `id-${overrides.name}`,
    slug: overrides.name,
    aliases: [],
    website: null,
    ...overrides,
  };
}

function blog(
  names: string[],
  postTitle: string | null = null,
  blogId: string | null = null,
): BlogIdentity {
  return { names, postTitle, blogId };
}

const SLEEPLAB = entity({
  name: '슬립랩 (SleepLab)',
  slug: 'sleeplab',
  website: 'https://www.sleeplab.example/ko',
});

describe('blogIdentity', () => {
  it('reads the Naver nickname and blog name, dropping the platform prefix', () => {
    const html = readFileSync('fixtures/pages/audit/naver-shopping-connect.html', 'utf8');
    expect(blogIdentity('https://blog.naver.com/sample_sleeper/224000000001', html)).toEqual({
      names: ['샘플잠꾸러기', '샘플잠꾸러기의 수면일기'],
      postTitle: '샘플 매트리스 한 달 사용 후기',
      blogId: 'sample_sleeper',
    });
  });

  it('ignores a bare platform site name and has no blog id off Naver', () => {
    const html = '<meta property="og:site_name" content="티스토리">';
    expect(blogIdentity('https://x.tistory.com/1', html)).toEqual({
      names: [],
      postTitle: null,
      blogId: null,
    });
  });

  it('hostOf drops www and survives a malformed URL', () => {
    expect(hostOf('https://www.sleeplab.example/a')).toBe('sleeplab.example');
    expect(hostOf('nope')).toBe('');
  });
});

describe('seller signals (brand-name matches only)', () => {
  it('matches the brand website and its subdomains', () => {
    expect(sellerSignal({ host: 'sleeplab.example', identity: null }, SLEEPLAB)).toBe('website');
    expect(sellerSignal({ host: 'shop.sleeplab.example', identity: null }, SLEEPLAB)).toBe(
      'website',
    );
    expect(
      sellerSignal(
        { host: 'notsleeplab.example', identity: null },
        { ...SLEEPLAB, slug: 'x', name: '슬립랩' },
      ),
    ).toBeNull();
  });

  it('matches a Latin brand token as a whole domain label', () => {
    const brand = entity({ name: 'Tempur', slug: 'tempur' });
    expect(sellerSignal({ host: 'kr.tempur.com', identity: null }, brand)).toBe('host_token');
    expect(sellerSignal({ host: 'tempurfan.blog.example', identity: null }, brand)).toBeNull();
  });

  it('matches a blog name that carries the brand', () => {
    const brand = entity({ name: '샘플씽크 (SampleThink)', slug: 'samplethink' });
    expect(
      sellerSignal({ host: 'blog.naver.com', identity: blog(['샘플씽크 부산센터']) }, brand),
    ).toBe('blog_name');
    expect(
      sellerSignal({ host: 'blog.naver.com', identity: blog(['SampleThink official']) }, brand),
    ).toBe('blog_name');
    expect(
      sellerSignal({ host: 'blog.naver.com', identity: blog(['samplethinker']) }, brand),
    ).toBeNull();
  });

  it('needs a two-syllable Korean name to open the blog name', () => {
    const brand = entity({ name: '지식', slug: 'x' });
    expect(sellerSignal({ host: 'blog.naver.com', identity: blog(['지식창고']) }, brand)).toBe(
      'blog_name',
    );
    expect(
      sellerSignal({ host: 'blog.naver.com', identity: blog(['오늘의지식']) }, brand),
    ).toBeNull();
  });

  it('drops names too short to tell apart', () => {
    const brand = entity({ name: '샘', slug: 'abc' });
    expect(
      sellerSignal({ host: 'blog.naver.com', identity: blog(['샘의 블로그']) }, brand),
    ).toBeNull();
  });

  it('matches a branch office named after the brand at the start of a post title', () => {
    const brand = entity({ name: '샘플씽크', slug: 'x' });
    expect(
      sellerSignal(
        {
          host: 'blog.naver.com',
          identity: blog(['동네 엄마'], '샘플씽크 부산북부지국] 상담 안내'),
        },
        brand,
      ),
    ).toBe('branch_title');
    expect(
      sellerSignal(
        {
          host: 'blog.naver.com',
          identity: blog(['동네 엄마'], '샘플씽크 한 달 동안 써 본 솔직한 후기와 근처 지국 정보'),
        },
        brand,
      ),
    ).toBeNull();
  });

  it('never matches public programmes or portals', () => {
    const programme = entity({ name: '내일배움카드', slug: 'x' });
    expect(
      sellerSignal({ host: 'blog.naver.com', identity: blog(['내일배움카드 안내소']) }, programme),
    ).toBeNull();
  });

  it('lists each named brand once', () => {
    const matches = sellerMatches({ host: 'sleeplab.example', identity: blog(['슬립랩']) }, [
      SLEEPLAB,
      SLEEPLAB,
    ]);
    expect(matches).toEqual([{ entityId: SLEEPLAB.id, name: SLEEPLAB.name, signal: 'website' }]);
  });
});

describe('businessBlog', () => {
  it('finds a Naver business blog and whether its name fits the cited category', () => {
    expect(
      businessBlog(blog(['샘플퍼니 공식 블로그'], null, 'samplefurni'), [
        'products-home-mattresses',
      ]),
    ).toEqual({
      name: '샘플퍼니 공식 블로그',
      inCategory: true,
    });
    expect(
      businessBlog(blog(['샘플퍼니 공식 블로그'], null, 'samplefurni'), ['places-cafes']),
    ).toEqual({
      name: '샘플퍼니 공식 블로그',
      inCategory: false,
    });
  });

  it('takes travel words as a name ending only', () => {
    expect(
      businessBlog(blog(['샘플트래블'], null, 'x'), ['services-travel-booking'])?.inCategory,
    ).toBe(true);
    expect(
      businessBlog(blog(['투어 다니는 직장인'], null, 'x'), ['services-travel-booking']),
    ).toBeNull();
  });

  it('needs an explicit official word off Naver', () => {
    expect(businessBlog(blog(['샘플관광']), ['services-travel-booking'])).toBeNull();
    expect(businessBlog(blog(['샘플 공식몰']), ['services-rental'])).toEqual({
      name: '샘플 공식몰',
      inCategory: false,
    });
  });

  it('takes an _official blog id', () => {
    expect(businessBlog(blog([], null, 'samplerent_official'), ['services-rental'])).toEqual({
      name: 'samplerent_official',
      inCategory: false,
    });
    expect(businessBlog(null, [])).toBeNull();
  });
});

describe('brandMentions', () => {
  const brands = [
    { id: 'b1', name: '샘플침대', aliases: ['SampleBed'] },
    { id: 'b2', name: '다른매트', aliases: [] },
  ];

  it('returns the brands the page text names, with spacing and case tolerated', () => {
    expect(brandMentions('샘플 침대와 samplebed 후기', brands)).toEqual(['b1']);
    expect(brandMentions('다른매트 리뷰', brands)).toEqual(['b2']);
    expect(brandMentions('아무 브랜드도 없음', brands)).toEqual([]);
  });
});
