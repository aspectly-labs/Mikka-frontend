import { execFileSync } from 'node:child_process'
import { existsSync, globSync, readFileSync, writeFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

export const MAX_FILE_LINES = 450
export const MAX_FUNCTION_LINES = 120
export const MAX_FUNCTION_NESTING = 5
export const MIN_FALLBACK_REASON_CHARS = 5
export const BOUNDARY_FALLBACK_RE = /boundary-fallback:\s*(.+)$/
export const DEFAULT_BASELINE_PATH = 'scripts/anti-bloat-baseline.json'

const EXCLUDED_PATH = /(?:^|\/)(?:e2e|dist|node_modules|coverage|\.turbo)\//
const TEST_OR_DECL_FILE = /(?:\.(?:test|spec)\.[cm]?tsx?|\.d\.ts)$/
const PROD_EXT = /\.tsx?$/
const TRIVIAL_REASON_RE =
  /^(?:todo|tbd|fix|fixme|hack|xxx|ok|okay|temp|tmp|wip|none|nope|skip|noop|no op|ignore|ignored|suppress|suppressed|safe|fallback|default|unknown|optional|legacy|compat|whatever|best effort|just in case|silently ignore|ignore error|ignore errors|swallow error|swallow errors|catch all|catchall|placeholder|reason)$/i
const LEADING_TODO_RE = /^(?:todo|tbd|fixme)\b/i
const REPEATED_CHAR_RE = /^(.)\1+$/
const SHA40_RE = /^[0-9a-f]{40}$/i
const ZERO_SHA_RE = /^0{40}$/
const METRIC_SPECS = [
  ['fileLines', MAX_FILE_LINES, 'file-lines', 'lines'],
  ['functionLines', MAX_FUNCTION_LINES, 'function-lines', 'lines'],
  ['functionNesting', MAX_FUNCTION_NESTING, 'function-nesting', 'nesting depth'],
  ['silentCatches', 0, 'silent-catch', 'silent catches'],
].map(([key, cap, rule, unit]) => ({ key, cap, minBase: cap + 1, rule, unit }))

const WRAPPER_KINDS = new Set([
  ts.SyntaxKind.ParenthesizedExpression,
  ts.SyntaxKind.AsExpression,
  ts.SyntaxKind.SatisfiesExpression,
  ts.SyntaxKind.TypeAssertionExpression,
  ts.SyntaxKind.NonNullExpression,
])
const FUNCTION_KINDS = new Set([
  ts.SyntaxKind.FunctionDeclaration,
  ts.SyntaxKind.FunctionExpression,
  ts.SyntaxKind.ArrowFunction,
  ts.SyntaxKind.MethodDeclaration,
  ts.SyntaxKind.GetAccessor,
  ts.SyntaxKind.SetAccessor,
  ts.SyntaxKind.Constructor,
])
const NESTING_KINDS = new Set([
  ts.SyntaxKind.ForStatement,
  ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.WhileStatement,
  ts.SyntaxKind.DoStatement,
  ts.SyntaxKind.SwitchStatement,
  ts.SyntaxKind.TryStatement,
])
const PROP_LABEL_KINDS = new Set([
  ts.SyntaxKind.Identifier,
  ts.SyntaxKind.StringLiteral,
  ts.SyntaxKind.NumericLiteral,
  ts.SyntaxKind.PrivateIdentifier,
])
const LITERAL_NOOP_KINDS = new Set([
  ts.SyntaxKind.NullKeyword,
  ts.SyntaxKind.FalseKeyword,
  ts.SyntaxKind.TrueKeyword,
  ts.SyntaxKind.ThisKeyword,
  ts.SyntaxKind.NumericLiteral,
  ts.SyntaxKind.StringLiteral,
  ts.SyntaxKind.NoSubstitutionTemplateLiteral,
  ts.SyntaxKind.BigIntLiteral,
])

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const isProductionPath = (file) =>
  PROD_EXT.test(file) && !EXCLUDED_PATH.test(file) && !TEST_OR_DECL_FILE.test(file)

export function countLines(source) {
  if (!source) return 0
  return source.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n').length
}

export function listProductionFiles(rootDir = process.cwd()) {
  return globSync(['apps/**/*.ts', 'apps/**/*.tsx', 'packages/**/*.ts', 'packages/**/*.tsx'], {
    cwd: rootDir,
  })
    .map((file) => file.replace(/\\/g, '/'))
    .filter(isProductionPath)
    .sort(cmp)
}

export function isValidBoundaryFallbackComment(raw) {
  const body = raw.startsWith('//')
    ? raw.slice(2)
    : raw.startsWith('/*') && raw.endsWith('*/')
      ? raw.slice(2, -2)
      : raw
  for (const line of body.split(/\r?\n/)) {
    const match = BOUNDARY_FALLBACK_RE.exec(line.replace(/^\s*\*?\s*/, '').trim())
    if (!match) continue
    const reason = match[1].trim()
    const meaningful = reason.replace(/[^a-zA-Z0-9\u4e00-\u9fff]/g, '')
    if (meaningful.length < MIN_FALLBACK_REASON_CHARS || REPEATED_CHAR_RE.test(meaningful.toLowerCase())) {
      continue
    }
    const normalized = reason
      .toLowerCase()
      .replace(/[^a-z0-9\s\u4e00-\u9fff]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (TRIVIAL_REASON_RE.test(normalized) || LEADING_TODO_RE.test(normalized)) continue
    return true
  }
  return false
}

function hasFallbackInTokens(text) {
  if (!text || !text.includes('boundary-fallback:')) return false
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, text)
  while (scanner.scan() !== ts.SyntaxKind.EndOfFileToken) {
    const kind = scanner.getToken()
    if (
      (kind === ts.SyntaxKind.SingleLineCommentTrivia || kind === ts.SyntaxKind.MultiLineCommentTrivia) &&
      isValidBoundaryFallbackComment(scanner.getTokenText())
    )
      return true
  }
  return false
}

function hasFallbackInRanges(source, ranges) {
  return Boolean(ranges?.some((r) => isValidBoundaryFallbackComment(source.slice(r.pos, r.end))))
}

function enclosingStatement(node) {
  let cur = node
  while (cur.parent && !ts.isBlock(cur.parent) && !ts.isSourceFile(cur.parent)) cur = cur.parent
  return cur
}

function hasFallbackForCatchClause(source, ast, clause) {
  const parent = clause.parent
  const tryTailStart = ts.isTryStatement(parent)
    ? (parent.tryBlock.statements.at(-1)?.getEnd() ?? parent.tryBlock.getStart(ast) + 1)
    : 0
  return (
    hasFallbackInTokens(source.slice(clause.pos, clause.getStart(ast))) ||
    hasFallbackInTokens(source.slice(parent.pos, parent.getStart(ast))) ||
    (ts.isTryStatement(parent) &&
      hasFallbackInTokens(source.slice(tryTailStart, parent.tryBlock.getEnd() - 1))) ||
    hasFallbackInTokens(source.slice(clause.block.getStart(ast) + 1, clause.block.getEnd() - 1))
  )
}

function countCatchOrRejectedThenCalls(node) {
  let count = 0
  const walk = (n) => {
    if (isFunctionNode(n)) return
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const m = n.expression.name.text
      if (m === 'catch' || (m === 'then' && n.arguments.length >= 2)) count++
    }
    ts.forEachChild(n, walk)
  }
  walk(node)
  return count
}

