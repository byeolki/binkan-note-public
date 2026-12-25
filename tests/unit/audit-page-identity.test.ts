import { describe, expect, it } from 'vitest';
import {
  pageIdentity,
  spellingKey,
  youtubeVideoId,
} from '../../src/analysis/audit/page-identity.ts';
import type { PageAudit } from '../../src/contracts/types.ts';

const HASH_A = 'a'.repeat(40);
const HASH_B = 'b'.repeat(40);
const UNREAD = {
  outcome: 'unreachable',
  reason: 'timeout',
  httpStatus: null,
  textChars: null,
  title: null,
  contentHash: null,
  language: null,
} as const;

function audit(url: string, fields: Partial<PageAudit> = {}): PageAudit {
  return {
    schemaVersion: 2,
    url,
    week: '2026-12-20',
    fetchedAt: '2026-12-21T02:00:00Z',
    outcome: 'fetched',
    httpStatus: 200,
    pageType: 'blog',
    textChars: 1200,
    scriptRendered: false,
    title: '가성비 매트리스 비교',
    contentHash: HASH_A,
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

describe('youtubeVideoId', () => {
  it('reads the id of watch, short-link, shorts and embed URLs', () => {
    expect(youtubeVideoId('https://www.youtube.com/watch?t=128&v=7xgFk0TINA8')).toBe('7xgFk0TINA8');
    expect(youtubeVideoId('https://m.youtube.com/watch?v=7xgFk0TINA8')).toBe('7xgFk0TINA8');
    expect(youtubeVideoId('https://youtu.be/7xgFk0TINA8')).toBe('7xgFk0TINA8');
    expect(youtubeVideoId('https://www.youtube.com/shorts/7xgFk0TINA8')).toBe('7xgFk0TINA8');
    expect(youtubeVideoId('https://www.youtube.com/embed/7xgFk0TINA8')).toBe('7xgFk0TINA8');
  });

  it('gives null for channels, other hosts and broken URLs', () => {
    expect(youtubeVideoId('https://www.youtube.com/@channel')).toBeNull();
    expect(youtubeVideoId('https://www.youtube.com/watch')).toBeNull();
    expect(youtubeVideoId('https://example.com/watch?v=7xgFk0TINA8')).toBeNull();
    expect(youtubeVideoId('not a url')).toBeNull();
  });
});

describe('pageIdentity', () => {
  it('keys a YouTube video as one page, whatever the start time', () => {
    const bare = 'https://www.youtube.com/watch?v=7xgFk0TINA8';
    const timed = 'https://www.youtube.com/watch?t=128&v=7xgFk0TINA8';
    const identity = pageIdentity([
      audit(timed, { contentHash: HASH_B, title: '영상' }),
      audit(bare, { contentHash: HASH_A, title: '다른 제목' }),
    ]);
    const key = identity.keyOf(bare);
    expect(identity.keyOf(timed)).toBe(key);
    expect(identity.keyOf('https://youtu.be/7xgFk0TINA8')).toBe(key);
    expect(identity.membersOf(key)).toEqual([bare, timed]);
    expect(identity.membersOf(timed)).toEqual([bare, timed]);
  });

  it('joins a page and its /en/ twin with the same title even when the text hash differs', () => {
    const korean = 'https://tilnote.io/pages/6ad39e9b';
    const english = 'https://tilnote.io/en/pages/6ad39e9b';
    const identity = pageIdentity([
      audit(english, { contentHash: HASH_B }),
      audit(korean, { contentHash: HASH_A }),
    ]);
    expect(identity.keyOf(english)).toBe(identity.keyOf(korean));
    expect(identity.membersOf(identity.keyOf(english))).toEqual([korean, english]);
  });

  it('joins fetched pages of one host with the same title and text hash', () => {
    const plain = 'https://blog.naver.com/writer/224465915491';
    const pc = 'https://blog.naver.com/writer/224465915491?viewType=pc';
    const www = 'https://www.blog.naver.com/writer/224465915491/';
    const identity = pageIdentity([audit(pc), audit(plain), audit(www)]);
    expect(identity.keyOf(pc)).toBe(identity.keyOf(plain));
    expect(identity.keyOf(www)).toBe(identity.keyOf(plain));
  });

  it('keeps pages apart when the title, the host or the hash differs', () => {
    const one = 'https://blog.example/one';
    const two = 'https://blog.example/two';
    const other = 'https://other.example/one';
    const three = 'https://blog.example/three';
    const identity = pageIdentity([
      audit(one),
      audit(two, { title: '다른 글' }),
      audit(other),
      audit(three, { contentHash: HASH_B }),
    ]);
    expect([one, two, other, three].map(identity.keyOf)).toEqual([one, two, other, three]);
    expect(identity.membersOf(one)).toEqual([one]);
  });

  it('never joins script-rendered shells or pages that were not read', () => {
    const shellA = 'https://shop.example/a';
    const shellB = 'https://shop.example/b';
    const goneA = 'https://gone.example/a';
    const goneB = 'https://gone.example/b';
    const unread = {
      outcome: 'unreachable',
      reason: 'timeout',
      httpStatus: null,
      textChars: null,
      title: null,
      contentHash: null,
      language: null,
    } as const;
    const identity = pageIdentity([
      audit(shellA, { scriptRendered: true, textChars: 10 }),
      audit(shellB, { scriptRendered: true, textChars: 10 }),
      audit(goneA, unread),
      audit(goneB, unread),
    ]);
    expect([shellA, shellB, goneA, goneB].map(identity.keyOf)).toEqual([
      shellA,
      shellB,
      goneA,
      goneB,
    ]);
  });

  it('keys a URL by itself when its own record stands for the page, fragment included', () => {
    const page = 'https://kcsi.example/report.pdf';
    const identity = pageIdentity([audit(page)]);
    expect(identity.keyOf(`${page}#page=42`)).toBe(`${page}#page=42`);
    expect(identity.membersOf(`${page}#page=42`)).toEqual([page]);
    expect(identity.keyOf('https://unknown.example/page')).toBe('https://unknown.example/page');
    expect(identity.membersOf('https://unknown.example/page')).toEqual([]);
  });

  it('joins records whose path differs only by repeated slashes, read or not', () => {
    const single = 'https://www.skyscanner.co.kr/routes/sela/osaa/seoul-to-osaka.html';
    const double = 'https://www.skyscanner.co.kr/routes//sela/osaa/seoul-to-osaka.html';
    const identity = pageIdentity([audit(double, UNREAD), audit(single, UNREAD)]);
    expect(identity.keyOf(double)).toBe(single);
    expect(identity.membersOf(single)).toEqual([single, double]);
  });

  it('joins records whose query lists the same parameters in another order', () => {
    const one = 'https://play.google.com/store/apps/details?id=com.example.app&hl=ko';
    const other = 'https://play.google.com/store/apps/details?hl=ko&id=com.example.app';
    const identity = pageIdentity([
      audit(one, UNREAD),
      audit(other, { title: '앱', contentHash: HASH_B }),
    ]);
    expect(identity.keyOf(one)).toBe(identity.keyOf(other));
  });

  it('joins a host with and without www. only when the path and query are equal', () => {
    const bare = 'https://kakaopayinscorp.co.kr/products/travel';
    const www = 'https://www.kakaopayinscorp.co.kr/products/travel';
    const otherPath = 'https://www.kakaopayinscorp.co.kr/products/car';
    const otherQuery = 'https://www.kakaopayinscorp.co.kr/products/travel?tab=2';
    const identity = pageIdentity([
      audit(www, UNREAD),
      audit(bare, { title: '해외여행보험' }),
      audit(otherPath, UNREAD),
      audit(otherQuery, UNREAD),
    ]);
    expect(identity.keyOf(www)).toBe(bare);
    expect(identity.keyOf(otherPath)).toBe(otherPath);
    expect(identity.keyOf(otherQuery)).toBe(otherQuery);
  });

  it('keeps an m. host apart from www. and a mobile path apart from the desktop one', () => {
    const desktop = 'https://www.luxninemall.com/product/detail.html?product_no=12';
    const mobile = 'https://m.luxninemall.com/product/detail.html?product_no=12';
    const news = 'https://www.theguru.co.kr/news/article.html?no=95541';
    const mobileNews = 'https://www.theguru.co.kr/mobile/article.html?no=95541';
    const identity = pageIdentity([
      audit(desktop, UNREAD),
      audit(mobile, UNREAD),
      audit(news, UNREAD),
      audit(mobileNews, UNREAD),
    ]);
    expect([desktop, mobile, news, mobileNews].map(identity.keyOf)).toEqual([
      desktop,
      mobile,
      news,
      mobileNews,
    ]);
  });

  it('keeps different pages of one site apart even when their titles are equal', () => {
    const one = 'https://palmtour.co.kr/package/1201';
    const two = 'https://palmtour.co.kr/package/1388';
    const identity = pageIdentity([
      audit(one, { title: '오사카 자유여행', contentHash: HASH_A }),
      audit(two, { title: '오사카 자유여행', contentHash: HASH_B }),
    ]);
    expect([one, two].map(identity.keyOf)).toEqual([one, two]);
  });

  it('joins a URL without a record to the record of its spelling', () => {
    const recorded = 'https://normen.co.kr/post/4030';
    const identity = pageIdentity([audit(recorded)]);
    expect(identity.keyOf('https://www.normen.co.kr//post/4030')).toBe(recorded);
  });
});

describe('spellingKey', () => {
  it('drops www., collapses slashes and sorts parameters by name, keeping repeated names in order', () => {
    expect(spellingKey('https://www.example.com//a///b?z=1&a=2&a=1#top')).toBe(
      'https://example.com/a/b?a=2&a=1&z=1',
    );
    expect(spellingKey('https://m.example.com/a')).toBe('https://m.example.com/a');
    expect(spellingKey('not a url')).toBeNull();
  });
});
