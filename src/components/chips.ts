import type {
  MentionGridCell,
  MentionGridRow,
  Surface,
  SurfaceId,
  WeekStart,
  Worklist,
} from '@contracts/types.ts';

/**
 * One AI chip's state for one week. `rivals` is the gap answer: the brand was not listed while at
 * least one comparison brand was.
 */
export type ChipKind = 'named' | 'rivals' | 'neither' | 'no_answer' | 'not_measured';

export function chipKind(cell: Pick<MentionGridCell, 'state' | 'rivalNamed'>): ChipKind {
  if (cell.state === 'mentioned') return 'named';
  if (cell.state === 'not_mentioned') return cell.rivalNamed === true ? 'rivals' : 'neither';
  return cell.state;
}

/** Whether the cell holds an answer for that week. */
export function isAnswered(cell: Pick<MentionGridCell, 'state'>): boolean {
  return cell.state === 'mentioned' || cell.state === 'not_mentioned';
}

export interface WeekChip {
  surface: Surface;
  kind: ChipKind;
}

/**
 * One chip per surface for one week of a grid row, in the site's surface order. A surface the row
 * does not carry, or a week its cells do not reach, reads as not measured.
 */
export function rowChips(
  row: Pick<MentionGridRow, 'bySurface'>,
  surfaces: readonly Surface[],
  week: WeekStart,
): WeekChip[] {
  return surfaces.map((surface) => {
    const cell = row.bySurface
      .find((entry) => entry.surfaceId === surface.id)
      ?.weeks.find((weekCell) => weekCell.week === week);
    return { surface, kind: cell === undefined ? 'not_measured' : chipKind(cell) };
  });
}

/** Legend order: the gap state first, then from loudest to quietest. */
const CHIP_KIND_ORDER: readonly ChipKind[] = [
  'rivals',
  'named',
  'neither',
  'no_answer',
  'not_measured',
];

/** The chip kinds the given rows show in the given weeks, in legend order. */
export function chipKindsShown(
  rows: readonly Pick<MentionGridRow, 'bySurface'>[],
  surfaces: readonly Surface[],
  weeks: readonly WeekStart[],
): ChipKind[] {
  const shown = new Set(
    rows.flatMap((row) =>
      weeks.flatMap((week) => rowChips(row, surfaces, week).map((chip) => chip.kind)),
    ),
  );
  return CHIP_KIND_ORDER.filter((kind) => shown.has(kind));
}

/** Answered and brand-naming surfaces of one row in one week. */
export function rowWeekTally(
  row: Pick<MentionGridRow, 'bySurface'>,
  week: WeekStart,
): { answered: number; named: number } {
  let answered = 0;
  let named = 0;
  for (const entry of row.bySurface) {
    const cell = entry.weeks.find((weekCell) => weekCell.week === week);
    if (cell === undefined || !isAnswered(cell)) continue;
    answered += 1;
    if (cell.state === 'mentioned') named += 1;
  }
  return { answered, named };
}

export interface BlankQuestions {
  /** Rows answered that week where no surface named the brand. */
  blank: number;
  /** Rows with at least one answered cell that week. */
  total: number;
  /** Per counted row in grid order: true when the row is blank. */
  rows: boolean[];
}

/**
 * The big number: grid rows where no surface named the brand in `week`. Rows with no answered cell
 * that week (a new or retired question) are left out of both the count and the total, so the
 * number never counts a question nobody answered as a blank.
 */
export function blankQuestions(worklist: Pick<Worklist, 'grid'>, week: WeekStart): BlankQuestions {
  const rows = worklist.grid.flatMap((row) => {
    const tally = rowWeekTally(row, week);
    return tally.answered === 0 ? [] : [tally.named === 0];
  });
  return { blank: rows.filter(Boolean).length, total: rows.length, rows };
}

/** Sum of the row's per-surface counts over the window: answers that named the brand, of all. */
export function rowWindowCount(row: Pick<MentionGridRow, 'bySurface'>): { k: number; n: number } {
  return row.bySurface.reduce(
    (sum, entry) => ({ k: sum.k + entry.count.k, n: sum.n + entry.count.n }),
    { k: 0, n: 0 },
  );
}

/**
 * One answer shown as the product moment: what GenRank.com listed for it. Mirrors the contract
 * `AnswerCard` so the site builds before the contract carries the field.
 */
export interface AnswerCardData {
  questionSlug: string;
  surfaceId: SurfaceId;
  week: WeekStart;
  listed: { name: string; rank: number | null }[];
  listedMore: number;
}

/** The worklist's answer card, or undefined when derive picked none. */
export function answerCardOf(worklist: Worklist): AnswerCardData | undefined {
  const withCard: Worklist & { answerCard?: AnswerCardData } = worklist;
  return withCard.answerCard;
}
