import type { Page } from '@playwright/test';

/**
 * The text content of every element matching any of the selectors, hidden ones included, joined
 * with spaces. Final-edition checks read the site's own copy blocks this way instead of all of
 * `main`, whose quoted page sentences and AI answers may hold any phrase.
 */
export async function copyText(page: Page, selectors: readonly string[]): Promise<string> {
  return page.evaluate(
    (list) =>
      list
        .flatMap((selector) => [...document.querySelectorAll(selector)])
        .map((el) => el.textContent ?? '')
        .join(' ')
        .replace(/\s+/gu, ' '),
    [...selectors],
  );
}
