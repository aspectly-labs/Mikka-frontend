import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { parse } from 'yaml'
import {
  MAX_FILE_LINES,
  MAX_FUNCTION_LINES,
  MAX_FUNCTION_NESTING,
  analyzeFile,
  auditWorkspace,
  buildBaseline,
  countLines,
  evaluateAudit,
  isValidBoundaryFallbackComment,
  listProductionFiles,
  loadBaseBaseline,
  resolveRatchetBase,
  runCli,
  validateBaselineShrinkOnly,
} from './anti-bloat.mjs'

function emptyBaseline() {
  return {
    version: 1,
    limits: {
      maxFileLines: MAX_FILE_LINES,
      maxFunctionLines: MAX_FUNCTION_LINES,
      maxFunctionNesting: MAX_FUNCTION_NESTING,
    },
    fileLines: {},
    functionLines: {},
    functionNesting: {},
    silentCatches: {},
  }
}

function makeLines(count) {
  return Array.from({ length: count }, (_, i) => `export const v${i} = ${i}`).join('\n') + '\n'
}

function makeFunction(name, bodyLines) {
  const inner = Array.from({ length: bodyLines }, (_, i) => `  const x${i} = ${i}`).join('\n')
  return `export function ${name}() {\n${inner}\n  return 0\n}\n`
}

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

function initGitRepo(dir) {
  git(dir, 'init', '-b', 'main')
  git(dir, 'config', 'user.email', 'test@mikka.invalid')
  git(dir, 'config', 'user.name', 'Mikka Test')
}

describe('file line-count cap & shrink-only ratchet', () => {
  test('counts POSIX and non-trailing-newline files accurately', () => {
    expect(countLines('')).toBe(0)
    expect(countLines('a\nb\n')).toBe(2)
    expect(countLines('a\nb')).toBe(2)
    expect(countLines('a\r\nb\r\n')).toBe(2)
  })

  test('allows <= 450 lines and rejects > 450 lines for unbaselined files', () => {
    const ok = analyzeFile('packages/patterns/src/Ok.ts', makeLines(MAX_FILE_LINES))
    expect(evaluateAudit([ok], emptyBaseline())).toEqual([])

    const bloated = analyzeFile('packages/patterns/src/TooBig.ts', makeLines(MAX_FILE_LINES + 1))
    const errors = evaluateAudit([bloated], emptyBaseline())
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('file-lines')
    expect(errors[0]).toContain('451 lines')
  })

  test('locks existing > 450-line files shrink-only and rejects growth or stale baselines', () => {
    const file = 'packages/patterns/src/Legacy.ts'
    const base = buildBaseline([analyzeFile(file, makeLines(500))])
    expect(base.fileLines[file]).toBe(500)

    expect(evaluateAudit([analyzeFile(file, makeLines(500))], base)).toEqual([])

    const grew = evaluateAudit([analyzeFile(file, makeLines(501))], base)
    expect(grew.some((e) => e.includes('file-lines') && e.includes('501'))).toBe(true)

    const shrunk = evaluateAudit([analyzeFile(file, makeLines(495))], base)
    expect(shrunk.some((e) => e.includes('stale-baseline') && e.includes('495'))).toBe(true)

    const underCap = evaluateAudit([analyzeFile(file, makeLines(400))], base)
    expect(underCap.some((e) => e.includes('stale-baseline'))).toBe(true)
  })
})

