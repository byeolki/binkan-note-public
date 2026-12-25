import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { Page } from '@playwright/test';

/*
 * Specs that build a fixture variant into a temporary directory serve it through request routing,
 * since the preview server of the run serves the checkout's own dist/.
 */

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.xml': 'application/xml',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

/** Answers every request of `page` from `outDir`, as the preview server would. */
export async function serveFrom(page: Page, outDir: string): Promise<void> {
  await page.route('**/*', async (route) => {
    const decoded = decodeURIComponent(new URL(route.request().url()).pathname);
    const path = join(outDir, decoded.endsWith('/') ? `${decoded}index.html` : decoded);
    const file = existsSync(path) && statSync(path).isFile() ? path : join(path, 'index.html');
    if (!existsSync(file)) {
      await route.fulfill({ status: 404, body: '' });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
      body: readFileSync(file),
    });
  });
}
