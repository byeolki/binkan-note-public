/*
 * A question page's behaviour in the browser: watching the question, copying its link and its
 * text, the brand picker with its brand rows and step 1, the visitor's check record on the brand
 * pages, the source filters of "결제 전에 할 일" (all pages without a label found, or one picked
 * brand's), the timed trip to a cited page to find its disclosure line (find-client.ts), and the
 * folds that stay open on wide screens. Nothing here makes a request: watches,
 * the brand choice and the check record live in localStorage (every access wrapped, so blocked
 * storage leaves the page working), and the brand choice is also in the URL hash so a copied link
 * carries it. Text is set with DOM nodes, never HTML.
 */
import { z } from 'zod';
import { readBrandChoice, storeBrandChoice } from './brand-choice.ts';
import {
  SEEN_MARKS,
  brandSeenLine,
  currentSeen,
  isSeenChange,
  questionSeenLine,
  readSeen,
  storeSeen,
  toggleSeen,
  type SeenMark,
} from './page-seen.ts';
import { MAX_PICKED_BRANDS, hashFor, pickedFromHash } from './question-pick.ts';
import { questionWatchOnLine } from './kept-names-view.ts';
import {
  WatchBrandsSchema,
  addWatch,
  isWatching,
  openStorage,
  removeWatch,
  type StorageLike,
  type WatchBrand,
} from './watch.ts';
import { appendCalendarLink } from './watch-calendar-link.ts';
import { mountFind } from './find-client.ts';

const WIDE_QUERY = '(min-width: 60em)';

function storage(): StorageLike | null {
  return openStorage(() => window.localStorage);
}

function setText(node: Element | null, text: string): void {
  if (node !== null) node.textContent = text;
}

const WatchChoicesSchema = z.array(z.tuple([z.string(), z.string().min(1), z.string().min(1)]));

/** The brands to store: the picked ones in pick order, else the two the page opens with. */
function brandsToWatch(button: HTMLButtonElement): WatchBrand[] {
  try {
    const choices = WatchChoicesSchema.parse(JSON.parse(button.dataset['watchChoices'] ?? '[]'));
    const picked = pickedFromHash(
      window.location.hash,
      choices.map(([key]) => key),
    ).flatMap((key) => {
      const choice = choices.find(([known]) => known === key);
      return choice === undefined ? [] : [{ entityId: choice[1], name: choice[2] }];
    });
    if (picked.length > 0) return picked;
    return WatchBrandsSchema.parse(JSON.parse(button.dataset['watchBrands'] ?? '[]'));
  } catch {
    return [];
  }
}

function mountWatch(): void {
  const button = document.querySelector<HTMLButtonElement>('[data-watch-button]');
  const said = document.querySelector('[data-action-said]');
  const slug = button?.dataset['slug'];
  const week = button?.dataset['week'];
  const next = button?.dataset['next'];
  if (button == null || slug === undefined || week === undefined || next === undefined) return;
  // Same toggle pattern as the landing: the visible label carries the state, without aria-pressed.
  const show = (isOn: boolean): void => {
    button.dataset['watching'] = String(isOn);
  };
  show(isWatching(storage(), slug));
  let removeCalendarLink: (() => void) | null = null;
  button.addEventListener('click', () => {
    const wasOn = button.dataset['watching'] === 'true';
    const brands = brandsToWatch(button);
    const stored = wasOn
      ? removeWatch(storage(), slug)
      : addWatch(storage(), { slug, week, brands });
    if (!stored) {
      setText(said, '이 브라우저에서는 저장이 막혀 있어 지켜보기를 쓸 수 없어요.');
      return;
    }
    show(!wasOn);
    removeCalendarLink?.();
    removeCalendarLink = null;
    const names = brands.map((brand) => brand.name);
    setText(said, wasOn ? '지켜보기를 그만뒀어요.' : questionWatchOnLine(names, next));
    if (wasOn || said === null) return;
    removeCalendarLink = appendCalendarLink(
      said,
      { question: button.dataset['question'] ?? '', slug, brands: names, nextEdition: next },
      '\u00a0',
    );
  });
}

function writeClipboard(text: string, done: () => void, failed: () => void): void {
  // Absent outside secure contexts, whatever the DOM types say.
  const clipboard = navigator.clipboard as Clipboard | undefined;
  if (clipboard === undefined) {
    failed();
    return;
  }
  clipboard.writeText(text).then(done, failed);
}

