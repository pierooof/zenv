import { defineConfig, devices } from '@playwright/test';

const port = 3100;
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: '.',
  forbidOnly: !!process.env['CI'],
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: devices['Desktop Chrome'] }],
  webServer: {
    command: 'node apps/api/src/server.ts',
    cwd: '..',
    url: `${baseURL}/healthz`,
    env: {
      NODE_ENV: 'test',
      PORT: String(port),
      APP_ORIGIN: baseURL,
      DATABASE_URL_FILE: '.secrets/zenv_test_app_url',
      LOG_LEVEL: 'warn',
    },
  },
});
