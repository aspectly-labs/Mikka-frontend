import ts from 'typescript'
import postcss from 'postcss'
import { dirname, join } from 'node:path'

const nativeControls = new Set([
  'button',
  'input',
  'select',
  'textarea',
  'option',
  'dialog',
  'details',
  'summary',
  'fieldset',
  'datalist',
])
const interactiveRoles =
  /^(button|switch|checkbox|radio|textbox|menuitem|option|listbox|combobox|tab|slider|dialog|spinbutton|searchbox|treeitem)$/
const colorLiteral = /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|color)\s*\(/i
const palette =
  /\b(?:bg|text|border|fill|stroke|ring|outline|shadow|from|via|to|divide|decoration|accent)-(?:black|white|[a-z]+-\d{2,3}|\[)/
const browserTransport = new Set(['fetch', 'WebSocket', 'XMLHttpRequest', 'EventSource', 'sendBeacon'])
const shared = 'packages/ui/src/'
const patternOwners = new Set([
  'ApplicationShell',
  'NavigationSidebar',
  'ContextPanel',
  'WorkspaceTabBar',
  'ThreadScreen',
  'Composer',
  'ModelPicker',
  'MessageRenderer',
  'commandRegistry',
])

function exportedControl(ast, name) {
  return ast.statements.find(
    (statement) =>
      ts.isFunctionDeclaration(statement) &&
      statement.name?.text === name &&
      statement.modifiers?.some((mod) => mod.kind === ts.SyntaxKind.ExportKeyword),
  )
}

// Kbd is the only reviewed registry source with no interaction primitive.
export function isKeycap(name, item) {
  return (
    item?.kind === 'presentation' &&
    item.file === 'kbd.tsx' &&
    ((name === 'Kbd' && item.slot === 'kbd') || (name === 'KbdGroup' && item.slot === 'kbd-group')) &&
    item.presentation === 'https://www.shadcn.io/r/ui-sdk/kbd.json' &&
    item.presentationLicense === 'https://www.shadcn.io/terms' &&
    !['primitive', 'primitiveExport', 'license', 'version'].some((key) => Object.hasOwn(item, key))
  )
}

function rendersKeycap(ast, name, slot) {
  const last = exportedControl(ast, name)?.body?.statements.at(-1)
  if (!last || !ts.isReturnStatement(last) || !last.expression) return false
  const element = ts.skipOuterExpressions(last.expression)
  if (!ts.isJsxElement(element) || element.openingElement.tagName.getText() !== 'kbd') return false
  const attribute = (key) =>
    element.openingElement.attributes.properties.find((prop) => prop.name?.getText() === key)?.initializer
  return attribute('data-slot')?.text === slot && attribute('dir')?.text === 'ltr'
}

const shortcutText =
  /[⌘⌥⇧]|↑\s*↓|\/\s*·\s*@|\b(?:Mod|Ctrl|Cmd|Control|Meta|Alt|Shift)\s*\+|\b(?:Enter|Esc(?:ape)?|Arrow(?:Left|Right|Up|Down)|F10)\s*(?:$|[·/\p{Script=Han}])/u
const shortcutName = /^(?:shortcuts?|messageKeys)$/

// Only inspect values that can reach the JSX output. Nested JSX has its own visitor.
function rendered(node, match) {
  if (!node) return false
  if (ts.isJsxExpression(node)) return rendered(node.expression, match)
  const value = ts.skipOuterExpressions(node)
  if (ts.isConditionalExpression(value))
    return rendered(value.whenTrue, match) || rendered(value.whenFalse, match)
  if (ts.isBinaryExpression(value)) {
    const op = value.operatorToken.kind
    if (op === ts.SyntaxKind.AmpersandAmpersandToken) return rendered(value.right, match)
    if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken)
      return rendered(value.left, match) || rendered(value.right, match)
  }
  return match(value)
}

function shortcutValue(value) {
  const shortcut = (node) => rendered(node, shortcutValue)
  if (ts.isStringLiteralLike(value)) return shortcutText.test(value.text)
  if (ts.isIdentifier(value)) return shortcutName.test(value.text)
  if (ts.isPropertyAccessExpression(value))
    return (
      shortcutName.test(value.name.text) ||
      (['labels', 'aria'].includes(value.name.text) && shortcut(value.expression))
    )
  if (ts.isElementAccessExpression(value))
    return (
      shortcut(value.expression) ||
      (ts.isStringLiteralLike(value.argumentExpression) && shortcutName.test(value.argumentExpression.text))
    )
  if (ts.isCallExpression(value)) {
    const callee = value.expression
    if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'join')
      return shortcut(callee.expression)
    if (/^(?:format(?:Compact)?Shortcut|shortcutHint)$/.test(callee.name?.text ?? callee.text)) return true
    return value.arguments.some(
      (arg) => (ts.isStringLiteralLike(arg) || ts.isTemplateExpression(arg)) && shortcut(arg),
    )
  }
  if (ts.isTemplateExpression(value))
    return (
      shortcutText.test(value.head.text) ||
      value.templateSpans.some((span) => shortcut(span.expression) || shortcutText.test(span.literal.text))
    )
  if (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.PlusToken)
    return shortcut(value.left) || shortcut(value.right)
  return ts.isArrayLiteralExpression(value) && value.elements.some(shortcut)
}