function mountCopyLink(): void {
  const button = document.querySelector<HTMLButtonElement>('[data-copy-link]');
  const said = document.querySelector('[data-action-said]');
  if (button == null) return;
  button.addEventListener('click', () => {
    const url = `${window.location.origin}${window.location.pathname}${window.location.hash.startsWith('#b=') ? window.location.hash : ''}`;
    const withBrands = url.includes('#b=');
    writeClipboard(
      url,
      () => {
        setText(said, withBrands ? '고른 브랜드가 담긴 링크를 복사했어요.' : '링크를 복사했어요.');
      },
      () => {
        setText(said, '복사하지 못했어요. 주소 창의 주소를 복사해 주세요.');
      },
    );
  });
}

function mountCopyQuestion(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy-question]')) {
    const idle = button.textContent;
    button.addEventListener('click', () => {
      writeClipboard(
        button.dataset['copyQuestion'] ?? '',
        () => {
          button.textContent = button.dataset['copiedText'] ?? idle;
        },
        () => {
          button.textContent = '복사하지 못했어요';
        },
      );
    });
  }
}

function parseUrls(raw: string | undefined): Set<string> {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]');
    return new Set(Array.isArray(parsed) ? parsed.filter((url) => typeof url === 'string') : []);
  } catch {
    return new Set();
  }
}

/** The source-list filters; one at a time, since each keeps its own set of rows. */
interface SourceFilters {
  /** Turns off the active filter when it matches `selector` and its button is not in `kept`. */
  releaseExcept: (kept: ReadonlySet<HTMLButtonElement>, selector: string) => void;
}

interface SourceFilter {
  button: HTMLButtonElement;
  keep: Set<string>;
  said: Element | null;
  idle: string;
  onText: (hidden: number) => string;
  /** Brings the kept rows into view; the brand filters sit far above the source lists. */
  shouldScroll: boolean;
}

function sourceFilters(): SourceFilter[] {
  const filters: SourceFilter[] = [];
  const clean = document.querySelector<HTMLButtonElement>('[data-clean-toggle]');
  if (clean !== null) {
    const keep = parseUrls(clean.dataset['cleanUrls']);
    const said = document.querySelector('[data-clean-said]');
    filters.push({
      button: clean,
      keep,
      said,
      idle: said?.textContent ?? '',
      onText: (hidden) =>
        `이 질문의 인용 페이지 가운데 표시를 찾지 못한 ${String(keep.size)}곳만 답변별 목록에 남기고 ${String(hidden)}줄을 접었어요. 이미지로 된 표시는 읽지 않아요.`,
      shouldScroll: false,
    });
  }
  const brandSaid = document.querySelector('[data-brand-filter-said]');
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-brand-filter]')) {
    const onSaid = button.dataset['filterSaid'] ?? '';
    filters.push({
      button,
      keep: parseUrls(button.dataset['cleanUrls']),
      said: brandSaid,
      idle: '',
      onText: () => onSaid,
      shouldScroll: true,
    });
  }
  return filters;
}

function mountSourceFilters(): SourceFilters {
  const filters = sourceFilters();
  const show = (active: SourceFilter | null): void => {
    let hidden = 0;
    const rows = [...document.querySelectorAll<HTMLElement>('[data-source-url]')];
    for (const row of rows) {
      const isHidden = active !== null && !active.keep.has(row.dataset['sourceUrl'] ?? '');
      row.toggleAttribute('data-clean-hidden', isHidden);
      if (isHidden) hidden += 1;
    }
    for (const filter of filters) {
      filter.button.setAttribute('aria-pressed', String(filter === active));
    }
    for (const said of new Set(filters.map((filter) => filter.said))) {
      const owner = filters.find((filter) => filter.said === said && filter === active);
      const idle = filters.find((filter) => filter.said === said)?.idle ?? '';
      setText(said, owner === undefined ? idle : owner.onText(hidden));
    }
    if (active === null) return;
    for (const fold of document.querySelectorAll<HTMLDetailsElement>('[data-sources-fold]')) {
      fold.open = true;
    }
    if (active.shouldScroll) {
      rows
        .find((row) => !row.hasAttribute('data-clean-hidden'))
        ?.scrollIntoView({ block: 'center' });
    }
  };
  let active: SourceFilter | null = null;
  for (const filter of filters) {
    filter.button.addEventListener('click', () => {
      active = active === filter ? null : filter;
      show(active);
    });
  }
  return {
    releaseExcept: (kept, selector) => {
      if (active === null || kept.has(active.button) || !active.button.matches(selector)) return;
      active = null;
      show(null);
    },
  };
}

