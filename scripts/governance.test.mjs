import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parse } from 'yaml'
import { expect, test } from 'vitest'

const workflow = parse(readFileSync('.github/workflows/ci.yml', 'utf8'))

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
    mkdirSync(dist, { recursive: true })
    writeFileSync(join(dist, 'index.css'), 'body {}')
    writeFileSync(join(dist, 'index.js'), 'export {}')
    expect(check).not.toThrow()
    const data = Array.from({ length: 16000 }, (_, i) => 'export const value' + i + '=' + i).join('\n')
    writeFileSync(join(dist, 'one.js'), data)
    writeFileSync(join(dist, 'two.js'), data)
    expect(check).toThrow(/js budget exceeded/)
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
