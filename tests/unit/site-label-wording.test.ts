import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as labelCopy from '../../src/components/label-copy.ts';

// Accusing or verdict words never describe a page or an answer; a quoted disclosure may hold them,
// but no copy we write does.
const BANNED = /가짜|광고글|표절|베낌/;
const BANNED_IN_TITLES = /감사|점검|진단|리포트|노출|가시성|언급률/;
const NEW_PAGE_FILES = [
  'src/components/label-copy.ts',
  'src/components/AnswerBlock.astro',
  'src/components/FilterToggle.astro',
  'src/components/LabelTable.astro',
  'src/components/PairsTable.astro',
  'src/components/AnswerSources.astro',
  'src/components/BeforePaying.astro',
  'src/components/SourceList.astro',
  'src/components/question-top.ts',
  'src/components/changes-view.ts',
  'src/pages/about.astro',
  'src/pages/index.astro',
];

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

describe('label page wording', () => {
  it('no new page file uses an accusing or verdict word', () => {
    const files = [...NEW_PAGE_FILES, ...filesUnder('src/pages/q'), ...filesUnder('src/pages/c')];
    expect(files.filter((path) => BANNED.test(readFileSync(path, 'utf8')))).toEqual([]);
  });

  it('the name and the landing h1 keep the banned title words out', () => {
    expect(labelCopy.SITE_NAME).toBe('협찬 성분표');
    const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/.exec(readFileSync('src/pages/index.astro', 'utf8'));
    expect(h1?.[1]).toBeDefined();
    expect((h1?.[1] ?? '').replace(/<[^>]+>|\{' '\}/g, '')).not.toMatch(BANNED_IN_TITLES);
    expect(labelCopy.brandPageTitle('슬립랩')).toBe('AI가 슬립랩을 추천한 질문');
  });

  it('never calls a page without a label clean or trustworthy', () => {
    const strings = Object.values(labelCopy).filter((value) => typeof value === 'string');
    for (const text of strings) expect(text).not.toMatch(/깨끗|믿을 만|신뢰할/);
  });
});
