/*
 * Finds share-card text that a reader cannot read in full: text past the card's edge, which the
 * PNG cuts off, and text drawn over other text. Works on the boxes `cardTextBoxes` reports. The
 * edge is the card's padding, not the canvas: text that reaches the margin has pushed its frame
 * (the label's border) off the card already.
 */
/** Where satori placed one run of text on the card, in card pixels. */
export interface TextBox {
  text: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Glyph boxes of neighbouring words may touch by a subpixel; that is not an overlap. */
const TOLERANCE_PX = 0.5;

/** The part of the card text may occupy, in card pixels from the top left. */
export interface TextArea {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface TextProblem {
  kind: 'off_card' | 'overlap' | 'off_column';
  text: string;
  /** For an overlap, the text it collides with. */
  other?: string;
}

function isOffCard(box: TextBox, area: TextArea): boolean {
  return (
    box.left < area.left - TOLERANCE_PX ||
    box.top < area.top - TOLERANCE_PX ||
    box.left + box.width > area.right + TOLERANCE_PX ||
    box.top + box.height > area.bottom + TOLERANCE_PX
  );
}

function overlaps(a: TextBox, b: TextBox): boolean {
  const across = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
  const down = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
  return across > TOLERANCE_PX && down > TOLERANCE_PX;
}

/** Every text box that leaves `area` or overlaps another box. */
export function textProblems(boxes: readonly TextBox[], area: TextArea): TextProblem[] {
  const offCard = boxes
    .filter((box) => isOffCard(box, area))
    .map((box): TextProblem => ({ kind: 'off_card', text: box.text }));
  const collisions = boxes.flatMap((box, index) =>
    boxes
      .slice(index + 1)
      .filter((other) => overlaps(box, other))
      .map((other): TextProblem => ({ kind: 'overlap', text: box.text, other: other.text })),
  );
  return [...offCard, ...collisions];
}

/**
 * Every text box that starts in the text column, left of `columnRight`, and runs past it: an
 * unbreakable word wider than the column ("배달의민족·쿠팡이츠·요기요를") is drawn under the label
 * beside it, where it touches no other text box but is cut by the label's frame.
 */
export function columnProblems(boxes: readonly TextBox[], columnRight: number): TextProblem[] {
  return boxes
    .filter((box) => box.left < columnRight && box.left + box.width > columnRight + TOLERANCE_PX)
    .map((box): TextProblem => ({ kind: 'off_column', text: box.text }));
}