describe('silent error swallowing ban (silent-catch) & bypass resistance', () => {
  test.each([
    ['empty catch', 'try { work() } catch {}'],
    ['empty catch with param', 'try { work() } catch (e) {}'],
    ['empty catch with ordinary comment', 'try { work() } catch { /* ignore */ }'],
    ['empty statement semicolon', 'try { work() } catch { ; }'],
    ['nested empty block', 'try { work() } catch { {} }'],
    ['nested empty blocks and semicolons', 'try { work() } catch { { ; {} } }'],
    ['void error identifier statement', 'try { work() } catch (e) { void e }'],
    ['void 0 statement', 'try { work() } catch { void 0 }'],
    ['undefined statement', 'try { work() } catch { undefined }'],
    [
      'string literal noop masquerading as fallback',
      'try { work() } catch { "boundary-fallback: browser storage" }',
    ],
    ['bare return', 'function f() { try { work() } catch { return } }'],
    ['return null', 'function f() { try { work() } catch { return null } }'],
    ['return null non-null assertion', 'function f() { try { work() } catch { return null! } }'],
    ['return undefined', 'function f() { try { work() } catch { return undefined } }'],
    ['return void 0', 'function f() { try { work() } catch { return void 0 } }'],
    ['return empty array', 'function f() { try { work() } catch { return [] } }'],
    [
      'return empty array non-null cast',
      'function f() { try { work() } catch { return ([] as string[])! } }',
    ],
    ['return false', 'function f() { try { work() } catch { return false } }'],
    ['return null as cast', 'function f() { try { work() } catch { return null as string | null } }'],
    ['void e before return null', 'function f() { try { work() } catch (e) { void e; return null } }'],
    ['promise catch empty block', 'p.catch(() => {})'],
    ['promise catch semicolon block', 'p.catch(() => { ; {} })'],
    ['promise catch void e expr', 'p.catch((e) => void e)'],
    ['promise catch void e block', 'p.catch((e) => { void e })'],
    ['promise catch null', 'p.catch(() => null)'],
    ['promise optional-chain catch null', 'p?.catch(() => null)'],
    ['promise optional-call catch null', 'p.catch?.(() => null)'],
    ['promise optional-chain then rejection null', 'p?.then((x) => x, () => null)'],
    ['promise catch null!', 'p.catch(() => null!)'],
    ['promise catch undefined', 'p.catch(() => undefined)'],
    ['promise catch void 0', 'p.catch(() => void 0)'],
    ['promise catch []', 'p.catch(() => [])'],
    ['promise catch false', 'p.catch(() => false)'],
    ['promise catch function expr', 'p.catch(function () { return null })'],
    ['promise catch Promise.resolve(null)', 'p.catch(() => Promise.resolve(null))'],
    ['promise then rejection null', 'p.then((x) => x, () => null)'],
    ['promise then rejection empty block', 'p.then((x) => x, () => {})'],
    ['promise then rejection void e', 'p.then((x) => x, (e) => { void e })'],
    ['empty boundary-fallback single-line', 'try { work() } catch {\n // boundary-fallback:   \n}'],
    ['empty boundary-fallback block comment', 'try { work() } catch { /* boundary-fallback: */ }'],
    ['too-short boundary-fallback (1 char)', 'try { work() } catch { // boundary-fallback: x\n}'],
    ['too-short boundary-fallback (4 chars)', 'try { work() } catch { // boundary-fallback: abcd\n}'],
    ['trivial boundary-fallback: todo', 'try { work() } catch { // boundary-fallback: todo\n}'],
    [
      'trivial boundary-fallback: todo handle later',
      'try { work() } catch { // boundary-fallback: todo handle later\n}',
    ],
    ['trivial boundary-fallback: tbd', 'try { work() } catch { // boundary-fallback: tbd\n}'],
    ['trivial boundary-fallback: fixme', 'try { work() } catch { // boundary-fallback: fixme\n}'],
    ['trivial boundary-fallback: ok', 'try { work() } catch { // boundary-fallback: ok\n}'],
    ['trivial boundary-fallback: ignore', 'try { work() } catch { // boundary-fallback: ignore\n}'],
    ['trivial boundary-fallback: best effort', 'try { work() } catch { // boundary-fallback: best effort\n}'],
    [
      'trivial boundary-fallback: just in case',
      'try { work() } catch { // boundary-fallback: just in case\n}',
    ],
    ['repeated-char boundary-fallback', 'try { work() } catch { // boundary-fallback: aaaaa\n}'],
    [
      'string literal spoofing boundary-fallback',
      'function f() { const s = "// boundary-fallback: storage disabled"; try { work(s) } catch { return null } }',
    ],
    [
      'indiscriminate packages/client catch null',
      'export async function load() { try { return await run() } catch { return null } }',
    ],
    ['indiscriminate packages/client promise catch', 'export const load = () => run().catch(() => null)'],
  ])('rejects %s without valid boundary-fallback marker', (_, source) => {
    const file = 'packages/client/src/sample.ts'
    const analysis = analyzeFile(file, source)
    expect(analysis.silentCatches.length).toBeGreaterThanOrEqual(1)
    const errors = evaluateAudit([analysis], emptyBaseline())
    expect(errors.some((e) => e.includes('silent-catch'))).toBe(true)
  })

  test('blocks cross-chain, sibling, distant, and inner-try comment spoofing', () => {
    // 1. Inner try/catch comment MUST NOT excuse outer .catch(() => {})
    const innerTryToOuterCatch = `
      const x = (async () => {
        try { work() } catch { /* boundary-fallback: browser storage blocked */ }
      })().catch(() => {})
    `
    expect(analyzeFile('packages/patterns/src/a.ts', innerTryToOuterCatch).silentCatches).toHaveLength(1)

    // 2. Top-of-statement comment MUST NOT excuse chained second .catch(() => null)
    const chainedSpoof = `
      // boundary-fallback: error body may not be JSON
      const x = await a().catch(() => null).then(fn).catch(() => null)
    `
    expect(analyzeFile('packages/patterns/src/b.ts', chainedSpoof).silentCatches).toHaveLength(2)

    // 3. Top-of-statement comment MUST NOT excuse sibling .catch() in Promise.all
    const siblingSpoof = `
      // boundary-fallback: optional metadata fetch
      const x = await Promise.all([a().catch(() => null), b().catch(() => null)])
    `
    expect(analyzeFile('packages/patterns/src/c.ts', siblingSpoof).silentCatches).toHaveLength(2)

    // 4. Distant line-1 comment MUST NOT excuse line-4 .catch() on multiline receiver
    const distantComment = `
      // boundary-fallback: error body may not be JSON
      const x = await fetch(
        url,
      ).catch(() => null)
    `
    expect(analyzeFile('packages/patterns/src/d.ts', distantComment).silentCatches).toHaveLength(1)

    // 5. Trailing comment on final .catch MUST NOT excuse earlier .catch on same line
    const trailingSpoof = `
      const x = await a().catch(() => null).catch(() => null) // boundary-fallback: non-JSON error body
    `
    expect(analyzeFile('packages/patterns/src/e.ts', trailingSpoof).silentCatches).toHaveLength(1)

    // 6. Inner try/catch comment MUST NOT excuse outer catch {}
    const nestedTrySpoof = `
      try {
        try { inner() } catch { /* boundary-fallback: inner storage blocked */ }
      } catch {}
    `
    expect(analyzeFile('packages/patterns/src/f.ts', nestedTrySpoof).silentCatches).toHaveLength(1)

    // 7. Comment inside 2-arg .then onFulfilled MUST NOT excuse silent onRejected
    const thenOnOkSpoof = `
      const x = p.then(() => {
        try { work() } catch { /* boundary-fallback: inner storage blocked */ }
      }, () => null)
    `
    expect(analyzeFile('packages/patterns/src/g.ts', thenOnOkSpoof).silentCatches).toHaveLength(1)

    // 8. Trailing comment at end of sibling array statement MUST NOT excuse .catch() elements inside it
    const arrayTrailingSpoof = `
      const x = [a().catch(() => null), b().catch(() => null)] // boundary-fallback: optional metadata fetch
    `
    expect(analyzeFile('packages/patterns/src/h.ts', arrayTrailingSpoof).silentCatches).toHaveLength(2)
  })

  test.each([
    [
      'boundary-fallback inside empty catch',
      'try { work() } catch { /* boundary-fallback: storage blocked */ }',
    ],
    [
      'boundary-fallback single-line inside catch',
      'try { work() } catch {\n  // boundary-fallback: storage blocked\n}',
    ],
    [
      'boundary-fallback Chinese reason',
      'try { work() } catch {\n  // boundary-fallback: 浏览器隐私模式下禁用存储\n}',
    ],
    ['boundary-fallback above try', '// boundary-fallback: browser storage quota\ntry { work() } catch {}'],
    [
      'boundary-fallback before catch',
      'try { work() } /* boundary-fallback: invalid user URL */ catch { return false }',
    ],
    [
      'boundary-fallback inside return catch',
      'function f() { try { work() } catch {\n // boundary-fallback: URL constructor throws on malformed input\n return false\n} }',
    ],
    [
      'boundary-fallback above .catch',
      '// boundary-fallback: error body may not be JSON\nconst body = await res.json().catch(() => null)',
    ],
    [
      'boundary-fallback trailing .catch',
      'const body = await res.json().catch(() => null) // boundary-fallback: non-JSON error body',
    ],
    [
      'boundary-fallback inline .catch',
      'const body = await res.json().catch(/* boundary-fallback: non-JSON error body */ () => null)',
    ],
    [
      'boundary-fallback above multiline chained .catch',
      'const body = await res\n  .json()\n  // boundary-fallback: error body may not be JSON\n  .catch(() => null)',
    ],
    [
      'separate boundary-fallback on each multiline chained .catch',
      'const body = await res\n  .json()\n  // boundary-fallback: error body may not be JSON\n  .catch(() => null)\n  .then(next)\n  // boundary-fallback: optional follow-up read\n  .catch(() => null)',
    ],
    [
      'packages/client HTTP 404 mapping with rethrow',
      'async function get() { try { return await rest() } catch (error) { if (error instanceof ApiError && error.status === 404) return null; throw error } }',
    ],
    [
      'packages/client HTTP 404 promise mapping with reject',
      'const get = () => rest().catch((error) => (error instanceof ApiError && error.status === 404 ? null : Promise.reject(error)))',
    ],
    ['catch reporting failure', 'try { await copy() } catch { report("failed") }'],
    ['catch with fire-and-forget call via void', 'try { await send() } catch (e) { void reportError(e) }'],
    ['promise catch with fire-and-forget call via void', 'send().catch((e) => void reportError(e))'],
    ['catch rethrowing non-abort', 'try { await send() } catch (e) { if (!aborted) throw e }'],
  ])('allows %s', (_, source) => {
    const analysis = analyzeFile('packages/client/src/sample.ts', source)
    expect(analysis.silentCatches).toEqual([])
    expect(evaluateAudit([analysis], emptyBaseline())).toEqual([])
  })

  test('validates boundary-fallback reason helper directly', () => {
    expect(isValidBoundaryFallbackComment('// boundary-fallback: browser storage blocked')).toBe(true)
    expect(isValidBoundaryFallbackComment('/*\n * boundary-fallback: browser quota exceeded\n */')).toBe(true)
    expect(isValidBoundaryFallbackComment('// boundary-fallback: x')).toBe(false)
    expect(isValidBoundaryFallbackComment('// boundary-fallback: best effort')).toBe(false)
    expect(isValidBoundaryFallbackComment('// boundary-fallback: todo fix soon')).toBe(false)
  })

  test('enforces shrink-only baseline on silent catches', () => {
    const file = 'packages/patterns/src/Storage.ts'
    const one = analyzeFile(file, 'try { a() } catch {}')
    const base = buildBaseline([one])
    expect(base.silentCatches[file]).toBe(1)

    expect(evaluateAudit([one], base)).toEqual([])
    const two = analyzeFile(file, 'try { a() } catch {}\ntry { b() } catch {}')
    expect(evaluateAudit([two], base).some((e) => e.includes('silent-catch'))).toBe(true)

    const zero = analyzeFile(file, 'try { a() } catch { /* boundary-fallback: storage quota */ }')
    expect(evaluateAudit([zero], base).some((e) => e.includes('stale-baseline'))).toBe(true)
  })
})

