import { describe, expect, it } from 'vitest';
import {
  UnknownMethodologyError,
  continuityNotes,
  methodologyEra,
} from '../../src/analysis/continuity.ts';
import type { ContinuityNote, QuestionSteady, SteadyAnswer } from '../../src/contracts/types.ts';
import { withTopic } from '../../src/components/copy.ts';
import { htmlText } from '../e2e/html-text.ts';
import {
  NOTE_START_VERSION,
  STEADY_KEY,
  STEADY_UNCITED_PAGE,
  plainTitle,
  steadyModelNote,
  steadyPageMeta,
  steadyReadNote,
  steadyPanelNote,
  steadySentence,
  steadySourceNote,
  steadyView,
} from '../../src/components/steady-view.ts';

const WEEKS = [
  '2026-11-01',
  '2026-11-08',
  '2026-11-15',
  '2026-11-22',
  '2026-11-29',
  '2026-12-06',
  '2026-12-13',
  '2026-12-20',
];
const VERSIONS: Record<string, string> = {
  '2026-11-01': '4.2',
  '2026-11-08': '4.2',
  '2026-11-15': '4.3',
  '2026-11-22': '4.3',
  '2026-11-29': '4.3',
  '2026-12-06': '7.0',
  '2026-12-13': '7.1',
  '2026-12-20': '7.2',
};

function shownOf(patch: Partial<SteadyAnswer> = {}): SteadyAnswer {
  return {
    surfaceId: 'serpapi/google-ai-overview',
    brand: { entityId: 'e-tempur', nameKo: '템퍼', genrankUrl: 'https://genrank.com/b/tempur' },
    weeks: WEEKS,
    citations: 71,
    addresses: 58,
    inTwoWeeks: 10,
    inFourWeeks: 1,
    longestPage: {
      url: 'https://needhappymood.tistory.com/5',
      title: '모션베드 브랜드 순위',
      domain: 'needhappymood.tistory.com',
      weeks: ['2026-11-15', '2026-11-29', '2026-12-06', '2026-12-13'],
      labelClass: null,
    },
    notes: ['panel_change', 'entity_merge', 'surface_model_change'],
    modelChangeWeek: null,
    ...patch,
  };
}

function steadyOf(patch: Partial<SteadyAnswer> = {}, qualifying = 1): QuestionSteady {
  return { shown: shownOf(patch), qualifying };
}

/** Every text the block writes for one steady answer. */
function allText(steady: QuestionSteady, ai = '구글 AI 개요'): string {
  const view = steadyView(steady, ai, VERSIONS, []);
  return [
    view.heading,
    view.sentence,
    view.brandRow.count,
    view.brandRow.spoken,
    view.pageRow.count,
    view.pageRow.spoken,
    view.page.meta,
    view.page.readNote ?? '',
    ...view.notes,
    view.sourceNote,
    STEADY_KEY,
  ].join('\n');
}

