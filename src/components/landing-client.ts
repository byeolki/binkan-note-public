/*
 * The landing's behaviour in the browser: chips swap the result already in the page, the switch
 * strikes the paired sentence in place, the watch and copy buttons work without any request, and a
 * copied scene link (`#c=<category>`) reopens its chip's result, and the check under each result
 * marks its pages in the question page's record and recounts them. A trip to a cited page to find
 * its disclosure line is timed on return (find-client.ts).
 * Watched questions and check marks live in localStorage only (watch.ts, page-seen.ts). Text is set with DOM nodes, never HTML
 * strings, since question text comes from data.
 */
import {
  CheckBrandsSchema,
  SEEN_MARKS,
  checkOutcomeLine,
  checkStatusLine,
  currentSeen,
  isSeenChange,
  readSeen,
  storeSeen,
  toggleSeen,
  type CheckBrand,
  type SeenMark,
  type SeenMarks,
} from './page-seen.ts';
import {
  brandsRowText,
  waitingBrandsRowText,
  watchOnLine,
  watchSourceLine,
} from './kept-names-view.ts';
import {
  WatchBrandsSchema,
  WatchDataSchema,
  WatchNamesSchema,
  addWatch,
  openStorage,
  readWatches,
  removeWatch,
  watchReason,
  watchRows,
  type StorageLike,
  type WatchBrand,
  type WatchData,
  type WatchNames,
  type WatchRow,
} from './watch.ts';
import { appendCalendarLink } from './watch-calendar-link.ts';
import { mountFind } from './find-client.ts';

/** Rows the strip shows before folding the rest into "외 N개", so it stays short on phones. */
const STRIP_ROWS = 2;

function shortDate(week: string): string {
  const [, month = '', day = ''] = week.split('-');
  return `${String(Number(month))}월 ${String(Number(day))}일`;
}

function storage(): StorageLike | null {
  return openStorage(() => window.localStorage);
}

function readJson<T>(id: string, parse: (raw: unknown) => T): T | null {
  const node = document.getElementById(id);
  if (node === null) return null;
  try {
    return parse(JSON.parse(node.textContent));
  } catch {
    return null;
  }
}

function readWatchData(): WatchData | null {
  return readJson('watch-data', (raw) => WatchDataSchema.parse(raw));
}

/** The edition's names, or null, which leaves every row with its question-level text. */
function readWatchNames(): WatchNames | null {
  return readJson('watch-names', (raw) => WatchNamesSchema.parse(raw));
}

function statusText(row: WatchRow, data: WatchData, change: string | null): string {
  if (row.status === 'changed') return `바뀌었어요 · ${change ?? ''}`;
  if (row.status === 'same') return `${shortDate(data.week)} 에디션에서 그대로예요`;
  return `${shortDate(data.nextEdition)} 에디션에서 바뀌면 여기에 알려 줘요`;
}

function rowText(row: WatchRow, data: WatchData): string {
  if (row.states !== null) return brandsRowText(data.week, row.states);
  if (row.status === 'watching' && row.brands.length > 0) {
    return waitingBrandsRowText(row.brands.map((brand) => brand.name));
  }
  return `지켜보는 질문 · ${statusText(row, data, data.questions[row.slug]?.change ?? null)}`;
}

const NEW_STATUSES: ReadonlySet<WatchRow['status']> = new Set(['brands', 'changed']);

function renderStrip(data: WatchData, names: WatchNames | null): void {
  const strip = document.querySelector<HTMLElement>('[data-watch-strip]');
  const list = strip?.querySelector<HTMLElement>('[data-watch-rows]');
  if (strip == null || list == null) return;
  // A watch stored in the final edition itself waits for an edition that never comes; one stored
  // earlier still gets the row this edition answers.
  const rows = watchRows(readWatches(storage()), data, names).filter(
    (row) => data.isFinal !== true || row.status !== 'watching',
  );
  const shown = rows.slice(0, STRIP_ROWS);
  const items = shown.map((row) => {
    const item = document.createElement('li');
    item.className = 'watch__row';
    item.dataset['watchStatus'] = row.status;
    const meta = document.createElement('span');
    meta.className = NEW_STATUSES.has(row.status) ? 'watch__k watch__k--new' : 'watch__k';
    meta.textContent = rowText(row, data);
    const link = document.createElement('a');
    link.href = row.path;
    link.textContent = row.text;
    item.append(meta, link);
    return item;
  });
  if (rows.length > STRIP_ROWS) {
    const more = document.createElement('li');
    more.className = 'watch__more';
    more.textContent = `외 ${String(rows.length - STRIP_ROWS)}개`;
    items.push(more);
  }
  list.replaceChildren(...items);
  const source = strip.querySelector<HTMLElement>('[data-watch-source]');
  if (source !== null) {
    source.textContent = watchSourceLine(data.week);
    source.hidden = !shown.some((row) => row.states !== null);
  }
  strip.hidden = rows.length === 0;
}

