import { describe, expect, it } from 'vitest';
import { getAudit } from '../../src/components/audit-data.ts';
import { getSite } from '../../src/components/site-data.ts';
import type { FactsLine } from '../../src/components/label-view.ts';
import {
  COPIED_CARD_MAX_ROWS,
  allPageMeta,
  questionLabelMeta,
  squareCards,
  type OgCard,
} from '../../src/og/page-meta.ts';
import {
  cardTextArea,
  cardTextBoxes,
  cardTextColumnRight,
  renderOgPng,
  type CardShape,
} from '../../src/og/render.ts';
import { columnProblems, textProblems, type TextBox } from '../../src/og/text-overlap.ts';

/*
 * Every card the build writes, laid out from the build's own site: the fixture by default, the
 * real-data site when DATA_DIR is set (as `astro build` reads it).
 */
const site = getSite();
const audit = getAudit();
// About 550 cards on real data; each layout takes tens of milliseconds.
const ALL_CARDS_TIMEOUT_MS = 300_000;

const AREA = { left: 0, top: 0, right: 300, bottom: 100 };

function box(text: string, left: number, top: number, width = 100, height = 20): TextBox {
  return { text, left, top, width, height };
}

describe('textProblems', () => {
  it('passes text inside the card that touches but does not cross its neighbour', () => {
    expect(textProblems([box('a', 0, 0), box('b', 100.3, 0), box('c', 0, 20)], AREA)).toEqual([]);
  });

  it('flags text past any edge of the card', () => {
    const problems = textProblems(
      [box('bottom', 10, 90), box('right', 250, 10), box('top', 10, -5)],
      AREA,
    );
    expect(problems.map((problem) => problem.text)).toEqual(['bottom', 'right', 'top']);
    expect(problems.every((problem) => problem.kind === 'off_card')).toBe(true);
  });

  it('flags text drawn over other text', () => {
    expect(textProblems([box('a', 0, 0), box('b', 50, 10)], AREA)).toEqual([
      { kind: 'overlap', text: 'a', other: 'b' },
    ]);
  });
});

describe('columnProblems', () => {
  it('flags a word that starts in the text column and runs past its right edge', () => {
    const boxes = [box('fits', 0, 0, 100), box('runs-past', 150, 0, 100), box('label', 230, 0, 50)];
    expect(columnProblems(boxes, 200)).toEqual([{ kind: 'off_column', text: 'runs-past' }]);
  });

  it('passes a word that ends on the edge within a subpixel', () => {
    expect(columnProblems([box('edge', 100, 0, 100.3)], 200)).toEqual([]);
  });
});

const LONG_SUB_NAME = '스크립트로 그리는 페이지라 글을 읽지 못함';

/** A question card whose label has every row the label can draw and long sub-row names. */
function tallLabelCard(): OgCard {
  const label = audit?.questions[0];
  if (label === undefined) throw new Error('the build has no question label');
  const card = questionLabelMeta(label, undefined).card;
  if (card.facts === undefined) throw new Error('a question card always has a label');
  const line = (name: string, isSub = false, percent: number | null = 10): FactsLine => ({
    key: name,
    name,
    count: '최소 12곳',
    percent,
    isZero: false,
    isSub,
  });
  const lines = [
    line('협찬·제휴 표시가 있음'),
    line('추천된 브랜드 쪽 페이지'),
    line('제휴 링크만 있음'),
    line('글자로 된 표시를 찾지 못함'),
    line('열리지 않음'),
    line('확인하지 않음'),
    ...[
      '사이트가 수집을 막음',
      LONG_SUB_NAME,
      LONG_SUB_NAME,
      LONG_SUB_NAME,
      '한국어 페이지가 아님',
    ].map((name) => line(name, true)),
    line('오래된 글'),
    line('인용 페이지와 거의 같은 문장', false, null),
  ];
  return { ...card, facts: { ...card.facts, lines } };
}

describe('a card whose label is taller than the card', () => {
  it.each(['wide', 'square'] as const)('fits its %s card at a tighter setting', async (shape) => {
    const boxes = await cardTextBoxes(tallLabelCard(), shape);
    expect(boxes.filter((box) => box.text === LONG_SUB_NAME)).toHaveLength(3);
    expect(textProblems(boxes, cardTextArea(shape))).toEqual([]);
  });
});

/** A question card from the build with only its title changed. */
function titledCard(title: string): OgCard {
  const label = audit?.questions[0];
  if (label === undefined) throw new Error('the build has no question label');
  return { ...questionLabelMeta(label, undefined).card, title };
}

/** Column problems of the card's body; the header's source line spans the whole card. */
function bodyColumnProblems(card: OgCard, shape: CardShape, boxes: readonly TextBox[]) {
  return columnProblems(
    boxes.filter((box) => !box.text.startsWith('출처:')),
    cardTextColumnRight(card, shape),
  );
}

/** One line of the square card's title at its own size, the largest it is drawn at. */
const SQUARE_TITLE_LINE_PX = 33.18 * 1.2;