describe('steady sentence', () => {
  it('writes the spec sentence with both particles', () => {
    expect(steadySentence('구글 AI 개요', '템퍼', steadyOf())).toBe(
      '구글 AI 개요는 8주 내내 템퍼를 먼저 말했어요. 그 8주 동안 인용한 페이지는 주소 기준 58곳이에요. 두 주 이상 인용한 곳은 최소 10곳, 네 주 이상 인용한 곳은 최소 1곳이에요.',
    );
    expect(steadySentence('네이버 AI탭', '배달의민족', steadyOf())).toMatch(
      /^네이버 AI탭은 8주 내내 배달의민족을 먼저 말했어요\./u,
    );
    expect(steadySentence('Claude', 'Helix Midnight Luxe', steadyOf())).toMatch(
      /^Claude는 8주 내내 Helix Midnight Luxe를 /u,
    );
  });

  it('says it found none when no page was cited in two weeks', () => {
    const sentence = steadySentence(
      'ChatGPT',
      '마이리얼트립',
      steadyOf({ inTwoWeeks: 0, inFourWeeks: 0 }),
    );
    expect(sentence).toMatch(/주소 기준 58곳이에요\. 두 주 이상 인용한 곳은 찾지 못했어요\.$/u);
    expect(sentence).not.toMatch(/최소|0곳|네 주/u);
  });

  it('says it found none when no page was cited in four weeks', () => {
    const sentence = steadySentence('ChatGPT', '마이리얼트립', steadyOf({ inFourWeeks: 0 }));
    expect(sentence).toMatch(
      / 두 주 이상 인용한 곳은 최소 10곳이고, 네 주 이상 인용한 곳은 찾지 못했어요\.$/u,
    );
    expect(sentence).not.toMatch(/(?<!\d)0곳/u);
  });

  it("puts '최소' on the two threshold counts and '주소 기준' on the total, nowhere else", () => {
    const sentence = steadySentence('구글 AI 개요', '템퍼', steadyOf());
    expect(sentence.match(/최소/gu)).toHaveLength(2);
    expect(sentence).not.toMatch(/최소 58/u);
    expect(sentence.match(/58곳|10곳|1곳/gu)).toEqual(['58곳', '10곳', '1곳']);
  });

  it('adds the pick rule only when more than one service qualifies', () => {
    expect(steadySentence('Gemini', '팜투어', steadyOf())).not.toContain('보여 줘요');
    expect(steadySentence('Gemini', '팜투어', steadyOf({}, 2))).toMatch(
      / 이 질문에서 이 기준을 채운 AI는 2곳이고, 그중 인용이 가장 많은 한 곳을 보여 줘요\.$/u,
    );
  });

  // Astro escapes these signs in text; the built sentence must still read back as the builder's.
  it('reads back from escaped HTML for a brand with &, quotes or angle brackets', () => {
    for (const brand of ['본죽&비빔밥', 'Print & Fridge', 'Reading&', '"Q" <Lab>', "Joe's"]) {
      const sentence = steadySentence('ChatGPT', brand, steadyOf());
      const escaped = sentence
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
      const built = `<p class="intro" data-steady-sentence>\n    ${escaped}\n  </p>`;
      expect(htmlText(built), brand).toBe(sentence);
    }
    expect(htmlText('<p>&amp;lt;b&amp;gt; &amp;amp;</p>')).toBe('&lt;b&gt; &amp;');
  });
});

