import type { ReactNode } from 'react'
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
  return language ? `复制 ${language} 代码` : '复制代码'
}

export function splitCodeLines(text: string): string[] {
  if (!text) return []
  return text.split(/\r?\n/)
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
  const copyLabel = resolvedLanguage
    ? t('Copy {{language}} code', { language: resolvedLanguage })
    : t('Copy code')
  const copied = state === 'copied'
  const failed = state === 'failed'
  const lines = splitCodeLines(codeText)
  const renderNumberedLines = showLineNumbers && lines.length > 0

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
        {renderNumberedLines ? (
          <code data-slot="code-block-lines" className="code-block-lines">
            {lines.map((line, index) => (
              <span key={index} data-slot="code-line" className="code-line">
                <span aria-hidden="true" data-slot="code-line-number" className="code-line-number">
                  {index + 1}
                </span>
                <span className="code-line-content">{line}</span>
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