function hasOuterChainedCall(callExpr) {
  return Boolean(callExpr.parent && ts.isPropertyAccessExpression(callExpr.parent))
}

function hasFallbackForCatchCall(source, ast, callExpr, handler) {
  const propAccess = callExpr.expression
  const methodStart = propAccess.name.getStart(ast)
  const methodLine = ast.getLineAndCharacterOfPosition(methodStart).line
  // 1. Inside [methodName, callExpr.end] (handler leading/body trivia or inline comment before handler).
  if (hasFallbackInTokens(source.slice(handler.pos, handler.getStart(ast)))) return true
  if (
    ts.isBlock(handler.body)
      ? hasFallbackInTokens(source.slice(handler.body.getStart(ast) + 1, handler.body.getEnd() - 1))
      : hasFallbackInTokens(source.slice(handler.body.pos, handler.body.getStart(ast))) ||
        hasFallbackInTokens(source.slice(handler.body.getEnd(), callExpr.getEnd() - 1))
  )
    return true
  // 2. Trivia strictly between receiver end and `.catch`/`.then` identifier (multiline chains).
  if (hasFallbackInTokens(source.slice(propAccess.expression.end, methodStart))) return true
  // 3. Same-line trailing comment directly on this call (or end of statement with only trivia/;/parens between).
  if (hasFallbackInRanges(source, ts.getTrailingCommentRanges(source, callExpr.end))) return true
  const stmt = enclosingStatement(callExpr)
  const callEndLine = ast.getLineAndCharacterOfPosition(callExpr.getEnd()).line
  const stmtEndLine = ast.getLineAndCharacterOfPosition(stmt.getEnd()).line
  if (
    !hasOuterChainedCall(callExpr) &&
    callEndLine === stmtEndLine &&
    /^[\s;)]*$/.test(source.slice(callExpr.getEnd(), stmt.getEnd())) &&
    hasFallbackInRanges(source, ts.getTrailingCommentRanges(source, stmt.end))
  )
    return true
  // 4. Directly adjacent preceding line above statement ONLY when statement has a single .catch / 2-arg .then.
  if (countCatchOrRejectedThenCalls(stmt) === 1) {
    const leading = ts.getLeadingCommentRanges(source, stmt.pos) ?? []
    if (
      leading.some(
        (r) =>
          ast.getLineAndCharacterOfPosition(r.end).line === methodLine - 1 &&
          isValidBoundaryFallbackComment(source.slice(r.pos, r.end)),
      )
    )
      return true
  }
  return false
}

