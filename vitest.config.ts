import { defineConfig } from 'vitest/config'
export default defineConfig({
  test: {
    allowOnly: false,
    include: ['scripts/**/*.test.mjs', 'apps/**/*.test.{ts,tsx}', 'packages/**/*.test.{ts,tsx}'],
  },
})
