// Release checks for the public repository and the built site.
//
// Usage: tsx scripts/check-submission.ts [--tree-only] [--no-dist] [--dist <dir>] [--root <dir>]
//        tsx scripts/check-submission.ts --print-filter-paths
//
// --tree-only   skips the checks that read the whole history (paths, keys, commit messages), the
//               top-level allow-list and the README checks, for a checkout whose history keeps
//               working files that are removed before publication.
// --no-dist     skips the checks that read the built site (for a source-only tree).
// --dist <dir>  reads the built site from <dir> instead of <root>/dist.
// --print-filter-paths prints the deny-list as `regex:` lines for `git filter-repo
//               --paths-from-file`, so the export and this check share one list.

import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface DenyRule {
  label: string;
  /** Written in the subset shared by JavaScript and Python `re`, because git filter-repo reads it too. */
  pattern: string;
}

/** Character classes instead of a flag, because filter-repo reads the patterns without flags. */
export function caseless(text: string): string {
  return text.replace(/[a-z.]/gi, (char) =>
    char === '.' ? '\\.' : `[${char.toUpperCase()}${char.toLowerCase()}]`,
  );
}

/**
 * Any file whose name is an agent instruction name, alone or followed by a dot (CLAUDE.md,
 * CLAUDE.local.md, CLAUDE.md.orig, claude.markdown, AGENT.md, agents), or followed by a dash or
 * underscore in a text file or a file without an extension (CLAUDE-notes.md, claude-3.5-rules.md,
 * claude_rules.md, AGENTS-guide), with any backup suffix after the text extension
 * (CLAUDE-notes.md.bak, claude_rules.txt~). The dash and underscore form is limited to those
 * because model IDs such as gemini-3.5-flash also name product assets. A directory with such a name
 * (src/agents/) is not matched.
 */
const AGENT_FILE_NAMES = ['claude', 'agents', 'agent', 'gemini'] as const;
const AGENT_TEXT_EXTENSIONS = ['md', 'mdc', 'txt', 'markdown'] as const;
const agentFiles: DenyRule = {
  label: 'agent instruction file',
  pattern:
    `(^|/)(${AGENT_FILE_NAMES.map(caseless).join('|')})` +
    `(\\.[^/]*|[_-][^/]*\\.(${AGENT_TEXT_EXTENSIONS.map(caseless).join('|')})([.~][^/]*)?|[_-][^/.]*)?$`,
};
const directory = (name: string, scope: 'anywhere' | 'root' = 'anywhere'): DenyRule => ({
  label: `${name}/`,
  pattern: `${scope === 'root' ? '^' : '(^|/)'}${caseless(name)}/`,
});
const prefix = (name: string): DenyRule => ({
  label: `${name}*`,
  pattern: `(^|/)${caseless(name)}[^/]*(/|$)`,
});
const exactName = (name: string): DenyRule => ({
  label: name,
  pattern: `(^|/)${caseless(name)}(/|$)`,
});

export const DENY_RULES: readonly DenyRule[] = [
  agentFiles,
  directory('.claude'),
  directory('.gemini'),
  directory('.codex'),
  directory('.paseo'),
  directory('.agents'),
  directory('.junie'),
  directory('.kiro'),
  directory('.roo'),
  directory('.continue'),
  directory('.amazonq'),
  prefix('.cursor'),
  prefix('.aider'),
  prefix('.windsurf'),
  exactName('.clinerules'),
  exactName('.mcp.json'),
  exactName('paseo.json'),
  // llms.txt and llms-full.txt are files addressed to language models by convention.
  exactName('llms.txt'),
  exactName('llms-full.txt'),
  {
    label: '.github/copilot-instructions.md',
    pattern: `^\\.github/${caseless('copilot-instructions.md')}$`,
  },
  { label: '.github/instructions/', pattern: `^\\.github/${caseless('instructions')}/` },
  { label: '*prompt*', pattern: caseless('prompt') },
  // The product ships no docs/ yet, so the whole directory stays private until one is needed.
  directory('docs', 'root'),
  directory('ops', 'root'),
  directory('probe', 'root'),
  { label: '.env*', pattern: `(^|/)${caseless('.env')}[^/]*$` },
];

