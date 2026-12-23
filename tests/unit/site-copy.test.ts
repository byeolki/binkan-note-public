import { describe, expect, it } from 'vitest';
import { isWebUrl, readableUrl } from '../../src/components/copy.ts';

describe('readable url', () => {
  it('decodes percent-encoded Korean paths for display', () => {
    expect(readableUrl('https://bluehournews.com/news/%EC%BD%94%EC%9B%8C%ED%82%B9')).toBe(
      'https://bluehournews.com/news/코워킹',
    );
  });

  it('keeps reserved characters encoded so the shown address stays the same address', () => {
    expect(readableUrl('https://a.example/q?x=%26y%3D1')).toBe('https://a.example/q?x=%26y%3D1');
  });

  it('falls back to the raw string when the encoding is malformed', () => {
    expect(readableUrl('https://a.example/%E0%A4%A')).toBe('https://a.example/%E0%A4%A');
  });

  it('leaves plain addresses unchanged', () => {
    expect(readableUrl('https://a.example/path')).toBe('https://a.example/path');
  });

  it('keeps a right-to-left override encoded so the text cannot read backwards', () => {
    expect(readableUrl('https://a.example/%E2%80%AEfdp.exe')).toBe(
      'https://a.example/%E2%80%AEfdp.exe',
    );
  });

  it('keeps a line feed encoded', () => {
    expect(readableUrl('https://a.example/a%0Ab')).toBe('https://a.example/a%0Ab');
  });

  it('encodes a raw right-to-left override when a stray percent sign breaks decoding', () => {
    expect(readableUrl('https://a.example/\u202Efdp.exe?q=100%')).toBe(
      'https://a.example/%E2%80%AEfdp.exe?q=100%',
    );
  });

  it('keeps zero-width and line separator characters encoded next to decoded text', () => {
    expect(readableUrl('https://a.example/%EC%BD%94%E2%80%8B%E2%80%A8')).toBe(
      'https://a.example/코%E2%80%8B%E2%80%A8',
    );
  });
});

describe('web url check for cited links', () => {
  it('accepts http and https addresses', () => {
    expect(isWebUrl('https://a.example/path')).toBe(true);
    expect(isWebUrl('http://a.example/')).toBe(true);
    expect(isWebUrl('HTTPS://A.EXAMPLE/')).toBe(true);
  });

  it('rejects script and data schemes in any spelling', () => {
    expect(isWebUrl('javascript:alert(1)')).toBe(false);
    expect(isWebUrl('JavaScript:alert(1)')).toBe(false);
    expect(isWebUrl(' javascript:alert(1)')).toBe(false);
    expect(isWebUrl('java\tscript:alert(1)')).toBe(false);
    expect(isWebUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
  });

  it('rejects addresses without a scheme', () => {
    expect(isWebUrl('a.example/path')).toBe(false);
    expect(isWebUrl('//a.example/path')).toBe(false);
  });
});
