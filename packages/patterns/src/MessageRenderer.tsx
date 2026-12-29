import { i18n } from '@mikka/i18n'
import { lazy, Suspense, useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { Components } from 'react-markdown'
import { Link } from '@tanstack/react-router'
import { api, type Chat, type Message, type ReportedDelivery } from '@mikka/client'
import { CodeBlock } from './CodeBlock'
import { MessageActions } from './MessageActions'
import { AgentBrandMark, type ProviderBrand } from './ProviderMark'
import { ThinkingState, type ThinkingPhase, type ThinkingStep } from './ThinkingLoader'
import { normalizeToolCalls, ToolCallGroup, type ToolCallItem } from './ToolCallCard'

export { codeBlockCopyLabel, detectCodeLanguage, extractCodeBlockText } from './CodeBlock'

const Markdown = lazy(() => import('react-markdown'))

export type ToolTraceGroup = {
  name: string
  count: number
  label: string
}

export type ToolTraceSummary = {
  count: number
  label: string
  steps: string[]
  groups: ToolTraceGroup[]
}

export function summarizeToolTrace(tools: readonly string[]): ToolTraceSummary | null {
  const steps = tools.map((tool) => tool.trim()).filter(Boolean)
  if (steps.length === 0) return null
  const groups: ToolTraceGroup[] = []
  for (const name of steps) {
    const last = groups.at(-1)
    if (last && last.name === name) {
      last.count += 1
      last.label = name + ' ×' + last.count
    } else {
      groups.push({ name, count: 1, label: name })
    }
  }
  return {
    count: steps.length,
    label:
      groups.length === 1
        ? groups[0].label
        : i18n.t('Tool calls · {{count, number}}', { ns: 'threads', count: steps.length }),
    steps,
    groups,
  }
}

export function isSafeMarkdownHref(href: string | undefined): boolean {
  return /^https?:\/\//.test(href ?? '')
}

export function createMarkdownComponents(tableLabel: string): Components {
  return {
    img: () => null,
    a: ({ href, children }) =>
      isSafeMarkdownHref(href) ? (
        <a href={href} target="_blank" rel="noopener noreferrer">
          {children}
        </a>
      ) : (
        <span>{children}</span>
      ),
    pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
    table: ({ children }) => (
      <div
        data-slot="markdown-table"
        tabIndex={0}
        role="region"
        aria-label={tableLabel}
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
}

type MarkdownNode = { type: string; tagName?: string; value?: string; children?: MarkdownNode[] }

// Substitute text after Markdown parsing so source titles cannot introduce markup.
function citationLabels(sources: Chat['sources'], taskUnavailable: string, threadUnavailable: string) {
  return () =>
    function visit(node: MarkdownNode) {
      if (node.tagName === 'a' || node.tagName === 'code' || node.tagName === 'pre') return
      if (node.type === 'text' && node.value) {
        node.value = node.value.replace(
          /https?:\/\/[^\s]+|\[\[(issue|run):([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})\]\]/gi,
          (raw, kind, id) => {
            if (!kind) return raw
            const source = sources[id.toLowerCase()]
            if (kind.toLowerCase() === 'issue')
              return source?.kind === 'issue' ? source.title : taskUnavailable
            return source?.kind === 'run' ? source.name : threadUnavailable
          },
        )
      }
      node.children?.forEach(visit)
    }
}

export function SafeMarkdown({ children, sources }: { children: string; sources?: Chat['sources'] }) {
  const { t } = useTranslation('threads')
  const tableLabel = t('Data table')
  const markdownComponents = useMemo(() => createMarkdownComponents(tableLabel), [tableLabel])

  const taskUnavailable = t('Task unavailable')
  const threadUnavailable = t('Thread unavailable')

  return (
    <Suspense fallback={sources ? null : children}>
      <Markdown
        skipHtml
        components={markdownComponents}
        rehypePlugins={sources ? [citationLabels(sources, taskUnavailable, threadUnavailable)] : undefined}
      >
        {children}
      </Markdown>
    </Suspense>
  )
}

export type MessageThinkingPart = {
  active?: boolean
  phase?: ThinkingPhase
  label?: string
  startedAt?: number | string
  durationMs?: number
  steps?: readonly ThinkingStep[]
  reasoning?: string
}

export type MessageItem = Pick<
  Message,
  'line' | 'id' | 'from' | 'text' | 'tools' | 'images' | 'pending' | 'stopped'
> & {
  toolCalls?: readonly ToolCallItem[]
  thinking?: MessageThinkingPart
  delivery?: ReportedDelivery
}

type MessageProps = {
  sources?: Chat['sources']
  item: MessageItem
  name: string
  brand?: ProviderBrand
  onRetry?: () => void
  retryDisabled?: boolean
  linkUrl?: string
  onRetryTool?: (item: ToolCallItem) => void
}

function DeliverySummary({ delivery }: { delivery: ReportedDelivery }) {
  const { t } = useTranslation('threads')
  const { fileCount, files } = delivery
  return (
    <div data-slot="direct-delivery" className="mt-2 flex flex-col gap-1 border-l-2 pl-3 text-sm">
      <span className="font-medium">
        {fileCount === 0
          ? t('Delivered')
          : fileCount === 1
            ? t('1 file changed')
            : t('{{count, number}} files changed', { count: fileCount })}
      </span>
      {files.map((path, i) => (
        <code dir="auto" key={i} className="text-xs text-muted-foreground wrap-anywhere">
          {path}
        </code>
      ))}
      {fileCount > files.length && (
        <span className="text-xs text-muted-foreground">
          {t('and {{count, number}} more', { count: fileCount - files.length })}
        </span>
      )}
    </div>
  )
}

export function MessageRenderer({
  item,
  name,
  brand = 'mikka',
  sources,
  onRetry,
  retryDisabled,
  linkUrl,
  onRetryTool,
}: MessageProps) {
  const { t } = useTranslation('threads')
  if (item.from === 'person') {
    return (
      <div className="message-user ml-auto max-w-5/6 w-fit rounded-2xl bg-muted px-4 py-3 whitespace-pre-wrap wrap-anywhere text-base">
        {!!item.images &&
          (item.id
            ? Array.from({ length: item.images }, (_, i) => (
                <img
                  key={i}
                  loading="lazy"
                  className="mb-2 max-h-56 rounded-lg"
                  alt={t('Image {{index}}', { index: i + 1 })}
                  src={api.image(item.id!, i)}
                />
              ))
            : t('Images × {{count, number}}', { count: item.images }) + '\n')}
        {item.text}
        {item.pending && <small> · {t('Queued')}</small>}
      </div>
    )
  }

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
          t('Task unavailable')
        )
    }
    return text ? <p className="message text-sm text-muted-foreground">{text}</p> : null
  }

  const toolItems = item.toolCalls?.length ? item.toolCalls : normalizeToolCalls(item.tools)
  return (
    <article data-slot="message-turn" className="message-turn min-w-0">
      <div className="mb-3 flex items-center gap-2 font-semibold">
        <AgentBrandMark brand={brand} size="md" />
        {name}
      </div>
      {item.thinking && (
        <ThinkingState
          working={item.thinking.active}
          phase={item.thinking.phase}
          label={item.thinking.label}
          startedAt={item.thinking.startedAt}
          durationMs={item.thinking.durationMs}
          steps={item.thinking.steps}
          reasoning={item.thinking.reasoning}
        />
      )}
      {toolItems.length > 0 && <ToolCallGroup items={toolItems} onRetry={onRetryTool} />}
      <div className="message">
        <SafeMarkdown sources={sources}>{item.text}</SafeMarkdown>
      </div>
      {item.delivery && <DeliverySummary delivery={item.delivery} />}
      {item.stopped && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('Stopped')}
        </p>
      )}
      {(item.text || onRetry || linkUrl) && (
        <MessageActions text={item.text} onRetry={onRetry} retryDisabled={retryDisabled} linkUrl={linkUrl} />
      )}
    </article>
  )
}
