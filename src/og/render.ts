/*
 * Draws one share card at build time: satori lays the card out as SVG with the WOFF files beside
 * this module (satori cannot read WOFF2), and resvg rasterises it. Nothing here ships to the
 * browser. The card follows the site: a serif wordmark and source line over a rule, the page's
 * findings in large bold type with rules between them, and the ingredient label beside them on
 * question and category cards. Wide cards are 1200x630; question pages also get a square one.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import satori from 'satori';
import { IMAGE_LIMIT } from '../components/label-copy.ts';
import {
  LEAD_MAX_CHARS,
  OG_HEIGHT,
  OG_SQUARE,
  OG_WIDTH,
  type OgCard,
  type OgFacts,
  type OgPairTable,
} from './page-meta.ts';
import {
  columnProblems,
  textProblems,
  type TextArea,
  type TextBox,
  type TextProblem,
} from './text-overlap.ts';

export type CardShape = 'wide' | 'square';

// Colours of the share card, kept from the palette that shipped before the phone redesign; the site's
// own tokens are in src/styles/tokens.css.
const PAGE = '#f9fafa';
const INK = '#1b1b1b';
const BODY = '#303030';
const CELL = '#5e5e5e';
const META = '#707070';
const RULE = '#c6c6c6';
const SANS = 'Pretendard';
const SERIF = 'Noto Serif KR';
// Read from the project root, as site-data.ts reads config/: the build bundles this module elsewhere.
const FONT_DIR = 'src/og/fonts';
const SITE_NAME = '협찬 성분표';
const DERIVED_LABEL = '수치는 자체\u00a0계산';
const TITLE_MAX_CHARS = 48;
/** The page's smallest text; a card shown at half size must not go below it. */
const FOOTNOTE_MIN_PX = 13.33;
/** Cards without a label give the title the room the label would take. */
const TITLE_SIZE_ALONE = 47.78;
const CARD_PAD = { top: 19.2, side: 41.47, bottom: 27.65 } as const;
/** Space between the text column and the label. */
const BODY_GAP = 40;

interface Layout {
  width: number;
  height: number;
  /** How the text and the label sit in the card's body: centred, or from the top. */
  align: 'center' | 'flex-start';
  /** Label width; the form's portrait shape at the card's height. */
  labelWidth: number;
  titleSize: number;
  leadSize: number;
  rowSize: number;
  rowPad: number;
  /**
   * Lets a word wider than the text column break inside itself. The title is the question as
   * GenRank wrote it, so a run of joined brand names or a long compound noun can be one word.
   */
  breakWords?: boolean;
}

const LAYOUTS: Readonly<Record<CardShape, Layout>> = {
  wide: {
    width: OG_WIDTH,
    height: OG_HEIGHT,
    align: 'center',
    labelWidth: 356,
    titleSize: 27.65,
    leadSize: 39.81,
    // Shown about 600px wide in a feed, so rows stay near the form's portrait shape and readable.
    rowSize: 17,
    // Eleven one-line rows and the two footnote lines fit; taller labels fall back to DENSER.
    rowPad: 4,
  },
  square: {
    width: OG_SQUARE,
    height: OG_SQUARE,
    // The square label is near the form's 0.69, so it starts at the top instead of floating.
    align: 'flex-start',
    labelWidth: 600,
    titleSize: 33.18,
    leadSize: 39.81,
    rowSize: 26,
    rowPad: 9,
  },
};

type Density = Pick<Layout, 'titleSize' | 'leadSize' | 'rowSize' | 'rowPad'>;

/*
 * Tighter settings tried in order when a card's text does not fit at its shape's own sizes: a
 * question with many not-checked reasons, or a long name that wraps, makes the label taller than
 * the card. Rows never go below the page's smallest text.
 */
const DENSER: Readonly<Record<CardShape, readonly Density[]>> = {
  wide: [
    { titleSize: 27.65, leadSize: 36, rowSize: 15.5, rowPad: 3 },
    { titleSize: 25, leadSize: 32, rowSize: FOOTNOTE_MIN_PX, rowPad: 2 },
  ],
  square: [
    { titleSize: 33.18, leadSize: 36, rowSize: 23, rowPad: 6 },
    { titleSize: 30, leadSize: 32, rowSize: 20, rowPad: 4 },
  ],
};