function unwrap(expr) {
  let cur = expr
  while (cur && WRAPPER_KINDS.has(cur.kind)) cur = cur.expression
  return cur
}

function isPureNoopValue(expr) {
  if (!expr) return true
  const node = unwrap(expr)
  if (LITERAL_NOOP_KINDS.has(node.kind) || ts.isIdentifier(node)) return true
  if (ts.isVoidExpression(node)) return isPureNoopValue(node.expression)
  if (ts.isArrayLiteralExpression(node) && node.elements.length === 0) return true
  if (ts.isObjectLiteralExpression(node) && node.properties.length === 0) return true
  return false
}

function isSilentExpression(expr) {
  if (!expr) return true
  const node = unwrap(expr)
  if (node.kind === ts.SyntaxKind.NullKeyword || node.kind === ts.SyntaxKind.FalseKeyword) return true
  if (ts.isIdentifier(node) && node.text === 'undefined') return true
  if (ts.isVoidExpression(node)) return isPureNoopValue(node.expression)
  if (ts.isArrayLiteralExpression(node) && node.elements.length === 0) return true
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    ts.isIdentifier(node.expression.expression) &&
    node.expression.expression.text === 'Promise' &&
    node.expression.name.text === 'resolve' &&
    node.arguments.length <= 1
  )
    return isSilentExpression(node.arguments[0])
  return false
}

function collectEffectiveStatements(block, out = []) {
  for (const stmt of block.statements) {
    if (ts.isEmptyStatement(stmt)) continue
    if (ts.isBlock(stmt)) {
      collectEffectiveStatements(stmt, out)
      continue
    }
    if (ts.isExpressionStatement(stmt) && isPureNoopValue(stmt.expression)) continue
    out.push(stmt)
  }
  return out
}

function classifySilentBody(body) {
  if (!ts.isBlock(body)) return isSilentExpression(body) ? 'silent-fallback' : null
  const effective = collectEffectiveStatements(body)
  if (effective.length === 0) return 'empty-catch'
  const [stmt] = effective
  if (effective.length === 1 && ts.isReturnStatement(stmt) && isSilentExpression(stmt.expression)) {
    return 'silent-return'
  }
  return null
}

const isFunctionNode = (node) => FUNCTION_KINDS.has(node.kind)
const propLabel = (name) => (name && PROP_LABEL_KINDS.has(name.kind) ? name.text : null)