describe('steady rows', () => {
  it('fills every brand week and the page weeks, with exact counts and spoken weeks', () => {
    const view = steadyView(steadyOf(), '구글 AI 개요', VERSIONS, []);
    expect(view.brandRow.marks.map((mark) => mark.isOn)).toEqual(Array(8).fill(true));
    expect(view.brandRow.count).toBe('8주 중 8주');
    expect(view.pageRow.marks.filter((mark) => mark.isOn)).toHaveLength(4);
    expect(view.pageRow.marks.map((mark) => mark.week)).toEqual(WEEKS);
    expect(view.pageRow.count).toBe('8주 중 4주 인용');
    expect(view.brandRow.spoken).toMatch(/^주별 기록: 11월 1일 먼저 말함, 11월 8일 먼저 말함, /u);
    expect(view.pageRow.spoken).toMatch(
      /^주별 기록: 11월 1일 인용 없음, 11월 8일 인용 없음, 11월 15일 인용, /u,
    );
    expect(view.firstDate).toBe('11월 1일');
    expect(view.lastDate).toBe('12월 20일');
    expect(view.heading).toBe('같은 질문, 8주 동안의 구글 AI 개요');
    expect(view.headingParts).toEqual(['같은 질문,', '8주 동안의', '구글 AI 개요']);
  });

  it("puts the page's class word on its host line with the edition it was read in", () => {
    const host = 'needhappymood.tistory.com';
    expect(steadyPageMeta(host, null, [])).toBe(`${host} · ${STEADY_UNCITED_PAGE}`);
    expect(steadyPageMeta(host, 'disclosed', [])).toBe(`${host} · 협찬·제휴 표시가 있음`);
    expect(steadyPageMeta(host, 'unreachable', [])).toBe(`${host} · 열리지 않음`);
    const unread = steadyView(steadyOf(), 'ChatGPT', VERSIONS, []);
    expect(unread.page.readNote).toBeNull();
    const disclosed = steadyView(
      steadyOf({ longestPage: { ...shownOf().longestPage, labelClass: 'disclosed' } }),
      'ChatGPT',
      VERSIONS,
      [],
    );
    expect(disclosed.page.isDisclosed).toBe(true);
    expect(disclosed.page.readNote).toBe('표시는 12월 20일 에디션에서 확인');
    expect(disclosed.pageRow.count).toBe('8주 중 4주 인용');
  });

  it("names the brand a brand-side page matched, the block's own or another", () => {
    const url = 'https://kr.bluebottlecoffee.com/';
    const brandSide = steadyOf({
      brand: { entityId: 'e-paul', nameKo: '폴바셋', genrankUrl: 'https://genrank.com/b/paul' },
      longestPage: {
        ...shownOf().longestPage,
        url,
        domain: 'kr.bluebottlecoffee.com',
        labelClass: 'brand_side',
      },
    });
    const source = (brandNames: string[], twinUrls: string[] = []) => ({
      url: twinUrls.length > 0 ? 'https://kr.bluebottlecoffee.com/ko' : url,
      twinUrls,
      brandNames,
    });
    const metaWith = (sources: ReturnType<typeof source>[]): string =>
      steadyView(brandSide, 'ChatGPT', VERSIONS, sources).page.meta;
    expect(metaWith([source(['블루보틀'])])).toBe('kr.bluebottlecoffee.com · 블루보틀 쪽 페이지');
    expect(metaWith([source(['블루보틀'], [url])])).toBe(
      'kr.bluebottlecoffee.com · 블루보틀 쪽 페이지',
    );
    expect(metaWith([source(['폴바셋'])])).toBe('kr.bluebottlecoffee.com · 폴바셋 쪽 페이지');
    expect(metaWith([source([])])).toBe('kr.bluebottlecoffee.com · 추천된 브랜드 쪽 페이지');
    expect(metaWith([])).toBe('kr.bluebottlecoffee.com · 추천된 브랜드 쪽 페이지');
    expect(steadyPageMeta('a.com', 'no_text_label', ['블루보틀'])).toBe(
      'a.com · 글자로 된 표시를 찾지 못함',
    );
  });

  it('says "확인" only after a class read from the page', () => {
    expect(steadyReadNote('no_text_label', '2026-12-20')).toBe('표시는 12월 20일 에디션에서 확인');
    expect(steadyReadNote('not_checked', '2026-12-20')).toBe('12월 20일 에디션 기준');
    const unread = steadyView(
      steadyOf({ longestPage: { ...shownOf().longestPage, labelClass: 'unreachable' } }),
      'ChatGPT',
      VERSIONS,
      [],
    );
    expect(unread.page.readNote).toBe('12월 20일 에디션 기준');
  });

  it('decodes entities in the page title and drops its leading pictographs', () => {
    expect(plainTitle('라프텔&middot;넷플릭스&middot;티빙 비교')).toBe('라프텔·넷플릭스·티빙 비교');
    expect(plainTitle('A &amp; B &#8211; C &#x2F; D &quot;E&quot;')).toBe('A & B – C / D "E"');
    expect(plainTitle('리뷰 & 비교 &unknown; &#0;')).toBe('리뷰 & 비교 &unknown; &#0;');
    expect(plainTitle('✈️ 항공권 싸게 사는 법! 💸 📌 체크')).toBe(
      '항공권 싸게 사는 법! 💸 📌 체크',
    );
    expect(plainTitle('👍🏽 좋은 글')).toBe('좋은 글');
    expect(plainTitle('📌')).toBe('📌');
    const view = steadyView(
      steadyOf({ longestPage: { ...shownOf().longestPage, title: '✈️ A&middot;B' } }),
      'ChatGPT',
      VERSIONS,
      [],
    );
    expect(view.page.title).toBe('A·B');
  });

  it('shows the domain when the page has no title', () => {
    const view = steadyView(
      steadyOf({ longestPage: { ...shownOf().longestPage, title: null } }),
      'ChatGPT',
      VERSIONS,
      [],
    );
    expect(view.page.title).toBe('needhappymood.tistory.com');
  });
});

