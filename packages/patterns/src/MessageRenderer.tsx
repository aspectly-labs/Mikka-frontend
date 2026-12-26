import { lazy, Suspense, type ReactNode } from 'react'
import type { Components } from 'react-markdown'
import { Link } from '@tanstack/react-router'
import { Check, Copy, Wrench } from 'lucide-react'
import { api, type Chat, type Message } from '@mikka/client'
import { Button, Disclosure } from '@mikka/ui'
import { Logo } from './controls'
import { useCopyFeedback } from './useCopyFeedback'

const Markdown = lazy(() => import('react-markdown'))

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

export type ToolTraceSummary = {
  count: number
  label: string
  steps: string[]
}

export function summarizeToolTrace(tools: readonly string[]): ToolTraceSummary | null {
  const steps = tools.map((tool) => tool.trim()).filter(Boolean)
  if (steps.length === 0) return null
  return {
    count: steps.length,
    label: steps.length === 1 ? steps[0] : `执行了 ${steps.length} 个步骤`,
    steps,
  }
}

export function codeBlockCopyLabel(language: string | null): string {
  return language ? `复制 ${language} 代码` : '复制代码'
}

function CodeBlockPre({ children }: { children?: ReactNode }) {
  const { state, statusText, copy } = useCopyFeedback()
  const codeText = extractCodeBlockText(children)
  const language = detectCodeLanguage(children)
  const copyLabel = codeBlockCopyLabel(language)
  const copied = state === 'copied'
  const failed = state === 'failed'

  return (
    <div
      data-slot="code-block"
      data-copied={copied ? '' : undefined}
      data-failed={failed ? '' : undefined}
      className="copyable code-block my-3"
    >
      <div data-slot="code-block-header" className="code-block-header">
        <span data-slot="code-block-language" className="font-mono">
          {language ?? '代码'}
        </span>
        <span className="copy">
          <span
            role="status"
            data-failed={failed ? '' : undefined}
            className="text-xs text-muted-foreground data-failed:text-destructive"
          >
            {statusText}
          </span>
          <Button variant="icon" aria-label={copyLabel} title={copyLabel} onClick={() => void copy(codeText)}>
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          </Button>
        </span>
      </div>
      <pre tabIndex={0}>{children}</pre>
    </div>
  )
}

