import { describe, expect, it } from 'vitest';
import {
  findApiCallsInScripts,
  caseless,
  DENY_RULES,
  findApiKeys,
  findDenyListedPaths,
  findKeysInIdentities,
  findKeysInMessages,
  findKeysInPatch,
  findKeysInPaths,
  findJwtLikeTokens,
  findJwtLikeTokensInPaths,
  formatSummary,
  maskKeys,
  maskSecrets,
  maskTokens,
  tokenSearchText,
  findReadmeProblems,
  findReadmeReleaseProblems,
  findTopLevelOutsideAllowList,
  markedElementText,
  parseCommitMessages,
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

// Built at runtime so this file never contains a string the token check would flag.
const FAKE_JWT = [
  ['eyJ', 'hbGciOiJIUzI1NiJ9'].join(''),
  ['eyJ', 'zdWIiOiJ0ZXN0In0'].join(''),
  'c2lnbmF0dXJlX29mX2FfZmFrZV90b2tlbl9mb3JfdGVzdHM',
].join('.');
const SHARE_URL = `https://cafe.naver.com/x/1?art=${FAKE_JWT}`;

const EDITION = 'data-testid="footer-source"';

const PAGE_OK = `<html><body><footer><p class="site-footer__source" data-testid="footer-source" data-astro-cid-x>
<a href="https://www.genrank.com">출처: GenRank.com</a> · <span>2026년 12월 13일 에디션</span></p></footer></body></html>`;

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
      'docs/README.md',
      'docs/status.md',
      'ops/export-public.sh',
      '.env',
      '.env.local',
      'config/.env.example',
      'probe/raw/a.json',
      'claude.md',
      'Claude.local.md',
      'agents.md',
      'pkg/Agents.MD',
      'GEMINI.md',
      'gemini.md',
      '.Claude/settings.json',
      '.gemini/settings.json',
      '.codex/config.toml',
      '.aider.conf.yml',
      '.aiderignore',
      '.windsurfrules',
      '.windsurf/rules/a.md',
      '.clinerules',
      '.clinerules/a.md',
      '.github/instructions/a.instructions.md',
      '.mcp.json',
      'paseo.json',
      '.paseo/x',
      '.agents/skills/a.md',
      'Docs/x.md',
      'OPS/run.sh',
      'src/CLAUDE.md.bak',
      'CLAUDE.md.orig',
      'claude.markdown',
      'AGENT.md',
      'pkg/agent.md',
      'src/claude.ts',
      'agents',
      '.junie/guidelines.md',
      'src/.junie/a.md',
      '.kiro/steering/a.md',
      '.roo/rules/a.md',
      '.continue/config.yaml',
      '.amazonq/rules/a.md',
      'src/CLAUDE-notes.md',
      'CLAUDE-notes.md.bak',
      'src/claude_rules.txt~',
      'src/claude_rules.md',
      'src/AGENTS-guide.md',
      'CLAUDE-notes.txt',
      'gemini_notes',
      'src/Claude_Rules.MDC',
      'src/claude-3.5-rules.md',
      'claude_rules.md',
      'AGENTS-guide',
      'src/claude-notes.markdown',
      'src/gemini_v2.TXT',
      'llms.txt',
      'public/llms.txt',
      'public/LLMS-full.txt',
    ];
    const result = findDenyListedPaths(flagged);
    expect(result).toHaveLength(flagged.length);
    expect(result).toContain('ops/export-public.sh (deny-list entry ops/)');
  });

  it('keeps ordinary paths, including look-alikes', () => {
    const kept = [
      'README.md',
      'src/docs/a.md',
      'src/ops/thing.ts',
      'tests/probe.test.ts',
      'scripts/probe.ts',
      '.github/workflows/ci.yml',
      'src/environment.ts',
      'src/agents/a.ts',
      'src/agentic.ts',
      'src/claudette.md',
      'src/geminis/a.ts',
      '.roomodes',
      '.github/workflows/instructions.yml',
      'mcp.json',
      'src/agentic-card.ts',
      'src/agents-list/a.ts',
      'public/llms.json',
      'src/llms.ts',
      'src/gemini-3.5-flash.svg',
      'public/claude-haiku-5.5.png',
      'gemini_config.json',
      'src/agents/x.ts',
      'src/claude-3.5-sonnet.webp',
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

describe('JWT-like tokens', () => {
  it('reports file and line and never the token', () => {
    const files = [file('dist/site.json', `{\n"url": "${SHARE_URL}"\n}`)];
    const found = findJwtLikeTokens(files);
    expect(found).toEqual(['dist/site.json:2']);
    expect(found.join('')).not.toContain('eyJ');
  });

  it('flags a header and payload without a signature', () => {
    const token = FAKE_JWT.split('.').slice(0, 2).join('.');
    expect(findJwtLikeTokens([file('a.html', token)])).toEqual(['a.html:1']);
  });

  it('ignores short look-alikes', () => {
    expect(findJwtLikeTokens([file('a.md', 'eyJabc.eyJdef and eyJ alone')])).toEqual([]);
  });

  it('masks a token in a file name, signature included', () => {
    expect(findJwtLikeTokensInPaths([`src/${FAKE_JWT}.txt`])).toEqual([
      'src/eyJ<masked>.txt (file name)',
    ]);
  });

  const [header = '', payload = '', signature = ''] = FAKE_JWT.split('.');
  const escapedDots = [
    String.raw`\u002e`,
    String.raw`\u002E`,
    String.raw`\x2e`,
    '%2E',
    '%2e',
    '&#46;',
    '&#046;',
    '&#x2e;',
    '&#X2E;',
    '&period;',
    String.raw`\u{2e}`,
    String.raw`\u{002E}`,
    String.raw`\056`,
    '%252E',
    '%25252e',
    '&#46',
  ];

  it.each(escapedDots)('flags a token whose dot is written as %s', (dot) => {
    const line = `see ?art=${header}${dot}${payload}${dot}${signature}`;
    expect(findJwtLikeTokens([file('dist/app.mjs', line)])).toEqual(['dist/app.mjs:1']);
  });

  it('flags a token spelled with escaped letters', () => {
    const escaped = `${String.raw`\u0065`}${header.slice(1)}.${payload}`;
    expect(findJwtLikeTokens([file('dist/a.html', escaped)])).toEqual(['dist/a.html:1']);
  });

  it('flags a token whose first letter is percent-encoded', () => {
    const line = `?art=%65${header.slice(1)}.%65${payload.slice(1)}`;
    expect(findJwtLikeTokens([file('dist/a.html', line)])).toEqual(['dist/a.html:1']);
  });

  it('flags a token with Markdown escapes inside it', () => {
    const line = `see ${header}\\.${payload}\\.${signature}`.replace(/_/g, '\\_');
    expect(findJwtLikeTokens([file('README.md', line)])).toEqual(['README.md:1']);
  });

  it('does not decode escapes of characters a token never holds', () => {
    expect(tokenSearchText('a%20b &#60 c%2Fd')).toBe('a%20b &#60 c%2Fd');
  });

  it('flags a UTF-16 token and keeps its line number', () => {
    const utf16 = Buffer.from(`first\nart=${FAKE_JWT}\n`, 'utf16le').toString('latin1');
    expect(findJwtLikeTokens([file('dist/blob.bin', utf16)])).toEqual(['dist/blob.bin:2']);
  });

  it('keeps line numbers when an escape decodes to a line break', () => {
    const content = `a${String.raw`\u000a`}b\n${FAKE_JWT}`;
    expect(findJwtLikeTokens([file('a.js', content)])).toEqual(['a.js:2']);
  });

  it('decodes NUL bytes, escapes and escaped dots for the token view', () => {
    expect(tokenSearchText(`a\0b ${String.raw`\x41`} 1%2E2 3&#46;4 5&period;6`)).toBe(
      'ab A 1.2 3.4 5.6',
    );
  });
});

describe('masking', () => {
  const [header = '', payload = '', signature = ''] = FAKE_JWT.split('.');

  it('masks header, payload and signature', () => {
    const masked = maskTokens(`url ${SHARE_URL} end`);
    expect(masked).toBe('url https://cafe.naver.com/x/1?art=eyJ<masked> end');
    for (const part of [header.slice(3), payload, signature]) expect(masked).not.toContain(part);
  });

  it('masks a token spelled with escaped dots', () => {
    const masked = maskTokens(`dist/${header}%2E${payload}%2E${signature}/index.html`);
    expect(masked).toBe('dist/eyJ<masked>/index.html');
  });

  it('keeps a file extension after a token without a signature', () => {
    expect(maskTokens(`dist/${header}.${payload}.json`)).toBe('dist/eyJ<masked>.json');
  });

  it('leaves text without a token unchanged', () => {
    expect(maskTokens('dist/a%2Eb/index.html')).toBe('dist/a%2Eb/index.html');
  });

  it('masks tokens and keys in one step', () => {
    expect(maskSecrets(`${FAKE_KEY} ${FAKE_JWT}`)).toBe('grk_<masked> eyJ<masked>');
  });

  it('masks every failure string in the formatted results', () => {
    const results = [
      { name: 'attribution-on-every-page', failures: [`dist/${FAKE_JWT}/index.html`] },
      { name: 'api-key-pattern', failures: [`dist/${FAKE_KEY}.txt`] },
    ];
    const output = formatResults(results);
    expect(output).toContain('  - dist/eyJ<masked>/index.html');
    expect(output).toContain('  - dist/grk_<masked>.txt');
    expect(output).not.toContain(payload);
    expect(output).not.toContain(FAKE_KEY);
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

  it('reads the attribution from the visible text, across a link', () => {
    const page = file(
      'dist/404.html',
      PAGE_OK.replace(
        '출처: GenRank.com',
        '출처: <a href="https://www.genrank.com">GenRank.com</a>',
      ),
    );
    expect(findPagesWithoutAttribution([page])).toEqual([]);
  });

  it('requires the label inside the footer source element', () => {
    expect(hasEditionLabel('<p>2026년 12월 13일 에디션</p>')).toBe(false);
    expect(
      hasEditionLabel(
        '<p data-testid="footer-source"><span></span></p><p>2026년 12월 13일 에디션</p>',
      ),
    ).toBe(false);
    expect(hasEditionLabel(PAGE_OK)).toBe(true);
  });

  it('reads the whole marked element, not up to the first closing paragraph', () => {
    const page =
      '<div data-testid="footer-source"><p>GenRank</p><div><p>2026년 12월 13일 에디션</p></div></div>';
    expect(hasEditionLabel(page)).toBe(true);
    expect(
      hasEditionLabel(
        `${page.replace('2026년 12월 13일 에디션', '')}<p>2026년 12월 13일 에디션</p>`,
      ),
    ).toBe(false);
  });

  it('fails closed on an unclosed marked element', () => {
    expect(
      markedElementText('<p data-testid="footer-source">2026년 12월 13일 에디션', EDITION),
    ).toBe(null);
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

  it('flags a JSON-escaped API URL', () => {
    const files = [file('dist/_astro/e.js', 'const u = "https:\\/\\/www.genrank.com\\/api\\/v2";')];
    expect(findApiCallsInScripts(files)).toEqual(['dist/_astro/e.js']);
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

describe('findKeysInPatch', () => {
  const patch = [
    '\0commit aaa111',
    '',
    'diff --git a/src/leak.ts b/src/leak.ts',
    'new file mode 100644',
    '--- /dev/null',
    '+++ b/src/leak.ts',
    '@@ -0,0 +1 @@',
    `+export const key = '${FAKE_KEY}';`,
    '\0commit bbb222',
    '',
    'diff --git a/src/leak.ts b/src/leak.ts',
    '--- a/src/leak.ts',
    '+++ /dev/null',
    '@@ -1 +0,0 @@',
    `-export const key = '${FAKE_KEY}';`,
  ].join('\n');

  it('reports commit and path for an added key line, without the key', () => {
    const found = findKeysInPatch(patch);
    expect(found).toEqual(['aaa111 src/leak.ts']);
    expect(found.join('')).not.toContain(FAKE_KEY);
  });

  it('ignores removed lines and file headers', () => {
    expect(findKeysInPatch(patch.split('\0commit bbb222')[1] ?? '')).toEqual([]);
  });
});

describe('commit messages', () => {
  it('parses sha and body pairs from NUL-separated log output', () => {
    expect(parseCommitMessages('aaa\0feat: a\n\nbody\n\0\nbbb\0fix: b\n\0\n')).toEqual([
      { sha: 'aaa', body: 'feat: a\n\nbody\n' },
      { sha: 'bbb', body: 'fix: b\n' },
    ]);
  });

  it('flags a key in a commit body', () => {
    const messages = [
      { sha: 'aaa', body: 'feat: a\n' },
      { sha: 'bbb', body: `fix: b\n\nused ${FAKE_KEY} locally\n` },
    ];
    expect(findKeysInMessages(messages)).toEqual(['bbb (commit message)']);
  });
});

describe('keys outside file contents', () => {
  it('flags key-shaped file names and masks the key in the report', () => {
    expect(findKeysInPaths(['src/a.ts', `src/${FAKE_KEY}.txt`, `src/${FAKE_KEY}.txt`])).toEqual([
      'src/grk_<masked>.txt (file name)',
    ]);
  });

  it('flags keys in author or committer identities', () => {
    const identities = [
      { sha: 'aaa', body: 'Test <test@example.com>\nTest <test@example.com>' },
      { sha: 'bbb', body: `${FAKE_KEY} <x@example.com>\nTest <test@example.com>` },
    ];
    expect(findKeysInIdentities(identities)).toEqual(['bbb (author or committer)']);
  });

  it('masks keys in every reported path', () => {
    expect(maskKeys(`a/${FAKE_KEY}/b`)).toBe('a/grk_<masked>/b');
    const denied = findDenyListedPaths([`docs/${FAKE_KEY}.md`]);
    expect(denied).toEqual(['docs/grk_<masked>.md (deny-list entry docs/)']);
    expect(findTopLevelOutsideAllowList([`${FAKE_KEY}/a`])).toEqual(['grk_<masked>']);
    expect(findApiKeys([file(`src/${FAKE_KEY}`, FAKE_KEY)])).toEqual(['src/grk_<masked>:1']);
  });
});

describe('top-level allow-list and README', () => {
  it('flags top-level entries outside the allow-list', () => {
    const paths = ['src/a.ts', 'README.md', 'notes/a.md', 'package.json', 'scratch.txt'];
    expect(findTopLevelOutsideAllowList(paths)).toEqual(['notes', 'scratch.txt']);
  });

  it('requires README.md with the AI tools section', () => {
    expect(findReadmeProblems([])).toEqual(['README.md is missing']);
    expect(findReadmeProblems([file('README.md', '# 빈칸노트\n')])).toEqual([
      'README.md has no "## AI 도구 사용" section',
    ]);
    expect(
      findReadmeProblems([file('README.md', '# 빈칸노트\n\n## AI 도구 사용\n\n- x\n')]),
    ).toEqual([]);
  });
});

describe('findReadmeReleaseProblems', () => {
  const readmeWith = (content: string) => [file('README.md', content)];

  it('reports every line that still holds a Hangul fill-in token', () => {
    const readme = readmeWith(
      '# x\n\n- 배포 주소: `<배포 주소>`\n| `<공개 시 기입>` | `<공개 시 기입>` |\n',
    );
    expect(findReadmeReleaseProblems(readme, ['README.md'])).toEqual([
      'README.md:3 still has a fill-in token (<...>)',
      'README.md:4 still has a fill-in token (<...>)',
    ]);
  });

  it('ignores HTML tags and generic types', () => {
    const readme = readmeWith('<details>\n<summary>a</summary>\n`Array<string>`\n</details>\n');
    expect(findReadmeReleaseProblems(readme, ['README.md'])).toEqual([]);
  });

  it('requires a LICENSE file when the README names a license', () => {
    const readme = readmeWith('- 코드 라이선스: MIT\n');
    expect(findReadmeReleaseProblems(readme, ['README.md'])).toEqual([
      'README.md names a license but no LICENSE file is tracked',
    ]);
    expect(findReadmeReleaseProblems(readme, ['README.md', 'LICENSE'])).toEqual([]);
  });

  it('passes a README without a license line or fill-ins, and leaves a missing README to readme-present', () => {
    expect(findReadmeReleaseProblems(readmeWith('# x\n'), ['README.md'])).toEqual([]);
    expect(findReadmeReleaseProblems([], [])).toEqual([]);
  });
});

describe('runChecks', () => {
  const history = {
    paths: ['src/a.ts', 'README.md'],
    patch: '',
    messages: [{ sha: 'aaa', body: 'feat: a\n' }],
    identities: [{ sha: 'aaa', body: 'Test <test@example.com>\nTest <test@example.com>' }],
  };
  const readme = file('README.md', '## AI 도구 사용\n');
  const clean = {
    history,
    trackedPaths: ['src/a.ts', 'README.md'],
    trackedFiles: [file('src/a.ts', 'export {}'), readme],
    dist: [file('dist/index.html', PAGE_OK)],
  };

  it('passes a clean tree with named checks', () => {
    const results = runChecks(clean);
    expect(results.map((r) => r.name)).toEqual([
      'deny-listed-paths-in-history',
      'api-key-in-history',
      'top-level-allow-list',
      'readme-present',
      'readme-release-ready',
      'api-key-pattern',
      'third-party-token-pattern',
      'attribution-on-every-page',
      'edition-label-on-every-page',
      'no-genrank-api-in-shipped-js',
      'no-placeholder-text',
    ]);
    expect(results.filter((r) => r.failures.length > 0)).toEqual([]);
  });

  it('skips the history checks in tree-only mode and dist checks without dist', () => {
    const results = runChecks({ ...clean, history: null, dist: null });
    const skipped = results.filter((r) => r.skipped !== undefined).map((r) => r.name);
    expect(skipped).toEqual([
      'deny-listed-paths-in-history',
      'api-key-in-history',
      'top-level-allow-list',
      'readme-present',
      'readme-release-ready',
      'attribution-on-every-page',
      'edition-label-on-every-page',
      'no-genrank-api-in-shipped-js',
      'no-placeholder-text',
    ]);
  });

  it('fails when dist has no pages', () => {
    const results = runChecks({ ...clean, dist: [] });
    expect(results.find((r) => r.name === 'attribution-on-every-page')?.failures).toEqual([
      'dist has no HTML pages',
    ]);
  });

  it('scans every dist file for keys, whatever its extension', () => {
    const dist = [
      ...clean.dist,
      file('dist/_astro/a.js.map', `x\n${FAKE_KEY}`),
      file('dist/site', FAKE_KEY),
    ];
    expect(
      runChecks({ ...clean, dist }).find((r) => r.name === 'api-key-pattern')?.failures,
    ).toEqual(['dist/_astro/a.js.map:2', 'dist/site:1']);
  });

  it('formats failures with their details', () => {
    const results = runChecks({ ...clean, history: { ...history, paths: ['CLAUDE.md'] } });
    const text = formatResults(results);
    expect(text).toContain(
      'FAIL deny-listed-paths-in-history (1)\n  - CLAUDE.md (deny-list entry agent instruction file)',
    );
    expect(text).toContain('PASS api-key-pattern');
  });

  it('applies the top-level allow-list to every path in history', () => {
    const paths = [...history.paths, 'notes/plan.md'];
    const results = runChecks({ ...clean, history: { ...history, paths } });
    expect(results.find((r) => r.name === 'top-level-allow-list')?.failures).toEqual(['notes']);
  });

  it('scans tracked file names for keys in tree-only mode', () => {
    const trackedPaths = [...clean.trackedPaths, `src/${FAKE_KEY}.txt`];
    const results = runChecks({ ...clean, history: null, trackedPaths });
    expect(results.find((r) => r.name === 'api-key-pattern')?.failures).toEqual([
      'src/grk_<masked>.txt (file name)',
    ]);
  });

  it('summarises passed, failed and skipped checks', () => {
    const results = runChecks({ ...clean, history: null, dist: [] });
    expect(formatSummary(results)).toBe('check-submission: 5 passed, 1 failed, 5 skipped');
  });

  it('fails on a token in the tree or dist, masked, but not in deny-listed raw captures', () => {
    const trackedFiles = [
      ...clean.trackedFiles,
      file('src/b.ts', `export const u = '${SHARE_URL}';`),
      file('probe/raw/answer.json', SHARE_URL),
      file('probe/pages.json', SHARE_URL),
    ];
    const dist = [...clean.dist, file('dist/data/site.json', SHARE_URL)];
    const results = runChecks({ ...clean, history: null, trackedFiles, dist });
    const result = results.find((r) => r.name === 'third-party-token-pattern');
    expect(result?.failures).toEqual(['src/b.ts:1', 'dist/data/site.json:1']);
    expect(formatResults(results)).not.toContain(FAKE_JWT.split('.')[1]);
  });

  it('masks a token in a dist path reported by another check', () => {
    const dist = [file(`dist/${FAKE_JWT}/index.html`, '<html><body>no attribution</body></html>')];
    const results = runChecks({ ...clean, history: null, dist });
    const output = formatResults(results);
    expect(output).toMatch(
      /FAIL attribution-on-every-page \(1\)\n {2}- dist\/eyJ<masked>\/index\.html/,
    );
    expect(output).not.toContain(FAKE_JWT.split('.')[1]);
    expect(output).not.toContain(FAKE_JWT.split('.')[2]);
  });
});

describe('deny-list patterns', () => {
  it('writes case-insensitive character classes', () => {
    expect(caseless('.md')).toBe('\\.[Mm][Dd]');
  });

  it('prints one regex line per rule', () => {
    const lines = toFilterRepoPathLines().trimEnd().split('\n');
    expect(lines).toHaveLength(DENY_RULES.length);
    expect(lines.every((line) => line.startsWith('regex:'))).toBe(true);
    expect(lines).toContain(`regex:^${caseless('ops')}/`);
  });

  it('uses only syntax that Python re reads the same way', () => {
    for (const rule of DENY_RULES) expect(rule.pattern).not.toMatch(/\(\?<|\\[pPk]|\(\?[a-z]/);
  });
});

describe('parseArgs', () => {
  it('reads flags, the root and the dist directory', () => {
    expect(parseArgs(['--tree-only', '--root', '/tmp/x', '--dist', '/tmp/d'])).toEqual({
      root: '/tmp/x',
      treeOnly: true,
      noDist: false,
      dist: '/tmp/d',
      printFilterPaths: false,
    });
  });

  it('rejects unknown and conflicting arguments', () => {
    expect(() => parseArgs(['--fast'])).toThrow('unknown argument: --fast');
    expect(() => parseArgs(['--no-dist', '--dist', 'd'])).toThrow('conflict');
  });
});