type Weight = 400 | 700 | 900;

interface Node {
  type: string;
  props: { style?: Record<string, string | number>; children?: (Node | string)[] | string };
}

let cachedFonts: { name: string; data: Buffer; weight: Weight; style: 'normal' }[] | undefined;

function fonts(): NonNullable<typeof cachedFonts> {
  cachedFonts ??= [
    { name: SANS, weight: 400 as const, file: 'Pretendard-Regular.woff' },
    { name: SANS, weight: 700 as const, file: 'Pretendard-Bold.woff' },
    { name: SERIF, weight: 900 as const, file: 'NotoSerifKR-Black.woff' },
  ].map(({ name, weight, file }) => ({
    name,
    data: readFileSync(join(FONT_DIR, file)),
    weight,
    style: 'normal' as const,
  }));
  return cachedFonts;
}

const graphemeSegmenter = new Intl.Segmenter('ko', { granularity: 'grapheme' });

function clip(text: string, max: number): string {
  const parts = Array.from(graphemeSegmenter.segment(text), (part) => part.segment);
  return parts.length <= max ? text : `${parts.slice(0, max - 1).join('')}…`;
}

function box(style: Record<string, string | number>, children: (Node | string)[] | string): Node {
  return { type: 'div', props: { style: { display: 'flex', ...style }, children } };
}

/** The width of a space between Korean words, as a share of the font size. */
const WORD_GAP_EM = 0.28;

/*
 * Text that breaks only between words. satori's keep-all still breaks before a closing mark and
 * between a number and its counter ("매트리스는 / ?", "적어도 2 / 개가"), so each word is its own
 * unbreakable box and the line wraps between boxes.
 */
function words(
  style: Record<string, string | number>,
  text: string,
  fontSize: number,
  breakWords = false,
): Node {
  return unbrokenRuns(style, text.split(/\s+/u), fontSize, breakWords);
}

/** Each run is one box the line wraps around, unless `breakWords` lets it break inside. */
function unbrokenRuns(
  style: Record<string, string | number>,
  runs: readonly string[],
  fontSize: number,
  breakWords = false,
): Node {
  const runStyle = breakWords ? { wordBreak: 'break-all', minWidth: 0 } : { whiteSpace: 'nowrap' };
  return box(
    { flexWrap: 'wrap', columnGap: fontSize * WORD_GAP_EM, ...style, fontSize },
    runs.filter((run) => run !== '').map((run) => box(runStyle, run)),
  );
}

const KICKER_SIZE = 19.2;
const KICKER_SEPARATOR = '·';

/*
 * The kicker breaks only at ordinary spaces, so a no-break space keeps a date in one run. In one
 * text node satori breaks between a number and its counter even with keep-all ("20 / 일 주"), and
 * a no-break space there does not stop it.
 */
function kicker(text: string, breakWords: boolean | undefined): Node {
  // The separator stays with the part before it, so no line starts with "·".
  const runs = text
    .split(' ')
    .reduce<string[]>(
      (joined, run) =>
        run === KICKER_SEPARATOR && joined.length > 0
          ? [...joined.slice(0, -1), `${joined.at(-1) ?? ''} ${run}`]
          : [...joined, run],
      [],
    );
  return unbrokenRuns({ fontWeight: 400, color: META }, runs, KICKER_SIZE, breakWords);
}

