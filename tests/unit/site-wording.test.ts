import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Checklist pages are mostly third-party pages a brand cannot edit, so the site never calls
// them "pages you can touch"; the shared label "대응 방법이 있는 유형의 페이지" is used instead.
const BANNED_PHRASE = '손댈 수 있는';
const ROOTS = ['src', 'fixtures/snapshot'];
const TEXT_FILE = /\.(?:astro|ts|json|css)$/u;

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return filesUnder(path);
    return TEXT_FILE.test(name) ? [path] : [];
  });
}

describe('site wording', () => {
  it(`no source or snapshot text says "${BANNED_PHRASE}"`, () => {
    const hits = ROOTS.flatMap(filesUnder).filter((path) =>
      readFileSync(path, 'utf8').includes(BANNED_PHRASE),
    );
    expect(hits).toEqual([]);
  });
});
