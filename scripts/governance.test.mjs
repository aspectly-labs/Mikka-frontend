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
    }
    expect(check).not.toThrow()
    writeFileSync(
      join(cwd, 'apps/web/dist/extra.css'),
      Array.from({ length: 2400 }, (_, i) => '.style' + i + '{}').join('\n'),
    )
    expect(check).not.toThrow()
    writeFileSync(join(cwd, 'apps/web/dist/second.css'), readFileSync(join(cwd, 'apps/web/dist/extra.css')))
    expect(check).toThrow(/css budget exceeded/)
    rmSync(join(cwd, 'apps/web/dist/extra.css'))
    const data = Array.from({ length: 10000 }, (_, i) => 'export const value' + i + '=' + i).join('\n')
    writeFileSync(join(dist, 'one.js'), data)
    expect(check).not.toThrow()
    writeFileSync(join(dist, 'two.js'), data)
    expect(check).toThrow(/js budget exceeded/)
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
