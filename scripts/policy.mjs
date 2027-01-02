import { globSync, readFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { strict as assert } from 'node:assert'
import { parse } from 'yaml'
import {
  inspect,
  isKeycap,
  checkPackages,
  checkScriptBaselines,
  checkSuppressions,
  checkTheme,
  checkWorkspaceStyles,
} from './rules.mjs'

const read = (file) => readFileSync(file, 'utf8')
const registry = JSON.parse(read('packages/ui/registry.json'))
const ui = JSON.parse(read('packages/ui/package.json'))
assert.deepEqual(
  ui.exports,
  { '.': './src/index.ts', './theme.css': './src/theme.css', './workspace.css': './src/workspace.css' },
  'U01 review public UI exports',
)
assert(Object.keys(registry).length, 'U01 empty component registry')
const errors = checkPackages(parse(read('pnpm-lock.yaml')))
errors.push(...checkTheme(read('packages/ui/src/theme.css')))
const scriptFiles = globSync(['scripts/**/*'], { withFileTypes: true })
  .filter((file) => file.isFile())
  .map((file) => file.parentPath + '/' + file.name)
errors.push(...checkScriptBaselines(scriptFiles))
const sources = globSync(['apps/*/src/**/*', 'packages/*/src/**/*'], { withFileTypes: true }).filter((file) =>
  file.isFile(),
)
assert(sources.length, 'No workspace sources checked')
const checkedSources = new Set()
for (const file of sources) {
  const name = file.parentPath + '/' + file.name
  checkedSources.add(name)
  if (name === 'packages/ui/src/theme.css') continue
  if (name === 'packages/ui/src/workspace.css') {
    errors.push(...checkWorkspaceStyles(read(name)))
    continue
  }
  if (!/\.[cm]?[jt]sx?$/.test(name)) {
    errors.push('U02 unexpected source or stylesheet ' + name)
    continue
  }
  errors.push(...inspect(name, read(name), registry))
}
const extraSources = globSync(
  ['apps/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}', 'packages/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}'],
  { withFileTypes: true },
).filter((file) => {
  if (!file.isFile()) return false
  const name = file.parentPath + '/' + file.name
  return !checkedSources.has(name) && !/(?:^|\/)(?:dist|node_modules|coverage|\.turbo)\//.test(name)
})
for (const file of extraSources) {
  const name = file.parentPath + '/' + file.name
  errors.push(...checkSuppressions(name, read(name)))
}

const licenses = JSON.parse(
  execFileSync('pnpm', ['licenses', 'list', '--json'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }),
)
const reviewed = new Set(['MIT', 'Apache-2.0', 'BSD-3-Clause', 'BlueOak-1.0.0', 'ISC', 'MPL-2.0'])
for (const license of Object.keys(licenses)) {
  const reviewedPackages = {
    'BSD-2-Clause': ['entities', 'terser'],
    'OFL-1.1': ['@fontsource-variable/inter'],
    Unlicense: ['isbot'],
    '(AFL-2.1 OR BSD-3-Clause)': ['json-schema'],
  }
  if (!reviewed.has(license) && licenses[license].some((p) => !reviewedPackages[license]?.includes(p.name)))
    errors.push('S02 review license ' + license)
}
assert(read('packages/ui/notices/LICENSE.shadcn.md').includes('Copyright (c) 2023 shadcn'))
for (const name of ['Kbd', 'KbdGroup']) assert(isKeycap(name, registry[name]), 'U01 missing ' + name)
for (const [name, item] of Object.entries(registry)) {
  assert(existsSync('packages/ui/src/' + item.file), name + ' missing source')
  if (item.kind === 'presentation' || item.file === 'kbd.tsx') {
    assert(isKeycap(name, item), name + ' unapproved presentation source')
  } else {
    assert(item.primitive.startsWith('@ui-sdk/react/'), name + ' missing SDK primitive')
    const dependency = item.primitive.split('/').slice(0, 2).join('/')
    assert.equal(ui.dependencies[dependency], item.version, name + ' primitive version drift')
    assert(
      licenses[item.license]?.some((p) => p.name === dependency && p.versions.includes(item.version)),
      name + ' license drift',
    )
  }
  assert(
    (reviewed.has(item.presentationLicense) ||
      (item.presentationLicense === 'https://www.shadcn.io/terms' &&
        /^https:\/\/www\.shadcn\.io\/r\/ui-sdk\/[a-z-]+\.json$/.test(item.presentation))) &&
      item.adaptation &&
      new URL(item.presentation).protocol === 'https:',
    name + ' provenance',
  )
  assert(existsSync(item.test), name + ' missing test')
}
if (errors.length) throw new Error(errors.join('\n'))
console.log(
  'Checked',
  sources.length,
  'workspace sources and',
  Object.keys(licenses).length,
  'license groups',
)
