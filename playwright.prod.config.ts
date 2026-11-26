import { defineConfig, devices } from '@playwright/test';

// E15: production build served at a repository subpath (and at root).
const port = Number(process.env.PW_PROD_PORT ?? 5182);

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.prod.spec.ts',
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: { trace: 'off', viewport: { width: 1440, height: 900 } },
  projects: [{ name: 'chromium-prod', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: `npm run build && node scripts/serve-static.mjs dist ${port} /pinboard/`,
    url: `http://127.0.0.1:${port}/pinboard/`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
