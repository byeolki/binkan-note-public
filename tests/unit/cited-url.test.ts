import { describe, expect, it } from 'vitest';
import {
  hasJwtLike,
  jwtLikePaths,
  maskJwtLike,
  normalizeCitedUrl,
  normalizeUrlsIn,
} from '../../src/analysis/cited-url.ts';

// Built from parts so the test source holds no contiguous JWT-like literal.
const HEADER = ['eyJ', 'hbGciOiJIUzI1NiJ9'].join('');
const PAYLOAD = ['eyJ', 'zdWIiOiIxMjM0NTY3ODkwIn0'].join('');
const FAKE_JWT = `${HEADER}.${PAYLOAD}.c2lnbmF0dXJl`;

describe('normalizeCitedUrl', () => {
  it('drops a cafe.naver.com share token and keeps the other parameters in order', () => {
    const url = `https://cafe.naver.com/club/1?art=${FAKE_JWT}&page=2`;
    expect(normalizeCitedUrl(url)).toEqual({
      url: 'https://cafe.naver.com/club/1?page=2',
      isParsable: true,
    });
  });

  it('drops tracking parameters and an emptied question mark', () => {
    expect(normalizeCitedUrl('https://a.example/p?utm_source=openai').url).toBe(
      'https://a.example/p',
    );
    expect(
      normalizeCitedUrl('https://a.example/p?id=7&UTM_Medium=x&fbclid=1&gclid=2&b=%EC%B9%B4').url,
    ).toBe('https://a.example/p?id=7&b=%EC%B9%B4');
  });

  it('drops every session or token parameter by name', () => {
    const names = [
      'token',
      'access_token',
      'auth',
      'sig',
      'signature',
      'session',
      'sessionid',
      'jsessionid',
      'ticket',
    ];
    const query = names.map((name) => `${name}=v`).join('&');
    expect(normalizeCitedUrl(`https://a.example/p?keep=1&${query}`).url).toBe(
      'https://a.example/p?keep=1',
    );
  });

  it('drops sid, key and code only when the value looks like a secret, not an id', () => {
    expect(
      normalizeCitedUrl('https://m.ekn.kr/view.php?key=20251201010000123&sid=101&code=A1234').url,
    ).toBe('https://m.ekn.kr/view.php?key=20251201010000123&sid=101&code=A1234');
    expect(
      normalizeCitedUrl(
        'https://a.example/cb?code=4f9aXk2LmQ8rT1vB7zN0&key=sk_live_abcdef0123456789',
      ).url,
    ).toBe('https://a.example/cb');
  });

  it('drops the ;jsessionid= path form', () => {
    expect(normalizeCitedUrl('https://a.example/shop;jsessionid=ABC123?item=4').url).toBe(
      'https://a.example/shop?item=4',
    );
  });

  it('drops an innocently named parameter whose value is a JWT', () => {
    expect(normalizeCitedUrl(`https://a.example/p?ref=${FAKE_JWT}&q=1`).url).toBe(
      'https://a.example/p?q=1',
    );
  });

  it('drops a pair that is only a JWT, with no equals sign, parsable or not', () => {
    expect(normalizeCitedUrl(`https://a.example/p?${FAKE_JWT}&q=1`).url).toBe(
      'https://a.example/p?q=1',
    );
    expect(normalizeCitedUrl(`http://[bad?${FAKE_JWT}&y=1`).url).toBe('http://[bad?y=1');
  });

  it('matches names behind an HTML-escaped &amp; separator', () => {
    expect(
      normalizeCitedUrl('https://a.example/p?id=1&amp;utm_source=x&amp;amp;art=y&amp;page=2').url,
    ).toBe('https://a.example/p?id=1&amp;page=2');
  });

  it('keeps a fragment route and cleans only its query', () => {
    expect(normalizeCitedUrl(`https://a.example/#/route?art=${FAKE_JWT}&page=2`).url).toBe(
      'https://a.example/#/route?page=2',
    );
    expect(normalizeCitedUrl('https://a.example/#/route?utm_source=x').url).toBe(
      'https://a.example/#/route',
    );
    expect(normalizeCitedUrl(`https://a.example/#/${FAKE_JWT}?page=2`).url).toBe(
      'https://a.example/',
    );
  });

  it('leaves a URL without a query as it is, fragment included', () => {
    expect(normalizeCitedUrl('https://a.example/p#section').url).toBe(
      'https://a.example/p#section',
    );
  });

  it('drops a fragment holding a JWT-like string', () => {
    expect(normalizeCitedUrl(`https://a.example/p?q=1#t=${FAKE_JWT}`).url).toBe(
      'https://a.example/p?q=1',
    );
  });

  it('keeps an unparsable URL apart from its JWT-like parameters, and says it is unparsable', () => {
    expect(normalizeCitedUrl('not a url?utm_source=x')).toEqual({
      url: 'not a url?utm_source=x',
      isParsable: false,
    });
    expect(normalizeCitedUrl(`http://[bad?x=${FAKE_JWT}&y=1`)).toEqual({
      url: 'http://[bad?y=1',
      isParsable: false,
    });
  });

  it('maps two forms of one URL to one key', () => {
    const plain = normalizeCitedUrl('https://cafe.naver.com/club/1').url;
    expect(normalizeCitedUrl(`https://cafe.naver.com/club/1?art=${FAKE_JWT}`).url).toBe(plain);
    expect(normalizeCitedUrl('https://cafe.naver.com/club/1?utm_source=openai').url).toBe(plain);
  });
});

describe('normalizeUrlsIn', () => {
  it('normalizes bare URLs inside a text and leaves the rest', () => {
    expect(
      normalizeUrlsIn(
        `출처 https://a.example/p?utm_source=openai 참고 (https://b.example/?art=${FAKE_JWT})`,
      ),
    ).toBe('출처 https://a.example/p 참고 (https://b.example/)');
  });

  it('reads a URL through its Markdown backslash escapes', () => {
    expect(normalizeUrlsIn('https://x.example/p?utm\\_source=openai&a=1')).toBe(
      'https://x.example/p?a=1',
    );
    const escapedJwt = [['eyJ', 'hb\\_GciOiJIUzI1NiJ9'].join(''), PAYLOAD, 'c2\\-ln'].join('.');
    expect(hasJwtLike(escapedJwt)).toBe(false);
    expect(normalizeUrlsIn(`https://x.example/p?ref=${escapedJwt}&a=1`)).toBe(
      'https://x.example/p?a=1',
    );
  });

  it('ends a bare URL at the first non-ASCII character', () => {
    expect(normalizeUrlsIn(`https://x.example/p?art=${FAKE_JWT}에서 봄`)).toBe(
      'https://x.example/p에서 봄',
    );
  });
});

describe('JWT-like detection', () => {
  it('finds and masks a header.payload pair', () => {
    expect(hasJwtLike(`x ${FAKE_JWT} y`)).toBe(true);
    expect(hasJwtLike('eyJ only')).toBe(false);
    expect(maskJwtLike(`a=${FAKE_JWT}&b=1`)).toBe('a=eyJ…[masked]&b=1');
  });

  it('lists JSON paths of values holding one, never the value itself', () => {
    const paths = jwtLikePaths({
      worklists: [{ quotes: [{ text: 'ok' }, { text: `see ${FAKE_JWT}` }] }],
      [FAKE_JWT]: 1,
      url: 'https://a.example/',
    });
    expect(paths).toEqual(['$.worklists[0].quotes[1].text', '$.<masked key>']);
    expect(paths.join()).not.toContain(HEADER);
  });
});
