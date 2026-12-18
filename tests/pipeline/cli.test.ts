import { cpSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { main, type CliDeps } from '../../scripts/prefetch.ts';
import { loadPageChecks } from '../../src/contracts/index.ts';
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

  it('--page-check checks the cited pages of a site file end to end with the shared matcher', async () => {
    vi.stubGlobal('fetch', fetchSpy);
    const review = readFileSync('fixtures/pages/bakery-review.html', 'utf8');
    const requested: string[] = [];
    const fakeFetch = (input: string | URL) => {
      const url = String(input);
      requested.push(url);
      const body = url.endsWith('/robots.txt') ? new Response('', { status: 404 }) : null;
      return Promise.resolve(
        body ?? new Response(review, { headers: { 'content-type': 'text/html; charset=utf-8' } }),
      );
    };
    const dir = tempDir();
    const lines: string[] = [];
    const code = await main(
      ['--page-check', '--data-dir', dir, '--site', 'fixtures/snapshot/site.json'],
      { ...deps(lines), fetch: fakeFetch, sleep: () => Promise.resolve() },
    );
    expect(code).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(requested.some((url) => url.includes('cafe.naver.com'))).toBe(false);
    const store = loadPageChecks(join(dir, 'pagecheck'));
    expect(store.get('https://cafe.naver.com/sample-bread-club/12345')).toMatchObject({
      status: 'not_checked',
      reason: 'policy',
    });
    const magazine = store.get('https://magazine-sample.example/bakery/salt-bread');
    expect(magazine?.status).toBe('fetched');
    expect(magazine?.matchedChars).toMatchObject({ 'ent-s001': 4, 'ent-s002': 0, 'ent-s004': 4 });
    const stored = readdirSync(join(dir, 'pagecheck'))
      .map((name) => readFileSync(join(dir, 'pagecheck', name), 'utf8'))
      .join('\n');
    expect(stored).not.toContain('바삭');
    expect(lines.join('\n')).toMatch(/page check: 14 pages/);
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