const markdownComponents: Components = {
  img: () => null,
  a: ({ href, children }) =>
    /^https?:\/\//.test(href ?? '') ? (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  pre: CodeBlockPre,
  table: ({ children }) => (
    <div
      data-slot="markdown-table"
      tabIndex={0}
      role="region"
      aria-label="数据表格"
      className="my-3 overflow-x-auto rounded-lg border"
    >
      <table className="w-full border-collapse text-left text-sm">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="border-b bg-muted/50 text-xs font-medium">{children}</thead>,
  tbody: ({ children }) => <tbody className="divide-y divide-border">{children}</tbody>,
  tr: ({ children }) => <tr>{children}</tr>,
  th: ({ children }) => (
    <th scope="col" className="whitespace-nowrap px-3 py-2 font-semibold text-foreground">
      {children}
    </th>
  ),
  td: ({ children }) => <td className="px-3 py-2 align-top text-foreground">{children}</td>,
}

type MarkdownNode = { type: string; tagName?: string; value?: string; children?: MarkdownNode[] }

// Substitute text after Markdown parsing so source titles cannot introduce markup.
function citationLabels(sources: Chat['sources']) {
  return () =>
    function visit(node: MarkdownNode) {
      if (node.tagName === 'a' || node.tagName === 'code' || node.tagName === 'pre') return
      if (node.type === 'text' && node.value) {
        node.value = node.value.replace(
          /https?:\/\/[^\s]+|\[\[(issue|run):([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})\]\]/gi,
          (raw, kind, id) => {
            if (!kind) return raw
            const source = sources[id.toLowerCase()]
            if (kind.toLowerCase() === 'issue') return source?.kind === 'issue' ? source.title : '任务不可用'
            return source?.kind === 'run' ? source.name : '线程不可用'
          },
        )
      }
      node.children?.forEach(visit)
    }
}

type MessageProps = {
  sources?: Chat['sources']
  item: Pick<Message, 'line' | 'id' | 'from' | 'text' | 'tools' | 'images' | 'pending' | 'stopped'>
  name: string
}

export function MessageRenderer({ item, name, sources }: MessageProps) {
  const replyCopy = useCopyFeedback()

  if (item.from === 'person')
    return (
      <div className="message-user ml-auto max-w-5/6 w-fit rounded-2xl bg-muted px-4 py-3 whitespace-pre-wrap wrap-anywhere text-base">
        {!!item.images &&
          (item.id
            ? Array.from({ length: item.images }, (_, i) => (
                <img
                  key={i}
                  loading="lazy"
                  className="mb-2 max-h-56 rounded-lg"
                  alt={'图片 ' + (i + 1)}
                  src={api.image(item.id!, i)}
                />
              ))
            : '图片 × ' + item.images + '\n')}
        {item.text}
        {item.pending && <small> · 排队中</small>}
      </div>
    )
  if (item.from === 'event') {
    let text: ReactNode = item.text
    if (item.line?.kind === 'issueSnapshot') {
      const issue = item.line.issueId
      const source = issue ? sources?.[issue] : undefined
      text =
        source?.kind === 'issue' ? (
          <Link to="/" search={{ view: 'tasks', issue }}>
            {source.title}
          </Link>
        ) : (
          '任务不可用'
        )
    }
    return text ? <p className="message text-sm text-muted-foreground">{text}</p> : null
  }

  const trace = summarizeToolTrace(item.tools)
  const replyCopied = replyCopy.state === 'copied'
  const replyFailed = replyCopy.state === 'failed'

  return (
    <article className="min-w-0">
      <div className="mb-3 flex items-center gap-2 font-semibold">
        <Logo />
        {name}
      </div>
      {trace && (
        <div data-slot="tool-trace" className="trace-panel my-2">
          <Disclosure
            trigger={
              <span className="inline-flex min-w-0 items-center gap-2">
                <Wrench aria-hidden="true" />
                <span className="truncate">{trace.label}</span>
              </span>
            }
          >
            <ol
              data-slot="tool-trace-steps"
              className="mt-1.5 ml-2 flex flex-col gap-1 border-l pl-3 text-xs text-muted-foreground"
            >
              {trace.steps.map((step, index) => (
                <li key={index} data-slot="tool-trace-step" className="flex items-center gap-2 py-0.5">
                  <Wrench aria-hidden="true" />
                  <span className="font-mono break-all text-foreground">{step}</span>
                </li>
              ))}
            </ol>
          </Disclosure>
        </div>
      )}
      <div className="message">
        <Suspense fallback={sources ? null : item.text}>
          <Markdown
            skipHtml
            components={markdownComponents}
            rehypePlugins={sources ? [citationLabels(sources)] : undefined}
          >
            {item.text}
          </Markdown>
        </Suspense>
      </div>
      {item.stopped && (
        <p role="status" className="text-xs text-muted-foreground">
          已停止
        </p>
      )}
      {item.text && (
        <div
          data-slot="message-actions"
          data-copied={replyCopied ? '' : undefined}
          data-failed={replyFailed ? '' : undefined}
          className="mt-1 flex items-center gap-1.5"
        >
          <Button
            variant="icon"
            aria-label="复制回复"
            title="复制回复"
            onClick={() => void replyCopy.copy(item.text)}
          >
            {replyCopied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          </Button>
          <span
            role="status"
            data-failed={replyFailed ? '' : undefined}
            className="text-xs text-muted-foreground data-failed:text-destructive"
          >
            {replyCopy.statusText}
          </span>
        </div>
      )}
    </article>
  )
}