// Resolve local JSX bindings without loading the dependency tree. A same-named
// function parameter must not count as rendering the imported SDK primitive.
function rendersPrimitive(ast, name, record) {
  const options = { noLib: true, noResolve: true, types: [], jsx: ts.JsxEmit.Preserve }
  const host = ts.createCompilerHost(options)
  host.getSourceFile = (file) => (file === ast.fileName ? ast : undefined)
  const checker = ts.createProgram([ast.fileName], options, host).getTypeChecker()
  const control = exportedControl(ast, name)
  function usesImport(node) {
    if (ts.isFunctionLike(node)) return false
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const binding = checker.getSymbolAtLocation(node.tagName)?.declarations?.[0]
      if (binding && ts.isImportSpecifier(binding)) {
        const clause = binding.parent.parent
        return (
          !binding.isTypeOnly &&
          !clause.isTypeOnly &&
          (binding.propertyName ?? binding.name).text === record.primitiveExport &&
          clause.parent.moduleSpecifier.text === record.primitive
        )
      }
    }
    return ts.forEachChild(node, usesImport)
  }
  return control?.body?.statements.some(
    (statement) =>
      ts.isReturnStatement(statement) && statement.expression && usesImport(statement.expression),
  )
}

const bannedBaselineFile = /(?:^|\/)[^/]*(?:baseline|allowlist|exception|ledger)[^/]*\.json$/i
const bannedSuppression = /(?:@ts-ignore|@ts-expect-error|@ts-nocheck|\b(?:oxlint|eslint)-disable\b)/i
const testSource = /\.(?:test|spec)\.[cm]?[jt]sx?$/

// M1: Never allow baseline, allowlist, exception, or ledger JSON files under scripts/.
export function checkScriptBaselines(files) {
  return files
    .map((file) => file.replace(/\\/g, '/'))
    .filter((file) => file.startsWith('scripts/') && bannedBaselineFile.test(file))
    .map((file) => `${file} M1 No baseline, allowlist, exception, or ledger JSON files under scripts/`)
}

