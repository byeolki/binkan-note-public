import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * The site's look is a public record: one ink, one link blue, greys, thin rules and tables. These
 * checks read the source files, so the palette and the absence of decoration hold for every page
 * without a browser. Each failure names the file and line.
 */

const SRC = 'src';
const GLOBAL_CSS = join(SRC, 'styles', 'global.css');
const THE_BLUE = '#006997';
// Largest channel spread (max minus min, out of 255) a colour may have and still count as a grey.
// The bar grey #9eadb6 is the widest neutral today at 24; the blue is 151.
const NEUTRAL_SPREAD = 25;

interface Hit {
  where: string;
  text: string;
}

function sourceFiles(extensions: readonly string[]): string[] {
  return readdirSync(SRC, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && extensions.some((ext) => entry.name.endsWith(ext)))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

/** Blanks every CSS comment but keeps its newlines, so offsets and line numbers stay true. */
function withoutCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '));
}

/** Blanks quoted strings (font names), keeping length, so their words are not read as colours. */
function withoutCssStrings(css: string): string {
  return css.replace(/'[^'\n]*'|"[^"\n]*"/g, (quoted) => ' '.repeat(quoted.length));
}

function lineAt(text: string, offset: number): number {
  return text.slice(0, offset).split('\n').length;
}