function selectChip(chip: HTMLAnchorElement, chips: readonly HTMLAnchorElement[]): void {
  const key = chip.dataset['chip'];
  for (const other of chips) {
    if (other === chip) other.setAttribute('aria-current', 'true');
    else other.removeAttribute('aria-current');
  }
  for (const result of document.querySelectorAll<HTMLElement>('[data-result]')) {
    result.hidden = result.dataset['result'] !== key;
  }
  // Focus stays on the chip, so the swapped result is announced through a polite status line.
  const status = document.querySelector('[data-chip-status]');
  if (status !== null) status.textContent = chip.dataset['chipSaid'] ?? '';
}

/*
 * Kept in step with CHIP_HASH_PREFIX in landing-result.ts. Importing it would pull that module and
 * its data helpers into the browser bundle for one string.
 */
const CHIP_HASH = /^#c=([\w-]+)$/u;

function mountChips(): void {
  const chips = [...document.querySelectorAll<HTMLAnchorElement>('[data-chip]')];
  // A copied scene link names its chip in the hash; an unknown key leaves the first result.
  const fromHash = CHIP_HASH.exec(window.location.hash)?.[1];
  const linked = chips.find((chip) => chip.dataset['chip'] === fromHash);
  if (linked !== undefined) selectChip(linked, chips);
  for (const chip of chips) {
    chip.addEventListener('click', (event) => {
      // A modified click still opens the question page, as the link says.
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      selectChip(chip, chips);
    });
  }
}

function mountToggles(): void {
  for (const exhibit of document.querySelectorAll<HTMLElement>('[data-exhibit]')) {
    const toggle = exhibit.querySelector<HTMLButtonElement>('[data-exhibit-toggle]');
    if (toggle == null) continue;
    exhibit.dataset['filter'] = 'off';
    toggle.addEventListener('click', () => {
      const isOn = toggle.getAttribute('aria-pressed') !== 'true';
      toggle.setAttribute('aria-pressed', String(isOn));
      exhibit.dataset['filter'] = isOn ? 'on' : 'off';
    });
  }
}

function said(button: HTMLElement, text: string): void {
  // The copy button's status sits beside it inside the disclosure; the watch button's sits under
  // its promise, which the disclosure's own line comes after.
  const scope = button.closest('[data-block="more"]') ?? button.closest('[data-block="actions"]');
  const line = scope?.querySelector('[data-action-said]');
  if (line != null) line.textContent = text;
}

function watchBrandsOf(button: HTMLButtonElement): WatchBrand[] {
  try {
    return WatchBrandsSchema.parse(JSON.parse(button.dataset['watchBrands'] ?? '[]'));
  } catch {
    return [];
  }
}

function showWatchState(button: HTMLButtonElement, isOn: boolean): void {
  // The visible label carries the state, so the button has no aria-pressed: a toggle whose name
  // changes with its state would read as contradictory ("지켜보는 중, not pressed").
  button.dataset['watching'] = String(isOn);
}

function mountWatch(data: WatchData): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-watch-button]')) {
    const slug = button.dataset['slug'];
    if (slug === undefined) continue;
    const why = button.closest('[data-block="actions"]')?.querySelector('[data-watch-why]');
    // The count line and the promise come back as built when the watch is turned off.
    const offLines = why == null ? [] : [...why.childNodes].map((node) => node.cloneNode(true));
    const pressedText = button.dataset['watchOn'] ?? watchReason(data.nextEdition, true);
    const showWatchReason = (onText: string | null): void => {
      if (why == null) return;
      if (onText !== null) why.textContent = onText;
      else why.replaceChildren(...offLines.map((node) => node.cloneNode(true)));
    };
    const brands = watchBrandsOf(button);
    // A stored watch may hold other brands than the button (picked on the question page, an
    // earlier edition's lead brands) or none (a watch made before brands), so the line names those.
    const watched = readWatches(storage()).find((watch) => watch.slug === slug);
    showWatchState(button, watched !== undefined);
    if (watched !== undefined) {
      showWatchReason(
        watchOnLine(
          (watched.brands ?? []).map((brand) => brand.name),
          data.nextEdition,
        ),
      );
    }
    let removeCalendarLink: (() => void) | null = null;
    button.addEventListener('click', () => {
      const wasOn = button.dataset['watching'] === 'true';
      const stored = wasOn
        ? removeWatch(storage(), slug)
        : addWatch(storage(), { slug, week: data.week, brands });
      if (!stored) {
        said(button, '이 브라우저에서는 저장이 막혀 있어 지켜보기를 쓸 수 없어요.');
        return;
      }
      showWatchState(button, !wasOn);
      removeCalendarLink?.();
      removeCalendarLink = null;
      // The strip waits for the next visit: drawn now above the finding, it would push the pressed
      // button out of the screen, so the line under the button carries the confirmation.
      showWatchReason(wasOn ? null : pressedText);
      if (wasOn || why == null) return;
      removeCalendarLink = appendCalendarLink(
        why,
        {
          question: data.questions[slug]?.text ?? '',
          slug,
          brands: brands.map((brand) => brand.name),
          nextEdition: data.nextEdition,
        },
        '\u00a0·\u00a0',
      );
    });
  }
}

