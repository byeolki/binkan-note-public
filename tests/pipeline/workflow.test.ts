import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempDir } from './helpers.ts';

const WORKFLOW = readFileSync('.github/workflows/refresh.yml', 'utf8');
const AUTH_PUSH =
  'git -c "http.https://github.com/.extraheader=AUTHORIZATION: basic $(printf \'x-access-token:%s\' "$GITHUB_TOKEN" | base64 -w0)" push origin HEAD:data';
/** The key scan, split so neither the workflow nor this file holds a key-shaped string. */
const KEY_SCAN = 'grep -rIlE "grk""_[A-Za-z0-9_-]{8,}"';
/** The JWT-like scan (header.payload), split the same way so no file holds a match. */
const JWT_SCAN = 'grep -rIlE "ey""J[A-Za-z0-9_-]{8,}\\.ey""J[A-Za-z0-9_-]{8,}"';
const JWT_LIKE = /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}/;

/** The text of one step, from its `- name:` line to the next step. */
function step(name: string): string {
  const start = WORKFLOW.indexOf(`- name: ${name}\n`);
  if (start < 0) throw new Error(`no step named ${name}`);
  const next = WORKFLOW.indexOf('\n      - name: ', start + 1);
  return WORKFLOW.slice(start, next < 0 ? undefined : next);
}

function stepNames(): string[] {
  return [...WORKFLOW.matchAll(/^ {6}- name: (.+)$/gm)].map((match) => match[1] ?? '');
}