function resolveFunctionName(node, ast) {
  if (ts.isConstructorDeclaration(node)) return 'constructor'
  const direct = propLabel(node.name)
  if (direct) {
    if (ts.isGetAccessorDeclaration(node)) return 'get ' + direct
    if (ts.isSetAccessorDeclaration(node)) return 'set ' + direct
    return direct
  }
  const parent = node.parent
  if (parent && ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) return parent.name.text
  if (parent && (ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent))) {
    const label = propLabel(parent.name)
    if (label) return label
  }
  if (parent && ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    if (ts.isIdentifier(parent.left)) return parent.left.text
    if (ts.isPropertyAccessExpression(parent.left)) return parent.left.name.text
  }
  if (parent && ts.isExportAssignment(parent)) return '<default>'
  if (parent && ts.isCallExpression(parent)) {
    return '<' + (parent.expression.getText(ast).split('.').at(-1) || 'call') + '>'
  }
  if (parent && ts.isJsxExpression(parent) && parent.parent && ts.isJsxAttribute(parent.parent)) {
    return '<' + parent.parent.name.getText(ast) + '>'
  }
  return '<anonymous>'
}

function isNestingNode(node) {
  if (ts.isIfStatement(node)) {
    return !(node.parent && ts.isIfStatement(node.parent) && node.parent.elseStatement === node)
  }
  return NESTING_KINDS.has(node.kind)
}

function measureNesting(body) {
  let maxDepth = 0
  const walk = (node, depth) => {
    if (isFunctionNode(node) && node !== body) return
    const next = isNestingNode(node) ? depth + 1 : depth
    if (next > maxDepth) maxDepth = next
    ts.forEachChild(node, (child) => walk(child, next))
  }
  walk(body, 0)
  return maxDepth
}

function uniqueKey(counts, base) {
  const seen = (counts.get(base) ?? 0) + 1
  counts.set(base, seen)
  return seen === 1 ? base : `${base}#${seen}`
}

function silentCatchHandler(callExpr) {
  if (!ts.isPropertyAccessExpression(callExpr.expression)) return null
  const method = callExpr.expression.name.text
  const handler =
    method === 'catch' ? callExpr.arguments[0] : method === 'then' ? callExpr.arguments[1] : null
  return handler && (ts.isArrowFunction(handler) || ts.isFunctionExpression(handler)) ? handler : null
}

export function analyzeFile(filePath, source) {
  const ast = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  const longFunctions = []
  const deepFunctions = []
  const silentCatches = []
  const longCounts = new Map()
  const deepCounts = new Map()
  const scopeStack = []
  const recordSilent = (node, kind) =>
    silentCatches.push({ line: ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1, kind })

  const visit = (node) => {
    if (ts.isCatchClause(node)) {
      const kind = classifySilentBody(node.block)
      if (kind && !hasFallbackForCatchClause(source, ast, node)) recordSilent(node, kind)
    } else if (ts.isCallExpression(node)) {
      const handler = silentCatchHandler(node)
      const kind = handler ? classifySilentBody(handler.body) : null
      if (kind && !hasFallbackForCatchCall(source, ast, node, handler))
        recordSilent(node.expression.name, kind)
    }
    if (isFunctionNode(node) && node.body) {
      const name = resolveFunctionName(node, ast)
      const qual = [...scopeStack, name].join('.')
      const start = ast.getLineAndCharacterOfPosition(node.getStart(ast)).line
      const fnLines = ast.getLineAndCharacterOfPosition(node.getEnd()).line - start + 1
      const nesting = measureNesting(node.body)
      if (fnLines > MAX_FUNCTION_LINES) {
        longFunctions.push({ key: uniqueKey(longCounts, qual), lines: fnLines, line: start + 1 })
      }
      if (nesting > MAX_FUNCTION_NESTING) {
        deepFunctions.push({ key: uniqueKey(deepCounts, qual), nesting, line: start + 1 })
      }
      scopeStack.push(name)
      ts.forEachChild(node, visit)
      scopeStack.pop()
      return
    }
    ts.forEachChild(node, visit)
  }

  visit(ast)
  return { file: filePath, lines: countLines(source), longFunctions, deepFunctions, silentCatches }
}

const sortRecord = (entries) => Object.fromEntries([...entries].sort(([a], [b]) => cmp(a, b)))

