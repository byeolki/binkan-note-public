import { describe, expect, it } from 'vitest';
import config, { resolvePort } from '../../playwright.config.ts';

describe('playwright config', () => {
  it('takes the port from E2E_PORT, else 4173', () => {
    expect(resolvePort({ E2E_PORT: '5200' })).toBe(5200);
    expect(resolvePort({ PORT: '5100' })).toBe(4173);
    expect(resolvePort({ E2E_PORT: '' })).toBe(4173);
    expect(resolvePort({})).toBe(4173);
    expect(() => resolvePort({ E2E_PORT: 'abc' })).toThrow(/invalid e2e port/);
  });

  it('never reuses a server that is already running', () => {
    const server = Array.isArray(config.webServer) ? config.webServer[0] : config.webServer;
    expect(server?.reuseExistingServer).toBe(false);
  });
});