// M2: Never allow type/lint suppression directives in production apps/ or packages/ sources.
export function checkSuppressions(file, source, parsedAst) {
  const normalized = file.replace(/\\/g, '/')
  if (!/^(?:apps|packages)\//.test(normalized) || testSource.test(normalized)) return []
  if (!bannedSuppression.test(source)) return []
  const ast = parsedAst ?? ts.createSourceFile(normalized, source, ts.ScriptTarget.Latest, true)
  const seen = new Set()
  const issues = []
  const walk = (node) => {
    if (ts.isJSDoc(node) || node.kind === ts.SyntaxKind.JsxText) return
    const start = node.getStart(ast)
    if (start > node.pos) {
      const trivia = source.slice(node.pos, start)
      for (const range of ts.getLeadingCommentRanges(trivia, 0) ?? []) {
        const absPos = node.pos + range.pos
        if (seen.has(absPos)) continue
        seen.add(absPos)
        const match = bannedSuppression.exec(trivia.slice(range.pos, range.end))
        if (!match) continue
        const { line } = ast.getLineAndCharacterOfPosition(absPos)
        issues.push(
          `${normalized}:${line + 1} M2 Forbidden suppression directive "${match[0]}" in production source`,
        )
      }
    }
    for (const child of node.getChildren(ast)) walk(child)
  }
  walk(ast)
  return issues
}

// Check module specifiers before resolution. A relative path to a workspace
// package can resolve to the same physical file as its public export.
export function inspect(file, source, registry) {
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  const issues = checkSuppressions(file, source, ast)
  const inUI = file.startsWith(shared)
  const layer = file.split('/').slice(0, 2).join('/')
  const inClient = layer === 'packages/client'
  const inI18n = layer === 'packages/i18n'
  const entry = Object.entries(registry).find(([, item]) => shared + item.file === file)
  const record = entry?.[1]
  const keycaps =
    file === shared + 'kbd.tsx' && ['Kbd', 'KbdGroup'].every((name) => isKeycap(name, registry[name]))
  const components = new Set(Object.keys(registry))
  const uiImports = new Set()
  const factories = new Set(['createElement', 'jsx', 'jsxs'])
  function reject(node, rule, detail) {
    const { line } = ast.getLineAndCharacterOfPosition(node.getStart())
    issues.push(file + ':' + (line + 1) + ' ' + rule + ' ' + detail)
  }
  function checkImport(node, specifier) {
    if (!specifier || !ts.isStringLiteralLike(specifier)) {
      reject(node, 'A01', 'Use a literal import')
      return
    }
    const name = specifier.text
    if (name.startsWith('.')) {
      const target = join(dirname(file), name)
      if (!target.startsWith(layer + '/src/') || name.includes('node_modules'))
        reject(node, 'A01', 'Use workspace exports')
      const feature = target.match(/\/src\/features\/([^/]+)\/(.+)$/)
      if (
        feature &&
        !file.startsWith(layer + '/src/features/' + feature[1] + '/') &&
        !/^index(?:\.tsx?)?$/.test(feature[2])
      )
        reject(node, 'A01', 'Use feature entry points')
      return
    }
    if (name.startsWith('@ui-sdk/')) {
      if (record?.primitive !== name) reject(node, 'U01', 'Import approved controls through @mikka/ui')
      return
    }
    if (name === '@mikka/ui' || name === '@mikka/ui/theme.css' || name === '@mikka/ui/workspace.css') {
      if (ts.isExportDeclaration(node) || !ts.isImportDeclaration(node))
        reject(node, 'U03', 'Import shared components directly')
      if (inUI || inClient || inI18n || layer === 'packages/contracts')
        reject(node, 'A01', 'Invalid UI dependency')
      if (ts.isImportDeclaration(node)) {
        const bindings = node.importClause?.namedBindings
        if (bindings && ts.isNamespaceImport(bindings)) reject(node, 'U03', 'Use named imports')
        if (bindings && ts.isNamedImports(bindings)) {
          for (const item of bindings.elements) uiImports.add(item.name.text)
        }
      }
      return
    }
    if (name === 'react' || name === 'react-dom/client') {
      const bindings = node.importClause?.namedBindings
      if (bindings && ts.isNamedImports(bindings)) {
        for (const item of bindings.elements) {
          if (item.propertyName?.text === 'createElement') factories.add(item.name.text)
        }
      }
      if (inClient || inI18n || layer === 'packages/contracts')
        reject(node, 'A01', 'Client, i18n and contracts must be UI independent')
      return
    }
    if (inI18n && name === 'i18next') return
    if (inClient && name === '@mikka/i18n') return
    if (inClient && name === 'ai' && ts.isImportDeclaration(node) && node.importClause?.isTypeOnly) return
    if (
      file.startsWith('packages/patterns/src/ai-elements/') &&
      ['@shadcn/react/message-scroller', '@streamdown/cjk', 'streamdown/core'].includes(name)
    )
      return
    if (inClient && ['zod', 'zod/mini', 'eve/client'].includes(name)) return
    if (file.endsWith('.test.ts') && name === 'vitest') return
    if (
      layer === 'packages/patterns' &&
      [
        'lucide-react',
        'react-i18next',
        '@mikka/i18n',
        '@mikka/client',
        '@tanstack/react-query',
        '@tanstack/react-router',
        // ADR 0003 (PR #60): approved specialist Blueprint graph canvas
        '@xyflow/react',
        '@xyflow/react/dist/style.css',
      ].includes(name)
    )
      return
    if (
      layer === 'apps/web' &&
      [
        '@mikka/patterns',
        '@tanstack/react-query',
        '@tanstack/react-router',
        '@fontsource-variable/inter/wght.css',
      ].includes(name)
    )
      return
    if (name === '@mikka/client' && layer.startsWith('apps/')) return
    reject(node, 'A01', 'Unregistered browser dependency ' + name)
  }
  function checkTag(node) {
    const name = node.tagName.getText()
    const native = /^[a-z]/.test(name)
    const control = !native && !inUI
    if (keycaps && !['kbd', 'Kbd'].includes(name)) reject(node, 'U01', 'Key caps only render kbd elements')
    if (name === 'kbd' && !keycaps) reject(node, 'U01', 'Use Kbd or KbdGroup from @mikka/ui')
    if (nativeControls.has(name)) reject(node, 'U01', 'Compose a shared control')
    for (const attr of node.attributes.properties) {
      if (ts.isJsxSpreadAttribute(attr)) {
        if (native || control || keycaps) reject(attr, 'U02', 'Pass explicit props')
        continue
      }
      const key = attr.name.getText()
      const value = attr.initializer
      if (keycaps && !['className', 'dir', 'data-slot', 'aria-hidden', 'key'].includes(key))
        reject(attr, 'U01', 'Keep key caps non-interactive')
      if (
        !keycaps &&
        key === 'data-slot' &&
        rendered(value, (slot) => ts.isStringLiteralLike(slot) && /^kbd(?:-group)?$/.test(slot.text))
      )
        reject(attr, 'U03', 'Use shared key caps')
      if (
        !keycaps &&
        ['title', 'aria-label', 'label', 'placeholder', 'description'].includes(key) &&
        rendered(value, shortcutValue)
      )
        reject(attr, 'U03', 'Render shortcut hints with Kbd or KbdGroup')
      if (key === 'dangerouslySetInnerHTML') reject(attr, 'S01', 'Unsafe HTML')
      if (
        native &&
        (/^on(?:Click|PointerDown|MouseDown|KeyDown|KeyUp|TouchStart)$/.test(key) ||
          key === 'contentEditable' ||
          (key === 'role' && (!value || !ts.isStringLiteral(value) || interactiveRoles.test(value.text))))
      ) {
        reject(attr, 'U01', 'Use shared behavior for interactive elements')
      }
      if (key === 'style' || (control && ['className', 'render', 'as', 'asChild'].includes(key)))
        reject(attr, 'U02', 'Use a shared variant')
      if (key === 'className' && value) {
        if (
          !ts.isStringLiteral(value) ||
          palette.test(value.text) ||
          colorLiteral.test(value.text) ||
          (!inUI && /[[\]]/.test(value.text))
        )
          reject(attr, 'U02', 'Use static layout utilities and semantic tokens')
      }
    }
  }
  function visit(node) {
    if (
      keycaps &&
      (ts.isImportDeclaration(node) ||
        ts.isNewExpression(node) ||
        (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) ||
        (ts.isCallExpression(node) && node.expression.getText() !== 'keys.map'))
    )
      reject(node, 'U01', 'Key caps have no runtime dependencies or behaviors')
    if (!keycaps && (ts.isJsxText(node) || ts.isJsxExpression(node)) && !ts.isJsxAttribute(node.parent)) {
      const parent = node.parent
      const inCap = ts.isJsxElement(parent) && parent.openingElement.tagName.getText() === 'Kbd'
      if (!inCap && (ts.isJsxText(node) ? shortcutText.test(node.text) : rendered(node, shortcutValue)))
        reject(node, 'U03', 'Render shortcut hints with Kbd or KbdGroup')
    }
    if (ts.isExportDeclaration(node) && node.moduleSpecifier) checkImport(node, node.moduleSpecifier)
    if (ts.isExportSpecifier(node) && uiImports.has((node.propertyName ?? node.name).text))
      reject(node, 'U03', 'Import shared components directly')
    if (
      (ts.isExportAssignment(node) && uiImports.has(node.expression.getText())) ||
      (ts.isVariableDeclaration(node) && uiImports.has(node.initializer?.getText()))
    )
      reject(node, 'U03', 'Use the named UI import directly')
    if (ts.isImportEqualsDeclaration(node)) reject(node, 'A01', 'Use ESM')
    if (ts.isImportTypeNode(node)) checkImport(node, node.argument.literal)
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText()
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword || callee === 'require')
        checkImport(node, node.arguments[0])
      if (factories.has(callee.split('.').at(-1))) reject(node, 'U01', 'Use shared JSX')
    }
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) checkTag(node)
    if (ts.isIdentifier(node)) {
      if (!inClient && browserTransport.has(node.text)) reject(node, 'A02', 'Use @mikka/client')
      if (['rootRunId', 'RunChain'].includes(node.text)) reject(node, 'A03', 'Use Thread and Environment')
      if (['innerHTML', 'outerHTML', 'insertAdjacentHTML'].includes(node.text))
        reject(node, 'S01', 'Unsafe HTML')
    }
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node)) {
      if (/\/api\/v1(?:[/?]|$)/.test(node.text) || (!inClient && /\/api(?:[/?]|$)/.test(node.text)))
        reject(node, 'A02', 'Use the browser client contract')
      if (/^\s*javascript:/i.test(node.text)) reject(node, 'S01', 'Unsafe URL')
    }
    if (
      (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isClassDeclaration(node)) &&
      ['Project', 'Run'].includes(node.name?.text)
    )
      reject(node, 'A03', 'Use the published Mikka domain')
    if (
      (ts.isVariableDeclaration(node) || ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) &&
      node.name &&
      ts.isIdentifier(node.name)
    ) {
      const name = node.name.text
      if (components.has(name) && !inUI) reject(node, 'U03', 'Duplicate shared component')
      if (
        patternOwners.has(name) &&
        file !== 'packages/patterns/src/' + name + (name === 'commandRegistry' ? '.ts' : '.tsx')
      )
        reject(node, 'U03', 'Use the shared patterns package')
    }
    ts.forEachChild(node, visit)
  }
  if (inUI && !record && file !== shared + 'index.ts') reject(ast, 'U01', 'Register the shared source')
  if (/\b(?:process|import\.meta)\.env\b/.test(source))
    reject(ast, 'S01', 'Private configuration in browser source')
  if (file === shared + 'index.ts') {
    const exports = new Set()
    for (const statement of ast.statements) {
      if (
        !ts.isExportDeclaration(statement) ||
        !statement.exportClause ||
        !ts.isNamedExports(statement.exportClause) ||
        !statement.moduleSpecifier
      ) {
        reject(statement, 'U01', 'The shared entry only exports registered components')
        continue
      }
      for (const item of statement.exportClause.elements) {
        const name = item.name.text
        const expected = registry[name]?.file?.replace(/\.tsx?$/, '')
        if (!expected || item.propertyName || statement.moduleSpecifier.text !== './' + expected)
          reject(item, 'U01', 'Unregistered UI export ' + name)
        exports.add(name)
      }
    }
    for (const name of components) if (!exports.has(name)) reject(ast, 'U01', 'Missing export ' + name)
  }
  for (const statement of ast.statements) {
    if (ts.isImportDeclaration(statement)) checkImport(statement, statement.moduleSpecifier)
  }
  ts.forEachChild(ast, visit)
  if (keycaps) {
    for (const name of ['Kbd', 'KbdGroup'])
      if (!rendersKeycap(ast, name, registry[name].slot)) reject(ast, 'U01', 'Render the registered ' + name)
  } else if (entry && !rendersPrimitive(ast, entry[0], record))
    reject(ast, 'U01', 'Render the registered UI SDK import')
  return issues
}

