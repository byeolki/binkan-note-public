import { describe, expect, it } from 'vitest';
import {
  findApiCallsInScripts,
  findApiKeys,
  findDenyListedPaths,
  findPagesWithoutAttribution,
  findPagesWithoutEdition,
  findPlaceholderText,
  formatResults,
  hasEditionLabel,
  parseArgs,
  runChecks,
  toFilterRepoPathLines,
  type TextFile,
} from '../../scripts/check-submission.ts';

// Built at runtime so this file never contains a string the key scan would flag.
const FAKE_KEY = ['grk', 'Ab12Cd34Ef56Gh78'].join('_');

const PAGE_OK = `<html><body><header><p class="edition-meta" data-testid="header-edition" data-astro-cid-x>
<span>2026년 12월 13일 에디션</span><a href="https://www.genrank.com">출처: GenRank.com</a></p></header></body></html>`;

function file(path: string, content: string): TextFile {
  return { path, content };
}

describe('findDenyListedPaths', () => {
  it('flags every deny-list entry, at the root and nested where the entry allows', () => {
    const flagged = [
      'CLAUDE.md',
      'src/CLAUDE.md',
      'CLAUDE.local.md',
      'AGENTS.override.md',
      'AGENTS.md',
      '.claude/settings.json',
      'pkg/.claude/x',
      '.cursorrules',
      '.cursor/rules/a.mdc',
      '.github/copilot-instructions.md',
      'notes/system-prompt.txt',
      'src/Prompts/a.ts',
      'docs/context/design.md',
      'docs/plans/a.md',
      'ops/export-public.sh',
      '.env',
      '.env.local',
      'config/.env.example',
      'probe/raw/a.json',
    ];
    const result = findDenyListedPaths(flagged);
    expect(result).toHaveLength(flagged.length);
    expect(result).toContain('ops/export-public.sh (deny-list entry ops/)');
  });

  it('keeps ordinary paths, including look-alikes', () => {
    const kept = [
      'README.md',
      'docs/README.md',
      'docs/CLAUDE-notes.txt',
      'src/ops/thing.ts',
      'tests/probe.test.ts',
      'scripts/probe.ts',
      '.github/workflows/ci.yml',
      'src/environment.ts',
      'docs/contextual.md',
      '',
    ];
    expect(findDenyListedPaths(kept)).toEqual([]);
  });

  it('reports each path once, sorted', () => {
    expect(findDenyListedPaths(['ops/b', 'ops/a', 'ops/b'])).toEqual([
      'ops/a (deny-list entry ops/)',
      'ops/b (deny-list entry ops/)',
    ]);
  });
});

describe('findApiKeys', () => {
  it('reports file and line of a key-shaped string', () => {
    const files = [file('a.ts', `const a = 1;\nconst key = "${FAKE_KEY}";\n`)];
    expect(findApiKeys(files)).toEqual(['a.ts:2']);
  });

  it('ignores the bare prefix in prose', () => {
    expect(findApiKeys([file('a.md', 'keys start with grk_ and grk_… only')])).toEqual([]);
  });
});

describe('attribution and edition label', () => {
  it('passes a page that renders both', () => {
    expect(findPagesWithoutAttribution([file('dist/index.html', PAGE_OK)])).toEqual([]);
    expect(findPagesWithoutEdition([file('dist/index.html', PAGE_OK)])).toEqual([]);
  });

  it('flags a page without the attribution', () => {
    const page = file('dist/x.html', PAGE_OK.replace('출처: GenRank.com', 'GenRank'));
    expect(findPagesWithoutAttribution([page])).toEqual(['dist/x.html']);
  });

  it('requires the label inside the header edition element', () => {
    expect(hasEditionLabel('<p>2026년 12월 13일 에디션</p>')).toBe(false);
    expect(
      hasEditionLabel(
        '<p data-testid="header-edition"><span></span></p><p>2026년 12월 13일 에디션</p>',
      ),
    ).toBe(false);
    expect(hasEditionLabel(PAGE_OK)).toBe(true);
  });
});

describe('findApiCallsInScripts', () => {
  it('flags API URLs in JS files and inline scripts', () => {
    const files = [
      file('dist/_astro/a.js', 'fetch("https://www.genrank.com/api/v2/runs")'),
      file('dist/b.html', '<script type="module">fetch("https://genrank.com/api/v2/x")</script>'),
    ];
    expect(findApiCallsInScripts(files)).toEqual(['dist/_astro/a.js', 'dist/b.html']);
  });

  it('ignores plain links in HTML and the key page link', () => {
    const files = [
      file('dist/c.html', '<a href="https://www.genrank.com/api/v2/docs">문서</a>'),
      file('dist/_astro/d.js', 'const u = "https://www.genrank.com/api-key";'),
    ];
    expect(findApiCallsInScripts(files)).toEqual([]);
  });
});

describe('findPlaceholderText', () => {
  it('reports file and line', () => {
    expect(findPlaceholderText([file('dist/a.html', 'x\n<p>작성 예정</p>')])).toEqual([
      'dist/a.html:2',
    ]);
  });
});

describe('runChecks', () => {
  const clean = {
    historyPaths: ['src/a.ts', 'README.md'],
    trackedFiles: [file('src/a.ts', 'export {}')],
    dist: [file('dist/index.html', PAGE_OK)],
  };

  it('passes a clean tree with named checks', () => {
    const results = runChecks(clean);
    expect(results.map((r) => r.name)).toEqual([
      'deny-listed-paths-in-history',
      'api-key-pattern',
      'attribution-on-every-page',
      'edition-label-on-every-page',
      'no-genrank-api-in-shipped-js',
      'no-placeholder-text',
    ]);
    expect(results.every((r) => r.failures.length === 0)).toBe(true);
  });

  it('skips the history check in tree-only mode and dist checks without dist', () => {
    const results = runChecks({ ...clean, historyPaths: null, dist: null });
    const skipped = results.filter((r) => r.skipped !== undefined).map((r) => r.name);
    expect(skipped).toEqual([
      'deny-listed-paths-in-history',
      'attribution-on-every-page',
      'edition-label-on-every-page',
      'no-genrank-api-in-shipped-js',
      'no-placeholder-text',
    ]);
  });

  it('fails when dist has no pages', () => {
    const results = runChecks({ ...clean, dist: [] });
    expect(results.find((r) => r.name === 'attribution-on-every-page')?.failures).toEqual([
      'dist/ has no HTML pages',
    ]);
  });

  it('formats failures with their details', () => {
    const results = runChecks({ ...clean, historyPaths: ['CLAUDE.md'] });
    const text = formatResults(results);
    expect(text).toContain(
      'FAIL deny-listed-paths-in-history (1)\n  - CLAUDE.md (deny-list entry CLAUDE.md)',
    );
    expect(text).toContain('PASS api-key-pattern');
  });
});

describe('toFilterRepoPathLines', () => {
  it('prints one regex line per rule', () => {
    const lines = toFilterRepoPathLines().trimEnd().split('\n');
    expect(lines).toHaveLength(11);
    expect(lines.every((line) => line.startsWith('regex:'))).toBe(true);
    expect(lines).toContain('regex:^ops/');
  });
});

describe('parseArgs', () => {
  it('reads flags and the root', () => {
    expect(parseArgs(['--tree-only', '--root', '/tmp/x', '--no-dist'])).toEqual({
      root: '/tmp/x',
      treeOnly: true,
      noDist: true,
      printFilterPaths: false,
    });
  });

  it('rejects unknown arguments', () => {
    expect(() => parseArgs(['--fast'])).toThrow('unknown argument: --fast');
  });
});
