import { describe, expect, it } from 'vitest';
import { loadDerivedSite } from '../../src/contracts/load-derived-site.ts';
import type {
  BrandPageClass,
  BrandSupportCounts,
  BrandSupportPage,
  QuestionLabel,
} from '../../src/contracts/types.ts';
import { groupBlocks, openGroupCount, sentenceBlocks } from '../../src/components/answer-view.ts';
import { floorCount } from '../../src/components/label-copy.ts';
import { toDoSteps } from '../../src/components/landing-result.ts';
import { MAX_URL_LENGTH } from '../../src/components/page-seen.ts';
import { MAX_PICKED_BRANDS, hashFor, pickedFromHash } from '../../src/components/question-pick.ts';
import {
  BRAND_STEP_WHAT,
  FLAG_DISCLAIMER,
  NO_LABEL_CAUTION,
  SHOWN_BRAND_PAGES,
  brandFilterUrls,
  brandLines,
  changeEditionsLine,
  defaultBrands,
  defaultBrandsNote,
  hasSeenButton,
  hasSeenButtons,
  noChangeLine,
  questionChange,
  rivalStepLines,
  toDoCount,
  toDoList,
  toggleStepCopy,
} from '../../src/components/question-top.ts';

const site = loadDerivedSite('fixtures/snapshot/site-derived.json');
const questions: QuestionLabel[] = site.audit?.questions ?? [];
const noSitePath = (): null => null;

describe('floor counts', () => {
  it('says "최소" for a count above zero and writes a zero plain', () => {
    expect(floorCount(0, '곳')).toBe('0곳');
    expect(floorCount(3, '쌍')).toBe('최소 3쌍');
  });
});

describe('결제 전에 할 일', () => {
  it('has as many steps as the landing button counts, for every question', () => {
    for (const label of questions) {
      const steps = toDoList(label);
      expect(steps.length, label.questionSlug).toBe(toDoSteps(label));
      expect(toDoCount(label)).toBe(steps.length);
      expect(steps.at(-1)?.kind).toBe('closing');
    }
  });

  it('keeps the contract order of the lead steps after the brand step', () => {
    for (const label of questions) {
      const order = label.beforePaying
        .map((item) => item.kind)
        .filter((kind, index, all) => kind !== 'copy_question' && all.indexOf(kind) === index)
        .filter((kind) =>
          ['rival_page', 'toggle', 'disclosed_pair', 'most_cited_pages'].includes(kind),
        );
      const kinds = toDoList(label)
        .map((step) => step.kind)
        .filter((kind) => kind !== 'closing' && kind !== 'brand_pages');
      expect([...new Set(kinds)]).toEqual(order);
    }
  });

  it('lists each re-ask destination once and carries the question text only', () => {
    for (const label of questions) {
      const closing = toDoList(label).at(-1);
      if (closing?.kind !== 'closing') throw new Error('no closing step');
      const urls = closing.reAsk.map((link) => link.url);
      expect(new Set(urls).size).toBe(urls.length);
      expect(closing.questionText).toBe(label.questionText);
    }
  });
});

