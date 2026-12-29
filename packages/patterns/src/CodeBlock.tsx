import { useMemo, type ReactNode } from 'react'
import { i18n } from '@mikka/i18n'
import { useTranslation } from 'react-i18next'
import { Check, Copy } from 'lucide-react'
import { Button } from '@mikka/ui'
import { useCopyFeedback } from './useCopyFeedback'

const LANGUAGE_CLASS_PATTERN = /(?:^|\s)language-([a-z0-9_+#.-]+)(?=\s|$)/i

type ElementLike = {
  props?: {
    className?: unknown
    children?: unknown
    node?: {
      properties?: {
        className?: unknown
      }
    }
  }
}

export type CodeTokenKind = 'kw' | 'str' | 'com' | 'num' | 'lit' | 'fn' | 'key' | 'var'
export type CodeToken = readonly [CodeTokenKind | null, string]

type GrammarFamily = 'js' | 'json' | 'bash' | 'python'

const LANGUAGE_FAMILIES = new Map<string, GrammarFamily>([
  ['ts', 'js'],
  ['tsx', 'js'],
  ['typescript', 'js'],
  ['js', 'js'],
  ['jsx', 'js'],
  ['javascript', 'js'],
  ['mjs', 'js'],
  ['cjs', 'js'],
  ['json', 'json'],
  ['jsonc', 'json'],
  ['bash', 'bash'],
  ['sh', 'bash'],
  ['shell', 'bash'],
  ['zsh', 'bash'],
  ['console', 'bash'],
  ['python', 'python'],
  ['py', 'python'],
])

const EOF_GUARD = '(?![\\s\\S])'
const BLOCK_COMMENT = `\\/\\*[\\s\\S]*?(?:\\*\\/|${EOF_GUARD})`

const GRAMMAR_SPECS: Record<GrammarFamily, ReadonlyArray<readonly [CodeTokenKind, string]>> = {
  js: [
    ['com', `\\/\\/[^\\n]*|${BLOCK_COMMENT}`],
    ['str', `"(?:[^"\\\\\\n]|\\\\.)*"?|'(?:[^'\\\\\\n]|\\\\.)*'?|\`(?:[^\`\\\\]|\\\\[\\s\\S])*\`?`],
    ['num', `\\b0[xXbBoO][\\da-fA-F_]+n?\\b|\\b\\d[\\d_]*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?n?\\b`],
    ['lit', `\\b(?:true|false|null|undefined|NaN|Infinity)\\b`],
    [
      'kw',
      `\\b(?:abstract|as|async|await|break|case|catch|class|const|continue|debugger|declare|default|delete|do|else|enum|export|extends|finally|for|from|function|if|implements|import|in|instanceof|interface|keyof|let|new|of|private|protected|public|readonly|return|satisfies|static|super|switch|this|throw|try|type|typeof|var|void|while|with|yield)\\b`,
    ],
    ['fn', `(?<![\\w$])[A-Za-z_$][\\w$]*(?=\\s*\\()`],
  ],
  json: [
    ['com', `\\/\\/[^\\n]*|${BLOCK_COMMENT}`],
    ['key', `"(?:[^"\\\\\\n]|\\\\.)*"(?=\\s*:)`],
    ['str', `"(?:[^"\\\\\\n]|\\\\.)*"?`],
    ['num', `-?\\b\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?\\b`],
    ['lit', `\\b(?:true|false|null)\\b`],
  ],
  bash: [
    ['com', `(?<![^\\s;|&(])#[^\\n]*`],
    ['str', `"(?:[^"\\\\]|\\\\[\\s\\S])*"?|'[^']*'?`],
    ['var', `\\$\\{[^}\\n]*\\}?|\\$[A-Za-z_]\\w*|\\$[0-9@#?*$!-]`],
    [
      'kw',
      `\\b(?:if|then|else|elif|fi|for|in|do|done|while|until|case|esac|function|return|export|local|readonly|unset|exit)\\b`,
    ],
    ['fn', `(?<=^[ \\t]*|[|;&(][ \\t]*)[A-Za-z_.\\/~][\\w.\\/~+-]*(?![\\w=])`],
  ],
  python: [
    ['com', `#[^\\n]*`],
    [
      'str',
      `(?:\\b[rRbBuUfF]{1,2})?(?:"""[\\s\\S]*?(?:"""|${EOF_GUARD})|'''[\\s\\S]*?(?:'''|${EOF_GUARD})|"(?:[^"\\\\\\n]|\\\\.)*"?|'(?:[^'\\\\\\n]|\\\\.)*'?)`,
    ],
    ['fn', `@[A-Za-z_][\\w.]*`],
    ['num', `\\b0[xXoObB][\\da-fA-F_]+\\b|\\b\\d[\\d_]*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?j?\\b`],
    ['lit', `\\b(?:True|False|None|self|cls)\\b`],
    [
      'kw',
      `\\b(?:and|as|assert|async|await|break|case|class|continue|def|del|elif|else|except|finally|for|from|global|if|import|in|is|lambda|match|nonlocal|not|or|pass|raise|return|try|while|with|yield)\\b`,
    ],
    ['fn', `\\b[A-Za-z_]\\w*(?=\\s*\\()`],
  ],
}

type CompiledGrammar = {
  pattern: RegExp
  kinds: readonly CodeTokenKind[]
}

const grammarCache = new Map<GrammarFamily, CompiledGrammar>()

function getCompiledGrammar(family: GrammarFamily): CompiledGrammar {
  const cached = grammarCache.get(family)
  if (cached) return cached
  const specs = GRAMMAR_SPECS[family]
  const compiled: CompiledGrammar = {
    pattern: new RegExp(specs.map(([, source]) => `(${source})`).join('|'), 'gm'),
    kinds: specs.map(([kind]) => kind),
  }
  grammarCache.set(family, compiled)
  return compiled
}

function resolveGrammarFamily(language: string | null | undefined): GrammarFamily | null {
  if (!language) return null
  return LANGUAGE_FAMILIES.get(language.trim().toLowerCase()) ?? null
}

function inferLanguageFromFilename(filename: string | undefined): string | null {
  if (!filename) return null
  const base = filename.split('/').pop() ?? ''
  const dot = base.lastIndexOf('.')
  if (dot <= 0) return null
  const ext = base
    .slice(dot + 1)
    .trim()
    .toLowerCase()
  return LANGUAGE_FAMILIES.has(ext) ? ext : null
}

function scanTokens(source: string, family: GrammarFamily): CodeToken[] {
  const { pattern, kinds } = getCompiledGrammar(family)
  pattern.lastIndex = 0
  const tokens: CodeToken[] = []
  let cursor = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(source)) !== null) {
    if (!match[0]) {
      pattern.lastIndex += 1
      continue
    }
    if (match.index > cursor) tokens.push([null, source.slice(cursor, match.index)])
    const groupIndex = match.findIndex((value, idx) => idx > 0 && value !== undefined)
    tokens.push([kinds[groupIndex - 1] ?? null, match[0]])
    cursor = match.index + match[0].length
  }
  if (cursor < source.length) tokens.push([null, source.slice(cursor)])
  return tokens
}

