import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: '../../wrangler.toml' },
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: await readD1Migrations(`${import.meta.dirname}/migrations`),
          APP_ORIGIN: 'http://localhost:8787',
          RP_ID: 'localhost',
          TURNSTILE_SITE_KEY: 'test-site-key',
          TURNSTILE_SECRET: 'test-turnstile-secret',
          SETUP_TOKEN: 'test-setup-token-0123456789-abcdefghij',
        },
      },
    }),
  ],
  test: {
    name: 'api',
    include: ['test/**/*.test.ts'],
    setupFiles: ['./test/setup.ts'],
  },
}));