function collectObservations(analyses) {
  const observed = Object.fromEntries(METRIC_SPECS.map((m) => [m.key, new Map()]))
  const details = { functionLines: new Map(), functionNesting: new Map(), silentCatches: new Map() }
  for (const item of analyses) {
    if (item.lines > MAX_FILE_LINES) observed.fileLines.set(item.file, item.lines)
    for (const fn of item.longFunctions) {
      const key = `${item.file}#${fn.key}`
      observed.functionLines.set(key, fn.lines)
      details.functionLines.set(key, `line ${fn.line}`)
    }
    for (const fn of item.deepFunctions) {
      const key = `${item.file}#${fn.key}`
      observed.functionNesting.set(key, fn.nesting)
      details.functionNesting.set(key, `line ${fn.line}`)
    }
    if (item.silentCatches.length > 0) {
      observed.silentCatches.set(item.file, item.silentCatches.length)
      details.silentCatches.set(
        item.file,
        `lines ${item.silentCatches.map((e) => e.line).join(', ')}; handle/rethrow or add \`// boundary-fallback: <reason>\``,
      )
    }
  }
  return { observed, details }
}

export function buildBaseline(analyses) {
  const { observed } = collectObservations(analyses)
  return {
    version: 1,
    limits: {
      maxFileLines: MAX_FILE_LINES,
      maxFunctionLines: MAX_FUNCTION_LINES,
      maxFunctionNesting: MAX_FUNCTION_NESTING,
    },
    fileLines: sortRecord(observed.fileLines),
    functionLines: sortRecord(observed.functionLines),
    functionNesting: sortRecord(observed.functionNesting),
    silentCatches: sortRecord(observed.silentCatches),
  }
}

function validateBaselineMap(map, key, minAllowed, errors) {
  if (!map || typeof map !== 'object' || Array.isArray(map)) {
    errors.push(`invalid-baseline: "${key}" must be a JSON object`)
    return {}
  }
  for (const [entry, val] of Object.entries(map)) {
    if (!Number.isInteger(val) || val < minAllowed)
      errors.push(`invalid-baseline: "${key}.${entry}" must be an integer >= ${minAllowed} (got ${val})`)
  }
  return map
}

export function evaluateAudit(analyses, baseline) {
  if (!baseline || typeof baseline !== 'object') return ['invalid-baseline: baseline must be an object']
  const errors = []
  if (baseline.version !== 1) errors.push(`invalid-baseline: expected version 1 (got ${baseline.version})`)
  if (
    baseline.limits?.maxFileLines !== MAX_FILE_LINES ||
    baseline.limits?.maxFunctionLines !== MAX_FUNCTION_LINES ||
    baseline.limits?.maxFunctionNesting !== MAX_FUNCTION_NESTING
  )
    errors.push(
      `invalid-baseline: limits must equal { maxFileLines: ${MAX_FILE_LINES}, maxFunctionLines: ${MAX_FUNCTION_LINES}, maxFunctionNesting: ${MAX_FUNCTION_NESTING} }`,
    )

  const { observed, details } = collectObservations(analyses)
  const hint = 'run `node scripts/anti-bloat.mjs --write-baseline`'
  for (const { key, cap, minBase, rule, unit } of METRIC_SPECS) {
    const baseMap = validateBaselineMap(baseline[key], key, minBase, errors)
    const obsMap = observed[key]
    const detailMap = details[key]
    for (const [id, actual] of obsMap) {
      const baselined = Object.hasOwn(baseMap, id)
      const limit = baselined ? baseMap[id] : cap
      const suffix = detailMap?.has(id) ? ` (${detailMap.get(id)})` : ''
      if (actual > limit)
        errors.push(
          baselined
            ? `${rule}: ${id}${suffix} grew to ${actual} ${unit} (shrink-only baseline ${limit}, cap ${cap})`
            : `${rule}: ${id}${suffix} has ${actual} ${unit} (cap ${cap})`,
        )
      else if (baselined && actual < limit)
        errors.push(
          `stale-baseline: ${id} improved to ${actual} ${unit} (baseline ${limit}) — ${hint} to ratchet down`,
        )
    }
    for (const id of Object.keys(baseMap)) {
      if (!obsMap.has(id))
        errors.push(
          `stale-baseline: ${rule} entry "${id}" is now within cap (${cap}) or removed — ${hint} to remove it`,
        )
    }
  }
  return errors
}