/** The ingredient label at `width`, with the site label's proportions (shares of the width). */
function factsTree(facts: OgFacts, layout: Layout): Node {
  const unit = layout.labelWidth / 100;
  const pad = 2.6 * unit;
  const rule = Math.max(0.5 * unit, 2);
  const rows = facts.lines.map((line) =>
    box(
      {
        justifyContent: 'space-between',
        alignItems: 'flex-end',
        gap: 8,
        padding: `${String(layout.rowPad)}px ${String(pad)}px`,
        paddingLeft: line.isSub ? 5 * unit : pad,
        borderTop: line.isSub ? `1px solid ${RULE}` : `${String(rule)}px solid ${BODY}`,
        fontSize: layout.rowSize,
        lineHeight: 1.2,
        color: INK,
      },
      [
        box({ flexWrap: 'wrap', flex: 1, columnGap: 6 }, [
          box({ fontWeight: line.isSub ? 400 : 700 }, line.name),
          box({ fontWeight: 400, color: line.isZero ? META : BODY }, line.count),
        ]),
        line.percent === null
          ? box({}, '')
          : box({ fontWeight: 700, color: line.isZero ? META : INK }, `${String(line.percent)}%`),
      ],
    ),
  );
  return box(
    {
      flexDirection: 'column',
      width: layout.labelWidth,
      flex: 'none',
      boxSizing: 'border-box',
      border: `${String(2.2 * unit)}px solid #000`,
      backgroundColor: '#fff',
      fontFamily: SANS,
    },
    [
      box(
        {
          justifyContent: 'space-between',
          alignItems: 'center',
          minHeight: 18 * unit,
          padding: `${String(1.6 * unit)}px ${String(pad)}px`,
          backgroundColor: '#000',
          color: '#fff',
        },
        [
          box({ fontSize: 9.6 * unit, fontWeight: 700, letterSpacing: '-0.02em' }, SITE_NAME),
          box({ flexDirection: 'column', alignItems: 'flex-end', lineHeight: 1.2 }, [
            box({ fontSize: 3.4 * unit, fontWeight: 400 }, facts.totalNote),
            box(
              { fontSize: 4.6 * unit, fontWeight: 700 },
              `인용 페이지 ${String(facts.pagesCited)}곳`,
            ),
          ]),
        ],
      ),
      box(
        {
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: `${String(1.4 * unit)}px ${String(pad)}px`,
          fontSize: 3.6 * unit,
          fontWeight: 700,
          lineHeight: 1.25,
          color: INK,
        },
        [
          box({}, facts.unitHead),
          box({ flexDirection: 'column', alignItems: 'flex-end' }, [
            box({}, `인용 페이지 ${String(facts.pagesCited)}곳에`),
            box({}, '대한 비율'),
          ]),
        ],
      ),
      ...rows,
      box(
        {
          flexDirection: 'column',
          padding: `${String(1.4 * unit)}px ${String(pad)}px`,
          borderTop: `${String(1.76 * unit)}px solid #000`,
          fontSize: Math.max(3.2 * unit, FOOTNOTE_MIN_PX),
          lineHeight: 1.4,
          color: CELL,
        },
        [box({ fontWeight: 700, color: INK }, facts.noteLead), box({}, IMAGE_LIMIT)],
      ),
    ],
  );
}

/**
 * The /copied/ pairs label under the findings, across the card: the ingredient label's black band
 * and frame, sized as the square label is, one row per question.
 */
