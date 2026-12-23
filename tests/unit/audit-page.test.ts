import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  citedUnitHtml,
  contentHtml,
  linkAndAltText,
  naverHeaderLabels,
  pageText,
  youtubeDescription,
} from '../../src/analysis/audit/html.ts';
import {
  contentHash,
  imageEdges,
  isScriptRendered,
  isStale,
  pageLanguage,
  pageType,
  publishDate,
  visibleChars,
} from '../../src/analysis/audit/page-meta.ts';

const NAVER_POST = readFileSync('fixtures/pages/audit/naver-shopping-connect.html', 'utf8');

describe('page text extraction', () => {
  it('reads the post body only: no header label, link preview or comments', () => {
    const text = pageText(contentHtml(NAVER_POST));
    expect(text).toContain('독립 스프링이라');
    expect(text).not.toContain('쇼핑 커넥트');
    expect(text).not.toContain('미리보기');
    expect(text).not.toContain('댓글');
  });

  it('keeps block boundaries as line breaks', () => {
    expect(pageText('<p>첫 문단</p><p>둘째&nbsp;문단</p>').split('\n').filter(Boolean)).toEqual([
      '첫 문단',
      '둘째 문단',
    ]);
  });

  it('drops site chrome', () => {
    expect(pageText('<nav>메뉴</nav><p>본문</p><footer>저작권</footer>').trim()).toBe('본문');
  });

  it('returns the whole page when no body marker is known', () => {
    expect(contentHtml('<p>그냥 페이지</p>')).toBe('<p>그냥 페이지</p>');
  });

  it('reads Naver header labels', () => {
    expect(naverHeaderLabels(NAVER_POST)).toBe(
      '이 글에는 쇼핑 커넥트 상품이 포함되어 있으며, 상품 판매 시 크리에이터는 수수료를 받습니다.',
    );
    expect(naverHeaderLabels('<div class="se-main-container"></div>')).toBe('');
  });

  it('reads a YouTube description from inline JSON', () => {
    expect(youtubeDescription('{"shortDescription":"협찬 영상입니다\\n링크"}')).toBe(
      '협찬 영상입니다\n링크',
    );
    expect(youtubeDescription('<html></html>')).toBe('');
  });

  it('takes the cited answer of a Naver Q&A thread', () => {
    const html = '<div id="answer_1">첫 답변 쿠팡 파트너스</div><div id="answer_2">둘째 답변</div>';
    expect(citedUnitHtml('https://kin.naver.com/qna/detail.naver?d1id=1&answerNo=2', html)).toBe(
      'id="answer_2">둘째 답변</div>',
    );
    expect(citedUnitHtml('https://kin.naver.com/qna/detail.naver?d1id=1', html)).toBe(html);
    expect(citedUnitHtml('https://blog.naver.com/x/1', html)).toBe(html);
    expect(citedUnitHtml('not a url', html)).toBe(html);
  });

  it('lists link targets and alt texts', () => {
    expect(
      linkAndAltText('<a href="https://a.example">x</a><img data-src="b.png" alt="배너">'),
    ).toBe('https://a.example\nb.png\n배너');
  });
});

describe('pageType', () => {
  it('reads the host first', () => {
    expect(pageType('blog.naver.com', 'media', null)).toBe('blog');
    expect(pageType('m.cafe.naver.com', null, null)).toBe('community');
    expect(pageType('youtube.com', null, null)).toBe('video');
  });

  it('finds a blog engine on its own domain', () => {
    expect(pageType('sample.example', 'media', '<div class="tt_article_useless_p_margin">')).toBe(
      'blog',
    );
    const wordpress =
      '<link href="/wp-content/x.css"><meta property="og:type" content="article"><a href="/2026/11/post">';
    expect(pageType('sample.example', null, wordpress)).toBe('blog');
    expect(pageType('sample.example', null, '<link href="/wp-content/x.css">')).toBe('other');
  });

  it('falls back to the GenRank domain type', () => {
    expect(pageType('news.example', 'media', null)).toBe('media');
    expect(pageType('gov.example', 'public', null)).toBe('official');
    expect(pageType('shop.example', 'shopping', null)).toBe('shopping');
    expect(pageType('x.example', 'unknown', null)).toBe('other');
    expect(pageType('x.example', null, null)).toBe('other');
  });
});

