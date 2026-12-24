import { describe, expect, it } from 'vitest';
import { pageIdentity, youtubeVideoId } from '../../src/analysis/audit/page-identity.ts';
import type { PageAudit } from '../../src/contracts/types.ts';

const HASH_A = 'a'.repeat(40);
const HASH_B = 'b'.repeat(40);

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
});
