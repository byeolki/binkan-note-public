// Pre-submission checks for the public repository and the built site in dist/.
//
// Usage: tsx scripts/check-submission.ts [--tree-only] [--no-dist] [--root <dir>]
//        tsx scripts/check-submission.ts --print-filter-paths
//
// --tree-only   skips the commit-history path check, for a checkout whose history keeps
//               working files that are removed before publication.
// --no-dist     skips the checks that read dist/ (for a source-only tree).
// --print-filter-paths prints the deny-list as `regex:` lines for `git filter-repo
//               --paths-from-file`, so the export and this check share one list.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export interface DenyRule {
  label: string;
  /** Written in the subset shared by JavaScript and Python `re`, because git filter-repo reads it too. */
  pattern: string;
}

export const DENY_RULES: readonly DenyRule[] = [
  { label: 'CLAUDE.md', pattern: '(^|/)CLAUDE(\\.[^/]+)?\\.md$' },
  { label: 'AGENTS.md', pattern: '(^|/)AGENTS(\\.[^/]+)?\\.md$' },
  { label: '.claude/', pattern: '(^|/)\\.claude/' },
  { label: '.cursor*', pattern: '(^|/)\\.cursor[^/]*(/|$)' },
  { label: '.github/copilot-instructions.md', pattern: '^\\.github/copilot-instructions\\.md$' },
  { label: '*prompt*', pattern: '[Pp][Rr][Oo][Mm][Pp][Tt]' },
  { label: 'docs/context/', pattern: '^docs/context/' },
  { label: 'docs/plans/', pattern: '^docs/plans/' },
  { label: 'ops/', pattern: '^ops/' },
  { label: '.env*', pattern: '(^|/)\\.env[^/]*$' },
  { label: 'probe/', pattern: '^probe/' },
];

export const ATTRIBUTION = '출처: GenRank.com';
/** The site header renders the edition label inside this element on every page. */
export const EDITION_MARKER = 'data-testid="header-edition"';
export const EDITION_LABEL_PATTERN = /\d{4}년 \d{1,2}월 \d{1,2}일 에디션/;
export const API_KEY_PATTERN = /grk_[A-Za-z0-9_-]{8,}/;
export const API_HOST_PATTERN = /genrank\.com\/api(?!-key)/;
export const PLACEHOLDER_TEXT = '작성 예정';

