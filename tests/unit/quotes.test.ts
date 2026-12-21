import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadRaw, readQuestionResult } from '@contracts/index';
import { brandTerms, prepareTerms, type BrandTerms } from '../../src/analysis/mention.ts';
import { attributeTags, cleanQuote, findQuote, segmentAnswer } from '../../src/analysis/quotes.ts';
import { QUOTE_MAX_CHARS } from '../../src/analysis/constants.ts';

const ANSWER = [
  '국내 카페 순위는 기준마다 다릅니다. 가맹점 수로는 메가커피가 1위입니다!',
  '',
  '1. **컴포즈커피**: 저렴한 가격과 전국 매장 수가 강점',
  '- 스타벅스 — 사이렌오더와 넓은 좌석',
  '가격 1.5배 차이도 납니다',
].join('\n');

const ARTEFACT = /\[강조 표시|_[A-Za-z0-9_-]{12,}_\d/u;

interface RealAnswer {
  slug: string;
  modelId: string;
  entities: string[];
  text: string;
}

const REAL: RealAnswer[] = (
  JSON.parse(readFileSync('tests/unit/fixtures/real-answers.json', 'utf8')) as {
    answers: RealAnswer[];
  }
).answers;

function brand(name: string, aliases: string[] = []): BrandTerms {
  return brandTerms({ id: name, name, aliases });
}

function brandsOf(names: string[]): BrandTerms[] {
  return names.map((name) => brand(name));
}

function real(slug: string, modelId: string): RealAnswer {
  const found = REAL.find((answer) => answer.slug === slug && answer.modelId === modelId);
  if (!found) throw new Error(`no fixture answer for ${slug} ${modelId}`);
  return found;
}

function expectVerbatim(source: string, span: { text: string; start: number; end: number }) {
  expect(source.slice(span.start, span.end)).toBe(span.text);
  expect(span.text.length).toBeLessThanOrEqual(QUOTE_MAX_CHARS);
}

function expectRawSpan(source: string, span: { text: string; start: number; end: number }) {
  expect(cleanQuote(source.slice(span.start, span.end))).toBe(span.text);
  expect(span.text.length).toBeLessThanOrEqual(QUOTE_MAX_CHARS);
}

function quoteOf(source: string, name: string, names: string[]): string | null {
  return findQuote(source, name, brandsOf(names))?.text ?? null;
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

  it('cuts long text at whitespace into spans of at most 200 characters', () => {
    const words = Array.from({ length: 80 }, (_, index) => `단어${String(index)}`).join(' ');
    const long = `${words} 스타벅스 ${words}`;
    const segments = segmentAnswer(long);
    expect(segments.length).toBeGreaterThan(2);
    for (const segment of segments) {
      expectVerbatim(long, segment);
      expect(long.charAt(segment.end)).toMatch(/^\s?$/u);
    }
    expect(segments.some((segment) => segment.text.includes('스타벅스'))).toBe(true);
  });

  it('never cuts inside a surrogate pair', () => {
    const emoji = '😀'.repeat(150);
    for (const segment of segmentAnswer(emoji)) {
      expectVerbatim(emoji, segment);
      expect(segment.text.length % 2).toBe(0);
    }
  });
});

