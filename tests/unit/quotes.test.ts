import { describe, expect, it } from 'vitest';
import { loadRaw, readQuestionResult } from '@contracts/index';
import { aliasTerms, prepareTerms } from '../../src/analysis/mention.ts';
import { attributeTags, findQuote, segmentAnswer } from '../../src/analysis/quotes.ts';
import { QUOTE_MAX_CHARS } from '../../src/analysis/constants.ts';

const ANSWER = [
  '국내 카페 순위는 기준마다 다릅니다. 가맹점 수로는 메가커피가 1위입니다!',
  '',
  '1. **컴포즈커피**: 저렴한 가격과 전국 매장 수가 강점',
  '- 스타벅스 — 사이렌오더와 넓은 좌석',
  '가격 1.5배 차이도 납니다',
].join('\n');

function expectVerbatim(source: string, span: { text: string; start: number; end: number }) {
  expect(source.slice(span.start, span.end)).toBe(span.text);
  expect(span.text.length).toBeLessThanOrEqual(QUOTE_MAX_CHARS);
}

describe('segments', () => {
  it('splits sentences and list items with offsets that reproduce the source', () => {
    const segments = segmentAnswer(ANSWER);
    expect(segments.map((segment) => segment.text)).toEqual([
      '국내 카페 순위는 기준마다 다릅니다.',
      '가맹점 수로는 메가커피가 1위입니다!',
      '**컴포즈커피**: 저렴한 가격과 전국 매장 수가 강점',
      '스타벅스 — 사이렌오더와 넓은 좌석',
      '가격 1.5배 차이도 납니다',
    ]);
    for (const segment of segments) expectVerbatim(ANSWER, segment);
  });

  it('cuts long text into spans of at most 200 characters', () => {
    const long = `${'가'.repeat(150)}, ${'나'.repeat(150)}, 스타벅스 ${'다'.repeat(300)}`;
    const segments = segmentAnswer(long);
    expect(segments.length).toBeGreaterThan(2);
    for (const segment of segments) expectVerbatim(long, segment);
  });
});

describe('quotes', () => {
  it('returns the first sentence or list item naming the rival', () => {
    const quote = findQuote(ANSWER, prepareTerms(aliasTerms({ name: '컴포즈커피' })));
    expect(quote?.text).toBe('**컴포즈커피**: 저렴한 가격과 전국 매장 수가 강점');
    if (quote) expectVerbatim(ANSWER, quote);
  });

  it('returns null when the rival is not in the text', () => {
    expect(findQuote(ANSWER, prepareTerms(['투썸플레이스']))).toBeNull();
  });

  it('reproduces real response text from the raw fixture', () => {
    const result = readQuestionResult(loadRaw('fixtures/raw'), '2026-12-13', 'cafes-best-general');
    const response = result?.responses.find(
      (item) => item.model_id === 'anthropic/claude-haiku-5.5',
    );
    const source = response?.response_text ?? '';
    const quote = findQuote(source, prepareTerms(['메가엠지씨커피']));
    expect(quote).not.toBeNull();
    if (quote) expectVerbatim(source, quote);
  });
});

describe('attribute tags', () => {
  it('tags keyword families in lexicon order', () => {
    expect(attributeTags('**컴포즈커피**: 저렴한 가격과 전국 매장 수가 강점')).toEqual([
      '가격',
      '접근성·매장 수',
    ]);
    expect(attributeTags('스타벅스 — 사이렌오더와 넓은 좌석')).toEqual(['분위기·공간', '서비스']);
    expect(attributeTags('그냥 문장')).toEqual([]);
  });
});