describe('function length (<= 120) & max nesting depth (<= 5)', () => {
  test('allows 120-line functions and rejects 121-line functions', () => {
    const ok = analyzeFile('packages/patterns/src/Small.ts', makeFunction('okFn', MAX_FUNCTION_LINES - 3))
    expect(ok.longFunctions).toEqual([])
    expect(evaluateAudit([ok], emptyBaseline())).toEqual([])

    const tooLong = analyzeFile(
      'packages/patterns/src/Long.ts',
      makeFunction('longFn', MAX_FUNCTION_LINES - 2),
    )
    expect(tooLong.longFunctions).toHaveLength(1)
    expect(tooLong.longFunctions[0]).toMatchObject({ key: 'longFn', lines: MAX_FUNCTION_LINES + 1 })
    expect(evaluateAudit([tooLong], emptyBaseline()).some((e) => e.includes('function-lines'))).toBe(true)
  })

  test('rejects adding a new long function inside an already-baselined file', () => {
    const file = 'packages/patterns/src/Mixed.ts'
    const first = makeFunction('legacyFn', 130)
    const base = buildBaseline([analyzeFile(file, first)])
    expect(evaluateAudit([analyzeFile(file, first)], base)).toEqual([])

    const added = first + '\n' + makeFunction('newBloatedFn', 130)
    const errors = evaluateAudit([analyzeFile(file, added)], base)
    expect(errors.some((e) => e.includes('function-lines') && e.includes('newBloatedFn'))).toBe(true)
  })

  test('allows nesting depth 5 and flat else-if chains, rejects depth 6', () => {
    const flatElseIf = `
      export function classify(x: number) {
        if (x === 1) return 'a'
        else if (x === 2) return 'b'
        else if (x === 3) return 'c'
        else if (x === 4) return 'd'
        else if (x === 5) return 'e'
        else if (x === 6) return 'f'
        else if (x === 7) return 'g'
        else return 'z'
      }
    `
    expect(analyzeFile('packages/patterns/src/Flat.ts', flatElseIf).deepFunctions).toEqual([])

    const depth5 = `
      export function depthFive(items: number[]) {
        if (items.length) {
          for (const item of items) {
            while (item > 0) {
              try {
                if (item === 1) return 1
              } catch (e) {
                throw e
              }
            }
          }
        }
        return 0
      }
    `
    expect(analyzeFile('packages/patterns/src/Depth5.ts', depth5).deepFunctions).toEqual([])

    const depth6 = `
      export function depthSix(items: number[]) {
        if (items.length) {
          for (const item of items) {
            while (item > 0) {
              switch (item) {
                case 1:
                  try {
                    if (item === 1) return 1
                  } catch (e) {
                    throw e
                  }
              }
            }
          }
        }
        return 0
      }
    `
    const deep = analyzeFile('packages/patterns/src/Depth6.ts', depth6)
    expect(deep.deepFunctions).toHaveLength(1)
    expect(deep.deepFunctions[0]).toMatchObject({ key: 'depthSix', nesting: 6 })
    expect(evaluateAudit([deep], emptyBaseline()).some((e) => e.includes('function-nesting'))).toBe(true)
  })

  test('resets nesting across nested function boundaries while auditing inner functions', () => {
    const source = `
      export function outer(xs: number[]) {
        if (xs.length) {
          for (const x of xs) {
            if (x > 0) {
              const inner = () => {
                if (x > 1) {
                  if (x > 2) {
                    if (x > 3) return true
                  }
                }
                return false
              }
              return inner()
            }
          }
        }
        return false
      }
    `
    expect(analyzeFile('packages/patterns/src/Nested.ts', source).deepFunctions).toEqual([])
  })
})

