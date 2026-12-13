import { defineConfig } from '@playwright/test'

const origin = 'http://127.0.0.1:5173'

export default defineConfig({
  testDir: './e2e',
  forbidOnly: !!process.env.CI,
  use: { baseURL: origin, browserName: 'chromium', locale: 'de-DE' },
  webServer: [
    {
      command: 'python -m uvicorn main:app --host 127.0.0.1 --port 8000',
      cwd: '../backend',
      url: 'http://127.0.0.1:8000/docs',
      env: {
        DATABASE_URL: process.env.TEST_DATABASE_URL ?? '',
        APP_ORIGIN: origin,
        COOKIE_SECURE: 'false',
      },
    },
    {
      command: 'npm run preview -- --host 127.0.0.1 --port 5173 --strictPort',
      url: origin,
      env: { API_TARGET: 'http://127.0.0.1:8000' },
    },
  ],
})
