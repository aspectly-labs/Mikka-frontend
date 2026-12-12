import { globSync, readFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { strict as assert } from 'node:assert'
import { parse } from 'yaml'
import { inspect, checkPackages, checkTheme } from './rules.mjs'

const read = (file) => readFileSync(file, 'utf8')
const registry = JSON.parse(read('packages/ui/registry.json'))
const ui = JSON.parse(read('packages/ui/package.json'))
assert.deepEqual(
  ui.exports,
  { '.': './src/index.ts', './theme.css': './src/theme.css' },
  'U01 review public UI exports',
)
assert(Object.keys(registry).length, 'U01 empty component registry')
const errors = checkPackages(parse(read('pnpm-lock.yaml')))
errors.push(...checkTheme(read('packages/ui/src/theme.css')))
const sources = globSync(['apps/*/src/**/*', 'packages/*/src/**/*'], { withFileTypes: true }).filter((file) =>
  file.isFile(),
)
assert(sources.length, 'No workspace sources checked')
for (const file of sources) {
  const name = file.parentPath + '/' + file.name
  if (name === 'packages/ui/src/theme.css') continue
  if (!/\.[cm]?[jt]sx?$/.test(name)) {
    errors.push('U02 unexpected source or stylesheet ' + name)
    continue
  }
  errors.push(...inspect(name, read(name), registry))
}

const licenses = JSON.parse(
  execFileSync('pnpm', ['licenses', 'list', '--json'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }),
)
const reviewed = new Set(['MIT', 'Apache-2.0', 'BSD-3-Clause', 'BlueOak-1.0.0', 'ISC', 'MPL-2.0'])
for (const license of Object.keys(licenses)) {
  if (!reviewed.has(license)) errors.push('S02 review license ' + license)
}
assert(read('packages/ui/notices/LICENSE.shadcn.md').includes('Copyright (c) 2023 shadcn'))
for (const [name, item] of Object.entries(registry)) {
  const source = read('packages/ui/src/' + item.file)
  const dependency = item.primitive.split('/').slice(0, 2).join('/')
  assert.equal(ui.dependencies[dependency], item.version, name + ' primitive version drift')
  assert(
    licenses[item.license]?.some((p) => p.name === dependency && p.versions.includes(item.version)),
    name + ' license drift',
  )
  assert(
    reviewed.has(item.presentationLicense) &&
      item.adaptation &&
      new URL(item.presentation).protocol === 'https:',
    name + ' provenance',
  )
  assert(existsSync(item.test) && source.includes(item.primitive), name + ' missing test or primitive')
}
if (errors.length) throw new Error(errors.join('\n'))
console.log(
  'Checked',
  sources.length,
  'workspace sources and',
  Object.keys(licenses).length,
  'license groups',
)