const tokenScrollbarColor = /^var\(--[a-z0-9-]+\)\s+(?:var\(--[a-z0-9-]+\)|transparent)$/i
const tokenScrollShadow =
  /^radial-gradient\((?:farthest-side|closest-side)\s+at\s+[\d.]+%?\s+[\d.]+%?,\s*var\(--[a-z0-9-]+\),\s*transparent\)$/i

export function checkWorkspaceStyles(source) {
  const errors = []
  const css = postcss.parse(source)
  css.walkDecls((decl) => {
    const prop = decl.prop.toLowerCase()
    const value = decl.value.trim()
    if (prop === 'scrollbar-color' && tokenScrollbarColor.test(value)) return
    if (prop === 'background-image' && tokenScrollShadow.test(value) && !colorLiteral.test(value)) return
    if (
      decl.prop.startsWith('--') ||
      colorLiteral.test(decl.value) ||
      /(?:color|background|shadow|radius|fill|stroke)$/i.test(decl.prop) ||
      /^(?:border(?:-(?:top|right|bottom|left|(?:block|inline)(?:-start|-end)?))?|background-image|text-decoration|column-rule)$/i.test(
        decl.prop,
      ) ||
      (prop === 'outline' && decl.value !== 'none')
    )
      errors.push('U02 apply semantic utilities for ' + decl.prop)
  })
  css.walkAtRules((rule) => {
    if (rule.name === 'import' && rule.params !== "'./theme.css'") errors.push('U02 unapproved style import')
    if (
      rule.name === 'apply' &&
      (palette.test(rule.params) || colorLiteral.test(rule.params) || /[[\]]/.test(rule.params))
    )
      errors.push('U02 use semantic tokens in shared styles')
  })
  return errors
}