describe('a title word wider than the square text column', () => {
  const LONG_WORD = '가나다라마바사아자차카타파';
  const JOINED_BRANDS = '로보락·드리미·에코백스·삼성';

  it.each([
    [LONG_WORD, `${LONG_WORD} 추천해 줘`],
    [JOINED_BRANDS, `${JOINED_BRANDS} 로봇청소기 비교해 줘`],
  ])('breaks "%s" inside the square column instead of stopping the build', async (word, title) => {
    const card = titledCard(title);
    const boxes = await cardTextBoxes(card, 'square');
    const wordBox = boxes.find((box) => box.text === word);
    // Every setting that keeps words whole leaves the word past the column, so only the last,
    // word-breaking one passes; the word then spans more than one title line.
    expect(wordBox?.height).toBeGreaterThan(SQUARE_TITLE_LINE_PX);
    expect(bodyColumnProblems(card, 'square', boxes)).toEqual([]);
    expect(textProblems(boxes, cardTextArea('square'))).toEqual([]);
    await expect(renderOgPng(card, 'square')).resolves.toBeInstanceOf(Buffer);
  });

  it('keeps the joined brand names whole on the wide card', async () => {
    const card = titledCard(`${JOINED_BRANDS} 로봇청소기 비교해 줘`);
    const boxes = await cardTextBoxes(card, 'wide');
    const wordBox = boxes.find((box) => box.text === JOINED_BRANDS);
    expect(wordBox?.height).toBeLessThan(SQUARE_TITLE_LINE_PX);
    expect(bodyColumnProblems(card, 'wide', boxes)).toEqual([]);
  });
});

describe('the kicker of a question in a long-named category', () => {
  it('keeps the date and its 주 on one line of the square card', async () => {
    const label = audit?.questions[0];
    if (label === undefined) throw new Error('the build has no question label');
    const card = questionLabelMeta(label, { nameKo: '음식 배달 및 밀키트' }).card;
    const boxes = await cardTextBoxes(card, 'square');
    const date = boxes.find((box) => /^\d{4}년\u00a0\d+월\u00a0\d+일\u00a0주$/u.test(box.text));
    const separatorRun = boxes.find((box) => box.text === '질문 ·');
    expect(boxes.some((box) => box.text === '주' || box.text === '·')).toBe(false);
    // Too long for one line here, so the date wraps whole under the category.
    expect(date?.top).toBeGreaterThan(separatorRun?.top ?? Infinity);
    expect(date?.height).toBe(separatorRun?.height);
  });
});

describe('the /copied/ square card at its row cap', () => {
  it('fits a full pairs label of long questions under long leads', async () => {
    const copied = squareCards(site, audit).at(-1)?.card;
    if (copied === undefined) throw new Error('the build has no /copied/ square card');
    const question = '아이랑 같이 쓰기 좋은 저자극 대용량 세탁세제는 어떤 브랜드가 좋아요?';
    const card: OgCard = {
      ...copied,
      leads: [
        '질문 12개에서 최소 125쌍을 찾았어요.',
        `가장 비슷한 쌍은 「${question.slice(0, 30)}」 질문에서 나왔어요(유사도 0.99, 1이면 같은 문장).`,
      ],
      pairTable: {
        totalNote: '거의 같은 문장',
        total: '최소 125쌍',
        rows: Array.from({ length: COPIED_CARD_MAX_ROWS }, () => ({
          question,
          value: '최소 88쌍 · 0.99',
        })),
        note: '유사도는 자체 계산이에요. 1이면 두 문장이 글자까지 같아요.',
      },
    };
    const boxes = await cardTextBoxes(card, 'square');
    expect(textProblems(boxes, cardTextArea('square'))).toEqual([]);
  });
});

describe('a card whose text fits at no setting', () => {
  it.each(['wide', 'square'] as const)(
    'stops the build instead of drawing a clipped %s card',
    async (shape) => {
      const card = tallLabelCard();
      if (card.facts === undefined) throw new Error('a question card always has a label');
      const lines = Array.from({ length: 4 }, () => card.facts?.lines ?? []).flat();
      const overfull = { ...card, facts: { ...card.facts, lines } };
      await expect(cardTextBoxes(overfull, shape)).rejects.toThrow(/does not fit at any setting/u);
      await expect(renderOgPng(overfull, shape)).rejects.toThrow(/does not fit at any setting/u);
    },
  );
});

describe('every share card of the build', () => {
  const cards: { name: string; card: OgCard; shape: CardShape }[] = [
    ...allPageMeta(site, audit).map((meta) => ({
      name: meta.imagePath,
      card: meta.card,
      shape: 'wide' as const,
    })),
    ...squareCards(site, audit).map((entry) => ({
      name: entry.imagePath,
      card: entry.card,
      shape: 'square' as const,
    })),
  ];

  it('covers every page kind in both shapes', () => {
    const names = cards.map((entry) => entry.name);
    expect(names).toContain('/og/index.png');
    expect(names).toContain('/og/about.png');
    expect(names).toContain('/og/status.png');
    expect(names).toContain('/og/changes.png');
    expect(names).toContain('/og/copied.png');
    expect(names).toContain('/og/copied.square.png');
    expect(names.some((name) => name.startsWith('/og/c/'))).toBe(true);
    expect(
      names.some((name) => /^\/og\/q\/[^/]+\.png$/u.test(name) && !name.includes('.square')),
    ).toBe(true);
    expect(names.some((name) => name.endsWith('.square.png'))).toBe(true);
    expect(names.some((name) => name.startsWith('/og/b/'))).toBe(true);
  });

  it(
    'keeps all text on the card and off other text',
    async () => {
      const failures: string[] = [];
      for (const { name, card, shape } of cards) {
        // A card that fits nowhere throws; collect it with the others so one run lists them all.
        const boxes = await cardTextBoxes(card, shape).catch((error: unknown) => {
          failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
          return null;
        });
        if (boxes === null) continue;
        if (boxes.length === 0) failures.push(`${name}: no text laid out`);
        for (const problem of textProblems(boxes, cardTextArea(shape))) {
          failures.push(
            `${name}: ${problem.kind} "${problem.text}"${problem.other === undefined ? '' : ` / "${problem.other}"`}`,
          );
        }
      }
      expect(failures).toEqual([]);
    },
    ALL_CARDS_TIMEOUT_MS,
  );
});