function mountCopy(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy-link]')) {
    const path = button.dataset['copyLink'];
    if (path === undefined) continue;
    button.addEventListener('click', () => {
      const url = new URL(path, window.location.origin).href;
      const failed = (): void => {
        said(button, '복사하지 못했어요. 주소 창의 주소를 복사해 주세요.');
      };
      // Absent outside secure contexts, whatever the DOM types say.
      const clipboard = navigator.clipboard as Clipboard | undefined;
      if (clipboard === undefined) {
        failed();
        return;
      }
      clipboard.writeText(url).then(() => {
        said(button, '이 장면의 첫 화면 링크를 복사했어요.');
      }, failed);
    });
  }
}

/** The chip row's search link moves focus into the search, which sits below the result. */
function mountFindLink(): void {
  for (const link of document.querySelectorAll<HTMLAnchorElement>('[data-find-link]')) {
    link.addEventListener('click', () => {
      const input = document.getElementById(link.hash.slice(1));
      if (input instanceof HTMLInputElement) input.focus({ preventScroll: false });
    });
  }
}

function isSeenMark(value: string | undefined): value is SeenMark {
  return SEEN_MARKS.some((mark) => mark === value);
}

function checkBrands(line: HTMLElement): CheckBrand[] | null {
  try {
    return CheckBrandsSchema.parse(JSON.parse(line.dataset['checkBrands'] ?? ''));
  } catch {
    return null;
  }
}

/** Both lines sit in a live region; writing an unchanged text would have it read out again. */
function setChangedText(line: HTMLElement, text: string): void {
  if (line.textContent.trim() !== text) line.textContent = text;
}

interface CheckBlock {
  slug: string;
  reread: () => void;
}

/** One result's check: its buttons, the brand line over its rows and the recount under them. */
function mountCheckBlock(block: HTMLElement): CheckBlock | null {
  const slug = block.dataset['slug'];
  const statusLine = block.querySelector<HTMLElement>('[data-check-status]');
  const outcomeLine = block.querySelector<HTMLElement>('[data-check-outcome]');
  if (slug === undefined || statusLine === null || outcomeLine === null) return null;
  const brands = checkBrands(outcomeLine);
  if (brands === null) return null;
  const groups = [...block.querySelectorAll<HTMLElement>('[data-seen-url]')];
  const urls = groups.map((group) => group.dataset['seenUrl'] ?? '');
  let marks: SeenMarks = readSeen(storage(), slug);
  let isSaved = storage() !== null;

  const redraw = (): void => {
    for (const group of groups) {
      const mark = marks.get(group.dataset['seenUrl'] ?? '');
      for (const button of group.querySelectorAll<HTMLButtonElement>('[data-seen-mark]')) {
        button.setAttribute('aria-pressed', String(button.dataset['seenMark'] === mark));
      }
    }
    const status = checkStatusLine(urls, marks, isSaved);
    setChangedText(statusLine, status.text);
    statusLine.toggleAttribute('data-seen-done', status.isDone);
    setChangedText(outcomeLine, checkOutcomeLine(brands, marks));
  };

  for (const group of groups) {
    const url = group.dataset['seenUrl'] ?? '';
    for (const button of group.querySelectorAll<HTMLButtonElement>('[data-seen-mark]')) {
      const mark = button.dataset['seenMark'];
      if (!isSeenMark(mark)) continue;
      button.addEventListener('click', () => {
        marks = toggleSeen(currentSeen(storage(), slug, marks, isSaved), url, mark);
        // A refused write keeps the marks in memory for this visit; the status line says so.
        isSaved = storeSeen(storage(), slug, marks);
        redraw();
      });
    }
  }
  redraw();
  return {
    slug,
    reread: () => {
      marks = currentSeen(storage(), slug, marks, isSaved);
      redraw();
    },
  };
}

function mountChecks(): void {
  const blocks = [...document.querySelectorAll<HTMLElement>('[data-landing-check]')].flatMap(
    (block) => mountCheckBlock(block) ?? [],
  );
  if (blocks.length === 0) return;
  // A landing restored from the back/forward cache after a press on the question page, or left
  // open in another tab, still holds the marks it read at load.
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) for (const block of blocks) block.reread();
  });
  window.addEventListener('storage', (event) => {
    for (const block of blocks) if (isSeenChange(event.key, block.slug)) block.reread();
  });
}

/** A trip back from a cited page opens the chip whose result it started from. */
function mountFindReturn(): void {
  const chips = [...document.querySelectorAll<HTMLAnchorElement>('[data-chip]')];
  mountFind((block) => {
    const chip = chips.find((item) => item.dataset['chip'] === block.root.dataset['result']);
    if (chip !== undefined) selectChip(chip, chips);
  });
}

export function mountLanding(): void {
  mountChips();
  mountFindReturn();
  mountFindLink();
  mountToggles();
  mountCopy();
  mountChecks();
  const data = readWatchData();
  if (data === null) return;
  renderStrip(data, readWatchNames());
  mountWatch(data);
}
