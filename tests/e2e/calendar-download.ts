import { readFileSync } from 'node:fs';
import { expect, type Locator, type Page } from '@playwright/test';
import {
  watchCalendarDay,
  watchCalendarFileName,
  watchCalendarLinkText,
} from '../../src/components/watch-calendar.ts';

/**
 * Collects the page's http(s) requests; a Blob download is no request leaving the page. Font files
 * are left out: the self-hosted font is split by unicode-range, so a sentence with a new glyph
 * (the unpress line's 뒀) loads one more subset of the same font, which says nothing about how the
 * calendar file is made.
 */
export function collectRequests(page: Page): string[] {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'font') return;
    if (/^https?:/u.test(request.url())) requests.push(request.url());
  });
  return requests;
}

/**
 * Checks the calendar link a pressed watch line shows, then downloads its file and checks that it
 * holds the event day and the question page address.
 */
export async function expectCalendarDownload(
  page: Page,
  link: Locator,
  slug: string,
  nextEdition: string,
): Promise<void> {
  await expect(link).toHaveText(watchCalendarLinkText(nextEdition));
  await expect(link).toHaveAttribute('download', watchCalendarFileName(slug));
  expect(await link.getAttribute('href')).toMatch(/^blob:/u);
  const downloading = page.waitForEvent('download');
  await link.click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(watchCalendarFileName(slug));
  const text = readFileSync(await download.path(), 'utf8');
  expect(text.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
  const lines = text.replaceAll('\r\n ', '').split('\r\n');
  expect(lines).toContain(
    `DTSTART;VALUE=DATE:${watchCalendarDay(nextEdition).replaceAll('-', '')}`,
  );
  expect(lines).toContain(`URL:${new URL(`/q/${slug}/`, page.url()).href}`);
}