describe('no gradients, shadows or glass', () => {
  const DECORATION =
    /gradient\(|box-shadow|text-shadow|backdrop-filter|filter\s*:[^;]*drop-shadow/g;

  it('no source file under src/ draws a gradient, a shadow or a backdrop blur', () => {
    const hits: Hit[] = sourceFiles(['.css', '.astro', '.ts']).flatMap((file) => {
      const text = readFileSync(file, 'utf8');
      return [...text.matchAll(DECORATION)].map((match) => ({
        where: `${file}:${String(lineAt(text, match.index))}`,
        text: match[0],
      }));
    });
    expect(hits).toEqual([]);
  });
});

type Rgb = readonly [number, number, number];

const CSS_NAMED_COLOURS = new Set(
  (
    'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet ' +
    'brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan ' +
    'darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta ' +
    'darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue ' +
    'darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey ' +
    'dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray ' +
    'green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush ' +
    'lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray ' +
    'lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray ' +
    'lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon ' +
    'mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue ' +
    'mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin ' +
    'navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen ' +
    'paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple ' +
    'rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna ' +
    'silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle ' +
    'tomato turquoise violet wheat white whitesmoke yellow yellowgreen'
  ).split(' '),
);
const COLOUR_LITERAL =
  /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|[a-z]+/gi;
const DECLARATION = /(--[\w-]+|[a-z-]+)\s*:\s*([^;{}]+)/gi;

interface ColourUse {
  property: string;
  literal: string;
  line: number;
}

/** Every colour literal in a declaration value, with the property it sets and its line. */
function colourUses(css: string): ColourUse[] {
  const plain = withoutCssStrings(withoutCssComments(css));
  return [...plain.matchAll(DECLARATION)].flatMap((declaration) => {
    const property = declaration[1] ?? '';
    const value = declaration[2] ?? '';
    const valueStart = declaration.index + declaration[0].length - value.length;
    return [...value.matchAll(COLOUR_LITERAL)]
      .filter((match) => {
        const word = match[0].toLowerCase();
        if (word.startsWith('#') || word.endsWith('(')) return true;
        // A named colour only counts as a whole identifier, not inside `var(--gray-10)`.
        const before = value[match.index - 1] ?? ' ';
        const after = value[match.index + match[0].length] ?? ' ';
        return CSS_NAMED_COLOURS.has(word) && !/[-\w]/.test(before) && !/[-\w]/.test(after);
      })
      .map((match) => ({
        property,
        literal: match[0].toLowerCase(),
        line: lineAt(plain, valueStart + match.index),
      }));
  });
}

function hexToRgb(hex: string): Rgb | null {
  const digits = hex.slice(1);
  const full =
    digits.length === 3 || digits.length === 4
      ? [...digits.slice(0, 3)].map((digit) => digit + digit).join('')
      : digits.slice(0, 6);
  if (full.length !== 6) return null;
  return [0, 2, 4].map((at) => Number.parseInt(full.slice(at, at + 2), 16)) as unknown as Rgb;
}

const NAMED_NEUTRALS: Readonly<Record<string, Rgb>> = { black: [0, 0, 0], white: [255, 255, 255] };

function rgbOf(literal: string): Rgb | null {
  if (literal.startsWith('#')) return hexToRgb(literal);
  return NAMED_NEUTRALS[literal] ?? null;
}

function isNeutral(rgb: Rgb): boolean {
  return Math.max(...rgb) - Math.min(...rgb) <= NEUTRAL_SPREAD;
}

/** Line range of the first `:root` block: the custom properties the README links as tokens. */
function tokenBlockLines(css: string): { first: number; last: number } {
  const plain = withoutCssComments(css);
  const start = plain.indexOf(':root {');
  const end = plain.indexOf('\n}', start);
  if (start < 0 || end < 0) throw new Error(`${GLOBAL_CSS}: no :root token block`);
  return { first: lineAt(plain, start), last: lineAt(plain, end + 1) };
}

/*
 * Neutral literals still written in place outside the token block, each a grey or black/white
 * that only one rule uses. Any other literal there fails; a new colour goes in the token block.
 */
const LITERALS_OUTSIDE_TOKENS: Readonly<Record<string, string>> = {
  '#fff': 'white of the label box, source boxes and inverted text on black',
  '#000': 'black frame and header bars of the ingredient label, after the 영양정보 form',
  '#111110': 'near-black ground of the site footer and the dark crumbs bar',
  '#343331': 'hairline between footer rows on that near-black ground',
  '#92908b': 'footer meta text on the near-black ground',
  '#c8c6c0': 'footer body text on the near-black ground',
  '#eeece7': 'footer and crumbs headings on the near-black ground',
  '#f6f6f6': 'hover ground of a fold summary row',
  '#ddd': 'rule above the check record',
};

describe('one blue and greys, from the token block', () => {
  const css = readFileSync(GLOBAL_CSS, 'utf8');
  const tokens = tokenBlockLines(css);
  const uses = colourUses(css);
  const isInTokens = (use: ColourUse): boolean =>
    use.line >= tokens.first && use.line <= tokens.last;

  it('reads every colour literal as hex or black/white', () => {
    const unread = uses
      .filter((use) => rgbOf(use.literal) === null)
      .map((use) => `${GLOBAL_CSS}:${String(use.line)} ${use.literal}`);
    expect(unread).toEqual([]);
  });

  it('carries hue in exactly one token value, the link blue', () => {
    const tokenUses = uses.filter(isInTokens);
    const hued = new Set(
      tokenUses
        .filter((use) => {
          const rgb = rgbOf(use.literal);
          return rgb !== null && !isNeutral(rgb);
        })
        .map((use) => use.literal),
    );
    expect(tokenUses.length).toBeGreaterThan(0);
    expect([...hued]).toEqual([THE_BLUE]);
  });

  it('writes no hue outside the token block, and only the listed greys and black/white', () => {
    const outside = uses.filter((use) => !isInTokens(use));
    const stray = outside
      .filter((use) => {
        const rgb = rgbOf(use.literal);
        return rgb === null || !isNeutral(rgb) || !(use.literal in LITERALS_OUTSIDE_TOKENS);
      })
      .map((use) => `${GLOBAL_CSS}:${String(use.line)} ${use.property}: ${use.literal}`);
    expect(stray).toEqual([]);
  });

  it('keeps the listed outside literals in use, so the list cannot go stale', () => {
    const used = new Set(uses.filter((use) => !isInTokens(use)).map((use) => use.literal));
    expect(Object.keys(LITERALS_OUTSIDE_TOKENS).filter((literal) => !used.has(literal))).toEqual(
      [],
    );
  });
});

describe('one blue and greys in the public SVGs', () => {
  // The favicon shows on every tab, so the palette rule covers the files served as they are.
  const PUBLIC = 'public';
  const HEX_COLOUR = /#[0-9a-f]{3,8}\b/gi;
  const svgFiles = readdirSync(PUBLIC)
    .filter((name) => name.endsWith('.svg'))
    .map((name) => join(PUBLIC, name))
    .sort();

  it('finds the SVGs to read', () => {
    expect(svgFiles.length).toBeGreaterThan(0);
  });

  it('draws no hue other than the link blue', () => {
    const stray = svgFiles.flatMap((file) => {
      const text = readFileSync(file, 'utf8');
      return [...text.matchAll(HEX_COLOUR)]
        .filter((match) => {
          const literal = match[0].toLowerCase();
          const rgb = hexToRgb(literal);
          return rgb === null || (!isNeutral(rgb) && literal !== THE_BLUE);
        })
        .map((match) => `${file}:${String(lineAt(text, match.index))} ${match[0]}`);
    });
    expect(stray).toEqual([]);
  });
});

/*
 * Characters that Unicode counts as pictographs but that the source uses as text, never as icons.
 * Plain marks the site prints (✓, →, ·, ×) are not pictographs and need no entry.
 */
const PICTOGRAPHS_AS_TEXT: Readonly<Record<string, string>> = {
  '❌': 'matched in page text: "협찬❌" is a page saying it is not sponsored',
  '💁': 'quoted in a comment as a page prefix the compact quote strips',
  '©': 'HTML entity &copy; decoded from page text',
  '®': 'HTML entity &reg; decoded from page text',
  '™': 'HTML entity &trade; decoded from page text',
};

describe('no emoji icons', () => {
  it('no .astro or .ts file under src/ holds a pictograph outside the text-mark list', () => {
    const hits: Hit[] = sourceFiles(['.astro', '.ts']).flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, index) =>
          [...line.matchAll(/\p{Extended_Pictographic}/gu)]
            .filter((match) => !(match[0] in PICTOGRAPHS_AS_TEXT))
            .map((match) => ({ where: `${file}:${String(index + 1)}`, text: match[0] })),
        ),
    );
    expect(hits).toEqual([]);
  });
});