describe('steady notes', () => {
  it('dates the panel changes from the methodology versions in the window', () => {
    expect(steadyPanelNote(['panel_change', 'entity_merge'], WEEKS, VERSIONS)).toBe(
      '이 8주 사이에 GenRank의 AI 패널이 바뀌었어요(12월 6일 에디션부터 AI 서비스 구성, 12월 13일 에디션부터 브랜드 이름 묶기). 이름이 묶인 브랜드는 같은 브랜드로 셌어요.',
    );
    expect(steadyPanelNote(['panel_change'], WEEKS, {})).toBe(
      '이 8주 사이에 GenRank의 AI 패널이 바뀌었어요(AI 서비스 구성).',
    );
    expect(steadyPanelNote(['surface_model_change'], WEEKS, VERSIONS)).toBeNull();
    expect(steadyPanelNote([], WEEKS, VERSIONS)).toBeNull();
  });

  it("writes the model note from the shown service's change week, not the panel note", () => {
    expect(steadyModelNote('Gemini', '2026-11-15')).toBe(
      'Gemini는 11월 15일 에디션부터 모델 이름이 바뀌었고, 지금 이름으로 묶어 셌어요.',
    );
    expect(steadyModelNote('Gemini', null)).toBeNull();
    const withoutChange = steadyView(steadyOf(), '구글 AI 개요', VERSIONS, []);
    expect(withoutChange.notes.join(' ')).not.toContain('모델 이름');
    const gemini = steadyView(
      steadyOf({ surfaceId: 'google/gemini', modelChangeWeek: '2026-11-15' }),
      'Gemini',
      VERSIONS,
      [],
    );
    expect(gemini.notes.at(-1)).toBe(steadyModelNote('Gemini', '2026-11-15'));
  });

  it('labels the source tail as our calculation over the window', () => {
    expect(steadySourceNote('2026-11-01', '2026-12-20')).toBe(
      '최근 8주(11월 1일~12월 20일) 답변을 센 자체\u00a0계산',
    );
  });
});

describe('steady wording rules', () => {
  const cases: QuestionSteady[] = [
    steadyOf(),
    steadyOf({ inTwoWeeks: 0, inFourWeeks: 0 }, 3),
    steadyOf({ modelChangeWeek: '2026-11-15' }, 2),
  ];

  it('prints no percentage and none of the claims the data cannot support', () => {
    for (const steady of cases) {
      const text = allText(steady);
      expect(text).not.toContain('%');
      expect(text).not.toMatch(/바꿨|바뀐 근거|갈아|탈락|뺐|같은 답변|믿을|넘게|매주 근거/u);
    }
  });

  it('never prints a one-week-only count', () => {
    for (const steady of cases) {
      const text = allText(steady);
      expect(text).not.toMatch(/한 주(에만|만)/u);
      // With no page in two weeks the one-week count is the address total, which is printed.
      const oneWeek = steady.shown.addresses - steady.shown.inTwoWeeks;
      if (oneWeek !== steady.shown.addresses) expect(text).not.toContain(`${String(oneWeek)}곳`);
    }
  });
});

describe('panel note start versions', () => {
  // Every methodology version the continuity table knows, probed through its public reader.
  const knownVersions = Array.from({ length: 21 }, (_, major) =>
    Array.from({ length: 31 }, (__, minor) => `${String(major)}.${String(minor)}`),
  )
    .flat()
    .filter((version) => {
      try {
        methodologyEra(version);
        return true;
      } catch (error) {
        if (error instanceof UnknownMethodologyError) return false;
        throw error;
      }
    });
  const noAliases = { current: [], aliases: {}, modelChangeWeeks: [] };

  /** The versions at which the continuity table starts `note`, from one version to the next. */
  function startsOf(note: ContinuityNote): string[] {
    return knownVersions.slice(1).filter((version, index) => {
      const before = knownVersions[index] ?? '';
      const versions = { '2026-11-29': before, '2026-12-06': version };
      return continuityNotes(['2026-11-29', '2026-12-06'], versions, noAliases).includes(note);
    });
  }

  it('dates each panel note from the version the continuity table starts it at', () => {
    expect(knownVersions.length).toBeGreaterThan(2);
    for (const [note, start] of Object.entries(NOTE_START_VERSION)) {
      expect(startsOf(note as ContinuityNote), note).toEqual([start]);
    }
  });
});

describe('withTopic', () => {
  it('takes 은 after a final consonant and 는 otherwise, 는 after a Latin word', () => {
    expect(withTopic('네이버 AI탭')).toBe('네이버 AI탭은');
    expect(withTopic('구글 AI 개요')).toBe('구글 AI 개요는');
    expect(withTopic('ChatGPT')).toBe('ChatGPT는');
  });
});