function splitTokensIntoLines(tokens: readonly CodeToken[]): CodeToken[][] {
  const lines: CodeToken[][] = [[]]
  for (const [kind, text] of tokens) {
    const segments = text.split('\n')
    for (let i = 0; i < segments.length; i += 1) {
      if (i > 0) lines.push([])
      if (segments[i]) lines[lines.length - 1].push([kind, segments[i]])
    }
  }
  return lines
}

export function tokenizeCodeLines(text: string, language: string | null): CodeToken[][] {
  if (!text) return []
  const normalized = text.replace(/\r\n?/g, '\n')
  const family = resolveGrammarFamily(language)
  if (!family) return normalized.split('\n').map((line) => (line ? [[null, line]] : []))
  return splitTokensIntoLines(scanTokens(normalized, family))
}

function collectRawText(node: unknown): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string') return node
  if (typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(collectRawText).join('')
  if (typeof node === 'object') {
    const props = (node as ElementLike).props
    if (props && 'children' in props) return collectRawText(props.children)
  }
  return ''
}

export function extractCodeBlockText(node: ReactNode): string {
  return collectRawText(node).replace(/\r?\n$/, '')
}

function parseLanguageClassName(value: unknown): string | null {
  if (typeof value === 'string') {
    const match = LANGUAGE_CLASS_PATTERN.exec(value)
    return match ? match[1].toLowerCase() : null
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const lang = parseLanguageClassName(item)
      if (lang) return lang
    }
  }
  return null
}

