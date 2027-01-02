import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { createVitestConfig } from './scripts/wire-contract-vitest.mjs'

const repoRoot = dirname(fileURLToPath(import.meta.url))

export default defineConfig(
  createVitestConfig(repoRoot, [
    'scripts/**/*.test.mjs',
    'apps/**/*.test.{ts,tsx}',
    'packages/**/*.test.{ts,tsx}',
  ]),
)
