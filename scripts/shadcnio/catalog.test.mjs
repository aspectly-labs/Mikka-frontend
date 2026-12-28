import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'

test.each(['web', 'catalog'])('%s keeps Vite defaults and blocks the private UI SDK catalog', async (app) => {
  const root = resolve('apps', app)
  const { isFileLoadingAllowed, resolveConfig } = createRequire(resolve(root, 'package.json'))('vite')
  const defaults = await resolveConfig({ root, envDir: false, configFile: false }, 'serve')
  const config = await resolveConfig({ root, envDir: false }, 'serve')
  expect(config.server.fs.deny).toEqual(expect.arrayContaining(defaults.server.fs.deny))
  expect(isFileLoadingAllowed(config, resolve('packages/ui/src/button.tsx'))).toBe(true)
  for (const path of ['components/ui/button.tsx', 'inventory.json', 'styles.css']) {
    expect(isFileLoadingAllowed(config, resolve('packages/ui/node_modules/.shadcnio', path))).toBe(false)
  }
})