/** Top-level entries the public repository may contain; anything new fails until it is listed. */
export const TOP_LEVEL_ALLOW_LIST: ReadonlySet<string> = new Set([
  '.github',
  'config',
  'fixtures',
  'public',
  'scripts',
  'src',
  'tests',
  '.gitignore',
  '.nvmrc',
  '.prettierignore',
  '.prettierrc.json',
  'astro.config.ts',
  'eslint.config.js',
  'package.json',
  'package-lock.json',
  'playwright.config.ts',
  'tsconfig.json',
  'vitest.config.ts',
  'README.md',
  'CHANGELOG.md',
  'LICENSE',
]);

export const ATTRIBUTION = '출처: GenRank.com';
/** The footer's source line, with the edition label, sits inside this element on every page. */
export const EDITION_MARKER = 'data-testid="footer-source"';
export const EDITION_LABEL_PATTERN = /\d{4}년 \d{1,2}월 \d{1,2}일 에디션/;
export const API_KEY_PATTERN = /grk_[A-Za-z0-9_-]{8,}/;
const API_KEY_PATTERN_ALL = new RegExp(API_KEY_PATTERN.source, 'g');

/** Paths can hold a key too (a file named after one); reports print them with the key masked. */
export function maskKeys(text: string): string {
  return text.replace(API_KEY_PATTERN_ALL, 'grk_<masked>');
}
/**
 * header.payload of a JSON Web Token, such as a share token left in a cited URL. Reports name the
 * file and line only, so the token never reaches a log. Match it against `tokenSearchText(line)`.
 */
export const JWT_LIKE_PATTERN = /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}/;
/**
 * The whole token, signature included, so a masked report keeps no part of its value. A signature
 * is at least 16 characters (HS256 gives 43), so a token in a file name keeps its `.json` extension.
 */
const JWT_LIKE_MASK_PATTERN = new RegExp(
  `${JWT_LIKE_PATTERN.source}(?:\\.[A-Za-z0-9_-]{16,})?`,
  'g',
);