describe('refresh workflow', () => {
  it('commits raw data right after prefetch, even when prefetch failed (item 1)', () => {
    const names = stepNames();
    expect(names.indexOf('Commit raw data')).toBe(names.indexOf('Prefetch') + 1);
    expect(step('Prefetch')).toContain('continue-on-error: true');
    expect(step('Prefetch')).toMatch(/timeout-minutes: \d+/);
    const commit = step('Commit raw data');
    expect(commit).toContain("if: always() && steps.prefetch.outcome != 'skipped'");
    expect(commit).toContain('git add -A raw');
    expect(commit).toContain('manifest.json');
    expect(commit).toContain('ledger.jsonl');
  });

  it('commits page checks after the page check (item 1)', () => {
    const names = stepNames();
    expect(names.indexOf('Commit page checks')).toBe(names.indexOf('Page check') + 1);
    expect(step('Commit page checks')).toContain('git add -A pagecheck');
    expect(step('Commit derived data')).toContain('git add -A derived');
  });

  it('audits pages behind PAGECHECK_ENABLED before the derive and commits them (pivot slice)', () => {
    const names = stepNames();
    expect(names.indexOf('Commit page audits')).toBe(names.indexOf('Page audit') + 1);
    expect(names.indexOf('Page audit')).toBeLessThan(names.indexOf('Derive (stored page checks)'));
    const audit = step('Page audit');
    expect(audit).toContain("vars.PAGECHECK_ENABLED == 'true'");
    expect(audit).toContain("env.DATA_REF == 'data'");
    expect(audit).toContain("env.SKIP_PREFETCH != 'true'");
    expect(audit).toContain('continue-on-error: true');
    expect(audit).toContain('SITE_URL: ${{ vars.SITE_URL }}');
    expect(audit).toContain('npm run pageaudit -- --data-dir "$DATA_DIR"');
    expect(audit).not.toContain('GENRANK_API_KEY');
    expect(step('Commit page audits')).toContain('git add -A pageaudit');
  });

  it('runs the key-leak grep over the data before every commit and before deploy (item 1)', () => {
    for (const name of [
      'Commit raw data',
      'Commit page audits',
      'Commit page checks',
      'Commit derived data',
    ]) {
      const text = step(name);
      expect(text.indexOf(`${KEY_SCAN} .`)).toBeGreaterThan(-1);
      expect(text.indexOf('grep -rIl')).toBeLessThan(text.indexOf('git commit'));
    }
    expect(step('Check for key leaks')).toContain('data/');
    expect(stepNames().indexOf('Check for key leaks')).toBeLessThan(stepNames().indexOf('Deploy'));
  });

  describe('leak scan', () => {
    it('matches the key shape in all five scans and nothing looser', () => {
      expect(WORKFLOW.split(KEY_SCAN)).toHaveLength(6);
      expect(step('Check for key leaks')).toContain(`${KEY_SCAN} dist/ src/ scripts/ data/`);
      expect(WORKFLOW.match(/grep -rIl/g)).toHaveLength(6);
      expect(WORKFLOW).not.toMatch(/grk_[A-Za-z0-9_-]{8,}/);
    });

    it('scans dist/ alone for JWT-like strings before deploy', () => {
      expect(WORKFLOW.split(JWT_SCAN)).toHaveLength(2);
      expect(step('Check for key leaks')).toContain(`${JWT_SCAN} dist/;`);
      expect(WORKFLOW).not.toMatch(JWT_LIKE);
    });

    it('flags a JWT-like string but not the detector regex or a bare header', () => {
      const dir = tempDir('bn-jwt-scan-');
      const segment = 'Ab3_-x9Z'.repeat(2);
      const fakeToken = `ey${'J'}${segment}.ey${'J'}${segment}.sig`;
      expect(fakeToken).toMatch(JWT_LIKE);
      writeFileSync(
        join(dir, 'detector.ts'),
        'const JWT = /eyJ[A-Za-z0-9_-]{8,}\\.eyJ[A-Za-z0-9_-]{8,}/;\n',
      );
      writeFileSync(join(dir, 'header-only.txt'), `ey${'J'}${segment}\n`);
      writeFileSync(
        join(dir, 'leak.html'),
        `<a href="https://cafe.example/x?art=${fakeToken}">x</a>\n`,
      );
      const listed = execFileSync('bash', ['-ec', `${JWT_SCAN} .`], { cwd: dir, encoding: 'utf8' });
      expect(listed.trim().split('\n')).toEqual(['./leak.html']);
      expect(listed).not.toContain(fakeToken);
    });

    it('flags a key but not the detector regex or the mask text', () => {
      const dir = tempDir('bn-leak-scan-');
      const fakeKey = `grk${'_'}${'Ab3_-x9Z'.repeat(7)}Qw1e`;
      expect(fakeKey).toHaveLength(64);
      writeFileSync(join(dir, 'mask.txt'), 'key: grk_<masked>\n');
      writeFileSync(join(dir, 'detector.ts'), 'const KEY = /grk_[A-Za-z0-9_-]{8,}/;\n');
      writeFileSync(join(dir, 'leak.json'), `{"key":"${fakeKey}"}\n`);
      const listed = execFileSync('bash', ['-ec', `${KEY_SCAN} .`], { cwd: dir, encoding: 'utf8' });
      expect(listed.trim().split('\n')).toEqual(['./leak.json']);
      expect(listed).not.toContain(fakeKey);
    });
  });

  it('skips publishing without a manifest or on a scheduled run without new raw data (item 1)', () => {
    const gate = step('Decide whether to publish');
    expect(gate).toContain('manifest.json');
    expect(gate).toContain('schedule');
    expect(gate).toContain('steps.raw.outputs.changed');
    expect(step('Derive (stored page checks)')).toContain("steps.gate.outputs.publish == 'true'");
  });

  it('gates the page check, gives it a timeout and lets it fail softly (item 7)', () => {
    const pageCheck = step('Page check');
    expect(pageCheck).toContain("vars.PAGECHECK_ENABLED == 'true'");
    expect(pageCheck).toContain('continue-on-error: true');
    expect(pageCheck).toMatch(/timeout-minutes: \d+/);
  });

  it('fails the job last when prefetch reported a problem (item 3)', () => {
    const names = stepNames();
    expect(names.at(-1)).toBe('Fail when prefetch needs attention');
    expect(step('Fail when prefetch needs attention')).toContain(
      "if: always() && steps.prefetch.outcome == 'failure'",
    );
  });

  it('offers a deploy-only path and deploys to the production branch (item 11)', () => {
    expect(WORKFLOW).toMatch(/inputs:\n\s+data_ref:/);
    expect(WORKFLOW).toContain('skip_prefetch:');
    expect(step('Check out the data')).toContain('ref: ${{ env.DATA_REF }}');
    const deploy = step('Deploy');
    expect(deploy).toContain('--branch main');
    expect(deploy).toContain('CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}');
    expect(deploy).toContain('the deploy step fails');
    expect(deploy).not.toContain('skipping');
  });

  it('drops the backfill flag and keeps neutral wording (items 4 and D16)', () => {
    expect(WORKFLOW).not.toContain('--backfill');
    expect(WORKFLOW.toLowerCase()).not.toMatch(/judg|grader|review/);
    expect(WORKFLOW).toContain('Single writer');
  });

  describe('round 2', () => {
    const COMMIT_STEPS = [
      'Commit raw data',
      'Commit page audits',
      'Commit page checks',
      'Commit derived data',
    ];
    const TEMP_CLEANUP =
      "find . -path ./.git -prune -o -name '*.tmp-*' -type f -print -exec rm -f {} +";

    it('decides on new data from raw reads alone (item 1)', () => {
      const commit = step('Commit raw data');
      expect(commit).toContain('git diff --cached --quiet -- raw;');
      expect(commit).not.toContain('-- raw manifest.json');
    });

    it('runs on a manual dispatch even with the schedule switched off (item 2)', () => {
      expect(WORKFLOW).toContain(
        "if: github.event_name == 'workflow_dispatch' || vars.REFRESH_ENABLED == 'true'",
      );
      expect(WORKFLOW).toContain('a manual dispatch always runs');
    });

    it('reads the API and pages only for the data branch and fails fast otherwise (item 3)', () => {
      const names = stepNames();
      expect(names[0]).toBe('Check the data ref');
      expect(step('Check the data ref')).toContain(
        "if: env.DATA_REF != 'data' && env.SKIP_PREFETCH != 'true'",
      );
      expect(step('Check the data ref')).toContain('exit 1');
      expect(step('Prefetch')).toContain("env.DATA_REF == 'data'");
      expect(step('Page check')).toContain("env.DATA_REF == 'data'");
    });

    it('checks pages whenever a manifest exists, publishing or not (item 4)', () => {
      expect(step('Decide whether to publish')).toContain('manifest=true');
      const derive = step('Derive (stored page checks)');
      expect(derive).toContain("steps.gate.outputs.manifest == 'true'");
      expect(derive).toContain("vars.PAGECHECK_ENABLED == 'true'");
      expect(step('Page check')).not.toContain('steps.gate.outputs.publish');
      expect(step('Commit page checks')).not.toContain('steps.gate.outputs.publish');
      for (const name of ['Derive (with new page checks)', 'Build']) {
        expect(step(name)).toContain("steps.gate.outputs.publish == 'true'");
      }
    });

    it('drops temp files and guards each git add on its folder (item 5)', () => {
      for (const name of COMMIT_STEPS) {
        const text = step(name);
        expect(text.indexOf(TEMP_CLEANUP)).toBeGreaterThan(-1);
        expect(text.indexOf(TEMP_CLEANUP)).toBeLessThan(text.indexOf('git add'));
      }
      expect(step('Commit raw data')).toContain('if [ -d raw ]; then git add -A raw; fi');
      expect(step('Commit page checks')).toContain(
        'if [ -d pagecheck ]; then git add -A pagecheck; fi',
      );
      expect(step('Commit derived data')).toContain(
        'if [ -d derived ]; then git add -A derived; fi',
      );
    });

    it('the temp-file cleanup removes temp files only and leaves .git alone (item 5)', () => {
      const dir = tempDir('bn-cleanup-');
      mkdirSync(join(dir, 'raw', '2026-12-13'), { recursive: true });
      mkdirSync(join(dir, '.git'), { recursive: true });
      const temp = join(dir, 'raw', '2026-12-13', 'bundle.json.tmp-123-abcd');
      const kept = join(dir, 'raw', '2026-12-13', 'bundle.json');
      const gitFile = join(dir, '.git', 'index.tmp-1');
      for (const path of [temp, kept, gitFile]) writeFileSync(path, '{}');
      execFileSync('bash', ['-ec', TEMP_CLEANUP], { cwd: dir, stdio: 'ignore' });
      expect(existsSync(temp)).toBe(false);
      expect(existsSync(kept)).toBe(true);
      expect(existsSync(gitFile)).toBe(true);
    });

    it('checks every deploy setting first and names the timeout on failure (item 9)', () => {
      const deploy = step('Deploy');
      expect(deploy.indexOf('-z "$PAGES_PROJECT"')).toBeGreaterThan(-1);
      expect(deploy.indexOf('-z "$PAGES_PROJECT"')).toBeLessThan(
        deploy.indexOf('wrangler pages deploy'),
      );
      expect(step('Fail when prefetch needs attention')).toContain('timeout');
    });
  });

  describe('first deploy', () => {
    it('passes the site address to the build from a repository variable (item 1)', () => {
      expect(step('Build')).toContain('SITE_URL: ${{ vars.SITE_URL }}');
      expect(WORKFLOW).not.toMatch(/https?:\/\/[^\s'"]*pages\.dev/);
    });

    it('smokes the real-data build with the tagged specs only (item 2)', () => {
      const smoke = step('E2E smoke against dist');
      expect(smoke).toContain('npx playwright test --grep @data-smoke');
      expect(smoke).not.toContain('npm run test:e2e');
      expect(smoke).not.toContain('npm run build');
    });

    it('stores the derived site on a build-only dispatch of the data branch tip (follow-up 5)', () => {
      const commit = step('Commit derived data');
      expect(commit).toContain("env.DATA_REF == 'data'");
      expect(commit).not.toContain('SKIP_PREFETCH');
      expect(commit).toContain('push origin HEAD:data');
    });

    it('serves the built dist/ in the e2e server instead of rebuilding it (item 2)', () => {
      const config = readFileSync('playwright.config.ts', 'utf8');
      expect(config).toContain('command: `astro preview');
      expect(config).not.toContain('astro build');
    });
  });

  describe('deploy path fixes', () => {
    it('stores the derived site only after a successful deploy (C1)', () => {
      const names = stepNames();
      expect(step('Deploy')).toContain('id: deploy');
      expect(names.indexOf('Commit derived data')).toBe(names.indexOf('Deploy') + 1);
      expect(names.indexOf('Commit derived data')).toBeLessThan(
        names.indexOf('Fail when prefetch needs attention'),
      );
      expect(step('Commit derived data')).toContain(
        "if: steps.deploy.outcome == 'success' && env.DATA_REF == 'data'",
      );
    });

    it('fails visibly on a rejected derived push without touching the deploy (C1)', () => {
      const commit = step('Commit derived data');
      expect(commit).toContain(`if ! ${AUTH_PUSH}; then`);
      expect(commit).toMatch(/push origin HEAD:data; then\n\s+echo "[^"]+" >&2\n\s+exit 1/);
      expect(commit).not.toContain('continue-on-error');
      expect(commit).not.toContain('wrangler');
    });
  });

  describe('deploy path fixes 2', () => {
    const COMMIT_STEPS = [
      'Commit raw data',
      'Commit page audits',
      'Commit page checks',
      'Commit derived data',
    ];

    it('stores the job token in neither checkout (C1)', () => {
      for (const name of ['Check out code', 'Check out the data']) {
        expect(step(name)).toContain('persist-credentials: false');
      }
    });

    it('hands the token to the four commit steps only and pushes with a one-off header (C1)', () => {
      for (const name of stepNames()) {
        const text = step(name);
        if (COMMIT_STEPS.includes(name)) {
          expect(text).toContain('GITHUB_TOKEN: ${{ github.token }}');
          expect(text).toContain(AUTH_PUSH);
          expect(text).not.toContain('git push');
        } else {
          expect(text).not.toContain('github.token');
          expect(text).not.toContain('GITHUB_TOKEN');
        }
      }
      // A job- or workflow-level env entry would hand the token to every step.
      expect(WORKFLOW.match(/github\.token/g)).toHaveLength(COMMIT_STEPS.length);
      expect(WORKFLOW).not.toContain('set -x');
      expect(WORKFLOW).not.toMatch(/echo[^\n]*GITHUB_TOKEN/);
    });

    it('builds a basic auth header that decodes to the token (C1)', () => {
      const header = execFileSync(
        'bash',
        ['-ec', `printf '%s' "$(printf 'x-access-token:%s' "$GITHUB_TOKEN" | base64 -w0)"`],
        { env: { ...process.env, GITHUB_TOKEN: 'fake-token-value' }, encoding: 'utf8' },
      );
      expect(header).not.toContain('\n');
      expect(Buffer.from(header, 'base64').toString('utf8')).toBe(
        'x-access-token:fake-token-value',
      );
    });

    it('does not claim the data branch moved on every rejected push (C2)', () => {
      const commit = step('Commit derived data');
      expect(commit).toContain('the push to the data branch failed (it may have moved)');
      expect(commit).not.toContain('the data branch moved during this run');
    });
  });
});