describe('quotes', () => {
  it('returns the first sentence or list item naming the rival', () => {
    const quote = findQuote(ANSWER, '컴포즈커피', brandsOf(['컴포즈커피']));
    expect(quote?.text).toBe('컴포즈커피: 저렴한 가격과 전국 매장 수가 강점');
    expect(ANSWER.slice(quote?.start, quote?.end)).toBe(
      '**컴포즈커피**: 저렴한 가격과 전국 매장 수가 강점',
    );
    if (quote) expectRawSpan(ANSWER, quote);
  });

  it('returns null when the rival is not in the text', () => {
    expect(quoteOf(ANSWER, '투썸플레이스', ['투썸플레이스'])).toBeNull();
  });

  it('never quotes a bare name, a bold label or a table row', () => {
    const source = [
      '**버거킹**',
      '| 1 | 버거킹 | 400곳 |',
      '버거킹은 와퍼가 대표 메뉴입니다.',
    ].join('\n');
    expect(quoteOf(source, '버거킹', ['버거킹'])).toBe('버거킹은 와퍼가 대표 메뉴입니다.');
    expect(quoteOf('**버거킹**\n| 1 | 버거킹 | 400곳 |', '버거킹', ['버거킹'])).toBeNull();
  });

  it('skips citation lines', () => {
    const source = [
      '[7] [이삭토스트 창업비용 비교 정리](https://blog.example/1)',
      '이삭토스트는 소스가 달콤해 인기가 많습니다.',
    ].join('\n');
    expect(quoteOf(source, '이삭토스트', ['이삭토스트'])).toBe(
      '이삭토스트는 소스가 달콤해 인기가 많습니다.',
    );
  });

  it('extends a heading quote over the text block below it, up to 200 characters', () => {
    const source = [
      '### 피클스',
      '',
      '- 수제 피클을 곁들인 버거가 유명합니다.',
      '- 매장이 넓고 조용합니다.',
      '',
      '- 다음 문단입니다.',
      '### 다른 곳',
      '- 설명',
    ].join('\n');
    const quote = findQuote(source, '피클스', brandsOf(['피클스']));
    expect(quote?.text).toBe(
      '피클스\n\n수제 피클을 곁들인 버거가 유명합니다.\n매장이 넓고 조용합니다.',
    );
    if (quote) expectRawSpan(source, quote);
    const long = `### 피클스\n${'버거 설명 '.repeat(60)}`;
    const cut = findQuote(long, '피클스', brandsOf(['피클스']));
    expect(cut?.text.startsWith('피클스\n버거 설명')).toBe(true);
    if (cut) expectRawSpan(long, cut);
  });

  it("stops a heading quote at a table, so other brands' rows stay out", () => {
    const brands = brandsOf(['피클스', '다른버거']);
    const source = [
      '### 1. 피클스',
      '수제 피클을 곁들인 버거가 유명합니다.',
      '| 이름 | 특징 |',
      '| 다른버거 | 가격이 저렴합니다 |',
    ].join('\n');
    const quote = findQuote(source, '피클스', brands);
    expect(quote?.text).toBe('1. 피클스\n수제 피클을 곁들인 버거가 유명합니다.');
    if (quote) expectRawSpan(source, quote);
    const spaced = source.replace('다.\n|', '다.\n\n|');
    expect(findQuote(spaced, '피클스', brands)?.text).toBe(
      '1. 피클스\n수제 피클을 곁들인 버거가 유명합니다.',
    );
  });

  it('prefers a sure match over a stoplist-only one', () => {
    const toss = brand('토스', ['비바리퍼블리카']);
    const source = '토스 앱이 편합니다.\n비바리퍼블리카는 송금 수수료가 없습니다.';
    expect(findQuote(source, '토스', [toss])?.text).toBe(
      '비바리퍼블리카는 송금 수수료가 없습니다.',
    );
  });

  it('drops a name found only inside a longer rival name', () => {
    const source = '마라공방은 단계별 맵기 조절이 특징입니다.';
    expect(quoteOf(source, '라공방', ['마라공방', '라공방'])).toBeNull();
    expect(quoteOf(source, '마라공방', ['마라공방', '라공방'])).toBe(source);
  });

  it('moves scraper tokens at the edges out of the quote and skips segments with one inside', () => {
    const edges = '[강조 표시 시작] 동대문엽기떡볶이는 매운맛 단계가 다양합니다 [강조 표시 끝] .';
    expect(quoteOf(edges, '동대문엽기떡볶이', ['동대문엽기떡볶이'])).toBe(
      '동대문엽기떡볶이는 매운맛 단계가 다양합니다',
    );
    const inside = [
      '추천은 [강조 표시 시작] 동대문엽기떡볶이 [강조 표시 끝] 입니다.',
      '라화쿵부 _o3Yda9D6BIPR5NoPzP226Aw_29 는 국물이 진합니다.',
    ].join('\n');
    expect(quoteOf(inside, '동대문엽기떡볶이', ['동대문엽기떡볶이'])).toBeNull();
    expect(quoteOf(inside, '라화쿵부', ['라화쿵부'])).toBeNull();
  });

  it('reproduces real response text from the raw fixture', () => {
    const result = readQuestionResult(loadRaw('fixtures/raw'), '2026-12-13', 'cafes-best-general');
    const response = result?.responses.find(
      (item) => item.model_id === 'anthropic/claude-haiku-5.5',
    );
    const source = response?.response_text ?? '';
    const quote = findQuote(source, 'mega', [
      { id: 'mega', terms: prepareTerms(['메가엠지씨커피']) },
    ]);
    expect(quote).not.toBeNull();
    if (quote) expectRawSpan(source, quote);
  });
});

