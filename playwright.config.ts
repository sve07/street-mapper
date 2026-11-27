import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  use: { baseURL: 'http://127.0.0.1:4271', channel: process.env['PLAYWRIGHT_CHANNEL'] },
  webServer: {
    command: 'npm run build -- --output-path dist/street-mapper-e2e && node e2e/serve-fixture.mjs',
    env: { PORT: '4271', APP_STATIC_DIR: 'dist/street-mapper-e2e/browser' },
    url: 'http://127.0.0.1:4271',
    timeout: 120_000,
  },
});