function pairTableTree(table: OgPairTable, layout: Layout): Node {
  const unit = LAYOUTS.square.labelWidth / 100;
  const pad = 2.6 * unit;
  const rule = Math.max(0.5 * unit, 2);
  const rows = table.rows.map((row) =>
    box(
      {
        justifyContent: 'space-between',
        alignItems: 'flex-end',
        gap: 16,
        padding: `${String(layout.rowPad)}px ${String(pad)}px`,
        borderTop: `${String(rule)}px solid ${BODY}`,
        fontSize: layout.rowSize,
        lineHeight: 1.2,
        color: INK,
      },
      [
        box({ flex: 1, fontWeight: 700 }, row.question),
        box({ flex: 'none', fontWeight: 400, color: BODY }, row.value),
      ],
    ),
  );
  return box(
    {
      flexDirection: 'column',
      flex: 'none',
      boxSizing: 'border-box',
      border: `${String(2.2 * unit)}px solid #000`,
      backgroundColor: '#fff',
      fontFamily: SANS,
    },
    [
      box(
        {
          justifyContent: 'space-between',
          alignItems: 'center',
          minHeight: 18 * unit,
          padding: `${String(1.6 * unit)}px ${String(pad)}px`,
          backgroundColor: '#000',
          color: '#fff',
        },
        [
          box({ fontSize: 9.6 * unit, fontWeight: 700, letterSpacing: '-0.02em' }, SITE_NAME),
          box({ flexDirection: 'column', alignItems: 'flex-end', lineHeight: 1.2 }, [
            box({ fontSize: 3.4 * unit, fontWeight: 400 }, table.totalNote),
            box({ fontSize: 4.6 * unit, fontWeight: 700 }, table.total),
          ]),
        ],
      ),
      box(
        {
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: `${String(1.4 * unit)}px ${String(pad)}px`,
          fontSize: 3.6 * unit,
          fontWeight: 700,
          lineHeight: 1.25,
          color: INK,
        },
        [box({}, '질문'), box({}, '쌍 · 가장 높은 유사도')],
      ),
      ...rows,
      box(
        {
          padding: `${String(1.4 * unit)}px ${String(pad)}px`,
          borderTop: `${String(1.76 * unit)}px solid #000`,
          fontSize: Math.max(3.2 * unit, FOOTNOTE_MIN_PX),
          lineHeight: 1.4,
          color: CELL,
        },
        table.note,
      ),
    ],
  );
}

/** The card as a satori element tree; exported for tests that check its text without drawing. */
export function cardTree(card: OgCard, shape: CardShape = 'wide'): Node {
  return treeAt(card, shape, LAYOUTS[shape]);
}

function sourceLine(card: OgCard): string {
  return `출처: GenRank.com · ${card.editionLabel}${card.isDerived ? ` · ${DERIVED_LABEL}` : ''}`;
}

function treeAt(card: OgCard, shape: CardShape, layout: Layout): Node {
  const source = sourceLine(card);
  // Above the pairs label the text keeps its own height, so the label follows it directly.
  const text = box(
    { flexDirection: 'column', flex: card.pairTable === undefined ? 1 : 'none', minWidth: 0 },
    [
      kicker(clip(card.kicker, 48), layout.breakWords),
      words(
        {
          marginTop: 6,
          fontFamily: SERIF,
          fontWeight: 900,
          lineHeight: 1.2,
          letterSpacing: '-0.02em',
          color: INK,
        },
        clip(card.title, TITLE_MAX_CHARS),
        card.facts === undefined ? TITLE_SIZE_ALONE : layout.titleSize,
        layout.breakWords,
      ),
      box(
        { flexDirection: 'column', marginTop: 19.2, borderTop: `1px solid ${RULE}` },
        card.leads.map((lead) =>
          words(
            {
              padding: '11px 0 13px',
              borderBottom: `1px solid ${RULE}`,
              fontWeight: 700,
              lineHeight: 1.2,
              letterSpacing: '-0.02em',
              color: INK,
            },
            clip(lead, LEAD_MAX_CHARS),
            layout.leadSize,
            layout.breakWords,
          ),
        ),
      ),
    ],
  );
  return box(
    {
      flexDirection: 'column',
      width: layout.width,
      height: layout.height,
      boxSizing: 'border-box',
      padding: `${String(CARD_PAD.top)}px ${String(CARD_PAD.side)}px ${String(CARD_PAD.bottom)}px`,
      backgroundColor: PAGE,
      fontFamily: SANS,
      // Korean breaks between words, as the site's own text does.
      wordBreak: 'keep-all',
    },
    [
      box(
        {
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          gap: 19.2,
          paddingBottom: 11,
          borderBottom: `1px solid ${RULE}`,
        },
        [
          box(
            {
              fontFamily: SERIF,
              fontSize: 23.04,
              fontWeight: 900,
              letterSpacing: '-0.02em',
              color: INK,
            },
            SITE_NAME,
          ),
          box({ fontSize: shape === 'wide' ? 19.2 : 19.44, color: CELL }, source),
        ],
      ),
      card.pairTable === undefined
        ? box(
            {
              flex: 1,
              alignItems: layout.align,
              gap: BODY_GAP,
              paddingTop: layout.align === 'center' ? 19.2 : 36,
            },
            [text, ...(card.facts === undefined ? [] : [factsTree(card.facts, layout)])],
          )
        : box({ flex: 1, flexDirection: 'column', gap: BODY_GAP, paddingTop: 36 }, [
            text,
            pairTableTree(card.pairTable, layout),
          ]),
    ],
  );
}

