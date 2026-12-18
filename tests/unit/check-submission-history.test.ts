import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkRepository, type CheckResult } from '../../scripts/check-submission.ts';

// Built at runtime so this file never contains a string the key scan would flag.
const FAKE_KEY = ['grk', 'Zz98Yy76Xx54Ww32'].join('_');

const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
};

const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(repo: string, ...args: string[]): string {
  return execFileSync('git', ['-C', repo, ...args], {
    encoding: 'utf8',
    env: GIT_ENV,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function write(repo: string, path: string, content: string): void {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), content);
}

function commit(repo: string, message: string): void {
  git(repo, 'add', '-A');
  git(repo, 'commit', '--quiet', '--allow-empty', '-m', message);
}

/** A repository that passes every history check until a test adds something to it. */
function cleanRepo(): string {
  const repo = mkdtempSync(join(tmpdir(), 'bn-check-history-'));
  created.push(repo);
  git(repo, 'init', '--quiet', '--initial-branch=main');
  write(repo, 'README.md', '# x\n\n## AI 도구 사용\n\n- none\n');
  write(repo, 'src/a.ts', 'export const a = 1;\n');
  commit(repo, 'feat: initial');
  return repo;
}

const SCRIPT = join(import.meta.dirname, '../../scripts/check-submission.ts');
const TSX = join(import.meta.dirname, '../../node_modules/.bin/tsx');

function check(repo: string, treeOnly = false): CheckResult[] {
  return checkRepository({
    root: repo,
    treeOnly,
    noDist: true,
    dist: null,
    printFilterPaths: false,
  });
}

function failuresOf(results: readonly CheckResult[], name: string): string[] {
  const result = results.find((r) => r.name === name);
  if (result === undefined) throw new Error(`no check named ${name}`);
  return result.failures;
}

function failedNames(results: readonly CheckResult[]): string[] {
  return results.filter((r) => r.failures.length > 0).map((r) => r.name);
}

describe('checkRepository on real history', () => {
  it('passes a clean repository', () => {
    expect(failedNames(check(cleanRepo()))).toEqual([]);
  });

  it('fails on a key that was added and later removed', () => {
    const repo = cleanRepo();
    write(repo, 'src/leak.ts', `export const key = '${FAKE_KEY}';\n`);
    commit(repo, 'feat: add client');
    const leakSha = git(repo, 'rev-parse', 'HEAD').trim();
    rmSync(join(repo, 'src/leak.ts'));
    commit(repo, 'fix: remove client');
    const results = check(repo);
    expect(failedNames(results)).toEqual(['api-key-in-history']);
    expect(failuresOf(results, 'api-key-in-history')).toEqual([`${leakSha} src/leak.ts`]);
  });

  it('fails on a key in a commit body', () => {
    const repo = cleanRepo();
    write(repo, 'src/b.ts', 'export const b = 2;\n');
    commit(repo, `feat: add b\n\nTested with ${FAKE_KEY}.`);
    const sha = git(repo, 'rev-parse', 'HEAD').trim();
    expect(failuresOf(check(repo), 'api-key-in-history')).toEqual([`${sha} (commit message)`]);
  });

  it('sees a non-ASCII private path that was added and then deleted', () => {
    const repo = cleanRepo();
    write(repo, 'docs/plans/계획.md', 'x\n');
    write(repo, 'ops/메모.txt', 'x\n');
    commit(repo, 'docs: add notes');
    rmSync(join(repo, 'docs'), { recursive: true });
    rmSync(join(repo, 'ops'), { recursive: true });
    commit(repo, 'docs: drop notes');
    expect(failuresOf(check(repo), 'deny-listed-paths-in-history')).toEqual([
      'docs/plans/계획.md (deny-list entry docs/)',
      'ops/메모.txt (deny-list entry ops/)',
    ]);
  });

  it('sees CLAUDE.md added only in a merge commit', () => {
    const repo = cleanRepo();
    git(repo, 'checkout', '--quiet', '-b', 'side');
    write(repo, 'src/side.ts', 'export const side = 1;\n');
    commit(repo, 'feat: side');
    git(repo, 'checkout', '--quiet', 'main');
    write(repo, 'src/main.ts', 'export const main = 1;\n');
    commit(repo, 'feat: main');
    git(repo, 'merge', '--quiet', '--no-ff', '--no-commit', 'side');
    write(repo, 'CLAUDE.md', 'x\n');
    git(repo, 'add', 'CLAUDE.md');
    git(repo, 'commit', '--quiet', '-m', 'merge: side');
    git(repo, 'rm', '--quiet', 'CLAUDE.md');
    commit(repo, 'chore: tidy');
    expect(failuresOf(check(repo), 'deny-listed-paths-in-history')).toEqual([
      'CLAUDE.md (deny-list entry agent instruction file)',
    ]);
  });

  it('fails on a lowercase agent file and on a top-level entry outside the allow-list', () => {
    const repo = cleanRepo();
    write(repo, 'claude.md', 'x\n');
    write(repo, 'notes/a.txt', 'x\n');
    commit(repo, 'chore: notes');
    const results = check(repo);
    expect(failuresOf(results, 'deny-listed-paths-in-history')).toEqual([
      'claude.md (deny-list entry agent instruction file)',
    ]);
    expect(failuresOf(results, 'top-level-allow-list')).toEqual(['claude.md', 'notes']);
  });

  it('fails without the README section', () => {
    const repo = cleanRepo();
    write(repo, 'README.md', '# x\n');
    commit(repo, 'docs: shorten readme');
    expect(failedNames(check(repo))).toEqual(['readme-present']);
  });

  it('fails the release gate on a fill-in token and a license without a LICENSE file', () => {
    const repo = cleanRepo();
    write(
      repo,
      'README.md',
      '# x\n\n- 배포 주소: `<배포 주소>`\n\n## AI 도구 사용\n\n- 코드 라이선스: MIT\n',
    );
    commit(repo, 'docs: draft readme');
    expect(failuresOf(check(repo), 'readme-release-ready')).toEqual([
      'README.md:3 still has a fill-in token (<...>)',
      'README.md names a license but no LICENSE file is tracked',
    ]);
  });

  it('applies the top-level allow-list to a path that was added and later removed', () => {
    const repo = cleanRepo();
    write(repo, 'notes/plan.md', 'private plan\n');
    commit(repo, 'docs: plan');
    rmSync(join(repo, 'notes'), { recursive: true });
    commit(repo, 'docs: drop plan');
    const results = check(repo);
    expect(failedNames(results)).toEqual(['top-level-allow-list']);
    expect(failuresOf(results, 'top-level-allow-list')).toEqual(['notes']);
  });

  it('sees agent file variants that were added and later removed', () => {
    const repo = cleanRepo();
    write(repo, 'src/CLAUDE.md.bak', 'x\n');
    write(repo, 'src/.junie/guidelines.md', 'x\n');
    write(repo, 'src/AGENT.md', 'x\n');
    commit(repo, 'chore: leftovers');
    git(repo, 'rm', '--quiet', '-r', 'src/CLAUDE.md.bak', 'src/.junie', 'src/AGENT.md');
    commit(repo, 'chore: tidy');
    expect(failuresOf(check(repo), 'deny-listed-paths-in-history')).toEqual([
      'src/.junie/guidelines.md (deny-list entry .junie/)',
      'src/AGENT.md (deny-list entry agent instruction file)',
      'src/CLAUDE.md.bak (deny-list entry agent instruction file)',
    ]);
  });

  it('ignores user log settings that would hide a key in the root commit', () => {
    const repo = mkdtempSync(join(tmpdir(), 'bn-check-history-'));
    created.push(repo);
    git(repo, 'init', '--quiet', '--initial-branch=main');
    const hostileConfig: readonly (readonly [string, string])[] = [
      ['log.showRoot', 'false'],
      ['log.diffMerges', 'first-parent'],
      ['diff.noprefix', 'true'],
      ['diff.mnemonicPrefix', 'true'],
      ['color.ui', 'always'],
    ];
    for (const [key, value] of hostileConfig) {
      git(repo, 'config', key, value);
    }
    write(repo, 'README.md', '# x\n\n## AI 도구 사용\n\n- none\n');
    write(repo, 'src/leak.ts', `export const key = '${FAKE_KEY}';\n`);
    commit(repo, 'feat: initial');
    const rootSha = git(repo, 'rev-parse', 'HEAD').trim();
    rmSync(join(repo, 'src/leak.ts'));
    commit(repo, 'fix: remove client');
    const results = check(repo);
    expect(failedNames(results)).toEqual(['api-key-in-history']);
    expect(failuresOf(results, 'api-key-in-history')).toEqual([`${rootSha} src/leak.ts`]);
  });

  it('fails on a key in a removed file name and in an author identity, without echoing it', () => {
    const repo = cleanRepo();
    write(repo, `src/${FAKE_KEY}.txt`, 'x\n');
    commit(repo, 'chore: add file');
    rmSync(join(repo, `src/${FAKE_KEY}.txt`));
    commit(repo, 'chore: drop file');
    git(
      repo,
      'commit',
      '--quiet',
      '--allow-empty',
      '-m',
      'chore: empty',
      '--author',
      `${FAKE_KEY} <a@example.com>`,
    );
    const sha = git(repo, 'rev-parse', 'HEAD').trim();
    const failures = failuresOf(check(repo), 'api-key-in-history');
    expect(failures).toEqual([`${sha} (author or committer)`, 'src/grk_<masked>.txt (file name)']);
    expect(failures.join('\n')).not.toContain(FAKE_KEY);
  });

  it('reads tracked files with NUL bytes for keys in tree-only mode', () => {
    const repo = cleanRepo();
    writeFileSync(
      join(repo, 'src/blob.bin'),
      Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from(FAKE_KEY)]),
    );
    commit(repo, 'chore: blob');
    expect(failuresOf(check(repo, true), 'api-key-pattern')).toEqual(['src/blob.bin:1']);
  });

  it('runs and fails when started through a symlinked path', () => {
    const repo = cleanRepo();
    write(repo, 'CLAUDE.md', 'x\n');
    commit(repo, 'chore: agent file');
    const links = mkdtempSync(join(tmpdir(), 'bn-check-link-'));
    created.push(links);
    const linkedScript = join(links, 'check-submission.ts');
    symlinkSync(SCRIPT, linkedScript);
    const linkedRepo = join(links, 'repo');
    symlinkSync(repo, linkedRepo);
    const run = spawnSync(TSX, [linkedScript, '--root', linkedRepo, '--no-dist'], {
      encoding: 'utf8',
      env: GIT_ENV,
    });
    expect(run.status).toBe(1);
    expect(run.stdout).toContain('FAIL deny-listed-paths-in-history');
    expect(run.stdout).toMatch(/^check-submission: \d+ passed, 2 failed, 4 skipped$/m);
  });

  it('skips tracked symlinks when reading files', () => {
    const repo = cleanRepo();
    symlinkSync('/etc/hosts', join(repo, 'src/link'));
    commit(repo, 'chore: link');
    expect(failedNames(check(repo))).toEqual([]);
  });
});