/**
 * The brand rows and step-1 entries in first-HTML order. Captured once at mount because every
 * arrangement moves nodes, so reading the DOM again would return the last pick's order.
 */
interface BrandOrder {
  rows: readonly HTMLElement[];
  entries: readonly HTMLElement[];
}

/**
 * Puts the brands on screen in order: with no choice the default rows in their first-HTML places,
 * else the picked rows first in pick order. Step 1 lists the same brands in the same order. A
 * brand filter left on for a brand no longer on screen is turned off, so the source list never
 * stays narrowed by a line the visitor cannot see.
 */
function arrangeBrands(
  root: HTMLElement,
  picked: readonly string[],
  firstOrder: BrandOrder,
  filters: SourceFilters,
): void {
  const rowsRoot = root.querySelector<HTMLElement>('[data-brand-rows]');
  const more = root.querySelector<HTMLDetailsElement>('[data-brand-more]');
  const { rows, entries } = firstOrder;
  if (rowsRoot !== null) {
    for (const row of rows) {
      if (row.hasAttribute('data-default-row')) rowsRoot.insertBefore(row, more);
      else more?.append(row);
    }
    for (const key of [...picked].reverse()) {
      const row = rows.find((item) => item.dataset['brandRow'] === key);
      if (row !== undefined) rowsRoot.prepend(row);
    }
  }
  const list = document.querySelector('[data-brand-step-list]');
  const onScreen =
    picked.length > 0
      ? picked
      : rows
          .filter((row) => row.hasAttribute('data-default-row'))
          .map((row) => row.dataset['brandRow'] ?? '');
  const kept = new Set<HTMLButtonElement>();
  for (const entry of entries) list?.append(entry);
  for (const key of onScreen) {
    const entry = entries.find((item) => item.dataset['brandStep'] === key);
    if (entry === undefined) continue;
    list?.append(entry);
    const button = entry.querySelector<HTMLButtonElement>('[data-brand-filter]');
    if (button !== null) kept.add(button);
  }
  for (const entry of entries) {
    entry.toggleAttribute('hidden', !onScreen.includes(entry.dataset['brandStep'] ?? ''));
  }
  filters.releaseExcept(kept, '[data-brand-filter]');
}