export function validateBaselineShrinkOnly(previous, next) {
  const errors = []
  for (const { key } of METRIC_SPECS) {
    const prevMap = previous?.[key] ?? {}
    for (const [id, nextVal] of Object.entries(next?.[key] ?? {})) {
      if (!Object.hasOwn(prevMap, id))
        errors.push(`baseline-growth: ${key}.${id} (${nextVal}) cannot be added to shrink-only baseline`)
      else if (nextVal > prevMap[id])
        errors.push(`baseline-growth: ${key}.${id} increased from ${prevMap[id]} to ${nextVal} (shrink-only)`)
    }
  }
  return errors
}

function runGit(rootDir, args) {
  try {
    const stdout = execFileSync('git', args, {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 16 * 1024 * 1024,
    })
    return { ok: true, stdout: stdout.trimEnd() }
  } catch {
    // boundary-fallback: git exits non-zero when outside a repo, missing a ref, or lacking shallow history
    return { ok: false, stdout: '' }
  }
}

function resolveMergeBase(rootDir, ref) {
  if (!ref) return null
  const merged = runGit(rootDir, ['merge-base', 'HEAD', ref])
  if (merged.ok && SHA40_RE.test(merged.stdout.trim())) return merged.stdout.trim()
  return null
}

function readGitHubEvent(env) {
  if (!env.GITHUB_EVENT_PATH || !existsSync(env.GITHUB_EVENT_PATH)) return null
  try {
    return JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'))
  } catch {
    // boundary-fallback: malformed CI event file must degrade to fail-closed base resolution
    return null
  }
}

export function resolveRatchetBase(
  rootDir = process.cwd(),
  { baseArg, noBase = false, env = process.env } = {},
) {
  const isCi = env.CI === 'true' || env.GITHUB_ACTIONS === 'true'
  if (baseArg !== undefined) {
    if (!baseArg) return { error: 'anti-bloat: --base requires a git ref' }
    const baseSha = resolveMergeBase(rootDir, baseArg)
    return baseSha
      ? { baseSha, source: `--base ${baseArg}` }
      : { error: `anti-bloat: cannot resolve --base "${baseArg}" via git merge-base` }
  }
  if (noBase) {
    return isCi
      ? { error: 'anti-bloat: --no-base is forbidden in CI' }
      : { baseSha: null, source: 'disabled' }
  }
  const eventName = env.GITHUB_EVENT_NAME ?? ''
  const event = readGitHubEvent(env)
  if (
    eventName === 'pull_request' ||
    eventName === 'pull_request_target' ||
    eventName === 'merge_group' ||
    Boolean(env.GITHUB_BASE_REF)
  ) {
    const eventSha =
      eventName === 'merge_group' ? event?.merge_group?.base_sha : event?.pull_request?.base?.sha
    const candidates = [
      eventSha,
      env.GITHUB_BASE_REF ? `origin/${env.GITHUB_BASE_REF}` : null,
      env.GITHUB_BASE_REF || null,
    ].filter(Boolean)
    for (const ref of candidates) {
      const baseSha = resolveMergeBase(rootDir, ref)
      if (baseSha) return { baseSha, source: eventName || 'GITHUB_BASE_REF' }
    }
    return {
      error:
        'anti-bloat: cannot resolve PR/merge_group base commit for shrink-only baseline check (ensure actions/checkout uses fetch-depth: 0)',
    }
  }
  if (eventName === 'push') {
    const before = event?.before
    if (typeof before === 'string' && SHA40_RE.test(before) && !ZERO_SHA_RE.test(before)) {
      const baseSha = resolveMergeBase(rootDir, before)
      return baseSha
        ? { baseSha, source: 'push.before' }
        : {
            error: `anti-bloat: cannot resolve push base commit ${before} (ensure actions/checkout uses fetch-depth: 0)`,
          }
    }
    const parentSha = resolveMergeBase(rootDir, 'HEAD~1')
    return { baseSha: parentSha, source: parentSha ? 'HEAD~1' : 'initial-push' }
  }
  const inGit = runGit(rootDir, ['rev-parse', '--is-inside-work-tree'])
  if (!inGit.ok || inGit.stdout.trim() !== 'true') {
    return isCi
      ? { error: 'anti-bloat: cannot verify shrink-only baseline outside a git repository in CI' }
      : { baseSha: null, source: 'no-git' }
  }
  for (const ref of ['origin/main', 'main', 'HEAD']) {
    const baseSha = resolveMergeBase(rootDir, ref)
    if (baseSha) return { baseSha, source: ref }
  }
  return isCi
    ? { error: 'anti-bloat: cannot resolve git base commit for shrink-only baseline check in CI' }
    : { baseSha: null, source: 'no-commits' }
}

