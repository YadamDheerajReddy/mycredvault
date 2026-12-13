import { randomBytes } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';

const PORT = '8799';
const baseURL = `http://localhost:${PORT}`;
// Test workers load this file again and must see the same token as the server.
process.env.SETUP_TOKEN ??= randomBytes(32).toString('base64url');

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 }, // Argon2id is slow on purpose
  workers: 1, // there is one owner, so the tests share one account
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: { ...devices['Desktop Chrome'], baseURL, screenshot: 'only-on-failure' },
  webServer: {
    command: 'node e2e/server.mjs',
    url: `${baseURL}/api/health`,
    env: { PORT, SETUP_TOKEN: process.env.SETUP_TOKEN },
  },
});
