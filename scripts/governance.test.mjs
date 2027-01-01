import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parse } from 'yaml'
import { expect, test } from 'vitest'

const workflow = parse(readFileSync('.github/workflows/ci.yml', 'utf8'))

test('G01 binds main to the current GitHub Actions check and independent review', () => {
  const ruleset = JSON.parse(readFileSync('.github/rulesets/main.json', 'utf8'))
  expect(ruleset.conditions.ref_name).toEqual({ include: ['refs/heads/main'], exclude: [] })
  expect(ruleset.bypass_actors).toEqual([])
  const rules = new Map(ruleset.rules.map((rule) => [rule.type, rule.parameters]))
  expect(rules.get('required_status_checks').required_status_checks).toContainEqual({
    context: workflow.jobs.required.name,
    integration_id: 15368,
  })
  expect(rules.get('pull_request')).toMatchObject({
    require_code_owner_review: true,
    dismiss_stale_reviews_on_push: true,
    require_last_push_approval: true,
  })
})

test('G01 runs the complete suite on pull requests, queued merges and main', () => {
  expect(workflow.on).toEqual({ pull_request: null, merge_group: null, push: { branches: ['main'] } })
  expect(workflow.jobs.verify.steps.map((step) => step.run)).toEqual(
    expect.arrayContaining(['pnpm install --frozen-lockfile', 'pnpm run ci']),
  )
  const { required, ...checks } = workflow.jobs
  expect(required.name).toBe('frontend-required')
  expect(required.if).toBe('always()')
  expect(required.needs.toSorted()).toEqual(Object.keys(checks).sort())
  expect(required.needs).toEqual(expect.arrayContaining(['verify', 'dependencies', 'codeql']))
  expect(required.steps.at(-1).run).toContain(
    'length == ' + required.needs.length + ' and all(. == "success")',
  )
})

test('G01 pins actions and rejects nonblocking jobs or steps', () => {
  for (const job of Object.values(workflow.jobs)) {
    expect(job['continue-on-error']).toBeUndefined()
    for (const step of job.steps) {
      expect(step['continue-on-error']).toBeUndefined()
      if (step.uses) expect(step.uses).toMatch(/@[\da-f]{40}$/)
    }
  }
})