export function auditGitRef(rootDir, ref) {
  const listed = runGit(rootDir, ['ls-tree', '-r', '--name-only', ref, '--', 'apps', 'packages'])
  if (!listed.ok || !listed.stdout) return []
  const files = listed.stdout
    .split('\n')
    .map((f) => f.trim().replace(/\\/g, '/'))
    .filter(isProductionPath)
    .sort(cmp)
  return files.map((file) => {
    const blob = runGit(rootDir, ['show', `${ref}:${file}`])
    return analyzeFile(file, blob.ok ? blob.stdout : '')
  })
}

export function loadBaseBaseline(rootDir, baseSha, relBaselinePath) {
  const prefix = runGit(rootDir, ['rev-parse', '--show-prefix']).stdout.trim()
  const gitPath = (prefix + relBaselinePath.replace(/\\/g, '/')).replace(/^\.\//, '')
  const blob = runGit(rootDir, ['show', `${baseSha}:${gitPath}`])
  if (blob.ok) {
    try {
      return { baseline: JSON.parse(blob.stdout), synthesized: false }
    } catch {
      // boundary-fallback: corrupt base JSON must fail closed rather than skip shrink-only check
      return { error: `anti-bloat: invalid JSON in ${baseSha}:${gitPath}` }
    }
  }
  return { baseline: buildBaseline(auditGitRef(rootDir, baseSha)), synthesized: true }
}

export function auditWorkspace(rootDir = process.cwd()) {
  return listProductionFiles(rootDir).map((file) =>
    analyzeFile(file, readFileSync(resolve(rootDir, file), 'utf8')),
  )
}

const summarize = (b) =>
  `${Object.keys(b.fileLines).length} file-lines, ${Object.keys(b.functionLines).length} function-lines, ${Object.keys(b.functionNesting).length} function-nesting, ${Object.keys(b.silentCatches).length} silent-catch files`

export function runCli(argv = process.argv.slice(2), rootDir = process.cwd(), env = process.env) {
  const baselineIdx = argv.indexOf('--baseline')
  const baselineArg =
    baselineIdx >= 0 && argv[baselineIdx + 1] ? argv[baselineIdx + 1] : DEFAULT_BASELINE_PATH
  const baselinePath = resolve(rootDir, baselineArg)
  const baseIdx = argv.indexOf('--base')
  const baseArg = baseIdx >= 0 ? argv[baseIdx + 1] || '' : undefined
  const analyses = auditWorkspace(rootDir)

  if (argv.includes('--write-baseline')) {
    const next = buildBaseline(analyses)
    writeFileSync(baselinePath, JSON.stringify(next, null, 2) + '\n', 'utf8')
    console.log(`anti-bloat: wrote baseline for ${analyses.length} files (${summarize(next)})`)
    return 0
  }
  if (!existsSync(baselinePath)) {
    console.error(`anti-bloat: missing baseline file ${baselinePath}`)
    return 1
  }
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'))
  const errors = evaluateAudit(analyses, baseline)
  const relBaseline = relative(rootDir, baselinePath).replace(/\\/g, '/')
  const base = resolveRatchetBase(rootDir, { baseArg, noBase: argv.includes('--no-base'), env })
  if (base.error) {
    errors.push(base.error)
  } else if (base.baseSha) {
    const loaded = loadBaseBaseline(rootDir, base.baseSha, relBaseline)
    if (loaded.error) errors.push(loaded.error)
    else errors.push(...validateBaselineShrinkOnly(loaded.baseline, baseline))
  }
  if (errors.length > 0) {
    console.error(
      `anti-bloat: ${errors.length} violation(s) found:\n` + errors.map((e) => `  - ${e}`).join('\n'),
    )
    return 1
  }
  const baseNote = base.baseSha ? `, shrink-only vs ${base.baseSha.slice(0, 7)}` : ''
  console.log(
    `anti-bloat: checked ${analyses.length} files (baseline: ${summarize(baseline)}${baseNote}) — OK`,
  )
  return 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = runCli()
}