describe("the '협찬 빼고 보기' step", () => {
  const STRIKE = /줄을 [그긋]|줄이 그/u;
  const FOLD = '접';

  it('only folds pages when nothing is struck, and says no sentence is struck', () => {
    const copy = toggleStepCopy({ sentences: 0, answers: 0, pages: 3 });
    expect(copy.what).toContain('이 질문의 인용 페이지 가운데 협찬·제휴 표시를 찾은 3곳을');
    expect(copy.what).not.toContain('답변마다');
    expect(copy.what).toContain('줄을 긋는 문장이 없어요');
    expect(copy.off).toBe('꺼짐 · 켜면 아래 인용 페이지 목록에서 표시를 찾은 3곳이 접혀요');
    expect(copy.on).toBe('켜짐 · 아래 인용 페이지 목록에서 표시를 찾은 3곳을 접었어요');
    expect(copy.off).not.toMatch(STRIKE);
    expect(copy.on).not.toMatch(STRIKE);
  });

  it('names whole answers, not near-identical sentences, when only answers are struck', () => {
    const copy = toggleStepCopy({ sentences: 0, answers: 2, pages: 0 });
    expect(copy.what).toBe(
      '인용한 페이지가 모두 협찬·제휴 표시가 있는 답변 2개 전체에 줄을 긋고 답변을 다시 읽어 보세요.',
    );
    expect(copy.what).not.toContain('거의 같은');
    expect(copy.off).toBe('꺼짐 · 켜면 아래 답변 2개 전체에 줄이 그어져요');
    expect(copy.on).toBe('켜짐 · 아래 답변 2개 전체에 줄을 그었어요');
  });

  it('names the near-identical sentences when only sentences are struck', () => {
    const copy = toggleStepCopy({ sentences: 1, answers: 0, pages: 0 });
    expect(copy.what).toBe(
      '표시가 있는 페이지와 거의 같은 문장 1개에 줄을 긋고 답변을 다시 읽어 보세요.',
    );
    expect(copy.on).toBe('켜짐 · 아래 답변 문장 1개에 줄을 그었어요');
    expect(copy.off).not.toContain(FOLD);
  });

  it('names sentences and folded pages together', () => {
    const copy = toggleStepCopy({ sentences: 2, answers: 0, pages: 1 });
    expect(copy.what).toContain('거의 같은 문장 2개에 줄을 긋고');
    expect(copy.what).toContain('표시를 찾은 1곳을 접은 뒤');
    expect(copy.off).toBe(
      '꺼짐 · 켜면 아래 답변 문장 2개에 줄이 그어지고 표시를 찾은 인용 페이지 1곳이 접혀요',
    );
    expect(copy.on).toBe(
      '켜짐 · 아래 답변 문장 2개에 줄을 긋고 표시를 찾은 인용 페이지 1곳을 접었어요',
    );
  });

  it('names answers and folded pages together', () => {
    const copy = toggleStepCopy({ sentences: 0, answers: 1, pages: 2 });
    expect(copy.what).toContain('답변 1개 전체에 줄을 긋고');
    expect(copy.what).not.toContain('거의 같은');
    expect(copy.on).toBe(
      '켜짐 · 아래 답변 1개 전체에 줄을 긋고 표시를 찾은 인용 페이지 2곳을 접었어요',
    );
  });

  it('names answers struck whole apart from sentences in the other answers', () => {
    const copy = toggleStepCopy({ sentences: 1, answers: 1, pages: 0 });
    expect(copy.what).toContain(
      '답변 1개 전체와 다른 답변에서 표시가 있는 페이지와 거의 같은 문장 1개',
    );
    expect(copy.on).toBe('켜짐 · 아래 답변 1개 전체와 다른 답변의 문장 1개에 줄을 그었어요');
  });

  it('names all three when the switch does all three', () => {
    const copy = toggleStepCopy({ sentences: 1, answers: 1, pages: 2 });
    expect(copy.off).toBe(
      '꺼짐 · 켜면 아래 답변 1개 전체와 다른 답변의 문장 1개에 줄이 그어지고 표시를 찾은 인용 페이지 2곳이 접혀요',
    );
    expect(copy.on).toContain('2곳을 접었어요');
  });

  it('gives every question with the step its own copy from its effect', () => {
    for (const label of questions) {
      for (const step of toDoList(label)) {
        if (step.kind !== 'toggle') continue;
        expect(step.copy).toEqual(toggleStepCopy(label.toggleEffect));
        const strikes = label.toggleEffect.sentences + label.toggleEffect.answers > 0;
        expect(STRIKE.test(step.copy.on), label.questionSlug).toBe(strikes);
      }
    }
  });
});

