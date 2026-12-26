import { exports } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

const worker = (exports as unknown as { default: Fetcher }).default;
const at = (path: string, init?: RequestInit) =>
  worker.fetch(`https://sprlookup.test${path}`, { redirect: 'manual', ...init });

describe('entry point', () => {
  it('serves the website', async () => {
    const response = await at('/');
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('Email me a sign-in code');
  });

  it('has no MCP or app authorization endpoints', async () => {
    for (const path of ['/mcp', '/authorize', '/oauth/token', '/.well-known/oauth-authorization-server']) {
      const response = await at(path);
      expect(response.headers.get('WWW-Authenticate'), path).toBeNull();
      expect(await response.text(), path).not.toContain('authorization_endpoint');
    }
  });
});
