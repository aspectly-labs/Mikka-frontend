import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Disclosure } from '@mikka/ui'
import type { ResponseProps } from './ai-elements/response'
import { Message as ChatMessage, MessageContent, MessageHeader, MessageFooter } from './ai-elements/message'
import { Bubble, BubbleContent } from './ai-elements/bubble'
import { Link } from '@tanstack/react-router'
import {
  api,
  connectedAssets,
  personMessageFiles,
  type Chat,
  type Detail,
  type Message,
  type MessagePart,
  type ReportedDelivery,
} from '@mikka/client'
import { QuotePreview } from './BotQuoteDock'
import { ConnectedAssetAction } from './ConnectedAssetAction'
import { Notice } from './controls'
import { LazyStructuredCard } from './lazyGenUi'
import { MessageActions } from './MessageActions'
import { AgentBrandMark, type ProviderBrand } from './ProviderMark'
import { normalizeToolCalls, ToolCallGroup } from './ToolCallCard'

const MessageResponse = lazy(() => import('./ai-elements/response'))

const loadingResponse = (
  <span aria-busy="true" className="block h-4 w-40 max-w-full rounded bg-muted motion-safe:animate-pulse" />
)

export function SafeMarkdown({ children, sources, streaming, allowInteractive }: ResponseProps) {
  return (
    <Suspense fallback={<span data-slot="markdown-placeholder">{loadingResponse}</span>}>
      <MessageResponse sources={sources} streaming={streaming} allowInteractive={allowInteractive}>
        {children}
      </MessageResponse>
    </Suspense>
  )
}

export type ReasoningBlockProps = {
  text: string
  streaming?: boolean
  defaultOpen?: boolean
}

export function ReasoningBlock({ text, streaming = false, defaultOpen }: ReasoningBlockProps) {
  const { t } = useTranslation('threads')
  const [open, setOpen] = useState(defaultOpen ?? streaming)
  const userToggled = useRef(false)
  const wasStreaming = useRef(streaming)

  useEffect(() => {
    if (wasStreaming.current && !streaming && !userToggled.current) setOpen(false)
    wasStreaming.current = streaming
  }, [streaming])

  if (!text.trim()) return null
  const heading = streaming ? t('Thinking…') : t('Finished thinking')
  return (
    <div data-slot="reasoning-block" data-state={streaming ? 'streaming' : 'done'} className="min-w-0">
      <Disclosure
        open={open}
        onOpenChange={(next) => {
          userToggled.current = true
          setOpen(next)
        }}
        trigger={
          <span
            data-slot="reasoning-heading"
            data-shimmer={streaming ? '' : undefined}
            data-text={streaming ? heading : undefined}
            className="thinking-label truncate text-xs font-medium text-muted-foreground"
          >
            {heading}
          </span>
        }
      >
        <div
          data-slot="reasoning-body"
          className="ml-2 mt-1.5 border-l pl-3 text-xs leading-5 whitespace-pre-wrap wrap-anywhere text-muted-foreground"
        >
          {text}
        </div>
      </Disclosure>
    </div>
  )
}

export function renderMessageParts(
  parts: readonly MessagePart[],
  keyPrefix: string,
  sources?: Chat['sources'],
  allowInteractive = true,
) {
  const counts = { text: 0, reasoning: 0, tools: 0 }
  return parts.map((part) => {
    if (part.type === 'data-card') {
      return (
        <Suspense key={`${keyPrefix}:card:${part.data.id}`} fallback={null}>
          <LazyStructuredCard card={part.data.raw} allowInteractive={allowInteractive} />
        </Suspense>
      )
    }
    if (part.type === 'data-tools') {
      const key = `${keyPrefix}:tools:${part.data[0]?.id ?? counts.tools++}`
      return <ToolCallGroup key={key} items={part.data} />
    }
    if (part.type === 'reasoning') {
      const key = `${keyPrefix}:reasoning:${part.id ?? counts.reasoning++}`
      return <ReasoningBlock key={key} text={part.text} streaming={part.state === 'streaming'} />
    }
    const key = `${keyPrefix}:text:${counts.text++}`
    return (
      <SafeMarkdown
        key={key}
        sources={sources}
        streaming={part.state === 'streaming'}
        allowInteractive={allowInteractive}
      >
        {part.text}
      </SafeMarkdown>
    )
  })
}

export type MessageItem = Pick<
  Message,
  | 'line'
  | 'id'
  | 'streamId'
  | 'from'
  | 'text'
  | 'tools'
  | 'images'
  | 'quote'
  | 'pending'
  | 'stopped'
  | 'modelLabel'