function mountBrandPicker(filters: SourceFilters): void {
  const root = document.querySelector<HTMLElement>('[data-brands]');
  const picker = root?.querySelector<HTMLElement>('[data-brand-picker]');
  const slug = root?.dataset['slug'];
  if (root == null || picker == null || slug === undefined) return;
  const chips = [...root.querySelectorAll<HTMLButtonElement>('[data-brand-chip]')];
  const rows = [...root.querySelectorAll<HTMLElement>('[data-brand-row]')];
  const firstOrder: BrandOrder = {
    rows,
    entries: [...document.querySelectorAll<HTMLElement>('[data-brand-step]')],
  };
  const said = root.querySelector('[data-pick-said]');
  const keys = chips.map((chip) => chip.dataset['brandChip'] ?? '');
  const nameOf = (key: string): string =>
    rows.find((row) => row.dataset['brandRow'] === key)?.getAttribute('aria-label') ?? key;

  const apply = (picked: readonly string[], shouldStore: boolean): void => {
    const chosen = new Set(picked);
    for (const chip of chips) {
      const isOn = chosen.has(chip.dataset['brandChip'] ?? '');
      chip.setAttribute('aria-pressed', String(isOn));
      chip.disabled = !isOn && chosen.size >= MAX_PICKED_BRANDS;
    }
    for (const row of rows)
      row.toggleAttribute('data-picked-row', chosen.has(row.dataset['brandRow'] ?? ''));
    root.toggleAttribute('data-picked', chosen.size > 0);
    arrangeBrands(root, picked, firstOrder, filters);
    setText(
      said,
      chosen.size === 0
        ? ''
        : `${picked.map(nameOf).join(', ')}의 페이지 수만 보여 줘요. 고른 브랜드는 링크 복사에 담겨요.`,
    );
    const hash = hashFor(picked);
    if (shouldStore) {
      // A refused write only loses the choice on reload; the hash still carries it.
      storeBrandChoice(storage(), slug, picked);
      history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hash}`);
    }
  };

  const fromHash = pickedFromHash(window.location.hash, keys);
  const initial =
    fromHash.length > 0 ? fromHash : pickedFromHash(`b=${readBrandChoice(storage(), slug)}`, keys);
  let picked = initial;
  apply(picked, fromHash.length === 0 && initial.length > 0);
  for (const chip of chips) {
    chip.addEventListener('click', () => {
      const key = chip.dataset['brandChip'] ?? '';
      picked = picked.includes(key)
        ? picked.filter((item) => item !== key)
        : [...picked, key].slice(0, MAX_PICKED_BRANDS);
      apply(picked, true);
    });
  }
}

function isSeenMark(value: string | undefined): value is SeenMark {
  return SEEN_MARKS.some((mark) => mark === value);
}

function seenUrls(groups: readonly HTMLElement[]): string[] {
  return groups.map((group) => group.dataset['seenUrl'] ?? '');
}

/**
 * The two buttons under each brand page and the lines that count them. Groups are captured once at
 * mount; a brand pick moves their nodes and never rebuilds them, and each redraw finds a line's
 * groups by DOM ancestry, so a moved row keeps its marks. A page listed under two brands shares
 * its mark through its URL.
 */
function mountPageSeen(): void {
  const root = document.querySelector<HTMLElement>('[data-brands]');
  const slug = root?.dataset['slug'];
  if (root == null || slug === undefined) return;
  const groups = [...root.querySelectorAll<HTMLElement>('[data-seen-url]')];
  if (groups.length === 0) return;
  let marks = readSeen(storage(), slug);
  let isSaved = storage() !== null;

  const redraw = (): void => {
    for (const group of groups) {
      const mark = marks.get(group.dataset['seenUrl'] ?? '');
      for (const button of group.querySelectorAll<HTMLButtonElement>('[data-seen-mark]')) {
        button.setAttribute('aria-pressed', String(button.dataset['seenMark'] === mark));
      }
    }
    for (const line of root.querySelectorAll<HTMLElement>('[data-brand-seen]')) {
      const block = line.closest('[data-brand-pages]');
      const inBlock = groups.filter((group) => block?.contains(group) === true);
      const isFolded = (group: HTMLElement): boolean =>
        group.closest('details.brand__more-pages') !== null;
      const { text, isDone } = brandSeenLine(
        {
          open: seenUrls(inBlock.filter((group) => !isFolded(group))),
          folded: seenUrls(inBlock.filter(isFolded)),
        },
        marks,
      );
      setText(line, text);
      line.toggleAttribute('data-seen-done', isDone);
    }
    setText(
      document.querySelector('[data-seen-said]'),
      questionSeenLine(seenUrls(groups), marks, isSaved),
    );
  };

  for (const group of groups) {
    const url = group.dataset['seenUrl'] ?? '';
    for (const button of group.querySelectorAll<HTMLButtonElement>('[data-seen-mark]')) {
      const mark = button.dataset['seenMark'];
      if (!isSeenMark(mark)) continue;
      button.addEventListener('click', () => {
        marks = toggleSeen(currentSeen(storage(), slug, marks, isSaved), url, mark);
        // A refused write keeps the marks in memory for this visit; the list line says so.
        isSaved = storeSeen(storage(), slug, marks);
        redraw();
      });
    }
  }
  const reread = (): void => {
    marks = currentSeen(storage(), slug, marks, isSaved);
    redraw();
  };
  // A page restored from the back/forward cache, or left open in another tab, still holds the
  // marks it read at load; the clear on /about or a press elsewhere has changed the store since.
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) reread();
  });
  window.addEventListener('storage', (event) => {
    if (isSeenChange(event.key, slug)) reread();
  });
  redraw();
}

/** Folds that phones keep closed open on wide screens, where the page has room for them. */
function openWideFolds(): void {
  if (!window.matchMedia(WIDE_QUERY).matches) return;
  for (const fold of document.querySelectorAll<HTMLDetailsElement>('details[data-open-wide]')) {
    fold.open = true;
  }
}

/** A link to a sentence, pair or page inside a closed fold opens that fold first. */
function openFoldOf(hash: string): void {
  if (hash.length < 2 || hash.startsWith('#b=')) return;
  let id: string;
  try {
    id = decodeURIComponent(hash.slice(1));
  } catch {
    // A hand-typed hash with a broken escape names no element; leave every fold as it is.
    return;
  }
  const target = document.getElementById(id);
  let fold = target?.closest('details');
  while (fold != null) {
    fold.open = true;
    fold = fold.parentElement?.closest('details');
  }
}

export function mountQuestion(): void {
  openWideFolds();
  openFoldOf(window.location.hash);
  window.addEventListener('hashchange', () => {
    openFoldOf(window.location.hash);
  });
  mountWatch();
  mountCopyLink();
  mountCopyQuestion();
  mountBrandPicker(mountSourceFilters());
  mountPageSeen();
  mountFind();
}
