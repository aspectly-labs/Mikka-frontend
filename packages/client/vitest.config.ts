import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { createVitestConfig } from '../../scripts/wire-contract-vitest.mjs'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

export default defineConfig(createVitestConfig(repoRoot, ['src/**/*.test.{ts,tsx}']))
