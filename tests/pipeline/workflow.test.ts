import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const WORKFLOW = readFileSync('.github/workflows/refresh.yml', 'utf8');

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

  it('commits page checks after the page check and derived data after derive (item 1)', () => {
    const names = stepNames();
    expect(names.indexOf('Commit page checks')).toBe(names.indexOf('Page check') + 1);
    expect(names.indexOf('Commit derived data')).toBe(
      names.indexOf('Derive (with new page checks)') + 1,
    );
    expect(step('Commit page checks')).toContain('git add -A pagecheck');
    expect(step('Commit derived data')).toContain('git add -A derived');
  });

  it('runs the key-leak grep over the data before every commit and before deploy (item 1)', () => {
    for (const name of ['Commit raw data', 'Commit page checks', 'Commit derived data']) {
      const text = step(name);
      expect(text.indexOf('grep -rIl "grk""_" .')).toBeGreaterThan(-1);
      expect(text.indexOf('grep -rIl')).toBeLessThan(text.indexOf('git commit'));
    }
    expect(step('Check for key leaks')).toContain('data/');
    expect(stepNames().indexOf('Check for key leaks')).toBeLessThan(stepNames().indexOf('Deploy'));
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
});
