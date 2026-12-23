/*
 * Wires one question search block in the browser: requests the index on first use, shows the
 * state block `visibleBlock` names, and renders results with DOM nodes only (never HTML strings),
 * since question text comes from data.
 */
import {
  QuestionSearchIndexSchema,
  searchQuestions,
  type QuestionSearchIndex,
} from './question-search.ts';
import {
  SLOW_AFTER_MS,
  fetchIndexJson,
  visibleBlock,
  type SearchBlock,
  type SearchPhase,
} from './search-state.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

function outArrow(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'out-arrow');
  svg.setAttribute('viewBox', '0 0 10 10');
  svg.setAttribute('width', '10');
  svg.setAttribute('height', '10');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M3 1.5h5.5V7M8.5 1.5 1.5 8.5');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.4');
  svg.append(path);
  return svg;
}

function questionDeepLink(href: string): HTMLAnchorElement {
  const link = document.createElement('a');
  link.className = 'gr';
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener';
  link.setAttribute('aria-label', '원 질문: GenRank.com에서 이 질문 보기 (새 탭)');
  link.dataset['genrankLink'] = '';
  link.append('원 질문', outArrow());
  return link;
}

function hitRow(text: string, path: string, extra: Node[]): HTMLLIElement {
  const item = document.createElement('li');
  const link = document.createElement('a');
  link.className = 'qlink';
  link.href = path;
  link.textContent = text;
  const meta = document.createElement('span');
  meta.className = 'hits__meta';
  meta.append(...extra);
  item.append(link, meta);
  return item;
}

/** Renders the hit rows and returns how many rows there are and how many are questions. */
function renderHits(
  list: HTMLElement,
  index: QuestionSearchIndex,
  query: string,
): { rows: number; questions: number } {
  const found = searchQuestions(index, query);
  const rows = [
    ...found.categories.map((entry) =>
      hitRow(entry.nameKo, entry.path, [document.createTextNode('분야')]),
    ),
    ...found.questions.map((entry) =>
      hitRow(entry.text, entry.path, [
        document.createTextNode(
          `답변 ${String(entry.answers.n)}개 중 ${entry.answers.k === 0 ? '0' : `최소 ${String(entry.answers.k)}`}개 `,
        ),
        questionDeepLink(entry.genrankUrl),
      ]),
    ),
  ];
  list.replaceChildren(...rows);
  return { rows: rows.length, questions: found.questions.length };
}

const SAID: Readonly<Record<Exclude<SearchBlock, 'results' | 'none'>, string>> = {
  loading: '질문 목록을 불러오고 있어요.',
  slow: '오래 걸리고 있어요. 아래 질문 목록에서 고를 수 있어요.',
  empty: '낱말이 들어간 질문이 없어요.',
  failed: '질문 목록을 불러오지 못했어요.',
};

export function mountQuestionSearch(root: HTMLElement): void {
  const input = root.querySelector<HTMLInputElement>('[data-search-input]');
  const form = root.querySelector<HTMLFormElement>('[data-search-form]');
  const list = root.querySelector<HTMLElement>('[data-search-hits]');
  const retry = root.querySelector<HTMLButtonElement>('[data-search-retry]');
  const blocks = [...root.querySelectorAll<HTMLElement>('[data-search-state]')];
  const path = root.dataset['index'];
  if (input == null || form == null || list == null || path === undefined) return;
  const said = root.querySelector('[data-search-said]');

  let phase: SearchPhase = 'idle';
  let index: QuestionSearchIndex | null = null;
  let hits = { rows: 0, questions: 0 };

  const render = (): void => {
    const query = input.value;
    if (phase === 'ready' && index !== null) hits = renderHits(list, index, query);
    const shown = visibleBlock(phase, query, hits.rows);
    for (const block of blocks) block.hidden = block.dataset['searchState'] !== shown;
    for (const word of root.querySelectorAll<HTMLElement>('[data-search-word]')) {
      word.textContent = query.trim();
    }
    const count = root.querySelector<HTMLElement>('[data-search-count]');
    if (count !== null) count.textContent = `${String(hits.questions)}개`;
    const status =
      shown === 'none'
        ? ''
        : shown === 'results'
          ? `질문 ${String(hits.questions)}개`
          : SAID[shown];
    if (said !== null && said.textContent !== status) said.textContent = status;
  };

  const load = (): void => {
    if (phase === 'loading' || phase === 'slow' || phase === 'ready') return;
    phase = 'loading';
    render();
    const slowTimer = setTimeout(() => {
      if (phase === 'loading') {
        phase = 'slow';
        render();
      }
    }, SLOW_AFTER_MS);
    fetchIndexJson(path)
      .then((body) => {
        index = QuestionSearchIndexSchema.parse(body);
        phase = 'ready';
      })
      .catch(() => {
        phase = 'failed';
      })
      .finally(() => {
        clearTimeout(slowTimer);
        render();
      });
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    load();
  });
  // A failed request waits for '다시 시도', so typing does not send a request per keystroke.
  input.addEventListener('focus', () => {
    if (phase === 'idle') load();
  });
  input.addEventListener('input', () => {
    if (phase === 'idle') load();
    render();
  });
  retry?.addEventListener('click', () => {
    load();
    input.focus();
  });
  if (input.value !== '') load();
}
