import { defineConfig, devices } from '@playwright/test';

const port = 3100;
const baseURL = 'https://localhost:3143';

export default defineConfig({
  testDir: '.',
  forbidOnly: !!process.env['CI'],
  // Firefox automatizado pierde algún clic de forma muy ocasional. Un fallo de verdad falla las dos veces.
  retries: process.env['CI'] ? 1 : 0,
  use: { baseURL, ignoreHTTPSErrors: true, trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'] },
    { name: 'firefox', use: devices['Desktop Firefox'] },
    { name: 'webkit', use: devices['Desktop Safari'] },
  ],
  webServer: {
    command: 'node e2e/server.ts',
    cwd: '..',
    url: `${baseURL}/healthz`,
    ignoreHTTPSErrors: true,
    env: {
      NODE_ENV: 'test',
      PORT: String(port),
      APP_ORIGIN: baseURL,
      DATABASE_URL_FILE: '.secrets/zenv_test_app_url',
      JWT_KEY_FILE: '.secrets/zenv_jwt_key',
      KEYRING_FILE: '.secrets/zenv_keyring',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: '51025',
      MAIL_FROM: 'Zenv <no-reply@zenv.localhost>',
      OPS_DATABASE_URL_FILE: '.secrets/zenv_test_ops_url',
      REGISTRATION_ENABLED: 'true',
      DEMO_LOGIN_ENABLED: 'true',
      TRUST_PROXY: '1',
      LOG_LEVEL: 'warn',
    },
  },
});
