/*
 * A question page's behaviour in the browser: watching the question, copying its link and its
 * text, the brand picker, the source filter of "결제 전에 할 일", and the folds that stay open on
 * wide screens. Nothing here makes a request: watches and the brand choice live in localStorage
 * (every access wrapped, so blocked storage leaves the page working), and the brand choice is
 * also in the URL hash so a copied link carries it. Text is set with DOM nodes, never HTML.
 */
import { MAX_PICKED_BRANDS, hashFor, pickedFromHash } from './question-pick.ts';
import { addWatch, isWatching, openStorage, removeWatch, type StorageLike } from './watch.ts';

const WIDE_QUERY = '(min-width: 60em)';
const BRAND_PREFIX = 'hyeopchan:brands:';

function storage(): StorageLike | null {
  return openStorage(() => window.localStorage);
}

function shortDate(week: string): string {
  const [, month = '', day = ''] = week.split('-');
  return `${String(Number(month))}월 ${String(Number(day))}일`;
}

function setText(node: Element | null, text: string): void {
  if (node !== null) node.textContent = text;
}

function mountWatch(): void {
  const button = document.querySelector<HTMLButtonElement>('[data-watch-button]');
  const said = document.querySelector('[data-action-said]');
  const slug = button?.dataset['slug'];
  const week = button?.dataset['week'];
  const next = button?.dataset['next'];
  if (button == null || slug === undefined || week === undefined || next === undefined) return;
  const show = (isOn: boolean): void => {
    button.setAttribute('aria-pressed', String(isOn));
  };
  show(isWatching(storage(), slug));
  button.addEventListener('click', () => {
    const wasOn = button.getAttribute('aria-pressed') === 'true';
    const stored = wasOn ? removeWatch(storage(), slug) : addWatch(storage(), { slug, week });
    if (!stored) {
      setText(said, '이 브라우저에서는 저장이 막혀 있어 지켜보기를 쓸 수 없어요.');
      return;
    }
    show(!wasOn);
    setText(
      said,
      wasOn
        ? '지켜보기를 그만뒀어요.'
        : `지켜보는 중이에요. ${shortDate(next)} 새 에디션에서 바뀌면 첫 화면에 알려 줘요. 이 기기에만 저장돼요.`,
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

function mountCleanFilter(): void {
  const button = document.querySelector<HTMLButtonElement>('[data-clean-toggle]');
  const said = document.querySelector('[data-clean-said]');
  if (button == null) return;
  const keep = parseUrls(button.dataset['cleanUrls']);
  const idle = said?.textContent ?? '';
  button.addEventListener('click', () => {
    const isOn = button.getAttribute('aria-pressed') !== 'true';
    button.setAttribute('aria-pressed', String(isOn));
    let hidden = 0;
    for (const row of document.querySelectorAll<HTMLElement>('[data-source-url]')) {
      const isKept = keep.has(row.dataset['sourceUrl'] ?? '');
      row.toggleAttribute('data-clean-hidden', isOn && !isKept);
      if (isOn && !isKept) hidden += 1;
    }
    if (isOn) {
      for (const fold of document.querySelectorAll<HTMLDetailsElement>('[data-sources-fold]')) {
        fold.open = true;
      }
    }
    setText(
      said,
      isOn
        ? `답변마다 인용한 페이지 목록에서 표시를 찾지 못한 ${String(keep.size)}곳만 남기고 ${String(hidden)}줄을 접었어요. 이미지로 된 표시는 읽지 않아요.`
        : idle,
    );
  });
}

function readStoredBrands(slug: string): string {
  try {
    return storage()?.getItem(`${BRAND_PREFIX}${slug}`) ?? '';
  } catch {
    return '';
  }
}

function storeBrands(slug: string, picked: readonly string[]): void {
  const store = storage();
  if (store === null) return;
  try {
    if (picked.length === 0) store.removeItem(`${BRAND_PREFIX}${slug}`);
    else store.setItem(`${BRAND_PREFIX}${slug}`, picked.join(','));
  } catch {
    // A refused write only loses the choice on reload; the hash still carries it.
  }
}

function mountBrandPicker(): void {
  const root = document.querySelector<HTMLElement>('[data-brands]');
  const picker = root?.querySelector<HTMLElement>('[data-brand-picker]');
  const slug = root?.dataset['slug'];
  if (root == null || picker == null || slug === undefined) return;
  const chips = [...root.querySelectorAll<HTMLButtonElement>('[data-brand-chip]')];
  const rows = [...root.querySelectorAll<HTMLElement>('[data-brand-row]')];
  const more = root.querySelector<HTMLDetailsElement>('[data-brand-more]');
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
    if (more !== null && chosen.size > 0) more.open = true;
    setText(
      said,
      chosen.size === 0
        ? ''
        : `${picked.map(nameOf).join(', ')}의 페이지 수만 보여 줘요. 고른 브랜드는 링크 복사에 담겨요.`,
    );
    const hash = hashFor(picked);
    if (shouldStore) {
      storeBrands(slug, picked);
      history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hash}`);
    }
  };

  const fromHash = pickedFromHash(window.location.hash, keys);
  const initial =
    fromHash.length > 0 ? fromHash : pickedFromHash(`b=${readStoredBrands(slug)}`, keys);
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
  mountCleanFilter();
  mountBrandPicker();
}