export function checkTheme(source) {
  const css = postcss.parse(source)
  const modes = { ':root': new Set(), '.dark': new Set() }
  const mapped = new Set()
  css.walkDecls((decl) => {
    const parent = decl.parent
    if (parent.type === 'rule' && Object.hasOwn(modes, parent.selector)) modes[parent.selector].add(decl.prop)
    if (
      parent.type === 'atrule' &&
      parent.name === 'theme' &&
      decl.value === 'var(' + decl.prop.replace('--color-', '--') + ')'
    )
      mapped.add(decl.prop)
  })
  const required = [
    'background',
    'foreground',
    'card',
    'card-foreground',
    'popover',
    'popover-foreground',
    'primary',
    'primary-foreground',
    'secondary',
    'secondary-foreground',
    'muted',
    'muted-foreground',
    'accent',
    'accent-foreground',
    'destructive',
    'border',
    'input',
    'ring',
    'sidebar',
    'sidebar-foreground',
    'sidebar-primary',
    'sidebar-primary-foreground',
    'sidebar-accent',
    'sidebar-accent-foreground',
    'sidebar-border',
    'sidebar-ring',
    'diff-add-bg',
    'diff-add-fg',
    'diff-remove-bg',
    'diff-remove-fg',
    'status-working',
    'status-attention',
    'status-success',
    'scrollbar-thumb',
    'scrollbar-track',
    'scroll-shadow',
  ]
  return required
    .filter(
      (key) => !mapped.has('--color-' + key) || Object.values(modes).some((mode) => !mode.has('--' + key)),
    )
    .map((key) => 'U02 missing semantic token ' + key)
}

export function checkPackages(lock) {
  const banned =
    /^(?:@radix-ui\/|radix-ui@|@base-ui(?:-components)?\/|@ark-ui\/|@react-aria\/|react-aria(?:-components)?@|@assistant-ui\/)/
  const errors = []
  for (const name of Object.keys(lock.packages))
    if (banned.test(name)) errors.push('U01 forbidden dependency ' + name)
  for (const [workspace, manifest] of Object.entries(lock.importers)) {
    for (const group of ['dependencies', 'devDependencies', 'optionalDependencies']) {
      for (const [name, dep] of Object.entries(manifest[group] ?? {})) {
        if (name.startsWith('@ui-sdk/') && workspace !== 'packages/ui')
          errors.push('U01 ' + workspace + ' depends on ' + name)
        if (dep.specifier !== 'workspace:*' && !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(dep.specifier))
          errors.push('S02 pin ' + name)
      }
    }
  }
  return errors
}