describe('no coloured side stripe', () => {
  const SIDE_BORDER = /^border-(?:left|inline-start)(?:-color|-width)?$/;
  const LENGTH = /(-?[\d.]+)(px|rem|em|cqi|vw|%)?\b/g;
  const MAX_SIDE_PX = 1;

  it('draws any left or inline-start border at 1px or less in a neutral colour', () => {
    const css = readFileSync(GLOBAL_CSS, 'utf8');
    const plain = withoutCssStrings(withoutCssComments(css));
    const tokenValues = new Map(
      [...plain.matchAll(/(--[\w-]+)\s*:\s*([^;{}]+)/g)].map((match) => [
        match[1] ?? '',
        (match[2] ?? '').trim(),
      ]),
    );
    const expand = (value: string): string =>
      value.replace(/var\((--[\w-]+)\)/g, (whole, name: string) => tokenValues.get(name) ?? whole);
    const problems = [...plain.matchAll(DECLARATION)].flatMap((declaration) => {
      const property = (declaration[1] ?? '').toLowerCase();
      if (!SIDE_BORDER.test(property)) return [];
      const value = expand(expand(declaration[2] ?? '')).trim();
      const where = `${GLOBAL_CSS}:${String(lineAt(plain, declaration.index))} ${property}: ${value}`;
      const tooWide = [...value.replace(/#[0-9a-f]+/gi, '').matchAll(LENGTH)].some(
        ([, amount, unit]) => Number(amount) > MAX_SIDE_PX || (unit !== 'px' && Number(amount) > 0),
      );
      const hued = colourUses(`a { color: ${value}; }`).some((use) => {
        const rgb = rgbOf(use.literal);
        return rgb === null || !isNeutral(rgb);
      });
      const unresolved = /var\(/.test(value);
      return tooWide || hued || unresolved ? [where] : [];
    });
    expect(problems).toEqual([]);
  });
});

describe('the README token table', () => {
  const readme = readFileSync('README.md', 'utf8');
  const start = readme.indexOf('\n## 디자인');
  const design = readme.slice(start, readme.indexOf('\n## ', start + 1));
  const css = readFileSync(GLOBAL_CSS, 'utf8');
  const rootBlock = css.slice(css.indexOf(':root {'), css.indexOf('\n}', css.indexOf(':root {')));

  it('names only tokens the :root block defines, with the values it gives them', () => {
    const rows = [...design.matchAll(/^\| `(--[\w-]+)` \| (#[0-9a-f]{6}) \|/gmu)];
    expect(rows.length).toBeGreaterThan(0);
    for (const [, token = '', hex = ''] of rows) {
      expect(rootBlock, token).toContain(`${token}: ${hex};`);
    }
  });

  it('states only colours that global.css uses', () => {
    const colours = new Set(design.match(/#[0-9a-f]{6}\b/gu) ?? []);
    expect(colours.size).toBeGreaterThan(0);
    // #777777 is named as the grey the meta text replaced, and stays as --gray-50.
    for (const hex of colours) expect(css, hex).toContain(hex);
  });
});