export interface TextFile {
  path: string;
  content: string;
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

export function findDenyListedPaths(paths: readonly string[]): string[] {
  const unique = [...new Set(paths.filter((path) => path !== ''))].sort();
  return unique.flatMap((path) => {
    const rule = denyRuleFor(path);
    return rule === undefined ? [] : [`${path} (deny-list entry ${rule.label})`];
  });
}

function linesMatching(file: TextFile, pattern: RegExp): number[] {
  return file.content.split('\n').flatMap((line, index) => (pattern.test(line) ? [index + 1] : []));
}

export function findApiKeys(files: readonly TextFile[]): string[] {
  return files.flatMap((file) =>
    linesMatching(file, API_KEY_PATTERN).map((line) => `${file.path}:${String(line)}`),
  );
}

export function findPagesWithoutAttribution(pages: readonly TextFile[]): string[] {
  return pages.filter((page) => !page.content.includes(ATTRIBUTION)).map((page) => page.path);
}

export function hasEditionLabel(html: string): boolean {
  const start = html.indexOf(EDITION_MARKER);
  if (start === -1) return false;
  const end = html.indexOf('</p>', start);
  const element = html.slice(start, end === -1 ? undefined : end).replace(/<[^>]*>/g, ' ');
  return EDITION_LABEL_PATTERN.test(element);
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

export function toFilterRepoPathLines(rules: readonly DenyRule[] = DENY_RULES): string {
  return rules.map((rule) => `regex:${rule.pattern}\n`).join('');
}

export interface CheckInputs {
  historyPaths: readonly string[] | null;
  trackedFiles: readonly TextFile[];
  dist: readonly TextFile[] | null;
}

export function runChecks(inputs: CheckInputs): CheckResult[] {
  const { historyPaths, trackedFiles, dist } = inputs;
  const pages = dist?.filter((file) => extname(file.path) === '.html') ?? [];
  const scripts = dist?.filter((file) => ['.html', '.js', '.mjs'].includes(extname(file.path)));
  const distSkip = dist === null ? 'dist/ checks disabled (--no-dist)' : undefined;
  const distResult = (name: string, failures: () => string[]): CheckResult =>
    distSkip === undefined
      ? { name, failures: failures() }
      : { name, failures: [], skipped: distSkip };

  return [
    historyPaths === null
      ? {
          name: 'deny-listed-paths-in-history',
          failures: [],
          skipped: 'history check disabled (--tree-only)',
        }
      : { name: 'deny-listed-paths-in-history', failures: findDenyListedPaths(historyPaths) },
    { name: 'api-key-pattern', failures: findApiKeys([...trackedFiles, ...(dist ?? [])]) },
    distResult('attribution-on-every-page', () =>
      dist !== null && pages.length === 0
        ? ['dist/ has no HTML pages']
        : findPagesWithoutAttribution(pages),
    ),
    distResult('edition-label-on-every-page', () => findPagesWithoutEdition(pages)),
    distResult('no-genrank-api-in-shipped-js', () => findApiCallsInScripts(scripts ?? [])),
    distResult('no-placeholder-text', () => findPlaceholderText(dist ?? [])),
  ];
}

export function formatResults(results: readonly CheckResult[]): string {
  return results
    .map((result) => {
      if (result.skipped !== undefined) return `SKIP ${result.name}: ${result.skipped}`;
      if (result.failures.length === 0) return `PASS ${result.name}`;
      const details = result.failures.map((failure) => `  - ${failure}`).join('\n');
      return `FAIL ${result.name} (${String(result.failures.length)})\n${details}`;
    })
    .join('\n');
}

const TEXT_EXTENSIONS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.txt', '.xml', '.svg']);

function hasNulByte(buffer: Buffer): boolean {
  return buffer.subarray(0, 8000).includes(0);
}

function git(root: string, args: readonly string[]): string {
  return execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
}

function readTrackedFiles(root: string): TextFile[] {
  return git(root, ['ls-files', '-z'])
    .split('\0')
    .filter((path) => path !== '' && existsSync(join(root, path)))
    .flatMap((path) => {
      const absolute = join(root, path);
      if (!statSync(absolute).isFile()) return [];
      const buffer = readFileSync(absolute);
      return hasNulByte(buffer) ? [] : [{ path, content: buffer.toString('utf8') }];
    });
}

function listFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  });
}

function readDist(root: string): TextFile[] {
  const distDir = join(root, 'dist');
  if (!existsSync(distDir)) {
    throw new Error('dist/ not found; run `npm run build` first or pass --no-dist');
  }
  return listFiles(distDir)
    .filter((path) => TEXT_EXTENSIONS.has(extname(path)))
    .map((path) => ({
      path: relative(root, path).split(sep).join('/'),
      content: readFileSync(path, 'utf8'),
    }));
}

interface Options {
  root: string;
  treeOnly: boolean;
  noDist: boolean;
  printFilterPaths: boolean;
}

export function parseArgs(argv: readonly string[]): Options {
  const options: Options = { root: '.', treeOnly: false, noDist: false, printFilterPaths: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--tree-only') options.treeOnly = true;
    else if (arg === '--no-dist') options.noDist = true;
    else if (arg === '--print-filter-paths') options.printFilterPaths = true;
    else if (arg === '--root') {
      const value = argv[index + 1];
      if (value === undefined) throw new Error('--root needs a directory');
      options.root = value;
      index += 1;
    } else throw new Error(`unknown argument: ${String(arg)}`);
  }
  return options;
}

function main(): void {
  const options = parseArgs(process.argv.slice(2));
  if (options.printFilterPaths) {
    process.stdout.write(toFilterRepoPathLines());
    return;
  }
  const root = resolve(options.root);
  const historyPaths = options.treeOnly
    ? null
    : git(root, ['log', '--all', '--name-only', '--format=']).split('\n');
  const results = runChecks({
    historyPaths,
    trackedFiles: readTrackedFiles(root),
    dist: options.noDist ? null : readDist(root),
  });
  console.log(formatResults(results));
  const failed = results.filter((result) => result.failures.length > 0);
  if (failed.length > 0) {
    console.error(
      `\n${String(failed.length)} check(s) failed: ${failed.map((r) => r.name).join(', ')}`,
    );
    process.exitCode = 1;
  }
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  main();
}
