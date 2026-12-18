import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { main, type CliDeps } from '../../scripts/prefetch.ts';
import { FakeClient, type FakeScenario } from './fake-client.ts';
import { CURATED, MONDAY_RUN, tempDir } from './helpers.ts';

function deps(lines: string[], env: Record<string, string> = {}): CliDeps {
  return { now: () => MONDAY_RUN, log: (line) => lines.push(line), env };
}

function curatedFile(): string {
  const path = join(tempDir('bn-curated-'), 'curated.json');
  writeFileSync(path, JSON.stringify(CURATED));
  return path;
}

describe('prefetch CLI', () => {
  const fetchSpy = vi.fn(() => Promise.reject(new Error('no network in tests')));

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchSpy.mockClear();
  });

  it('--dry-run on an empty store prints a plan with costs and sends no request', async () => {
    vi.stubGlobal('fetch', fetchSpy);
    const lines: string[] = [];
    const code = await main(
      ['--dry-run', '--data-dir', tempDir(), '--curated', curatedFile()],
      deps(lines, { GENRANK_API_KEY: 'test-key' }),
    );
    expect(code).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    const output = lines.join('\n');
    expect(output).toContain('dry run: no request is sent');
    expect(output).toContain('target week 2026-12-13');
    expect(output).toContain('GET /categories/places-cafes/rankings');
    expect(output).not.toContain('test-key');
  });

  it('--dry-run reads the target from a stored /runs body and respects --max-units', async () => {
    vi.stubGlobal('fetch', fetchSpy);
    const dir = tempDir();
    cpSync('fixtures/raw', dir, { recursive: true });
    const lines: string[] = [];
    await main(
      ['--dry-run', '--data-dir', dir, '--curated', curatedFile(), '--max-units', '5'],
      deps(lines),
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    const output = lines.join('\n');
    // The newest stored /runs (week 2026-12-20 bundle) lists 2026-12-13 as the newest completed run.
    expect(output).toContain('target week 2026-12-13, run a0aba8c1-56bf-4bb3-9eff-51318b0c1ac3');
    expect(output).toContain('budget 5 units');
    expect(output).toContain('trimmed');
  });

  it('refuses a real run without a key', async () => {
    await expect(
      main(['--data-dir', tempDir(), '--curated', curatedFile()], deps([])),
    ).rejects.toThrow(/GENRANK_API_KEY/);
  });

  it('rejects 0 for --max-units and --backfill-weeks', async () => {
    for (const flag of ['--max-units', '--backfill-weeks']) {
      await expect(
        main(
          ['--dry-run', '--data-dir', tempDir(), '--curated', curatedFile(), flag, '0'],
          deps([]),
        ),
      ).rejects.toThrow(/1 or more/);
    }
  });

  it('says clearly that the page check needs the matcher', async () => {
    await expect(
      main(
        ['--page-check', '--data-dir', tempDir(), '--site', 'fixtures/snapshot/site.json'],
        deps([]),
      ),
    ).rejects.toThrow(/page check is unavailable: the brand matcher/);
  });

  describe('real run with an injected client', () => {
    function realRun(scenario: FakeScenario = {}) {
      const dir = tempDir();
      const summaryPath = join(tempDir('bn-summary-'), 'summary.md');
      const lines: string[] = [];
      let client: FakeClient | null = null;
      const run = main(['--data-dir', dir, '--curated', curatedFile()], {
        ...deps(lines, { GENRANK_API_KEY: 'test-key', GITHUB_STEP_SUMMARY: summaryPath }),
        createClient: ({ ledger }) => {
          client = new FakeClient({ ...scenario, ledger });
          return client;
        },
      });
      return { dir, summaryPath, lines, run, client: () => client };
    }

    it('writes ledger.jsonl from the client ledger hook, one line per request', async () => {
      const env = realRun();
      expect(await env.run).toBe(0);
      const ledger = readFileSync(join(env.dir, 'ledger.jsonl'), 'utf8').trim().split('\n');
      expect(ledger).toHaveLength(env.client()?.calls.length ?? -1);
      const first = JSON.parse(ledger[0] ?? '{}') as Record<string, unknown>;
      expect(first).toMatchObject({ route: '/runs', costEstimate: 1 });
      expect(ledger.join('\n')).not.toContain('test-key');
      expect(env.lines.join('\n')).not.toContain('test-key');
    });

    it('exits non-zero on a refused key and reports blocking records to the step summary', async () => {
      const env = realRun({
        overrides: { getModels: [{ status: 401, errorCode: 'UNAUTHORIZED' }] },
      });
      expect(await env.run).toBe(1);
      expect(env.lines[0]).toContain('prefetch: auth_failed');
      const summary = readFileSync(env.summaryPath, 'utf8');
      expect(summary).toContain('prefetch: auth_failed');
      expect(summary).toContain('unsealed 2026-12-13');
      expect(summary).toContain('- category question lists: absent');
    });
  });
});
