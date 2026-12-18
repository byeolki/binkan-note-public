import { defineConfig, devices } from '@playwright/test';

const DEFAULT_PORT = 4173;

/**
 * Port for the preview server. Parallel checkouts on one machine each pass their own port in
 * E2E_PORT, so one run never tests another checkout's dist/. A runner that assigns ports under
 * another variable maps it when starting the tests: `E2E_PORT="$ASSIGNED_PORT" npm run test:e2e`.
 */
export function resolvePort(env: Record<string, string | undefined>): number {
  const raw = env['E2E_PORT'];
  if (raw === undefined || raw === '') return DEFAULT_PORT;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`invalid e2e port: ${raw}`);
  }
  return port;
}

const PORT = resolvePort(process.env);
const BASE_URL = `http://127.0.0.1:${String(PORT)}`;

export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: Boolean(process.env['CI']),
  retries: process.env['CI'] ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: BASE_URL,
    headless: true,
  },
  projects: [
    {
      name: 'desktop-1280',
      use: { ...devices['Desktop Chrome'], headless: true, viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'mobile-390',
      use: { ...devices['Desktop Chrome'], headless: true, viewport: { width: 390, height: 844 } },
    },
  ],
  // Serves the already-built dist/ so e2e tests check exactly what gets deployed. Never reuse a
  // running server: it could belong to another worktree. `--ignore-lock` keeps the server in the
  // foreground: Astro 7 otherwise moves `astro preview` to the background when it detects an
  // agent environment, and Playwright then sees the process exit early.
  webServer: {
    command: `astro preview --ignore-lock --host 127.0.0.1 --port ${String(PORT)}`,
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
