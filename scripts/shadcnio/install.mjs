import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  closeSync,
  copyFileSync,
  globSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { basename, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import catalog from './catalog.json' with { type: 'json' }
import config from '../../packages/ui/components.json' with { type: 'json' }

const { values } = parseArgs({ options: { from: { type: 'string' }, check: { type: 'boolean' } } })
const workspace = resolve(import.meta.dirname, '../..')
const root = join(workspace, 'packages/ui/node_modules/.shadcnio')
const cli = ['dlx', 'shadcn@4.24.1']
const names = [...catalog.components.map((name) => 'ui-sdk/' + name), ...catalog.support]
const write = (name, data) => writeFileSync(join(root, name), JSON.stringify(data, null, 2) + '\n')
const run = (...args) => execFileSync('pnpm', args, { cwd: root, stdio: 'inherit' })

function registryItems() {
  const addresses = names.map((name) =>
    values.from ? resolve(values.from, name.replace('/', '--') + '.json') : '@shadcnio/' + name,
  )
  // shadcn view can exit before a pipe flushes. Give it a private file and never log its response.
  const file = join(root, 'registry.json')
  const output = openSync(file, 'wx')
  const result = spawnSync('pnpm', [...cli, 'view', ...addresses], {
    cwd: root,
    stdio: ['ignore', output, 'ignore'],
  })
  closeSync(output)
  assert.equal(result.status, 0, 'Registry read failed. Check registry access or the supplied snapshot.')
  let items
  try {
    items = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    throw new Error('The registry did not return a complete JSON catalog.')
  }
  rmSync(file)
  const payload = items.map(({ name, type, dependencies, registryDependencies, files, css, cssVars }) => [
    name,
    type,
    dependencies,
    registryDependencies,
    files,
    css,
    cssVars,
  ])
  const digest = createHash('sha256').update(JSON.stringify(payload)).digest('hex')
  assert.equal(
    digest,
    catalog.sha256,
    'Review upstream source, dependencies and license before refreshing the pin',
  )
  return items
}

function collect(items) {
  const registry = new Map(names.map((name, index) => ['@shadcnio/' + name, items[index]]))
  const selected = new Map()
  function visit(name) {
    if (selected.has(name)) return
    const item = registry.get(name)
    assert.equal(item?.name, basename(name), 'Missing registry item ' + name)
    selected.set(name, item)
    for (const dependency of item.registryDependencies ?? []) visit(dependency)
  }
  for (const name of catalog.components) visit('@shadcnio/ui-sdk/' + name)
  assert.equal(selected.size, names.length, 'Unexpected support item')
  return selected
}

// Keep nested Prose print and forced-color rules inside their selectors. The CLI flattens these incorrectly.
function stylesheet(rules) {
  return Object.entries(rules)
    .map(([key, value]) =>
      typeof value === 'object' ? `${key} {\n${stylesheet(value)}\n}` : `${key}: ${value};`,
    )
    .join('\n')
}

function install() {
  for (const file of ['package.json', 'pnpm-lock.yaml'])
    copyFileSync(join(import.meta.dirname, file), join(root, file))
  write('components.json', {
    ...config,
    tailwind: { ...config.tailwind, css: 'styles.css' },
    aliases: {
      components: '@/components',
      ui: '@/components/ui',
      lib: '@/lib',
      hooks: '@/hooks',
      utils: '@/lib/utils',
    },
  })
  write('tsconfig.json', {
    extends: '../../../../tsconfig.base.json',
    compilerOptions: { paths: { '@/*': ['./*'] } },
    include: ['components', 'hooks', 'lib'],
  })
  const registry = collect(registryItems())
  const files = []
  const cssVars = { light: {}, dark: {}, theme: {} }
  const css = {}
  const inventory = {}
  const directories = { 'registry:ui': 'components/ui', 'registry:lib': 'lib', 'registry:hook': 'hooks' }
  for (const [name, item] of registry) {
    files.push(...(item.files ?? []))
    Object.assign(css, item.css)
    for (const key of Object.keys(cssVars)) Object.assign(cssVars[key], item.cssVars?.[key])
    inventory[name] = {
      files: item.files?.map((file) => file.target ?? join(directories[file.type], basename(file.path))),
      dependencies: item.registryDependencies,
    }
  }
  write('inventory.json', { sha256: catalog.sha256, entries: inventory })
  run('install', '--ignore-workspace', '--ignore-scripts', '--strict-peer-dependencies', '--frozen-lockfile')
  mkdirSync(join(root, 'lib'))
  writeFileSync(
    join(root, 'lib/utils.ts'),
    `import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export const cn = (...values: ClassValue[]) => twMerge(clsx(values))
`,
  )
  const styles = join(root, 'styles.css')
  writeFileSync(
    styles,
    `@import "../../src/theme.css" source(none);
@source "./components";
@source "./lib";
@source "./hooks";
`,
  )
  // The isolated lock covers all npm dependencies. Only the CLI's source and variable transforms are needed.
  write('batch.json', { name: 'ui-sdk-catalog', type: 'registry:block', files, cssVars })
  run(...cli, 'add', '--yes', '--silent', join(root, 'batch.json'))
  rmSync(join(root, 'batch.json'))
  appendFileSync(styles, '\n' + stylesheet(css) + '\n')
}

async function verify() {
  const { sha256, entries } = JSON.parse(readFileSync(join(root, 'inventory.json'), 'utf8'))
  assert.equal(sha256, catalog.sha256, 'The installed snapshot is out of date')
  assert.deepEqual(Object.keys(entries).sort(), names.map((name) => '@shadcnio/' + name).sort())
  const expected = Object.values(entries).flatMap((item) => item.files ?? [])
  const sources = globSync(['components/**/*.{ts,tsx}', 'hooks/**/*.{ts,tsx}', 'lib/**/*.{ts,tsx}'], {
    cwd: root,
  })
  assert.deepEqual(sources.sort(), [...expected, 'lib/utils.ts'].sort())
  execFileSync(process.execPath, [createRequire(import.meta.url).resolve('typescript/bin/tsc')], {
    cwd: root,
    stdio: 'inherit',
  })

  const require = createRequire(join(workspace, 'apps/catalog/package.json'))
  const { build } = require('vite')
  const react = require('@vitejs/plugin-react').default
  const tailwind = require('@tailwindcss/vite').default
  const { output } = await build({
    root,
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: 'warn',
    resolve: { alias: { '@': root } },
    plugins: [react(), tailwind()],
    build: {
      write: false,
      minify: false,
      rolldownOptions: {
        input: [...sources, 'styles.css'].map((file) => join(root, file)),
        preserveEntrySignatures: 'strict',
      },
    },
  })
  assert.equal(output.filter((chunk) => chunk.isEntry).length, sources.length)
  const css = output.find((chunk) => chunk.fileName.endsWith('.css')).source
  for (const selector of ['.typeset', '.scroll-fade', '.shimmer']) assert(css.includes(selector), selector)
  console.log(
    'Verified',
    catalog.components.length,
    'UI SDK entries,',
    catalog.support.length,
    'support entries and',
    expected.length,
    'registry files with TypeScript, Vite and Tailwind.',
  )
}

if (values.check) {
  await verify()
} else {
  mkdirSync(root, { mode: 0o700 })
  try {
    install()
    await verify()
  } catch (error) {
    rmSync(root, { recursive: true, force: true })
    throw error
  }
}
