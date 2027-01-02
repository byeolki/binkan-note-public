/*
 * "표시 직접 찾아보기" in the browser. The tap stores when the visitor left for the cited page; on
 * return (the tab shown again, a page restored from the back/forward cache, or a fresh load after
 * the phone discarded the tab) the time away is read back and the panel takes the button's place.
 * What the visitor presses is kept per question in localStorage (find-record.ts). Nothing is sent
 * anywhere; text is set with DOM nodes only, since page lines come from third-party pages.
 */
import { z } from 'zod';
import {
  allDoneLine,
  awayClass,
  awayHeading,
  awaySeconds,
  clearFindStart,
  findDescription,
  foundSentence,
  nextLabel,
  notFoundNote,
  notFoundSentence,
  readAllFindResults,
  readFindResults,
  readFindStart,
  sharedText,
  storeFindResults,
  storeFindStart,
  tallyFind,
  tallyLine,
  targetNote,
  withResult,
  withoutResult,
  SHARE_COPIED,
  SHARE_FAILED,
  UNSAVED_NOTE,
  type FindResults,
  type FindStart,
} from './find-record.ts';
import { MAX_URL_LENGTH } from './page-seen.ts';
import { openStorage, type StorageLike } from './watch.ts';

const TargetSchema = z.object({
  url: z.string().min(1).max(MAX_URL_LENGTH),
  domain: z.string(),
  quote: z.string(),
  compact: z.string(),
  hint: z.string().nullable(),
  answer: z.object({ text: z.string(), hasWords: z.boolean() }).nullable(),
  weeks: z.string().nullable(),
});
type Target = z.infer<typeof TargetSchema>;

type PanelState = 'away' | 'found' | 'missed';

function storage(): StorageLike | null {
  return openStorage(() => window.localStorage);
}

/*
 * A start kept in memory as well, so a trip still times when storage refuses the write; it lasts
 * as long as this document does.
 */
let memoryStart: FindStart | null = null;

/*
 * Set by a tap and by a return under 3 seconds: the next time this tab is hidden, the start moves
 * to that moment. A trip is then timed from leaving our page, not from a tap followed by reading
 * here (a quick glance back, or a page opened in a background tab).
 */
let isWaitingToLeave = false;

function currentStart(): FindStart | null {
  return readFindStart(storage()) ?? memoryStart;
}

function restartOnLeave(): void {
  if (!isWaitingToLeave) return;
  isWaitingToLeave = false;
  const start = currentStart();
  if (start === null) return;
  const moved = { ...start, startedAt: Date.now() };
  memoryStart = moved;
  storeFindStart(storage(), moved);
}

function dropStart(): void {
  memoryStart = null;
  clearFindStart(storage());
}

function readTargets(panel: HTMLElement): Target[] {
  const node = panel.querySelector('[data-find-targets]');
  try {
    return z.array(TargetSchema).parse(JSON.parse(node?.textContent ?? '[]'));
  } catch {
    return [];
  }
}

function setText(root: ParentNode, selector: string, text: string): void {
  const node = root.querySelector(selector);
  if (node !== null) node.textContent = text;
}

/** One find block: the button, the panel beside it and, on the landing, the quote line above. */
export interface FindBlock {
  slug: string;
  /** The landing result or question page block holding it, for the landing's chip switch. */
  root: HTMLElement;
  /**
   * Reads a stored start back; true when it showed the panel. `reveal` runs first when the block
   * sits in a hidden landing result, so focus can land in it.
   */
  checkReturn: (reveal: () => void) => boolean;
}