> & {
  parts?: readonly MessagePart[]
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
  allowInteractive?: boolean
  attachment?: ReactNode
  onRetry?: () => void
  retryDisabled?: boolean
  onFork?: () => void
  forkDisabled?: boolean
  onBranch?: () => void
  branchDisabled?: boolean
  onRestoreCheckpoint?: () => void
  restoreDisabled?: boolean
  linkUrl?: string
}

function PersonText({ message, allowInteractive }: { message: string; allowInteractive: boolean }) {
  const { files, text } = personMessageFiles(message)
  if (!files.length) return text
  const assets = allowInteractive && connectedAssets()
  return (
    <>
      {files.map(({ name, href }, index) =>
        !allowInteractive ? (
          <span key={index} className="block">
            {name}
          </span>
        ) : assets ? (
          <div key={index}>
            <ConnectedAssetAction assets={assets} path={href} kind="download">
              <span className="whitespace-normal wrap-anywhere">{name}</span>
            </ConnectedAssetAction>
          </div>
        ) : (
          <a key={index} href={href} download className="block underline wrap-anywhere">
            {name}
          </a>
        ),
      )}
      {text}
    </>
  )
}

function PersonMessage({
  item,
  imageScope,
  allowInteractive,
  onFork,
  forkDisabled,
  onBranch,
  branchDisabled,
}: Pick<
  MessageProps,
  'item' | 'imageScope' | 'allowInteractive' | 'onFork' | 'forkDisabled' | 'onBranch' | 'branchDisabled'
>) {
  const { t } = useTranslation('threads')
  return (
    <ChatMessage align="end">
      <MessageContent>
        <Bubble align="end" variant="muted">
          <BubbleContent>
            {item.quote && <QuotePreview quote={item.quote} />}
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
            <PersonText message={item.text} allowInteractive={allowInteractive ?? true} />
            {item.pending && <small> · {t('Queued')}</small>}
          </BubbleContent>
        </Bubble>
        {(onFork || onBranch) && (
          <div
            data-slot="person-message-actions"
            className="flex justify-end opacity-0 transition-opacity group-hover/message:opacity-100 group-focus-within/message:opacity-100 pointer-coarse:opacity-100"
          >
            <MessageActions
              text=""
              onFork={onFork}
              forkDisabled={forkDisabled}
              onBranch={onBranch}
              branchDisabled={branchDisabled}
            />
          </div>
        )}
      </MessageContent>
    </ChatMessage>
  )
}

export function MessageRenderer({
  item,
  imageScope,
  factory,
  name,
  brand = 'mikka',
  showIdentity = false,
  allowInteractive = true,
  attachment,
  sources,
  onRetry,
  retryDisabled,
  onFork,
  forkDisabled,
  onBranch,
  branchDisabled,
  onRestoreCheckpoint,
  restoreDisabled,
  linkUrl,
}: MessageProps) {
  const { t } = useTranslation('threads')
  if (item.from === 'person') {
    return (
      <PersonMessage
        item={item}
        imageScope={imageScope}
        allowInteractive={allowInteractive}
        onFork={onFork}
        forkDisabled={forkDisabled}
        onBranch={onBranch}
        branchDisabled={branchDisabled}
      />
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
  const keyPrefix = item.streamId ?? item.id ?? item.delivery?.turnRunId ?? 'msg'
  const showFooter = Boolean(
    item.text || onRetry || linkUrl || onFork || onBranch || onRestoreCheckpoint || item.modelLabel,
  )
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
          {toolItems.length > 0 && <ToolCallGroup items={toolItems} />}
          {!!parts.length && (
            <div className="message flex min-w-0 flex-col gap-3">
              {renderMessageParts(parts, keyPrefix, sources, allowInteractive)}
            </div>
          )}
          {attachment}
          {item.stopped && (
            <p role="status" className="text-xs text-muted-foreground">
              {t('Stopped')}
            </p>
          )}
          {showFooter && (
            <MessageFooter modelLabel={item.modelLabel}>
              <MessageActions
                text={item.text}
                onRetry={onRetry}
                retryDisabled={retryDisabled}
                onFork={onFork}
                forkDisabled={forkDisabled}
                onBranch={onBranch}
                branchDisabled={branchDisabled}
                onRestoreCheckpoint={onRestoreCheckpoint}
                restoreDisabled={restoreDisabled}
                linkUrl={linkUrl}
              />
            </MessageFooter>
          )}
        </MessageContent>
      </ChatMessage>
    </article>
  )
}
