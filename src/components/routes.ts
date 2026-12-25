/*
 * Site paths of the 협찬 성분표 pages. Kept free of build-time imports so the 404 page script can
 * import it without pulling the site data into the browser bundle.
 */
export const QUESTION_DIR = '/q/';
export const CATEGORY_DIR = '/c/';
export const QUESTION_INDEX_ANCHOR = 'questions';

export function questionLabelPath(slug: string): string {
  return `${QUESTION_DIR}${slug}/`;
}

export function categoryPath(categoryKey: string): string {
  return `${CATEGORY_DIR}${categoryKey}/`;
}

/** The id of an answer on its question page; `position` counts from 1 in the shown order. */
export function answerElementId(position: number): string {
  return `answer-${String(position)}`;
}

/** The id of one row of an answer's source list; `row` counts from 1 in the answer's order. */
export function sourceRowElementId(answerId: string, row: number): string {
  return `${answerId}-src-${String(row)}`;
}
