import { defineConfig } from '@playwright/test'
const baseURL = 'http://127.0.0.1:4173'
export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  webServer: [
    {
      command: 'pnpm --filter @mikka/catalog exec vite preview --host 127.0.0.1 --port 4173 --strictPort',
      url: baseURL,
    },
    {
      command: 'pnpm --filter @mikka/web exec vite preview --host 127.0.0.1 --port 4182 --strictPort',
      url: 'http://127.0.0.1:4182',
    },
  ],
  use: { baseURL, locale: 'zh-CN', channel: process.env.PLAYWRIGHT_CHANNEL },
})