export function detectCodeLanguage(node: unknown): string | null {
  if (node == null || typeof node === 'boolean' || typeof node === 'number') return null
  if (typeof node === 'string') return parseLanguageClassName(node)
  if (Array.isArray(node)) {
    for (const child of node) {
      const lang = detectCodeLanguage(child)
      if (lang) return lang
    }
    return null
  }
  if (typeof node === 'object') {
    const props = (node as ElementLike).props
    if (!props) return null
    const direct = parseLanguageClassName(props.className)
    if (direct) return direct
    const hast = parseLanguageClassName(props.node?.properties?.className)
    if (hast) return hast
    if ('children' in props) return detectCodeLanguage(props.children)
  }
  return null
}

export function codeBlockCopyLabel(language: string | null): string {
  const t = i18n.getFixedT(null, 'threads')
  return language ? t('Copy {{language}} code', { language }) : t('Copy code')
}

export function splitCodeLines(text: string): string[] {
  if (!text) return []
  return text.split(/\r?\n/)
}

function renderLineTokens(tokens: readonly CodeToken[]) {
  if (tokens.length === 0) return ''
  return tokens.map(([kind, text], idx) =>
    kind ? (
      <span key={idx} className="code-tok" data-token={kind}>
        {text}
      </span>
    ) : (
      text
    ),
  )
}

export type CodeBlockProps = {
  code?: string
  children?: ReactNode
  language?: string | null
  filename?: string
  showLineNumbers?: boolean
}

export function CodeBlock({ code, children, language, filename, showLineNumbers = true }: CodeBlockProps) {
  const { t } = useTranslation('threads')
  const { state, statusText, copy } = useCopyFeedback()
  const codeText = code !== undefined ? code.replace(/\r?\n$/, '') : extractCodeBlockText(children)
  const resolvedLanguage =
    language !== undefined ? language?.trim().toLowerCase() || null : detectCodeLanguage(children)
  const syntaxLanguage = resolvedLanguage ?? inferLanguageFromFilename(filename)
  const copyLabel = codeBlockCopyLabel(resolvedLanguage)
  const copied = state === 'copied'
  const failed = state === 'failed'
  const tokenizedLines = useMemo(
    () => tokenizeCodeLines(codeText, syntaxLanguage),
    [codeText, syntaxLanguage],
  )
  const hasLines = tokenizedLines.length > 0

  return (
    <div
      data-slot="code-block"
      data-copied={copied ? '' : undefined}
      data-failed={failed ? '' : undefined}
      className="copyable code-block my-3"
    >
      <div data-slot="code-block-header" className="code-block-header">
        <div className="flex min-w-0 items-center gap-1.5">
          {filename && (
            <span data-slot="code-block-filename" className="truncate font-mono font-medium text-foreground">
              {filename}
            </span>
          )}
          {filename && (
            <span aria-hidden="true" className="text-muted-foreground">
              ·
            </span>
          )}
          <span data-slot="code-block-language" className="code-block-lang shrink-0 font-mono">
            {resolvedLanguage ?? t('Code')}
          </span>
        </div>
        <span className="copy">
          <span
            role="status"
            data-failed={failed ? '' : undefined}
            className="text-xs text-muted-foreground data-failed:text-destructive"
          >
            {statusText}
          </span>
          <Button variant="icon" aria-label={copyLabel} title={copyLabel} onClick={() => void copy(codeText)}>
            {copied ? (
              <span className="inline-flex items-center text-status-success">
                <Check aria-hidden="true" />
              </span>
            ) : (
              <Copy aria-hidden="true" />
            )}
          </Button>
        </span>
      </div>
      <pre data-slot="code-block-scroll" tabIndex={0} className="capy-scroll-x">
        {hasLines && showLineNumbers ? (
          <code data-slot="code-block-lines" className="code-block-lines">
            {tokenizedLines.map((lineTokens, index) => (
              <span key={index} data-slot="code-line" className="code-line">
                <span
                  aria-hidden="true"
                  data-slot="code-line-number"
                  className="code-line-number"
                  data-number={index + 1}
                />
                <span className="code-line-content">{renderLineTokens(lineTokens)}</span>
              </span>
            ))}
          </code>
        ) : hasLines ? (
          <code data-slot="code-block-lines" className="code-block-plain">
            {tokenizedLines.map((lineTokens, index) => (
              <span key={index} data-slot="code-line" className="code-line-plain">
                {renderLineTokens(lineTokens)}
              </span>
            ))}
          </code>
        ) : (
          <span className="code-block-plain">{children}</span>
        )}
      </pre>
    </div>
  )
}
