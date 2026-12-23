/*
 * Draws one share card (1200x630 PNG) at build time: satori lays the card out as SVG with the
 * Pretendard WOFF files beside this module (satori cannot read WOFF2), and resvg rasterises it.
 * Nothing here ships to the browser.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import satori from 'satori';
import { OG_HEIGHT, OG_WIDTH, type OgCard, type OgLabelRow } from './page-meta.ts';

// The site's own palette (src/styles/global.css): paper, sheet, ink, body and the accent pair.
const PAPER = '#f2f4f6';
const SHEET = '#ffffff';
const INK = '#191f28';
const BODY = '#4e5968';
const ACCENT_INK = '#1558c0';
const ACCENT_SOFT = '#e8f1fe';
const FONT_FAMILY = 'Pretendard';
// Read from the project root, as site-data.ts reads config/: the build bundles this module elsewhere.
const FONT_DIR = 'src/og/fonts';
const SITE_NAME = '협찬 성분표';
const DERIVED_LABEL = '수치는 자체 계산';
const TITLE_MAX_CHARS = 64;
const FACT_MAX_CHARS = 90;

type Weight = 400 | 700;

interface Node {
  type: string;
  props: { style?: Record<string, string | number>; children?: (Node | string)[] | string };
}

let cachedFonts: { name: string; data: Buffer; weight: Weight; style: 'normal' }[] | undefined;

function fonts(): NonNullable<typeof cachedFonts> {
  cachedFonts ??= [
    { weight: 400 as const, file: 'Pretendard-Regular.woff' },
    { weight: 700 as const, file: 'Pretendard-Bold.woff' },
  ].map(({ weight, file }) => ({
    name: FONT_FAMILY,
    data: readFileSync(join(FONT_DIR, file)),
    weight,
    style: 'normal' as const,
  }));
  return cachedFonts;
}

const graphemeSegmenter = new Intl.Segmenter('ko', { granularity: 'grapheme' });

function graphemes(text: string): string[] {
  return Array.from(graphemeSegmenter.segment(text), (part) => part.segment);
}

function clip(text: string, max: number): string {
  const parts = graphemes(text);
  return parts.length <= max ? text : `${parts.slice(0, max - 1).join('')}…`;
}

/** Shorter titles get larger type so a brand name fills the card and a long question still fits. */
function titleSize(title: string): number {
  const { length } = graphemes(title);
  if (length <= 14) return 84;
  if (length <= 28) return 64;
  return 52;
}

function box(style: Record<string, string | number>, children: (Node | string)[] | string): Node {
  return { type: 'div', props: { style: { display: 'flex', ...style }, children } };
}

const LABEL_ROW_MAX_CHARS = 44;
const RULE = '#e5e8eb';

/** The ingredient label as rows of text and count, the share image of a question (Task 4). */
function labelTable(rows: readonly OgLabelRow[]): Node {
  return box(
    { flexDirection: 'column', borderTop: `3px solid ${INK}`, fontSize: 22, color: INK },
    rows.map((row) =>
      box(
        {
          justifyContent: 'space-between',
          gap: 24,
          padding: '5px 0',
          borderBottom: `1px solid ${RULE}`,
        },
        [
          box({ fontWeight: 400 }, clip(row.text, LABEL_ROW_MAX_CHARS)),
          box({ fontWeight: 700 }, row.value),
        ],
      ),
    ),
  );
}

/** The card as a satori element tree; exported for tests that check its text without drawing. */
export function cardTree(card: OgCard): Node {
  if (card.rows !== undefined) return labelCardTree(card, card.rows);
  const title = clip(card.title, TITLE_MAX_CHARS);
  return box(
    {
      width: OG_WIDTH,
      height: OG_HEIGHT,
      boxSizing: 'border-box',
      padding: 40,
      backgroundColor: PAPER,
      fontFamily: FONT_FAMILY,
      // Korean breaks between words, as the site's own text does.
      wordBreak: 'keep-all',
    },
    [
      box(
        {
          flex: 1,
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '52px 60px',
          borderRadius: 40,
          backgroundColor: SHEET,
          color: INK,
        },
        [
          box({ flexDirection: 'column', gap: 20 }, [
            box({ alignItems: 'center', gap: 18, fontSize: 28 }, [
              box({ color: ACCENT_INK, fontWeight: 700 }, SITE_NAME),
              box({ color: BODY, fontWeight: 400 }, clip(card.kicker, 48)),
            ]),
            box(
              {
                fontSize: titleSize(title),
                fontWeight: 700,
                lineHeight: 1.25,
                letterSpacing: '-0.02em',
              },
              title,
            ),
          ]),
          box(
            {
              alignSelf: 'flex-start',
              padding: '18px 26px',
              borderRadius: 22,
              backgroundColor: ACCENT_SOFT,
              color: ACCENT_INK,
              fontSize: 30,
              fontWeight: 700,
              lineHeight: 1.4,
            },
            clip(card.fact, FACT_MAX_CHARS),
          ),
          box({ justifyContent: 'space-between', fontSize: 24, color: BODY }, [
            box({ fontWeight: 700 }, `출처: GenRank.com · ${card.editionLabel}`),
            card.isDerived ? box({ fontWeight: 400 }, DERIVED_LABEL) : box({}, ''),
          ]),
        ],
      ),
    ],
  );
}

const LABEL_TITLE_MAX_CHARS = 40;

function labelCardTree(card: OgCard, rows: readonly OgLabelRow[]): Node {
  return box(
    {
      width: OG_WIDTH,
      height: OG_HEIGHT,
      boxSizing: 'border-box',
      padding: 40,
      backgroundColor: PAPER,
      fontFamily: FONT_FAMILY,
      wordBreak: 'keep-all',
    },
    [
      box(
        {
          flex: 1,
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '36px 52px',
          borderRadius: 40,
          backgroundColor: SHEET,
          color: INK,
        },
        [
          box({ flexDirection: 'column', gap: 10 }, [
            box({ alignItems: 'center', gap: 18, fontSize: 24 }, [
              box({ color: ACCENT_INK, fontWeight: 700 }, SITE_NAME),
              box({ color: BODY, fontWeight: 400 }, clip(card.kicker, 48)),
            ]),
            box(
              { fontSize: 40, fontWeight: 700, lineHeight: 1.25, letterSpacing: '-0.02em' },
              clip(card.title, LABEL_TITLE_MAX_CHARS),
            ),
            ...(card.pagesLine === undefined
              ? []
              : [box({ fontSize: 24, fontWeight: 700, color: BODY }, card.pagesLine)]),
          ]),
          labelTable(rows),
          box({ justifyContent: 'space-between', fontSize: 20, color: BODY }, [
            box({ fontWeight: 700 }, `출처: GenRank.com · ${card.editionLabel}`),
            box({ fontWeight: 400 }, `${DERIVED_LABEL} · 이미지는 읽지 않아 최소`),
          ]),
        ],
      ),
    ],
  );
}

/** Renders the card to PNG bytes. */
export async function renderOgPng(card: OgCard): Promise<Buffer> {
  const svg = await satori(cardTree(card), {
    width: OG_WIDTH,
    height: OG_HEIGHT,
    fonts: fonts(),
  });
  // satori has already turned the text into paths; scanning system fonts would cost ~150 ms a card.
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: OG_WIDTH },
    font: { loadSystemFonts: false },
  });
  return resvg.render().asPng();
}
