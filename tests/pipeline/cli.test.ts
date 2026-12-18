import { cpSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { main, type CliDeps } from '../../scripts/prefetch.ts';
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
});