/** Characters a token is made of; only these are decoded from URL and HTML escapes. */
const TOKEN_CHAR = /^[A-Za-z0-9._-]$/;
const MAX_CODE_POINT = 0x10ffff;
/** `\u{2e}`, `.`, `\x2e` and octal `\056` in string literals. */
const CODE_ESCAPE = /\\(?:u\{([0-9a-fA-F]{1,6})\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|([0-7]{3}))/g;
/** `%2e`, `%65` and the double-encoded `%252E`. */
const PERCENT_ESCAPE = /%(?:25)*([0-9a-fA-F]{2})/g;
/** `&#46;`, `&#x2e;` and the same without the closing semicolon, which browsers still decode. */
const HTML_NUMERIC_ESCAPE =
  /&#(?:[xX]0*([0-9a-fA-F]{1,6})(?![0-9a-fA-F])|0*([0-9]{1,7})(?![0-9]));?/g;
const HTML_NAMED_DOT = /&period;/gi;
/** Markdown backslash escapes such as `\.` and `\_` inside a token. */
const MARKDOWN_ESCAPE = /\\([._-])/g;

function codePointText(code: number): string | null {
  return Number.isInteger(code) && code <= MAX_CODE_POINT ? String.fromCodePoint(code) : null;
}

function tokenCharOr(whole: string, code: number): string {
  const char = codePointText(code);
  return char !== null && TOKEN_CHAR.test(char) ? char : whole;
}

/**
 * A view of `text` for the token rule only: NUL bytes are dropped (UTF-16 text), string-literal
 * escapes are decoded, URL and HTML escapes of token characters are decoded and Markdown escapes
 * are dropped, so an escaped separator or letter cannot hide a token. Line breaks are kept, so line
 * numbers still match the source.
 */
export function tokenSearchText(text: string): string {
  return text
    .replaceAll('\0', '')
    .replace(
      CODE_ESCAPE,
      (
        whole: string,
        braced: string | undefined,
        unicode: string | undefined,
        hex: string | undefined,
        octal: string | undefined,
      ) => {
        const code =
          octal === undefined
            ? Number.parseInt(braced ?? unicode ?? hex ?? '', 16)
            : Number.parseInt(octal, 8);
        const char = codePointText(code);
        if (char === null) return whole;
        return char === '\n' || char === '\r' ? ' ' : char;
      },
    )
    .replace(PERCENT_ESCAPE, (whole: string, hex: string) =>
      tokenCharOr(whole, Number.parseInt(hex, 16)),
    )
    .replace(
      HTML_NUMERIC_ESCAPE,
      (whole: string, hex: string | undefined, decimal: string | undefined) =>
        tokenCharOr(
          whole,
          hex === undefined ? Number.parseInt(decimal ?? '', 10) : Number.parseInt(hex, 16),
        ),
    )
    .replace(HTML_NAMED_DOT, '.')
    .replace(MARKDOWN_ESCAPE, '$1');
}

export function hasJwtLikeToken(text: string): boolean {
  return JWT_LIKE_PATTERN.test(tokenSearchText(text));
}

/**
 * Masks every JWT-like token, signature included. A line that holds one is printed in its
 * normalized form, so a token spelled with escapes is masked too.
 */
export function maskTokens(text: string): string {
  if (!hasJwtLikeToken(text)) return text;
  return tokenSearchText(text).replace(JWT_LIKE_MASK_PATTERN, 'eyJ<masked>');
}

/** The one masking step for every printed report line: tokens and API keys. */
export function maskSecrets(text: string): string {
  return maskKeys(maskTokens(text));
}
/** Bundlers may JSON-escape the slash (`genrank.com\/api`). */
export const API_HOST_PATTERN = /genrank\.com\\?\/api(?!-key)/;
export const PLACEHOLDER_TEXT = '작성 예정';
export const README_AI_TOOLS_HEADING = /^##\s+AI 도구 사용\s*$/m;
/**
 * Fill-in tokens such as `<배포 주소>`: Hangul inside angle brackets is never HTML or a generic
 * type, so any such token is text left to be filled at release.
 */
export const README_FILL_IN_PATTERN = /<[가-힣][^<>\n]*>/;
/** A license line in the README (`코드 라이선스: MIT`) promises a LICENSE file next to it. */
export const README_LICENSE_PATTERN = /라이선스\s*:\s*\S/;
export const LICENSE_FILE = 'LICENSE';

export interface TextFile {
  path: string;
  content: string;
}

export interface CommitMessage {
  sha: string;
  body: string;
}

export interface CheckResult {
  name: string;
  failures: string[];
  skipped?: string;
}

const compiledRules = DENY_RULES.map((rule) => ({ ...rule, regex: new RegExp(rule.pattern) }));

export function denyRuleFor(path: string): DenyRule | undefined {
  return compiledRules.find((rule) => rule.regex.test(path));
}

function isPublicPath(path: string): boolean {
  return denyRuleFor(path) === undefined;
}

export function findDenyListedPaths(paths: readonly string[]): string[] {
  const unique = [...new Set(paths.filter((path) => path !== ''))].sort();
  return unique.flatMap((path) => {
    const rule = denyRuleFor(path);
    return rule === undefined ? [] : [`${maskKeys(path)} (deny-list entry ${rule.label})`];
  });
}

export function findTopLevelOutsideAllowList(paths: readonly string[]): string[] {
  const topLevel = new Set(paths.filter((path) => path !== '').map((path) => path.split('/')[0]));
  return [...topLevel]
    .filter((entry): entry is string => entry !== undefined && !TOP_LEVEL_ALLOW_LIST.has(entry))
    .sort()
    .map(maskKeys);
}

function linesMatching(file: TextFile, pattern: RegExp): number[] {
  return file.content.split('\n').flatMap((line, index) => (pattern.test(line) ? [index + 1] : []));
}

export function findApiKeys(files: readonly TextFile[]): string[] {
  return files.flatMap((file) =>
    linesMatching(file, API_KEY_PATTERN).map((line) => `${maskKeys(file.path)}:${String(line)}`),
  );
}

/** Line numbers of `content` that hold a JWT-like token in their normalized view. */
export function findTokenLines(content: string): number[] {
  return content.split('\n').flatMap((line, index) => (hasJwtLikeToken(line) ? [index + 1] : []));
}

export function findJwtLikeTokens(files: readonly TextFile[]): string[] {
  return files.flatMap((file) =>
    findTokenLines(file.content).map((line) => `${maskSecrets(file.path)}:${String(line)}`),
  );
}

export function findJwtLikeTokensInPaths(paths: readonly string[]): string[] {
  return [...new Set(paths.filter(hasJwtLikeToken))]
    .sort()
    .map((path) => `${maskSecrets(path)} (file name)`);
}

export function findKeysInPaths(paths: readonly string[]): string[] {
  return [...new Set(paths.filter((path) => API_KEY_PATTERN.test(path)))]
    .sort()
    .map((path) => `${maskKeys(path)} (file name)`);
}

export function findKeysInIdentities(identities: readonly CommitMessage[]): string[] {
  return identities
    .filter((identity) => API_KEY_PATTERN.test(identity.body))
    .map((identity) => `${identity.sha} (author or committer)`);
}

/** Commit header written by `--format` in readHistory; NUL cannot occur inside a diff line. */
export const PATCH_COMMIT_HEADER = '\0commit ';

/**
 * Reports `<sha> <path>` for every added line that holds a key-shaped string, in the output of
 * `git log -p --format=%x00commit%x20%H`. The key itself is never echoed, so CI logs stay clean.
 */
export function findKeysInPatch(patch: string): string[] {
  const found = new Set<string>();
  let commit = '';
  let path = '';
  let inHunk = false;
  for (const line of patch.split('\n')) {
    if (line.startsWith(PATCH_COMMIT_HEADER)) {
      commit = line.slice(PATCH_COMMIT_HEADER.length).trim();
      inHunk = false;
    } else if (line.startsWith('diff ')) {
      inHunk = false;
    } else if (!inHunk && line.startsWith('+++ ')) {
      path = line.slice(4).replace(/^b\//, '');
    } else if (line.startsWith('@@')) {
      inHunk = true;
    } else if (inHunk && line.startsWith('+') && API_KEY_PATTERN.test(line)) {
      found.add(`${commit} ${maskKeys(path)}`);
    }
  }
  return [...found];
}

export function findKeysInMessages(messages: readonly CommitMessage[]): string[] {
  return messages
    .filter((message) => API_KEY_PATTERN.test(message.body))
    .map((message) => `${message.sha} (commit message)`);
}

/** Text a reader sees: tags dropped and whitespace collapsed, so `출처: <a>GenRank.com</a>` counts. */
export function visibleText(html: string): string {
  return html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ');
}

export function findPagesWithoutAttribution(pages: readonly TextFile[]): string[] {
  return pages
    .filter((page) => !visibleText(page.content).includes(ATTRIBUTION))
    .map((page) => page.path);
}

/** Text of the whole element that carries `marker`, including nested elements of the same tag. */
export function markedElementText(html: string, marker: string): string | null {
  const markerAt = html.indexOf(marker);
  if (markerAt === -1) return null;
  const open = html.lastIndexOf('<', markerAt);
  const tagName = open === -1 ? undefined : /^<([a-zA-Z][\w-]*)/.exec(html.slice(open))?.[1];
  if (tagName === undefined) return null;
  const tags = new RegExp(`<(/?)${tagName}\\b[^>]*>`, 'gi');
  tags.lastIndex = open;
  let depth = 0;
  for (let tag = tags.exec(html); tag !== null; tag = tags.exec(html)) {
    depth += tag[1] === '/' ? -1 : 1;
    if (depth === 0) {
      return html.slice(open, tag.index + tag[0].length).replace(/<[^>]*>/g, ' ');
    }
  }
  return null;
}

export function hasEditionLabel(html: string): boolean {
  const text = markedElementText(html, EDITION_MARKER);
  return text !== null && EDITION_LABEL_PATTERN.test(text);
}

export function findPagesWithoutEdition(pages: readonly TextFile[]): string[] {
  return pages.filter((page) => !hasEditionLabel(page.content)).map((page) => page.path);
}

/** Inline `<script>` bodies count as shipped JavaScript too, since Astro inlines small modules. */
export function scriptSources(file: TextFile): string[] {
  if (extname(file.path) !== '.html') return [file.content];
  return [...file.content.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(
    (match) => match[1] ?? '',
  );
}

export function findApiCallsInScripts(files: readonly TextFile[]): string[] {
  return files
    .filter((file) => scriptSources(file).some((source) => API_HOST_PATTERN.test(source)))
    .map((file) => file.path);
}

export function findPlaceholderText(files: readonly TextFile[]): string[] {
  return files.flatMap((file) =>
    linesMatching(file, new RegExp(PLACEHOLDER_TEXT)).map((line) => `${file.path}:${String(line)}`),
  );
}

export function findReadmeProblems(trackedFiles: readonly TextFile[]): string[] {
  const readme = trackedFiles.find((file) => file.path === 'README.md');
  if (readme === undefined) return ['README.md is missing'];
  return README_AI_TOOLS_HEADING.test(readme.content)
    ? []
    : ['README.md has no "## AI 도구 사용" section'];
}

/** README problems that block the public release but not day-to-day work on the branch. */
export function findReadmeReleaseProblems(
  trackedFiles: readonly TextFile[],
  trackedPaths: readonly string[],
): string[] {
  const readme = trackedFiles.find((file) => file.path === 'README.md');
  if (readme === undefined) return [];
  const fillIns = linesMatching(readme, README_FILL_IN_PATTERN).map(
    (line) => `README.md:${String(line)} still has a fill-in token (<...>)`,
  );
  const namesLicense = README_LICENSE_PATTERN.test(readme.content);
  const licenseMissing =
    namesLicense && !trackedPaths.includes(LICENSE_FILE)
      ? [`README.md names a license but no ${LICENSE_FILE} file is tracked`]
      : [];
  return [...fillIns, ...licenseMissing];
}

export function toFilterRepoPathLines(rules: readonly DenyRule[] = DENY_RULES): string {
  return rules.map((rule) => `regex:${rule.pattern}\n`).join('');
}

export interface HistoryInputs {
  /** Every path in any commit of any ref (merges included), plus the tracked paths. */
  paths: readonly string[];
  /** `git log --all -m -p` output with PATCH_COMMIT_HEADER lines. */
  patch: string;
  messages: readonly CommitMessage[];
  /** Author and committer names and emails of every commit, one entry per commit. */
  identities: readonly CommitMessage[];
}

export interface CheckInputs {
  history: HistoryInputs | null;
  trackedPaths: readonly string[];
  trackedFiles: readonly TextFile[];
  /** Every file under the built site, whatever its extension. */
  dist: readonly TextFile[] | null;
}

export const TEXT_EXTENSIONS: ReadonlySet<string> = new Set([
  '.html',
  '.js',
  '.mjs',
  '.cjs',
  '.css',
  '.json',
  '.map',
  '.md',
  '.txt',
  '.xml',
  '.svg',
  '.webmanifest',
]);

export function runChecks(inputs: CheckInputs): CheckResult[] {
  const { history, trackedPaths, trackedFiles, dist } = inputs;
  const pages = dist?.filter((file) => extname(file.path) === '.html') ?? [];
  const scripts = dist?.filter((file) => ['.html', '.js', '.mjs'].includes(extname(file.path)));
  const distText = dist?.filter((file) => TEXT_EXTENSIONS.has(extname(file.path))) ?? [];
  const distResult = (name: string, failures: () => string[]): CheckResult =>
    dist === null
      ? { name, failures: [], skipped: 'dist checks disabled (--no-dist)' }
      : { name, failures: failures() };
  const historyResult = (name: string, failures: (h: HistoryInputs) => string[]): CheckResult =>
    history === null
      ? { name, failures: [], skipped: 'history checks disabled (--tree-only)' }
      : { name, failures: failures(history) };

  return [
    historyResult('deny-listed-paths-in-history', (h) => findDenyListedPaths(h.paths)),
    historyResult('api-key-in-history', (h) => [
      ...findKeysInPatch(h.patch),
      ...findKeysInMessages(h.messages),
      ...findKeysInIdentities(h.identities),
      ...findKeysInPaths(h.paths),
    ]),
    historyResult('top-level-allow-list', (h) => findTopLevelOutsideAllowList(h.paths)),
    historyResult('readme-present', () => findReadmeProblems(trackedFiles)),
    historyResult('readme-release-ready', () =>
      findReadmeReleaseProblems(trackedFiles, trackedPaths),
    ),
    {
      name: 'api-key-pattern',
      failures: [
        ...findKeysInPaths(trackedPaths),
        ...findApiKeys([...trackedFiles, ...(dist ?? [])]),
      ],
    },
    // Deny-listed tracked files never reach the public tree, so raw captures under probe/ in a
    // private checkout do not fail this check; the built site is checked whole.
    {
      name: 'third-party-token-pattern',
      failures: [
        ...findJwtLikeTokensInPaths(trackedPaths.filter(isPublicPath)),
        ...findJwtLikeTokens([
          ...trackedFiles.filter((file) => isPublicPath(file.path)),
          ...(dist ?? []),
        ]),
      ],
    },
    distResult('attribution-on-every-page', () =>
      pages.length === 0 ? ['dist has no HTML pages'] : findPagesWithoutAttribution(pages),
    ),
    distResult('edition-label-on-every-page', () => findPagesWithoutEdition(pages)),
    distResult('no-genrank-api-in-shipped-js', () => findApiCallsInScripts(scripts ?? [])),
    distResult('no-placeholder-text', () => findPlaceholderText(distText)),
  ];
}

export function formatResults(results: readonly CheckResult[]): string {
  return results
    .map((result) => {
      if (result.skipped !== undefined) return `SKIP ${result.name}: ${result.skipped}`;
      if (result.failures.length === 0) return `PASS ${result.name}`;
      const details = result.failures.map((failure) => `  - ${maskSecrets(failure)}`).join('\n');
      return `FAIL ${result.name} (${String(result.failures.length)})\n${details}`;
    })
    .join('\n');
}

/** Always printed last on success and failure; export-public.sh treats a run without it as failed. */
export function formatSummary(results: readonly CheckResult[]): string {
  const skipped = results.filter((result) => result.skipped !== undefined).length;
  const failed = results.filter((result) => result.failures.length > 0).length;
  const passed = results.length - skipped - failed;
  return `check-submission: ${String(passed)} passed, ${String(failed)} failed, ${String(skipped)} skipped`;
}

function hasNulByte(buffer: Buffer): boolean {
  return buffer.subarray(0, 8000).includes(0);
}

/**
 * Pins the settings that change what `git log` prints, so a user's config cannot hide history:
 * log.showRoot=false drops the root commit's diff, diff.*Prefix settings move the `b/` prefix,
 * showSignature adds GPG lines and logOutputEncoding re-encodes messages.
 */
const GIT_OUTPUT_CONFIG = [
  'core.quotePath=false',
  'log.showRoot=true',
  'log.showSignature=false',
  'diff.noprefix=false',
  'diff.mnemonicPrefix=false',
  'i18n.logOutputEncoding=UTF-8',
  'color.ui=never',
];

function git(root: string, args: readonly string[]): string {
  const config = GIT_OUTPUT_CONFIG.flatMap((setting) => ['-c', setting]);
  return execFileSync('git', ['-C', root, ...config, ...args], {
    encoding: 'utf8',
    maxBuffer: 1024 * 1024 * 1024,
  });
}

function splitNul(output: string): string[] {
  return output.split('\0').filter((part) => part !== '');
}

function readTrackedPaths(root: string): string[] {
  return splitNul(git(root, ['ls-files', '-z']));
}

/** Symlinks are skipped: their targets are either tracked themselves or outside the repository. */
function isRegularFile(path: string): boolean {
  return existsSync(path) && lstatSync(path).isFile();
}

function readTrackedFiles(root: string, paths: readonly string[]): TextFile[] {
  return paths.flatMap((path) => {
    const absolute = join(root, path);
    if (!isRegularFile(absolute)) return [];
    const buffer = readFileSync(absolute);
    // latin1 keeps every byte, so the ASCII key pattern still matches inside a binary file.
    return [{ path, content: buffer.toString(hasNulByte(buffer) ? 'latin1' : 'utf8') }];
  });
}

export function parseCommitMessages(output: string): CommitMessage[] {
  const parts = output.split('\0');
  const messages: CommitMessage[] = [];
  for (let index = 0; index + 1 < parts.length; index += 2) {
    messages.push({ sha: (parts[index] ?? '').trim(), body: parts[index + 1] ?? '' });
  }
  return messages;
}

function readHistory(root: string, trackedPaths: readonly string[]): HistoryInputs {
  // --diff-merges=separate lists files a merge adds relative to each parent; plain `log` prints
  // no file list for merges, and a bare -m follows the user's log.diffMerges setting.
  const historyPaths = splitNul(
    git(root, [
      'log',
      '--all',
      '--diff-merges=separate',
      '-z',
      '--no-renames',
      '--name-only',
      '--format=',
    ]),
  );
  return {
    paths: [...historyPaths, ...trackedPaths],
    patch: git(root, [
      'log',
      '--all',
      '--diff-merges=separate',
      '-p',
      '--root',
      '--text',
      '--no-color',
      '--no-ext-diff',
      '--no-textconv',
      '--no-renames',
      '--src-prefix=a/',
      '--dst-prefix=b/',
      `--format=%x00commit%x20%H`,
    ]),
    messages: parseCommitMessages(git(root, ['log', '--all', '--format=%H%x00%B%x00'])),
    identities: parseCommitMessages(
      git(root, ['log', '--all', '--format=%H%x00%an <%ae>%n%cn <%ce>%x00']),
    ),
  };
}

function listFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isSymbolicLink()) return [];
    return entry.isDirectory() ? listFiles(path) : [path];
  });
}