describe('the rival-page step', () => {
  it('keeps the flagged sentence to read pages and puts unread pages aside', () => {
    const [line] = rivalStepLines([{ name: '포근침대', named: 2, notRead: 3 }]);
    expect(line).toBe(
      '읽은 인용 페이지 가운데 포근침대 이름이 나온 2곳 모두 협찬·제휴 표시가 있거나 그 브랜드 쪽 페이지였어요 (읽지 못한 3곳 제외).',
    );
  });

  it('leaves the unread note out when every page was read', () => {
    expect(rivalStepLines([{ name: '포근침대', named: 2, notRead: 0 }])).toEqual([
      '읽은 인용 페이지 가운데 포근침대 이름이 나온 2곳 모두 협찬·제휴 표시가 있거나 그 브랜드 쪽 페이지였어요.',
    ]);
  });

  it('carries the counts of the brand rows it was picked for', () => {
    for (const label of questions) {
      for (const step of toDoList(label)) {
        if (step.kind !== 'rival_page') continue;
        expect(step.flagged.length, label.questionSlug).toBeGreaterThan(0);
        for (const brand of step.flagged) {
          const support = label.brandSupport.find((item) => item.nameKo === brand.name);
          expect(support?.counts.named).toBe(brand.named);
          expect(support?.counts.notRead).toBe(brand.notRead);
        }
      }
    }
  });
});

describe('brand lines', () => {
  it('puts the flagged sentence and its reason only on rows where every naming page is disclosed or own', () => {
    for (const label of questions) {
      const lines = brandLines(label, noSitePath);
      expect(lines).toHaveLength(label.brandSupport.length);
      label.brandSupport.forEach((brand, index) => {
        const line = lines[index];
        expect(line?.flag !== null, brand.nameKo).toBe(brand.allNamingPagesDisclosedOrOwn);
        if (brand.counts.named === 0) {
          expect(line?.countLine).toBe(
            '읽은 인용 페이지 가운데 이 브랜드 이름이 나온 곳을 찾지 못했어요',
          );
        } else {
          expect(line?.countLine).toMatch(/^이름이 나온 읽은 인용 페이지 최소 [1-9]\d*곳/);
          expect(line?.countLine).toContain(
            `글자로 된 표시를 못 찾은 곳 ${String(brand.counts.noTextLabel)}`,
          );
        }
        expect(line?.countLine).not.toMatch(/0곳 중 0곳|못 찾은 곳 최소/);
        expect(line?.countLine).not.toContain('읽지 못');
      });
    }
    expect(FLAG_DISCLAIMER).toContain('협찬이라는 뜻은 아니에요');
  });

  it('keeps the keys unique and opens with the two brands the most AI services named', () => {
    for (const label of questions) {
      const lines = brandLines(label, noSitePath);
      expect(new Set(lines.map((line) => line.key)).size).toBe(lines.length);
      const { shown, rest } = defaultBrands(lines);
      expect(shown.length).toBe(Math.min(2, lines.length));
      expect(shown.length + rest.length).toBe(lines.length);
      const most = Math.max(0, ...rest.map((line) => line.namedBy.length));
      for (const line of shown) expect(line.namedBy.length).toBeGreaterThanOrEqual(most);
    }
  });

  it('says "두 브랜드" only when no hidden brand ties the shown ones', () => {
    const named = (count: number) => ({ namedBy: Array.from({ length: count }, String) });
    const clear = defaultBrandsNote({ shown: [named(6), named(5)], rest: [named(4)] });
    expect(clear.script).toBe('AI 서비스가 가장 많이 말한 두 브랜드예요. 위에서 고르면 바뀌어요.');
    expect(clear.noscript).toContain('나머지 브랜드는 아래 펼치기에 있어요');
    const tied = defaultBrandsNote({ shown: [named(6), named(6)], rest: [named(6)] });
    expect(tied.script).toBe(
      'AI 서비스가 가장 많이 말한 브랜드 가운데 두 곳이에요. 위에서 고르면 바뀌어요.',
    );
    expect(tied.noscript).not.toContain('두 브랜드예요');
  });
});