interface FittedCard {
  svg: string;
  boxes: TextBox[];
}

async function layOut(card: OgCard, shape: CardShape, layout: Layout): Promise<FittedCard> {
  const boxes: TextBox[] = [];
  const svg = await satori(treeAt(card, shape, layout), {
    width: layout.width,
    height: layout.height,
    fonts: fonts(),
    // A box spans the glyphs actually placed, so text that runs out of its container or off the
    // card shows up here even though the PNG would cut it off.
    onNodeDetected: ({ textContent, left, top, width, height }) => {
      if (typeof textContent !== 'string' || textContent.trim() === '') return;
      boxes.push({ text: textContent, left, top, width, height });
    },
  });
  return { svg, boxes };
}

/** The right edge of the title and leads, where the label beside them begins its gap. */
export function cardTextColumnRight(card: OgCard, shape: CardShape): number {
  const area = cardTextArea(shape);
  return card.facts === undefined ? area.right : area.right - LAYOUTS[shape].labelWidth - BODY_GAP;
}

/**
 * The card at the first of its shape's settings where all text fits. The last setting breaks
 * over-wide words, which reads worse than whole words but beats a word running under the label or
 * a failed weekly build.
 */
async function fitCard(card: OgCard, shape: CardShape): Promise<FittedCard> {
  const area = cardTextArea(shape);
  const columnRight = cardTextColumnRight(card, shape);
  // The header runs across the whole card, above both the text column and the label.
  const header = new Set([SITE_NAME, sourceLine(card)]);
  const densest = DENSER[shape].at(-1) ?? {};
  let problems: TextProblem[] = [];
  for (const density of [{}, ...DENSER[shape], { ...densest, breakWords: true }]) {
    const fitted = await layOut(card, shape, { ...LAYOUTS[shape], ...density });
    problems = [
      ...textProblems(fitted.boxes, area),
      ...columnProblems(
        fitted.boxes.filter((box) => !header.has(box.text)),
        columnRight,
      ),
    ];
    if (problems.length === 0) return fitted;
  }
  // A clipped card would ship silently with the weekly deploy, so the build stops here instead.
  throw new Error(
    `share card "${card.kicker} ${card.title}" (${shape}) does not fit at any setting: ${problems
      .map((problem) => `${problem.kind} "${problem.text}"`)
      .join(', ')}`,
  );
}

/** The part of a card inside its padding, where all of its text belongs. */
export function cardTextArea(shape: CardShape): TextArea {
  const { width, height } = LAYOUTS[shape];
  return {
    left: CARD_PAD.side,
    top: CARD_PAD.top,
    right: width - CARD_PAD.side,
    bottom: height - CARD_PAD.bottom,
  };
}

/**
 * The boxes of the card's text where the drawn card places them.
 * @throws when the card's text does not fit at any of its shape's settings.
 */
export async function cardTextBoxes(card: OgCard, shape: CardShape = 'wide'): Promise<TextBox[]> {
  return (await fitCard(card, shape)).boxes;
}

/**
 * Renders the card to PNG bytes.
 * @throws when the card's text does not fit at any of its shape's settings.
 */
export async function renderOgPng(card: OgCard, shape: CardShape = 'wide'): Promise<Buffer> {
  const layout = LAYOUTS[shape];
  const { svg } = await fitCard(card, shape);
  // satori has already turned the text into paths; scanning system fonts would cost ~150 ms a card.
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: layout.width },
    font: { loadSystemFonts: false },
  });
  return resvg.render().asPng();
}
