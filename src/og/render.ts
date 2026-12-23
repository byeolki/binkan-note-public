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
import { OG_HEIGHT, OG_SQUARE, OG_WIDTH, type OgCard, type OgFacts } from './page-meta.ts';

export type CardShape = 'wide' | 'square';

// The site's tokens (src/styles/global.css).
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
const LEAD_MAX_CHARS = 80;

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
    // Eleven rows plus two footnote lines must fit the 630px card's body.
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
function words(style: Record<string, string | number>, text: string, fontSize: number): Node {
  return box(
    { flexWrap: 'wrap', columnGap: fontSize * WORD_GAP_EM, ...style, fontSize },
    text
      .split(/\s+/u)
      .filter((word) => word !== '')
      .map((word) => box({ whiteSpace: 'nowrap' }, word)),
  );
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

/** The card as a satori element tree; exported for tests that check its text without drawing. */
export function cardTree(card: OgCard, shape: CardShape = 'wide'): Node {
  const layout = LAYOUTS[shape];
  const source = `출처: GenRank.com · ${card.editionLabel}${card.isDerived ? ` · ${DERIVED_LABEL}` : ''}`;
  const text = box({ flexDirection: 'column', flex: 1, minWidth: 0 }, [
    box({ fontSize: 19.2, fontWeight: 400, color: META }, clip(card.kicker, 48)),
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
        ),
      ),
    ),
  ]);
  return box(
    {
      flexDirection: 'column',
      width: layout.width,
      height: layout.height,
      boxSizing: 'border-box',
      padding: '19.2px 41.47px 27.65px',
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
      box(
        {
          flex: 1,
          alignItems: layout.align,
          gap: 40,
          paddingTop: layout.align === 'center' ? 19.2 : 36,
        },
        [text, ...(card.facts === undefined ? [] : [factsTree(card.facts, layout)])],
      ),
    ],
  );
}

/** Renders the card to PNG bytes. */
export async function renderOgPng(card: OgCard, shape: CardShape = 'wide'): Promise<Buffer> {
  const layout = LAYOUTS[shape];
  const svg = await satori(cardTree(card, shape), {
    width: layout.width,
    height: layout.height,
    fonts: fonts(),
  });
  // satori has already turned the text into paths; scanning system fonts would cost ~150 ms a card.
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: layout.width },
    font: { loadSystemFonts: false },
  });
  return resvg.render().asPng();
}
