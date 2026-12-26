import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      main: './src/index.ts',
      // Deliberately not wrangler.jsonc: its AI binding needs a Cloudflare account.
      miniflare: {
        compatibilityDate: '2026-12-01',
        compatibilityFlags: ['nodejs_compat', 'global_fetch_strictly_public'],
        d1Databases: ['DB'],
        kvNamespaces: ['OAUTH_KV'],
        bindings: {
          PUBLIC_URL: 'https://sprlookup.test',
          DATA_MODE: 'mock',
          AI_MODEL: 'none',
          EMAIL_FROM: 'signin@sprlookup.test',
          TEST_MIGRATIONS: await readD1Migrations('./migrations'),
        },
      },
    }),
  ],
  test: { setupFiles: ['./test/setup.ts'] },
}));