/** Non-text files are decoded as latin1 so the ASCII key pattern still matches inside them. */
function readDist(root: string, distDir: string): TextFile[] {
  if (!existsSync(distDir)) {
    throw new Error(`${distDir} not found; run \`npm run build\` first or pass --no-dist`);
  }
  return listFiles(distDir).map((path) => ({
    path: relative(root, path).split(sep).join('/'),
    content: readFileSync(path, TEXT_EXTENSIONS.has(extname(path)) ? 'utf8' : 'latin1'),
  }));
}

export interface Options {
  root: string;
  treeOnly: boolean;
  noDist: boolean;
  dist: string | null;
  printFilterPaths: boolean;
}

export function parseArgs(argv: readonly string[]): Options {
  const options: Options = {
    root: '.',
    treeOnly: false,
    noDist: false,
    dist: null,
    printFilterPaths: false,
  };
  const valueAfter = (index: number, flag: string): string => {
    const value = argv[index + 1];
    if (value === undefined) throw new Error(`${flag} needs a directory`);
    return value;
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--tree-only') options.treeOnly = true;
    else if (arg === '--no-dist') options.noDist = true;
    else if (arg === '--print-filter-paths') options.printFilterPaths = true;
    else if (arg === '--root') {
      options.root = valueAfter(index, arg);
      index += 1;
    } else if (arg === '--dist') {
      options.dist = valueAfter(index, arg);
      index += 1;
    } else throw new Error(`unknown argument: ${String(arg)}`);
  }
  if (options.noDist && options.dist !== null) throw new Error('--dist and --no-dist conflict');
  return options;
}

