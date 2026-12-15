import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  timeout: 60000,
  workers: 2,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:14188',
    channel: process.env.PW_CHANNEL || undefined,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'node scripts/serve.mjs',
    url: 'http://127.0.0.1:14188',
    reuseExistingServer: false,
    env: { CODEDOCK_PORT: '14188' },
  },
})