describe('the pages under each brand and step 1', () => {
  const page = (url: string, pageClass: BrandPageClass): BrandSupportPage => ({
    url,
    pageClass,
    namedInDisclosure: null,
  });
  const counts = (over: Partial<BrandSupportCounts>): BrandSupportCounts => ({
    named: 0,
    disclosed: 0,
    own: 0,
    otherBrand: 0,
    noTextLabel: 0,
    notRead: 0,
    ...over,
  });
  const base = questions.find((label) => label.brandSupport.length > 0);
  if (base === undefined) throw new Error('the fixture has no brand');
  const lineOf = (brand: QuestionLabel['brandSupport'][number], sources = base.sources) => {
    const line = brandLines({ ...base, brandSupport: [brand], sources }, noSitePath)[0];
    if (line === undefined) throw new Error('no line');
    return line;
  };
  const brandWith = (
    over: Partial<BrandSupportCounts>,
    pages: BrandSupportPage[],
  ): QuestionLabel['brandSupport'][number] => {
    const first = base.brandSupport[0];
    if (first === undefined) throw new Error('no brand');
    return { ...first, nameKo: '포근침대', counts: counts(over), pages };
  };

  it('writes every part of N, K with "최소" and M plain, and lists the M pages', () => {
    const urls = ['https://a.example/1', 'https://a.example/2', 'https://a.example/3'];
    const line = lineOf(
      brandWith({ named: 6, disclosed: 1, own: 2, noTextLabel: 3, notRead: 2 }, [
        page('https://a.example/d', 'disclosed'),
        page('https://a.example/o1', 'own'),
        page('https://a.example/o2', 'own'),
        ...urls.map((url) => page(url, 'no_text_label')),
        page('https://a.example/u', 'not_read'),
      ]),
    );
    expect(line.countLine).toBe(
      '이름이 나온 읽은 인용 페이지 최소 6곳 · 협찬·제휴 표시 있음 최소 1 · 이 브랜드 쪽 2 · 글자로 된 표시를 못 찾은 곳 3',
    );
    expect(line.unreadLine).toBe('읽지 못해 세지 못한 페이지 2곳 (위 6곳과 따로)');
    expect(line.noLabelPages.shown.map((item) => item.url)).toEqual(urls);
    expect(line.noLabelPages.folded).toEqual([]);
    expect(line.stepLine).toBe('포근침대: 글자로 된 표시를 못 찾은 곳\u00a03');
    expect(brandFilterUrls(line)).toEqual(urls);
    expect(line.filterSaid).toContain('이미지');
  });

  it('decodes entities in the disclosure lines that name the brand, once per line', () => {
    const quoted = (url: string, quote: string): BrandSupportPage => ({
      url,
      pageClass: 'disclosed',
      namedInDisclosure: { rule: 'sponsored', quote },
    });
    const line = lineOf(
      brandWith({ named: 2, disclosed: 2 }, [
        quoted('https://c.example/1', '포근침대&middot;협찬을 받아 작성한 글입니다.'),
        quoted('https://c.example/2', '포근침대·협찬을 받아 작성한 글입니다.'),
      ]),
    );
    expect(line.namedInDisclosure).toEqual(['포근침대·협찬을 받아 작성한 글입니다.']);
  });

  it('shows three pages and folds the rest, titled from the sources or by address', () => {
    const urls = Array.from({ length: 5 }, (_, index) => `https://b.example/p${String(index)}`);
    const titled = base.sources[0];
    if (titled === undefined) throw new Error('no source');
    const sources = [{ ...titled, url: urls[0] ?? '', title: '긴 제목', domain: 'b.example' }];
    const line = lineOf(
      brandWith(
        { named: 5, noTextLabel: 5 },
        urls.map((url) => page(url, 'no_text_label')),
      ),
      sources,
    );
    expect(line.noLabelPages.shown).toHaveLength(SHOWN_BRAND_PAGES);
    expect(line.noLabelPages.folded).toHaveLength(5 - SHOWN_BRAND_PAGES);
    expect(line.noLabelPages.shown[0]).toEqual({
      url: urls[0],
      title: '긴 제목',
      domain: 'b.example',
    });
    expect(line.noLabelPages.shown[1]?.title).toContain('b.example');
  });

  it('never writes "0곳 중 0곳": N = 0 says no read page named the brand, unread aside', () => {
    const line = lineOf(brandWith({ notRead: 7 }, [page('https://a.example/u', 'not_read')]));
    expect(line.countLine).toBe('읽은 인용 페이지 가운데 이 브랜드 이름이 나온 곳을 찾지 못했어요');
    expect(line.unreadLine).toBe('읽지 못해 세지 못한 페이지 7곳');
    expect(line.stepLine).toBe(
      '포근침대: 읽은 인용 페이지 가운데 이 브랜드 이름이 나온 곳을 찾지 못했어요',
    );
    expect(brandFilterUrls(line)).toBeNull();
  });

  it('matches each fixture brand: M pages are its no-label count, all among the clean sources', () => {
    for (const label of questions) {
      const clean = new Set(
        label.beforePaying.flatMap((item) =>
          item.kind === 'no_disclosure_sources' ? item.urls : [],
        ),
      );
      for (const line of brandLines(label, noSitePath)) {
        const urls = brandFilterUrls(line) ?? [];
        expect(urls).toHaveLength(line.counts.noTextLabel);
        for (const url of urls) expect(clean.has(url), url).toBe(true);
      }
    }
  });

  it('gives the check-record buttons only to web pages whose URL fits the stored record', () => {
    const fits = `https://b.example/${'x'.repeat(MAX_URL_LENGTH - 'https://b.example/'.length)}`;
    expect(fits).toHaveLength(MAX_URL_LENGTH);
    expect(hasSeenButton(fits)).toBe(true);
    expect(hasSeenButton(`${fits}y`)).toBe(false);
    expect(hasSeenButton('android-app://com.example')).toBe(false);
    expect(hasSeenButton('not a url')).toBe(false);
  });

  it('finds the check-record buttons in any brand row, open or folded, and none without a web page', () => {
    const link = (url: string): { url: string; title: string; domain: string } => ({
      url,
      title: url,
      domain: 'b.example',
    });
    const rows = (shown: string[], folded: string[] = []) => ({
      noLabelPages: { shown: shown.map(link), folded: folded.map(link) },
    });
    expect(hasSeenButtons([])).toBe(false);
    expect(hasSeenButtons([rows([]), rows(['android-app://com.example'])])).toBe(false);
    expect(hasSeenButtons([rows([`https://b.example/${'x'.repeat(MAX_URL_LENGTH)}`])])).toBe(false);
    expect(hasSeenButtons([rows([]), rows([], ['https://b.example/p'])])).toBe(true);
    expect(hasSeenButtons([rows(['https://b.example/p'])])).toBe(true);
  });

  it('opens the list with the brand step when a brand has a page with no text label found', () => {
    for (const label of questions) {
      const steps = toDoList(label);
      const hasPage = label.brandSupport.some((brand) => brand.counts.noTextLabel > 0);
      expect(steps[0]?.kind === 'brand_pages', label.questionSlug).toBe(hasPage);
    }
  });

  it('drops the brand step and its count when every brand has M = 0', () => {
    const noPages = brandWith({ named: 4, disclosed: 2, own: 2 }, [
      page('https://a.example/d1', 'disclosed'),
      page('https://a.example/d2', 'disclosed'),
      page('https://a.example/o1', 'own'),
      page('https://a.example/o2', 'own'),
    ]);
    const label = { ...base, brandSupport: [noPages, { ...noPages, entityId: 'other' }] };
    expect(toDoList(label).map((step) => step.kind)).not.toContain('brand_pages');
    expect(toDoCount(label)).toBe(toDoList(label).length);
    const withPage = brandWith({ named: 1, noTextLabel: 1 }, [
      page('https://a.example/m', 'no_text_label'),
    ]);
    expect(toDoCount({ ...label, brandSupport: [noPages, withPage] })).toBe(toDoCount(label) + 1);
  });

  it('claims no page in step 1, which may stand over brands with none', () => {
    expect(BRAND_STEP_WHAT).toContain('못 찾은 곳이 있으면');
    expect(BRAND_STEP_WHAT).not.toContain('그 페이지가 있어요');
  });

  it('states counts only: no word that orders the brands', () => {
    const ordering = /더 (많은|적은|깨끗|낫|좋)|앞서|깨끗한|근거가 많은 쪽|추천해요/u;
    const texts = [BRAND_STEP_WHAT, NO_LABEL_CAUTION];
    for (const label of questions) {
      const note = defaultBrandsNote(defaultBrands(brandLines(label, noSitePath)));
      texts.push(note.script, note.noscript);
    }
    for (const label of questions) {
      for (const line of brandLines(label, noSitePath)) {
        texts.push(line.countLine, line.stepLine, line.filterSaid);
      }
    }
    for (const text of texts) expect(text).not.toMatch(ordering);
    expect(BRAND_STEP_WHAT).toContain(NO_LABEL_CAUTION);
    expect(NO_LABEL_CAUTION).toBe('표시를 못 찾았다고 협찬이 없었다는 뜻은 아니에요.');
  });
});