describe('quotes on real markdown answers', () => {
  const chicken = 'restaurant-brands-best-general';

  it('quotes a sentence, not the table row, from a table answer', () => {
    const answer = real(chicken, 'openai/gpt-6-luna');
    expect(quoteOf(answer.text, 'BBQ', answer.entities)).toBe(
      '즉, 매장 수로는 BBQ·BHC·교촌이 상위권이에요.',
    );
    expect(quoteOf(answer.text, '자담치킨', answer.entities)).toBeNull();
  });

  it('passes over "1위 BBQ: 약 2,316개점" for a sentence with content', () => {
    const answer = real(chicken, 'serpapi/google-ai-overview');
    expect(quoteOf(answer.text, 'BBQ', answer.entities)).toBe(
      '매출·점포당 평균: 연 매출 규모에서는 BHC와 BBQ가 선두권을 다투며, 점포당 연평균 매출은 교촌치킨이 높게 나타납니다.',
    );
  });

  it('gives no quote when only a citation line or a table row names the brand', () => {
    const answer = real(chicken, 'serpapi/naver-ai-mode');
    expect(quoteOf(answer.text, '다사랑', answer.entities)).toBeNull();
  });

  it('quotes the sentence before the heading-and-link block', () => {
    const answer = real('restaurant-brands-best-general-3', 'serpapi/naver-ai-mode');
    expect(quoteOf(answer.text, '맥도날드', answer.entities)).toBe(
      '맥도날드는 1955버거, 버거킹은 와퍼를 대표 메뉴로 고를 수 있습니다.',
    );
  });

  it('keeps every quote a cleaned raw span, within 200 characters, free of markup and scraper tokens', () => {
    const names = [...new Set(REAL.flatMap((answer) => answer.entities))];
    for (const answer of REAL) {
      for (const name of answer.entities) {
        const quote = findQuote(answer.text, name, brandsOf(names));
        if (!quote) continue;
        expectRawSpan(answer.text, quote);
        expect(quote.text).not.toMatch(ARTEFACT);
        expect(quote.text).not.toMatch(/^\[\d+\] \[/u);
        expect(quote.text).not.toMatch(/\*\*|^\||^#/u);
      }
    }
  });
});

describe('cleanQuote', () => {
  it('keeps the character of a backslash escape', () => {
    expect(cleanQuote('\\* **투썸플레이스는 기준**입니다.')).toBe('* 투썸플레이스는 기준입니다.');
    expect(cleanQuote('60 \\~ 70만원대')).toBe('60 ~ 70만원대');
    expect(cleanQuote('a\\_b\\\\c')).toBe('a_b\\c');
  });

  it('shows only the link text of a Markdown link', () => {
    expect(
      cleanQuote(
        '투썸 케이크 ([d-mcdn.twosome.co.kr](https://d-mcdn.twosome.co.kr/a.pdf?utm_source=openai))',
      ),
    ).toBe('투썸 케이크 (d-mcdn.twosome.co.kr)');
    expect(
      cleanQuote('[**스타벅스**](https://en.wikipedia.org/wiki/Starbucks_(company)) 좌석'),
    ).toBe('스타벅스 좌석');
    expect(cleanQuote('\\[메모\\](노트)')).toBe('[메모](노트)');
    expect(cleanQuote('[스타벅스](https://a.example/p?utm_source=x "공식 사이트") 좌석')).toBe(
      '스타벅스 좌석',
    );
    expect(cleanQuote('중계 소식 ([uxn.tving.com](https://uxn.tving.com/ko/news/%ED%8B')).toBe(
      '중계 소식 (uxn.tving.com',
    );
  });

  it('normalizes bare URLs so no share token or tracking parameter is quoted', () => {
    const jwt = ['eyJ', 'hbGciOiJIUzI1NiJ9.', 'eyJ', 'zdWIiOiIxMjM0NTY3ODkwIn0'].join('');
    expect(cleanQuote(`카페 후기 https://cafe.naver.com/c/1?art=${jwt} 참고`)).toBe(
      '카페 후기 https://cafe.naver.com/c/1 참고',
    );
    expect(cleanQuote('후기 https://x.example/p?utm\\_source=openai&a=1 참고')).toBe(
      '후기 https://x.example/p?a=1 참고',
    );
    expect(cleanQuote('주소 https://x.example/a\\*b')).toBe('주소 https://x.example/a*b');
    expect(cleanQuote('[https://a.example/p?utm_source=openai](https://a.example/p)')).toBe(
      'https://a.example/p',
    );
  });

  it('removes emphasis, inline code and line-start heading and list markers', () => {
    expect(cleanQuote('**스타벅스**는 __좌석__이 *넓고* `앱`이 편합니다.')).toBe(
      '스타벅스는 좌석이 넓고 앱이 편합니다.',
    );
    expect(cleanQuote('## 1. 스타벅스\n- 좌석이 넓습니다.\n* 앱 주문')).toBe(
      '1. 스타벅스\n좌석이 넓습니다.\n앱 주문',
    );
  });
});

describe('attribute tags', () => {
  const none: BrandTerms[] = [];

  it('tags keyword families in lexicon order', () => {
    expect(attributeTags('**컴포즈커피**: 저렴한 가격과 전국 매장 수가 강점', none)).toEqual([
      '가격',
      '접근성·매장 수',
    ]);
    expect(attributeTags('스타벅스 — 사이렌오더와 넓은 좌석', none)).toEqual([
      '분위기·공간',
      '주문 방식',
    ]);
    expect(attributeTags('그냥 문장', none)).toEqual([]);
  });

  it('matches with spaces kept, and a keyword space also matches no space', () => {
    expect(attributeTags('강남구 성수동에 있어요', none)).toEqual([]);
    expect(attributeTags('맛집으로 꼽히고, 소고기도 팝니다', none)).toEqual([]);
    expect(attributeTags('매장수가 많습니다', none)).toEqual(['접근성·매장 수']);
  });

  it('masks brand names before tagging', () => {
    const brands = [brand('텐퍼센트스페셜티커피'), brand('배달의민족')];
    expect(attributeTags('텐퍼센트스페셜티커피와 배달의민족', brands)).toEqual([]);
    expect(attributeTags('텐퍼센트스페셜티커피와 배달의민족', none)).toEqual(['전문성']);
  });

  it('leaves out the narrowed words', () => {
    expect(attributeTags('직장인에게 맞는 맛보기 강의', none)).toEqual([]);
    expect(attributeTags('2주차 과제와 추천 포인트', none)).toEqual([]);
    expect(attributeTags('편의점 도시락과 소규모 공방', none)).toEqual([]);
    expect(attributeTags('폭넓은 선택지', none)).toEqual([]);
    expect(attributeTags('1만 원대 세트, 맛있는 빵, 주차 가능', none)).toEqual([
      '가격',
      '맛',
      '편의',
    ]);
  });

  it('does not tag the words the probe answers mislabelled', () => {
    expect(attributeTags('감성적인 공간', none)).toEqual(['분위기·공간']);
    expect(attributeTags('오리지널·불족발', none)).toEqual([]);
    expect(attributeTags('1인 최대 3개까지 주문됩니다', none)).toEqual([]);
    expect(attributeTags('한국인 맞춤형 육수', none)).toEqual([]);
    expect(attributeTags('AI 서비스에서도 자주 언급됩니다', none)).toEqual([]);
    expect(attributeTags('구성원 모두가 만족합니다', none)).toEqual([]);
  });

  it('still tags the narrowed words in their intended sense', () => {
    expect(attributeTags('성적 향상 사례', none)).toEqual(['학습 효과']);
    expect(attributeTags('오리지널 시리즈가 많습니다', none)).toEqual(['콘텐츠']);
    expect(attributeTags('국내 최대 가맹점', none)).toEqual(['접근성·매장 수', '인지도·규모']);
    expect(attributeTags('맞춤형 추천과 AI 튜터', none)).toEqual(['기능']);
    expect(attributeTags('세트 구성이 알찹니다', none)).toEqual(['구성·종류']);
  });
});
