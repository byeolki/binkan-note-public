import { describe, expect, it } from 'vitest';
import {
  genrankCitations,
  genrankPageKind,
  isGenrankUrl,
  isResultPageKind,
} from '../../src/analysis/genrank-cited.ts';

const BRAND_PAGE = 'https://www.genrank.com/ko-kr/e/%EB%B9%BD%EB%8B%A4%EB%B0%A9';

describe('isGenrankUrl', () => {
  it('matches genrank.com and its subdomains only', () => {
    expect(isGenrankUrl(BRAND_PAGE)).toBe(true);
    expect(isGenrankUrl('https://genrank.com/ko-kr/c/x')).toBe(true);
    expect(isGenrankUrl('https://notgenrank.com/ko-kr/c/x')).toBe(false);
    expect(isGenrankUrl('https://genrank.com.example/ko-kr/c/x')).toBe(false);
    expect(isGenrankUrl('not a url')).toBe(false);
  });
});

describe('genrankPageKind', () => {
  it('reads the kind after an optional locale segment', () => {
    expect(genrankPageKind(BRAND_PAGE, 'q1')).toBe('e');
    expect(genrankPageKind('https://www.genrank.com/c/services-rental', 'q1')).toBe('c');
    expect(genrankPageKind('https://www.genrank.com/ko-kr/newsroom/2026-11-22-x', 'q1')).toBe(
      'newsroom',
    );
    expect(genrankPageKind('https://www.genrank.com/ko-kr/w/x', 'q1')).toBe('other');
    expect(genrankPageKind('https://www.genrank.com/', 'q1')).toBe('other');
  });

  it('tells the answered question page from other question pages', () => {
    expect(genrankPageKind('https://www.genrank.com/ko-kr/q/cafes-best', 'cafes-best')).toBe(
      'q_same',
    );
    expect(genrankPageKind('https://www.genrank.com/ko-kr/q/cafes-other', 'cafes-best')).toBe(
      'q_other',
    );
    expect(genrankPageKind('https://www.genrank.com/ko-kr/q', 'cafes-best')).toBe('other');
  });

  it('reads a question page with a broken percent escape by its raw segment', () => {
    expect(genrankPageKind('https://www.genrank.com/ko-kr/q/%E', 'cafes-best')).toBe('q_other');
    expect(genrankPageKind('https://www.genrank.com/q/abc%ZZ', 'abc%ZZ')).toBe('q_same');
  });

  it('counts question, category and brand pages as result pages, not news', () => {
    expect(['q_same', 'q_other', 'c', 'e'].every((kind) => isResultPageKind(kind as never))).toBe(
      true,
    );
    expect(isResultPageKind('newsroom')).toBe(false);
    expect(isResultPageKind('other')).toBe(false);
  });
});

describe('genrankCitations', () => {
  it('keeps API positions, counting entries without a URL', () => {
    const urls = ['https://blog.example/a', '', BRAND_PAGE, 'https://www.genrank.com/ko-kr/q/q1'];
    expect(genrankCitations(urls, 'q1')).toEqual([
      { position: 3, url: BRAND_PAGE, kind: 'e' },
      { position: 4, url: 'https://www.genrank.com/ko-kr/q/q1', kind: 'q_same' },
    ]);
    expect(genrankCitations(['https://blog.example/a'], 'q1')).toEqual([]);
  });
});