describe('baseline integrity, git-base shrink-only enforcement, and CI wiring', () => {
  test('rejects tampered limits, padded entries, and baseline growth', () => {
    const tampered = {
      ...emptyBaseline(),
      limits: { maxFileLines: 999, maxFunctionLines: 120, maxFunctionNesting: 5 },
    }
    expect(evaluateAudit([], tampered).some((e) => e.includes('invalid-baseline'))).toBe(true)

    const padded = { ...emptyBaseline(), fileLines: { 'packages/ui/src/a.ts': 200 } }
    expect(evaluateAudit([], padded).some((e) => e.includes('invalid-baseline'))).toBe(true)

    const prev = { ...emptyBaseline(), fileLines: { 'a.ts': 500 }, silentCatches: { 'b.ts': 2 } }
    const grown = {
      ...emptyBaseline(),
      fileLines: { 'a.ts': 501, 'c.ts': 460 },
      silentCatches: { 'b.ts': 3 },
    }
    expect(validateBaselineShrinkOnly(prev, grown)).toHaveLength(3)

    const shrunk = { ...emptyBaseline(), fileLines: { 'a.ts': 490 }, silentCatches: { 'b.ts': 1 } }
    expect(validateBaselineShrinkOnly(prev, shrunk)).toEqual([])
  })

  test('scopes strictly to production apps/ and packages/ TS/TSX files and runs CLI outside git', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mikka-anti-bloat-'))
    try {
      mkdirSync(join(dir, 'packages/client/src'), { recursive: true })
      mkdirSync(join(dir, 'apps/web/src'), { recursive: true })
      mkdirSync(join(dir, 'e2e'), { recursive: true })
      mkdirSync(join(dir, 'scripts'), { recursive: true })

      writeFileSync(join(dir, 'packages/client/src/prod.ts'), makeLines(460))
      writeFileSync(join(dir, 'packages/client/src/prod.test.ts'), makeLines(600))
      writeFileSync(join(dir, 'packages/client/src/prod.spec.ts'), makeLines(600))
      writeFileSync(join(dir, 'packages/client/src/types.d.ts'), makeLines(600))
      writeFileSync(join(dir, 'apps/web/src/main.tsx'), 'export const ok = 1\n')
      writeFileSync(join(dir, 'e2e/flow.spec.ts'), makeLines(600))

      expect(listProductionFiles(dir)).toEqual(['apps/web/src/main.tsx', 'packages/client/src/prod.ts'])
      expect(runCli(['--write-baseline'], dir, {})).toBe(0)
      expect(runCli([], dir, {})).toBe(0)

      writeFileSync(join(dir, 'packages/client/src/prod.ts'), makeLines(461))
      expect(runCli([], dir, {})).toBe(1)

      writeFileSync(join(dir, 'packages/client/src/prod.ts'), makeLines(455))
      expect(runCli([], dir, {})).toBe(1)

      expect(runCli(['--write-baseline'], dir, {})).toBe(0)
      expect(runCli([], dir, {})).toBe(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('enforces git-base shrink-only monotonicity in runCli across branches, bumps, shrinks, and first-intro PRs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mikka-anti-bloat-git-'))
    try {
      initGitRepo(dir)
      mkdirSync(join(dir, 'packages/patterns/src'), { recursive: true })
      mkdirSync(join(dir, 'scripts'), { recursive: true })
      writeFileSync(join(dir, 'packages/patterns/src/Legacy.ts'), makeLines(500))
      git(dir, 'add', '.')
      git(dir, 'commit', '-m', 'base without baseline file')
      const preBaselineSha = git(dir, 'rev-parse', 'HEAD')

      // First-introduction PR (baseline file does not exist on main yet):
      // Synthesizes main's baseline via auditGitRef — passes at <= 500, FAILS if bumped to 505!
      git(dir, 'checkout', '-b', 'feat/intro')
      expect(runCli(['--write-baseline'], dir, {})).toBe(0)
      expect(runCli([], dir, {})).toBe(0)

      writeFileSync(join(dir, 'packages/patterns/src/Legacy.ts'), makeLines(505))
      expect(runCli(['--write-baseline'], dir, {})).toBe(0)
      expect(runCli([], dir, {})).toBe(1)

      // Restore to 500 and commit baseline onto main
      git(dir, 'checkout', 'main')
      writeFileSync(join(dir, 'packages/patterns/src/Legacy.ts'), makeLines(500))
      expect(runCli(['--write-baseline'], dir, {})).toBe(0)
      git(dir, 'add', '.')
      git(dir, 'commit', '-m', 'commit baseline')
      const baseSha = git(dir, 'rev-parse', 'HEAD')

      // Feature branch from baseSha; advance main independently to verify merge-base resolution
      git(dir, 'checkout', '-b', 'feat/work')
      git(dir, 'checkout', 'main')
      writeFileSync(join(dir, 'packages/patterns/src/Small.ts'), 'export const s = 1\n')
      git(dir, 'add', '.')
      git(dir, 'commit', '-m', 'advance main')

      git(dir, 'checkout', 'feat/work')
      expect(resolveRatchetBase(dir, { baseArg: 'main', env: {} }).baseSha).toBe(baseSha)
      expect(runCli(['--base', 'main'], dir, {})).toBe(0)

      // 1. Inflating an existing baselined file + running --write-baseline MUST FAIL
      writeFileSync(join(dir, 'packages/patterns/src/Legacy.ts'), makeLines(501))
      expect(runCli(['--write-baseline'], dir, {})).toBe(0)
      expect(runCli(['--base', 'main'], dir, {})).toBe(1)

      // 2. Adding a NEW monolith + running --write-baseline MUST FAIL
      writeFileSync(join(dir, 'packages/patterns/src/Legacy.ts'), makeLines(500))
      writeFileSync(join(dir, 'packages/patterns/src/NewMonolith.ts'), makeLines(460))
      expect(runCli(['--write-baseline'], dir, {})).toBe(0)
      expect(runCli(['--base', 'main'], dir, {})).toBe(1)

      // 3. Removing new monolith and shrinking Legacy.ts + ratcheting down MUST PASS
      rmSync(join(dir, 'packages/patterns/src/NewMonolith.ts'))
      writeFileSync(join(dir, 'packages/patterns/src/Legacy.ts'), makeLines(480))
      expect(runCli(['--write-baseline'], dir, {})).toBe(0)
      expect(runCli(['--base', 'main'], dir, {})).toBe(0)

      // 4. GitHub PR event with valid base SHA resolves merge-base cleanly
      const eventPath = join(dir, 'event.json')
      writeFileSync(eventPath, JSON.stringify({ pull_request: { base: { sha: baseSha } } }))
      expect(
        runCli([], dir, {
          CI: 'true',
          GITHUB_ACTIONS: 'true',
          GITHUB_EVENT_NAME: 'pull_request',
          GITHUB_EVENT_PATH: eventPath,
        }),
      ).toBe(0)

      // 5. Fail-closed checks in CI / PR / merge_group / invalid --base
      writeFileSync(
        eventPath,
        JSON.stringify({ pull_request: { base: { sha: 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef' } } }),
      )
      expect(
        runCli([], dir, {
          CI: 'true',
          GITHUB_ACTIONS: 'true',
          GITHUB_EVENT_NAME: 'pull_request',
          GITHUB_EVENT_PATH: eventPath,
        }),
      ).toBe(1)
      expect(
        runCli([], dir, {
          CI: 'true',
          GITHUB_ACTIONS: 'true',
          GITHUB_EVENT_NAME: 'merge_group',
          GITHUB_EVENT_PATH: eventPath,
        }),
      ).toBe(1)
      expect(runCli(['--no-base'], dir, { CI: 'true' })).toBe(1)
      expect(runCli(['--base'], dir, {})).toBe(1)
      expect(runCli(['--base', 'nonexistent-ref'], dir, {})).toBe(1)

      // Verify synthesized flag on pre-baseline commit vs committed baseline
      expect(loadBaseBaseline(dir, preBaselineSha, 'scripts/anti-bloat-baseline.json').synthesized).toBe(true)
      expect(loadBaseBaseline(dir, baseSha, 'scripts/anti-bloat-baseline.json').synthesized).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('CI verify workflow fetches full git history so fail-closed PR shrink-only ratchet works', () => {
    const workflow = parse(readFileSync('.github/workflows/ci.yml', 'utf8'))
    const checkout = workflow.jobs.verify.steps.find((s) => s.uses?.startsWith('actions/checkout@'))
    expect(checkout?.with?.['fetch-depth']).toBe(0)
  })

  test('live Mikka-frontend workspace passes audit and shrink-only baseline check against origin/main', () => {
    const baseline = JSON.parse(readFileSync('scripts/anti-bloat-baseline.json', 'utf8'))
    const analyses = auditWorkspace()
    expect(analyses.length).toBeGreaterThan(30)
    expect(evaluateAudit(analyses, baseline)).toEqual([])
    expect(baseline.functionNesting).toEqual({})

    const base = resolveRatchetBase(process.cwd(), { env: {} })
    expect(base.error).toBeUndefined()
    expect(base.baseSha).toMatch(/^[0-9a-f]{40}$/)
    const loaded = loadBaseBaseline(process.cwd(), base.baseSha, 'scripts/anti-bloat-baseline.json')
    expect(loaded.error).toBeUndefined()
    expect(validateBaselineShrinkOnly(loaded.baseline, baseline)).toEqual([])
  })
})