describe('the brand choice in the hash', () => {
  const keys = ['aaaa1111', 'bbbb2222', 'cccc3333'];

  it('reads known keys only, at most two, and survives a broken escape', () => {
    expect(pickedFromHash('#b=aaaa1111,zzzz', keys)).toEqual(['aaaa1111']);
    expect(pickedFromHash('#b=aaaa1111,bbbb2222,cccc3333', keys)).toHaveLength(MAX_PICKED_BRANDS);
    expect(pickedFromHash('#b=%E0', keys)).toEqual([]);
    expect(pickedFromHash('#answers', keys)).toEqual([]);
  });

  it('writes a hash that reads back the same', () => {
    const picked = ['bbbb2222', 'aaaa1111'];
    expect(pickedFromHash(hashFor(picked), keys)).toEqual(picked);
    expect(hashFor([])).toBe('');
  });
});

describe('the per-question change', () => {
  it('names both editions and is absent without a previous edition', () => {
    const label = questions.find((item) => item.previous !== null);
    if (label === undefined) throw new Error('fixture has no previous edition');
    const change = questionChange(label, undefined, '2026-12-20');
    expect(change?.rows.map((row) => row.key)).toEqual([
      'disclosedPages',
      'answersCitingDisclosed',
      'pairs',
    ]);
    expect(change?.summary).toMatch(/\d+월 \d+일 → \d+월 \d+일 에디션/);
    expect(questionChange({ ...label, previous: null }, undefined, '2026-12-20')).toBeNull();
  });

  it('names the next edition under the rows, and none on the final edition', () => {
    const label = questions.find((item) => item.previous !== null);
    if (label === undefined) throw new Error('fixture has no previous edition');
    const change = questionChange(label, undefined, '2026-12-20');
    if (change === null) throw new Error('fixture label has no change');
    expect(changeEditionsLine(change)).toMatch(
      /^\d+월 \d+일 에디션과 \d+월 \d+일 에디션 · 다음 에디션 12월 20일$/,
    );
    const final = questionChange(label, undefined, null);
    if (final === null) throw new Error('fixture label has no change');
    expect(changeEditionsLine(final)).toMatch(/^\d+월 \d+일 에디션과 \d+월 \d+일 에디션$/);
  });

  it('says a first record has no previous edition, naming the next one unless it is the final', () => {
    expect(noChangeLine('2026-12-13', '2026-12-20')).toBe(
      '2026년 12월 13일 에디션 · 지난 에디션 기록이 없어요 · 다음 에디션 12월 20일',
    );
    expect(noChangeLine('2026-12-13', null)).toBe(
      '2026년 12월 13일 에디션 · 지난 에디션 기록이 없어요',
    );
  });
});

describe('answer paragraphs and lists', () => {
  it('groups bullet runs into one list and opens a heading with the block after it', () => {
    const groups = groupBlocks(
      sentenceBlocks([
        { text: '예산별 추천' },
        { text: '- 첫째 항목이에요.' },
        { text: '- 둘째 항목이에요.' },
        { text: '이어지는 설명이에요.' },
        { text: '정리' },
        { text: '마지막 문단이에요.' },
      ]),
    );
    expect(groups.map((group) => group.kind)).toEqual(['heading', 'list', 'heading', 'paragraph']);
    const list = groups[1];
    // A sentence after a bullet continues that item, as the answer's own list reads.
    expect(list?.kind === 'list' ? list.blocks.map((block) => block.sentences) : []).toEqual([
      [1],
      [2, 3],
    ]);
    expect(openGroupCount(groups)).toBe(2);
    expect(openGroupCount(groups.slice(1))).toBe(1);
  });
});