describe('publish date and stale', () => {
  it('reads metadata dates and Naver date classes', () => {
    expect(
      publishDate('<meta property="article:published_time" content="2025-03-04T10:00:00+09:00">'),
    ).toBe('2025-03-04');
    expect(publishDate('{"datePublished": "2024-01-02"}')).toBe('2024-01-02');
    expect(publishDate('<span class="se_publishDate pcol2">2023. 7. 9. 10:00</span>')).toBe(
      '2023-07-09',
    );
    expect(publishDate('<p>날짜 없음</p>')).toBeNull();
  });

  it('is stale only before the day two years ahead of the week', () => {
    expect(isStale('2024-12-19', '2026-12-20')).toBe(true);
    expect(isStale('2024-12-20', '2026-12-20')).toBe(false);
    expect(isStale(null, '2026-12-20')).toBe(false);
  });
});

describe('readability', () => {
  it('treats fewer than 200 visible characters as script-rendered', () => {
    expect(visibleChars(' 가 나\n다 ')).toBe(3);
    expect(isScriptRendered(199)).toBe(true);
    expect(isScriptRendered(200)).toBe(false);
  });

  it('tells Korean text from other text', () => {
    expect(pageLanguage('샘플 Hybrid 매트리스는 Memory Foam 층이 두껍습니다.\n'.repeat(8))).toBe(
      'ko',
    );
    expect(
      pageLanguage('The best hybrid mattress of 2026, reviewed by our team. 메뉴\n'.repeat(5)),
    ).toBe('other');
    expect(pageLanguage('12345 !!! '.repeat(30))).toBe('other');
  });

  it('stores no language for a script-rendered page', () => {
    expect(pageLanguage('The best hybrid mattress of 2026.')).toBeNull();
    expect(pageLanguage('')).toBeNull();
  });

  it('reads the language of the body text, not of code or a hidden option list', () => {
    const korean =
      '<p>라텍스 매트리스는 통기성이 좋아 여름에도 덥지 않게 쓸 수 있습니다.</p>'.repeat(12);
    const code = 'var timer = setInterval(function () { updateClock(); }, 1000);\n'.repeat(40);
    const options = '<option value="GH">SHIPPING TO : 가나(GHANA)</option>'.repeat(60);
    // The script holds a body marker in a string, which used to start the body slice inside it.
    const html = `<html><body><script>var frame = '<article class="x">'; ${code}</script>${korean}<select>${options}</select></body></html>`;
    const text = pageText(contentHtml(html));
    expect(text).not.toContain('setInterval');
    expect(text).not.toContain('SHIPPING');
    expect(pageLanguage(text)).toBe('ko');
  });

  it('hashes normalized text', () => {
    expect(contentHash('가 나\n다')).toBe(contentHash('  가  나 다 '));
    expect(contentHash('가나다')).not.toBe(contentHash('가 나 다'));
    expect(contentHash('x')).toMatch(/^[0-9a-f]{40}$/);
  });
});

describe('imageEdges', () => {
  const text = `<p>${'본문 글자 '.repeat(60)}</p>`;

  it('finds a banner-shaped image at the top', () => {
    const edges = imageEdges(`<img src="b.png" width="900" height="200">${text}`);
    expect(edges).toEqual({ opensWithImage: true, endsWithImage: false, bannerShapedAtEdge: true });
  });

  it('finds a Naver sticker at the end', () => {
    const edges = imageEdges(`${text}<img class="se-sticker-image" src="s.png">`);
    expect(edges.endsWithImage).toBe(true);
    expect(edges.bannerShapedAtEdge).toBe(true);
  });

  it('does not count a photo, an icon or an image in the middle', () => {
    expect(imageEdges(`<img src="p.jpg" width="800" height="600">${text}`).bannerShapedAtEdge).toBe(
      false,
    );
    expect(imageEdges(`<img src="icon.png" width="900" height="200">${text}`).opensWithImage).toBe(
      false,
    );
    const middle = imageEdges(`${text}<img src="b.png" width="900" height="200">${text}`);
    expect(middle).toEqual({
      opensWithImage: false,
      endsWithImage: false,
      bannerShapedAtEdge: false,
    });
  });
});
