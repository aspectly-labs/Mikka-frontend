import { globSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

export const MAX_FILE_LINES = 450
export const MAX_FUNCTION_LINES = 120
export const MAX_FUNCTION_NESTING = 5
export const MIN_FALLBACK_REASON_CHARS = 5
export const BOUNDARY_FALLBACK_RE = /boundary-fallback:\s*(.+)$/

const EXCLUDED_PATH = /(?:^|\/)(?:e2e|dist|node_modules|coverage|\.turbo)\//
const TEST_OR_DECL_FILE = /(?:\.(?:test|spec)\.[cm]?tsx?|\.d\.ts)$/
const PROD_EXT = /\.tsx?$/
const TRIVIAL_REASON_RE =
  /^(?:todo|tbd|fix|fixme|hack|xxx|ok|okay|temp|tmp|wip|none|nope|skip|noop|no op|ignore|ignored|suppress|suppressed|safe|fallback|default|unknown|optional|legacy|compat|whatever|best effort|just in case|silently ignore|ignore error|ignore errors|swallow error|swallow errors|catch all|catchall|placeholder|reason)$/i
const LEADING_TODO_RE = /^(?:todo|tbd|fixme)\b/i
const REPEATED_CHAR_RE = /^(.)\1+$/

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

export function evaluateAudit(analyses) {
  const errors = []
  for (const item of analyses) {
    if (item.lines > MAX_FILE_LINES) {
      errors.push(`file-lines: ${item.file} has ${item.lines} lines (cap ${MAX_FILE_LINES})`)
    }
    for (const fn of item.longFunctions) {
      errors.push(
        `function-lines: ${item.file}#${fn.key} (line ${fn.line}) has ${fn.lines} lines (cap ${MAX_FUNCTION_LINES})`,
      )
    }
    for (const fn of item.deepFunctions) {
      errors.push(
        `function-nesting: ${item.file}#${fn.key} (line ${fn.line}) has ${fn.nesting} nesting depth (cap ${MAX_FUNCTION_NESTING})`,
      )
    }
    if (item.silentCatches.length > 0) {
      const lines = item.silentCatches.map((e) => e.line).join(', ')
      errors.push(
        `silent-catch: ${item.file} (lines ${lines}; handle/rethrow or add \`// boundary-fallback: <reason>\`) has ${item.silentCatches.length} silent catches (cap 0)`,
      )
    }
  }
  return errors
}

export function auditWorkspace(rootDir = process.cwd()) {
  return listProductionFiles(rootDir).map((file) =>
    analyzeFile(file, readFileSync(resolve(rootDir, file), 'utf8')),
  )
}

export function runCli(argv = process.argv.slice(2), rootDir = process.cwd()) {
  if (argv.length > 0) {
    console.error(
      `anti-bloat: unsupported arguments (${argv.join(' ')}); baselines are removed and hard limits apply unconditionally`,
    )
    return 1
  }
  const analyses = auditWorkspace(rootDir)
  const errors = evaluateAudit(analyses)
  if (errors.length > 0) {
    console.error(
      `anti-bloat: ${errors.length} violation(s) found:\n` + errors.map((e) => `  - ${e}`).join('\n'),
    )
    return 1
  }
  console.log(
    `anti-bloat: checked ${analyses.length} files (hard caps: file <= ${MAX_FILE_LINES}, fn <= ${MAX_FUNCTION_LINES}, nesting <= ${MAX_FUNCTION_NESTING}, silent-catch = 0) — OK`,
  )
  return 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = runCli()
}
