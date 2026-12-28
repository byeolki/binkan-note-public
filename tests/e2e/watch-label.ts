import { expect, type Locator } from '@playwright/test';

export const WATCH_LABELS = { off: '이 질문 지켜보기', on: '지켜보는 중' } as const;

/** Phones and tablets draw the action buttons at the 44px tap height below this width. */
const TAP_WIDTH_BELOW = 960;
const TAP_HEIGHT = 44;

/**
 * Checks that the watch button shows its state in its own visible text and that the accessible
 * name is that same text, with no aria-pressed beside it.
 */
export async function expectWatchLabel(button: Locator, isWatching: boolean): Promise<void> {
  const label = isWatching ? WATCH_LABELS.on : WATCH_LABELS.off;
  await expect(button).toHaveText(label, { useInnerText: true });
  await expect(button).toHaveAccessibleName(label);
  await expect(button).toHaveAttribute('data-watching', String(isWatching));
  await expect(button).not.toHaveAttribute('aria-pressed');
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Page coordinates, so a scroll caused by the click does not read as movement. */
export function pageBox(locator: Locator): Promise<Box> {
  return locator.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return {
      x: rect.left + window.scrollX,
      y: rect.top + window.scrollY,
      width: rect.width,
      height: rect.height,
    };
  });
}

/** On a tap-sized layout the button must stay at least 44px tall in both states. */
export function expectTapHeight(box: Box, viewportWidth: number): void {
  if (viewportWidth >= TAP_WIDTH_BELOW) return;
  expect(box.height).toBeGreaterThanOrEqual(TAP_HEIGHT);
}