export function checkRepository(options: Options): CheckResult[] {
  const root = resolve(options.root);
  const trackedPaths = readTrackedPaths(root);
  const distDir = options.dist === null ? join(root, 'dist') : resolve(options.dist);
  return runChecks({
    history: options.treeOnly ? null : readHistory(root, trackedPaths),
    trackedPaths,
    trackedFiles: readTrackedFiles(root, trackedPaths),
    dist: options.noDist ? null : readDist(root, distDir),
  });
}

function main(): void {
  const options = parseArgs(process.argv.slice(2));
  if (options.printFilterPaths) {
    process.stdout.write(toFilterRepoPathLines());
    return;
  }
  const results = checkRepository(options);
  console.log(formatResults(results));
  const failed = results.filter((result) => result.failures.length > 0);
  console.log(formatSummary(results));
  if (failed.length > 0) {
    console.error(
      `\n${String(failed.length)} check(s) failed: ${failed.map((r) => r.name).join(', ')}`,
    );
    process.exitCode = 1;
  }
}

/** Resolves both sides through symlinks, so a run through a linked path still reaches main(). */
function isEntryModule(): boolean {
  const entry = process.argv[1];
  if (entry === undefined || !existsSync(entry)) return false;
  return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
}

if (isEntryModule()) {
  main();
}