test('R03 rejects oversized production assets even when split across chunks', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'mikka-budget-'))
  const dist = join(cwd, 'apps/catalog/dist')
  const check = () => execFileSync(process.execPath, [resolve('scripts/budget.mjs')], { cwd, stdio: 'pipe' })
  try {
    for (const output of [dist, join(cwd, 'apps/web/dist')]) {
      mkdirSync(output, { recursive: true })
      writeFileSync(join(output, 'index.css'), 'body {}')
      writeFileSync(join(output, 'index.js'), 'export {}')
      writeFileSync(join(output, 'index.html'), '<script type="module" src="/index.js"></script>')
    }
    expect(check).not.toThrow()
    writeFileSync(
      join(cwd, 'apps/web/dist/extra.css'),
      Array.from({ length: 6500 }, (_, i) => '.style' + i + '{}').join('\n'),
    )
    expect(check).not.toThrow()
    // The same stylesheet fits the app but must fail the catalog limit.
    const extra = readFileSync(join(cwd, 'apps/web/dist/extra.css'))
    writeFileSync(join(dist, 'extra.css'), extra)
    expect(check).toThrow(/css budget exceeded/)
    rmSync(join(dist, 'extra.css'))
    writeFileSync(join(cwd, 'apps/web/dist/second.css'), extra)
    expect(check).toThrow(/css budget exceeded/)
    rmSync(join(cwd, 'apps/web/dist/extra.css'))
    const data = Array.from({ length: 18000 }, (_, i) => 'export const value' + i + '=' + i).join('\n')
    writeFileSync(join(dist, 'one.js'), data)
    expect(check).not.toThrow()
    writeFileSync(join(dist, 'two.js'), data)
    expect(check).toThrow(/js budget exceeded/)
    rmSync(join(dist, 'two.js'))

    const web = join(cwd, 'apps/web/dist')
    const entry = '<script type="module" src="/index.js"></script>'
    writeFileSync(join(web, 'composer-power-test.js'), 'export const limit = 10000')
    writeFileSync(
      join(web, 'index.html'),
      entry + '<link rel="modulepreload" href="/composer-power-test.js">',
    )
    expect(check).toThrow(/composer-power must load on demand/)
    writeFileSync(join(web, 'index.html'), entry)
    expect(check).not.toThrow()
    const parts = Array.from({ length: 5 }, (_, i) => 'part-' + i + '.js')
    for (const file of parts) writeFileSync(join(web, file), data)
    expect(check).not.toThrow()
    writeFileSync(
      join(web, 'index.html'),
      entry + parts.map((file) => '<link rel="modulepreload" href="/' + file + '">').join(''),
    )
    expect(check).toThrow(/startup js budget exceeded/)
    writeFileSync(join(web, 'index.html'), entry)
    for (const i of [1, 2, 3, 4]) writeFileSync(join(web, 'response-' + i + '.js'), data)
    expect(check).toThrow(/js budget exceeded/)
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('R03 enforces lazy FactoryBlueprintView JS/CSS budgets independently of core web budgets', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'mikka-budget-bp-'))
  const catalogDist = join(cwd, 'apps/catalog/dist')
  const webDist = join(cwd, 'apps/web/dist')
  const check = () => execFileSync(process.execPath, [resolve('scripts/budget.mjs')], { cwd, stdio: 'pipe' })
  try {
    for (const output of [catalogDist, webDist]) {
      mkdirSync(output, { recursive: true })
      writeFileSync(join(output, 'index.css'), 'body {}')
      writeFileSync(join(output, 'index.js'), 'export {}')
      writeFileSync(join(output, 'index.html'), '<script type="module" src="/index.js"></script>')
    }
    // Valid lazy Blueprint chunks pass without inflating core budgets
    writeFileSync(join(webDist, 'FactoryBlueprintView-abc123.js'), 'export const ok = 1;')
    writeFileSync(join(webDist, 'FactoryBlueprintView-abc123.css'), '.react-flow { display: block; }')
    expect(check).not.toThrow()

    // Oversized lazy Blueprint CSS fails closed (> 3700 gzip bytes) while core CSS is tiny
    const bigCss = Array.from({ length: 1600 }, (_, i) => `.bp-rule-${i}{margin:${i}px;}`).join('\n')
    writeFileSync(join(webDist, 'FactoryBlueprintView-abc123.css'), bigCss)
    expect(check).toThrow(/blueprint css budget exceeded/)

    // Restore valid Blueprint CSS; verify oversized lazy Blueprint JS fails closed (> 98000 gzip bytes)
    writeFileSync(join(webDist, 'FactoryBlueprintView-abc123.css'), '.react-flow { display: block; }')
    const bigJs = Array.from(
      { length: 24000 },
      (_, i) => `export const stage_${i}_val = "${i.toString(36)}_${(i * 2654435761) >>> 0}";`,
    ).join('\n')
    writeFileSync(join(webDist, 'FactoryBlueprintView-abc123.js'), bigJs)
    expect(check).toThrow(/blueprint js budget exceeded/)

    // Restore valid Blueprint JS and exceed the combined core web CSS limit (29,000 gzip bytes).
    writeFileSync(join(webDist, 'FactoryBlueprintView-abc123.js'), 'export const ok = 1;')
    const coreCssChunk = Array.from({ length: 7600 }, (_, i) => '.style' + i + '{}').join('\n')
    writeFileSync(join(webDist, 'extra.css'), coreCssChunk)
    writeFileSync(join(webDist, 'second.css'), coreCssChunk)
    expect(check).toThrow(/css budget exceeded/)
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('R03 enforces lazy genui JS (<= 16 KB) and CSS (0 B) budgets independently of core web budgets', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'mikka-budget-genui-'))
  const catalogDist = join(cwd, 'apps/catalog/dist')
  const webDist = join(cwd, 'apps/web/dist')
  const check = () => execFileSync(process.execPath, [resolve('scripts/budget.mjs')], { cwd, stdio: 'pipe' })
  try {
    for (const output of [catalogDist, webDist]) {
      mkdirSync(output, { recursive: true })
      writeFileSync(join(output, 'index.css'), 'body {}')
      writeFileSync(join(output, 'index.js'), 'export {}')
      writeFileSync(join(output, 'index.html'), '<script type="module" src="/index.js"></script>')
    }
    writeFileSync(join(webDist, 'genui-abc123.js'), 'export const card = 1;')
    expect(check).not.toThrow()

    // Any genui CSS fails closed (0 B CSS budget)
    writeFileSync(join(webDist, 'genui-abc123.css'), '.genui { display: block; }')
    expect(check).toThrow(/genui css budget exceeded/)
    rmSync(join(webDist, 'genui-abc123.css'))

    // Oversized genui JS fails closed (> 16,000 gzip bytes)
    const bigGenUi = Array.from(
      { length: 4500 },
      (_, i) => `export const card_${i} = "${i.toString(36)}_${(i * 2654435761) >>> 0}";`,
    ).join('\n')
    writeFileSync(join(webDist, 'genui-abc123.js'), bigGenUi)
    expect(check).toThrow(/genui js budget exceeded/)
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