function mountBlock(panel: HTMLElement): FindBlock | null {
  const slug = panel.dataset['slug'];
  const week = panel.dataset['week'];
  const root = panel.closest<HTMLElement>('[data-find-root]');
  const open = root?.querySelector<HTMLAnchorElement>('[data-find-open]');
  const targets = readTargets(panel);
  if (slug === undefined || week === undefined || root == null || open == null) return null;
  const [firstTarget] = targets;
  if (firstTarget === undefined) return null;
  const total = Number(panel.dataset['total'] ?? targets.length);
  const moreHref = panel.dataset['moreHref'] ?? null;
  const shortDate = panel.dataset['shortDate'] ?? '';
  let results: FindResults = readFindResults(storage(), slug, week);
  let isSaved = storage() !== null;
  let index = Math.max(
    0,
    targets.findIndex((target) => !results.has(target.url)),
  );
  let seconds: number | null = null;

  const states = [...panel.querySelectorAll<HTMLElement>('[data-find-state]')];
  const stateOf = (name: PanelState): HTMLElement | undefined =>
    states.find((node) => node.dataset['findState'] === name);

  const target = (): Target => targets[index] ?? firstTarget;

  const showTarget = (): void => {
    const shown = target();
    open.href = shown.url;
    setText(root, '[data-find-desc]', findDescription(shown.domain));
    setText(root, '[data-find-line-from]', shown.domain);
    setText(root, '[data-find-line-text]', shown.compact);
    setText(panel, '[data-find-quote]', shown.quote);
    setText(panel, '[data-find-note]', targetNote(shown.domain, shortDate));
    const hint = panel.querySelector<HTMLElement>('[data-find-hint]');
    if (hint !== null) hint.hidden = shown.hint === null;
    setText(panel, '[data-find-hint-text]', shown.hint ?? '');
    for (const link of panel.querySelectorAll<HTMLAnchorElement>(
      '[data-find-trip="reopen"], [data-find-trip="retry"]',
    )) {
      link.href = shown.url;
    }
    const next = index + 1;
    const nextTarget = targets[next];
    for (const link of panel.querySelectorAll<HTMLAnchorElement>('[data-find-trip="next"]')) {
      link.hidden = next >= total;
      link.textContent = nextLabel(total, next + 1);
      if (nextTarget !== undefined) {
        link.href = nextTarget.url;
        link.target = '_blank';
      } else if (moreHref !== null) {
        // The landing carries the first few; the question page lists the rest.
        link.href = moreHref;
        link.removeAttribute('target');
      }
    }
    const done = panel.querySelector<HTMLElement>('[data-find-done]');
    if (done !== null) {
      done.hidden = next < total;
      done.textContent = allDoneLine(total);
    }
  };

  const showState = (name: PanelState | null): void => {
    const hadFocus = panel.contains(document.activeElement);
    panel.hidden = name === null;
    open.hidden = name !== null;
    for (const node of states) node.hidden = node.dataset['findState'] !== name;
    if (name === null) {
      // A trip link tapped in the panel hides with it; the button in its place keeps the keyboard
      // and a screen reader where they were instead of dropping them to the page start.
      if (hadFocus) open.focus();
      return;
    }
    const heading = stateOf(name)?.querySelector<HTMLElement>('[data-find-focus]');
    // Focus carries the new state to a screen reader once, and keeps the keyboard in the panel.
    heading?.focus();
  };

  const fillFound = (): void => {
    const state = stateOf('found');
    if (state === undefined) return;
    setText(state, '[data-find-focus]', foundSentence(seconds));
    const shown = target();
    const answer = state.querySelector<HTMLElement>('[data-find-answer]');
    if (answer !== null) answer.hidden = shown.answer === null;
    setText(state, '[data-find-answer-text]', shown.answer?.text ?? '');
    const words = state.querySelector<HTMLElement>('[data-find-words]');
    if (words !== null) words.hidden = shown.answer?.hasWords !== true;
    const weeks = state.querySelector<HTMLElement>('[data-find-weeks]');
    if (weeks !== null) {
      weeks.hidden = shown.weeks === null;
      weeks.textContent = shown.weeks ?? '';
    }
    const tally = tallyFind([
      ...(isSaved ? readAllFindResults(storage(), week) : [...results.values()]),
    ]);
    setText(state, '[data-find-tally]', tallyLine(tally));
    const saved = state.querySelector<HTMLElement>('[data-find-saved]');
    const unsaved = state.querySelector<HTMLElement>('[data-find-unsaved]');
    if (saved !== null) saved.hidden = !isSaved;
    if (unsaved !== null) {
      unsaved.hidden = isSaved;
      unsaved.textContent = isSaved ? '' : UNSAVED_NOTE;
    }
    setText(state, '[data-find-said]', '');
  };

  const fillMissed = (): void => {
    const state = stateOf('missed');
    if (state === undefined) return;
    setText(state, '[data-find-focus]', notFoundSentence(seconds));
    setText(state, '[data-find-missed-note]', notFoundNote(shortDate));
  };

  const startTrip = (url: string): void => {
    const start = { slug, url, week, startedAt: Date.now() };
    memoryStart = start;
    isWaitingToLeave = true;
    storeFindStart(storage(), start);
  };

  const press = (found: boolean): void => {
    const url = target().url;
    results = withResult(readCurrent(), url, { found, seconds });
    isSaved = storeFindResults(storage(), slug, week, results);
    if (found) fillFound();
    else fillMissed();
    showState(found ? 'found' : 'missed');
  };

  const readCurrent = (): FindResults =>
    isSaved ? readFindResults(storage(), slug, week) : results;

  for (const button of panel.querySelectorAll<HTMLButtonElement>('[data-find-press]')) {
    button.addEventListener('click', () => {
      press(button.dataset['findPress'] === 'found');
    });
  }

  for (const link of root.querySelectorAll<HTMLAnchorElement>('[data-find-trip]')) {
    link.addEventListener('click', () => {
      const kind = link.dataset['findTrip'];
      if (kind === 'next') {
        const next = index + 1;
        if (targets[next] === undefined) return;
        index = next;
      }
      if (kind === 'retry') {
        results = withoutResult(readCurrent(), target().url);
        isSaved = storeFindResults(storage(), slug, week, results);
      }
      const destination = target();
      startTrip(destination.url);
      showTarget();
      /*
       * The browser follows the link after this listener and reads its address then, so the
       * tapped link must still name the page this trip is for; the return rewrites it.
       */
      link.href = destination.url;
      if (kind === 'next') link.target = '_blank';
      // The panel waits for the return; until then the row reads as before the first tap.
      showState(null);
    });
  }

  const share = panel.querySelector<HTMLButtonElement>('[data-find-share]');
  share?.addEventListener('click', () => {
    const text = sharedText({
      question: panel.dataset['question'] ?? '',
      seconds,
      editionLabel: panel.dataset['edition'] ?? '',
    });
    const url = new URL(panel.dataset['scene'] ?? '/', window.location.origin).href;
    const said = (line: string): void => {
      setText(panel, '[data-find-said]', line);
    };
    const copy = (): void => {
      // Absent outside secure contexts, whatever the DOM types say.
      const clipboard = navigator.clipboard as Clipboard | undefined;
      if (clipboard === undefined) {
        said(SHARE_FAILED);
        return;
      }
      clipboard.writeText(`${text} ${url}`).then(
        () => {
          said(SHARE_COPIED);
        },
        () => {
          said(SHARE_FAILED);
        },
      );
    };
    if (typeof navigator.share !== 'function') {
      copy();
      return;
    }
    navigator.share({ text, url }).catch((error: unknown) => {
      // A closed share sheet is the visitor's choice; any other refusal falls back to copying.
      if (error instanceof DOMException && error.name === 'AbortError') return;
      copy();
    });
  });

  showTarget();

  return {
    slug,
    root,
    checkReturn: (reveal) => {
      const start = currentStart();
      if (start === null || start.slug !== slug) return false;
      if (start.week !== week) {
        dropStart();
        return false;
      }
      const position = targets.findIndex((item) => item.url === start.url);
      if (position === -1) return false;
      const elapsed = Date.now() - start.startedAt;
      if (awayClass(elapsed) === 'too_soon') {
        isWaitingToLeave = true;
        return false;
      }
      dropStart();
      index = position;
      seconds = awaySeconds(elapsed);
      showTarget();
      setText(panel, '[data-find-state="away"] [data-find-focus]', awayHeading(seconds));
      if (root.closest('[hidden]') !== null) reveal();
      showState('away');
      return true;
    },
  };
}

/**
 * Mounts every find block and reads a stored start back now and on every return. `reveal` shows
 * the block that holds the returned trip when it is hidden (a landing chip other than the first).
 */
export function mountFind(reveal: (block: FindBlock) => void = () => undefined): void {
  const blocks = [...document.querySelectorAll<HTMLElement>('[data-find-panel]')].flatMap(
    (panel) => mountBlock(panel) ?? [],
  );
  if (blocks.length === 0) return;
  const check = (): void => {
    for (const block of blocks) {
      if (
        block.checkReturn(() => {
          reveal(block);
        })
      )
        return;
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') restartOnLeave();
    else check();
  });
  window.addEventListener('pageshow', check);
  check();
}
