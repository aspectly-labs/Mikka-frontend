import { i18n } from '@mikka/i18n'
import { lazy, Suspense, useCallback, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { ResponseProps } from './ai-elements/response'
import { Message as ChatMessage, MessageContent, MessageHeader, MessageFooter } from './ai-elements/message'
import { Bubble, BubbleContent } from './ai-elements/bubble'
import { Link } from '@tanstack/react-router'
import {
  api,
  type Chat,
  type Detail,
  type Message,
  type MessagePart,
  type ReportedDelivery,
} from '@mikka/client'
import { Notice } from './controls'
import { MessageActions } from './MessageActions'
import { AgentBrandMark, type ProviderBrand } from './ProviderMark'
import { ThinkingState, type ThinkingPhase, type ThinkingStep } from './ThinkingLoader'
import { normalizeToolCalls, ToolCallGroup, type ToolCallItem } from './ToolCallCard'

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

const MessageResponse = lazy(() => import('./ai-elements/response'))
const loadingResponse = (
  <span aria-busy="true" className="block h-4 w-40 max-w-full rounded bg-muted motion-safe:animate-pulse" />
)

export function SafeMarkdown(props: ResponseProps) {
  return (
    <Suspense fallback={loadingResponse}>
      <MessageResponse sources={props.sources} streaming={props.streaming}>
        {props.children}
      </MessageResponse>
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
  'line' | 'id' | 'from' | 'text' | 'tools' | 'images' | 'pending' | 'stopped' | 'modelLabel'
> & {
  parts?: readonly MessagePart[]
  thinking?: MessageThinkingPart
  delivery?: ReportedDelivery
  documents?: Detail['chunks'][number]['documents']
}

function MessageImage({
  scope,
  message,
  index,
  alt,
}: {
  scope: string
  message: string
  index: number
  alt: string
}) {
  // Loading a blob bypasses the browser's lazy network scheduling for <img>.
  const [visible, setVisible] = useState(false)
  const observe = useCallback((target: HTMLDivElement | null) => {
    if (!target) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setVisible(true)
    })
    observer.observe(target)
    return () => observer.disconnect()
  }, [])
  const { data, error, refetch } = useQuery({
    queryKey: [scope, 'chatImage', message, index],
    queryFn: ({ signal }) => api.image(message, index, signal),
    enabled: visible,
    gcTime: 0,
    staleTime: Infinity,
  })
  const preview = useCallback(
    (node: HTMLImageElement | null) => {
      if (!node || !data) return
      const url = URL.createObjectURL(data)
      node.src = url
      return () => URL.revokeObjectURL(url)
    },
    [data],
  )
  if (!visible) return <div ref={observe}>{loadingResponse}</div>
  if (error) return <Notice error={error} retry={refetch} />
  if (!data) return loadingResponse
  return <img ref={preview} className="mb-2 max-h-56 rounded-lg" alt={alt} />
}

type MessageProps = {
  imageScope?: string
  factory?: string
  sources?: Chat['sources']
  item: MessageItem
  name: string
  brand?: ProviderBrand
  showIdentity?: boolean
  attachment?: ReactNode
  onRetry?: () => void
  retryDisabled?: boolean
  linkUrl?: string
  onRetryTool?: (item: ToolCallItem) => void
}

export function MessageRenderer({
  item,
  imageScope,
  factory,
  name,
  brand = 'mikka',
  showIdentity = false,
  attachment,
  sources,
  onRetry,
  retryDisabled,
  linkUrl,
  onRetryTool,
}: MessageProps) {
  const { t } = useTranslation('threads')
  if (item.from === 'person') {
    return (
      <ChatMessage align="end">
        <MessageContent>
          <Bubble align="end" variant="muted">
            <BubbleContent>
              {!!item.images &&
                (item.id && imageScope
                  ? Array.from({ length: item.images }, (_, i) => (
                      <MessageImage
                        key={item.id + ':' + i}
                        scope={imageScope}
                        message={item.id!}
                        index={i}
                        alt={t('Image {{index}}', { index: i + 1 })}
                      />
                    ))
                  : t('Images × {{count, number}}', { count: item.images }) + '\n')}
              {item.text}
              {item.pending && <small> · {t('Queued')}</small>}
            </BubbleContent>
          </Bubble>
        </MessageContent>
      </ChatMessage>
    )
  }

  if (item.from === 'event') {
    let text: ReactNode = item.text
    if (item.line?.kind === 'issueSnapshot') {
      const issue = item.line.issueId
      const source = issue ? sources?.[issue] : undefined
      text =
        source?.kind === 'issue' ? (
          <Link to="/" search={{ view: 'tasks', factory, issue }}>
            {source.title}
          </Link>
        ) : (
          t('Task unavailable')
        )
    }
    return text ? <p className="message text-sm text-muted-foreground">{text}</p> : null
  }

  const toolItems = item.parts ? [] : normalizeToolCalls(item.tools)
  const parts: readonly MessagePart[] = item.parts ?? (item.text ? [{ type: 'text', text: item.text }] : [])
  return (
    <article data-slot="message-turn" aria-label={name} className="message-turn min-w-0">
      <ChatMessage>
        <MessageContent>
          {showIdentity && (
            <MessageHeader>
              {brand !== 'neutral' && <AgentBrandMark brand={brand} />}
              {name}
            </MessageHeader>
          )}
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
          <Suspense fallback={loadingResponse}>
            {!!parts.length && (
              <div className="message flex min-w-0 flex-col gap-3">
                {parts.map((part, index) =>
                  part.type === 'data-tools' ? (
                    <ToolCallGroup key={part.data[0].id} items={part.data} onRetry={onRetryTool} />
                  ) : (
                    <MessageResponse key={index} sources={sources} streaming={part.state === 'streaming'}>
                      {part.text}
                    </MessageResponse>
                  ),
                )}
              </div>
            )}
            {attachment}
            {item.stopped && (
              <p role="status" className="text-xs text-muted-foreground">
                {t('Stopped')}
              </p>
            )}
            {(item.text || onRetry || linkUrl || item.modelLabel) && (
              <MessageFooter modelLabel={item.modelLabel}>
                <MessageActions
                  text={item.text}
                  onRetry={onRetry}
                  retryDisabled={retryDisabled}
                  linkUrl={linkUrl}
                />
              </MessageFooter>
            )}
          </Suspense>
        </MessageContent>
      </ChatMessage>
    </article>
  )
}
