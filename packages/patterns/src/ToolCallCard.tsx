import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertCircle,
  Check,
  Copy,
  FileText,
  Globe,
  LoaderCircle,
  RotateCcw,
  Search,
  Terminal,
  Wrench,
} from 'lucide-react'
import { Button, Disclosure } from '@mikka/ui'
import { toEpochMs } from './ThinkingLoader'
import {
  computeGroupDurationMs,
  computeToolDurationMs,
  formatToolDuration,
  formatToolPayload,
  hasToolDetail,
  summarizeToolGroup,
  tokenizeJsonLine,
  type ToolCallItem,
  type ToolCallStatus,
} from './toolCallHelpers'
import { useCopyFeedback } from './useCopyFeedback'

export {
  computeGroupDurationMs,
  computeToolDurationMs,
  formatToolDuration,
  formatToolPayload,
  hasToolDetail,
  normalizeToolCalls,
  summarizeToolGroup,
  tokenizeJsonLine,
  type JsonToken,
  type JsonTokenKind,
  type ToolCallItem,
  type ToolCallStatus,
  type ToolGroupSummary,
} from './toolCallHelpers'

function ToolStatusIcon({ status }: { status: ToolCallStatus }) {
  if (status === 'recorded')
    return (
      <span
        data-slot="tool-status-icon"
        className="inline-flex size-3.5 shrink-0 items-center justify-center text-muted-foreground"
      >
        <Wrench aria-hidden />
      </span>
    )
  if (status === 'running') {
    return (
      <span
        data-slot="tool-status-icon"
        className="thinking-spinner inline-flex size-3.5 shrink-0 items-center justify-center text-muted-foreground"
      >
        <LoaderCircle aria-hidden="true" />
      </span>
    )
  }
  if (status === 'error') {
    return (
      <span
        data-slot="tool-status-icon"
        className="inline-flex size-3.5 shrink-0 items-center justify-center text-destructive"
      >
        <AlertCircle aria-hidden="true" />
      </span>
    )
  }
  return (
    <span
      data-slot="tool-status-icon"
      className="inline-flex size-3.5 shrink-0 items-center justify-center text-status-success"
    >
      <Check aria-hidden="true" />
    </span>
  )
}

function ToolKindIcon({ name }: { name: string }) {
  const lower = name.toLowerCase()
  const Icon = /(search|grep|find|glob|query)/.test(lower)
    ? Search
    : /(shell|exec|bash|cmd|run|test|pnpm|npm)/.test(lower)
      ? Terminal
      : /(web|fetch|http|url|browse)/.test(lower)
        ? Globe
        : /(read|write|edit|file|patch|view)/.test(lower)
          ? FileText
          : Wrench
  return (
    <span
      aria-hidden="true"
      className="tool-kind-icon inline-flex shrink-0 items-center text-muted-foreground"
    >
      <Icon aria-hidden="true" />
    </span>
  )
}

function PayloadBlock({
  label,
  copyLabel,
  value,
  isError,
}: {
  label: string
  copyLabel: string
  value: unknown
  isError?: boolean
}) {
  const { state, statusText, copy } = useCopyFeedback()
  const formatted = formatToolPayload(value)
  const copied = state === 'copied'
  const failed = state === 'failed'
  const looksJson = formatted.startsWith('{') || formatted.startsWith('[')
  const lines = formatted.split(/\r?\n/)

  return (
    <div
      data-slot="tool-payload"
      data-error={isError ? '' : undefined}
      data-copied={copied ? '' : undefined}
      data-failed={failed ? '' : undefined}
      className="tool-payload copyable overflow-hidden rounded-lg border border-border/75 bg-muted/35"
    >
      <div className="tool-payload-header flex items-center justify-between gap-2 border-b border-border/60 bg-card/70 px-2.5 py-1 text-xs text-muted-foreground">
        <span data-error={isError ? '' : undefined} className="font-medium data-error:text-destructive">
          {label}
        </span>
        <span className="copy">
          <span
            role="status"
            data-failed={failed ? '' : undefined}
            className="text-xs text-muted-foreground data-failed:text-destructive"
          >
            {statusText}
          </span>
          <Button
            variant="icon"
            aria-label={copyLabel}
            title={copyLabel}
            onClick={() => void copy(formatted)}
          >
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
      <pre
        data-slot="code-block-scroll"
        tabIndex={0}
        data-error={isError ? '' : undefined}
        className="capy-scroll-x m-0 font-mono text-xs leading-5 text-foreground data-error:text-destructive"
      >
        <code className="block min-w-max px-2.5 py-2">
          {looksJson
            ? lines.map((line, lineIdx) => (
                <span key={lineIdx} className="block">
                  {tokenizeJsonLine(line).map((tok, tokIdx) => (
                    <span key={tokIdx} data-token={tok.kind} className="json-token">
                      {tok.text}
                    </span>
                  ))}
                </span>
              ))
            : formatted}
        </code>
      </pre>
    </div>
  )
}

export type ToolCallCardProps = {
  item: ToolCallItem
  defaultOpen?: boolean
  onRetry?: (item: ToolCallItem) => void
  now?: number
}

export function ToolCallCard({ item, defaultOpen, onRetry, now }: ToolCallCardProps) {
  const { t } = useTranslation('threads')
  const durationMs = computeToolDurationMs(item, now)
  const durationLabel = durationMs !== undefined ? formatToolDuration(durationMs) : undefined
  const detail = hasToolDetail(item)

  const rowHeader = (
    <span data-status={item.status} className="tool-row-header flex min-w-0 flex-1 items-center gap-2">
      <ToolStatusIcon status={item.status} />
      <ToolKindIcon name={item.name} />
      <span data-slot="tool-call-name" className="tool-row-name shrink-0 font-mono text-xs text-foreground">
        {item.name}
      </span>
      {item.summary && (
        <span data-slot="tool-call-summary" className="min-w-0 truncate text-muted-foreground">
          {item.summary}
        </span>
      )}
      {durationLabel && (
        <span
          data-slot="tool-call-duration"
          className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground"
        >
          {durationLabel}
        </span>
      )}
    </span>
  )

  if (!detail) {
    return (
      <div
        data-slot="tool-call-row"
        data-status={item.status}
        className="tool-row flex min-w-0 items-center justify-between gap-2 px-1.5"
      >
        {rowHeader}
        {item.status === 'error' && onRetry && (
          <Button variant="outline" aria-label={t('Retry tool')} onClick={() => onRetry(item)}>
            <RotateCcw aria-hidden="true" />
            {t('Retry', { ns: 'common' })}
          </Button>
        )}
      </div>
    )
  }

  return (
    <div data-slot="tool-call-card" data-status={item.status} className="tool-call-card min-w-0">
      <Disclosure defaultOpen={defaultOpen ?? item.status === 'error'} trigger={rowHeader}>
        <div data-slot="tool-call-details" className="mt-1.5 flex flex-col gap-2 pl-5 pb-1.5">
          {item.args !== undefined && (
            <PayloadBlock label={t('Arguments')} copyLabel={t('Copy arguments')} value={item.args} />
          )}
          {item.output !== undefined && (
            <PayloadBlock label={t('Output')} copyLabel={t('Copy output')} value={item.output} />
          )}
          {item.error && (
            <PayloadBlock label={t('Error')} copyLabel={t('Copy error')} value={item.error} isError />
          )}
          {item.status === 'error' && onRetry && (
            <div className="flex items-center">
              <Button variant="outline" aria-label={t('Retry tool')} onClick={() => onRetry(item)}>
                <RotateCcw aria-hidden="true" />
                {t('Retry', { ns: 'common' })}
              </Button>
            </div>
          )}
        </div>
      </Disclosure>
    </div>
  )
}

export type ToolCallGroupProps = {
  items: readonly ToolCallItem[]
  defaultOpen?: boolean
  durationMs?: number
  onRetry?: (item: ToolCallItem) => void
}

export function ToolCallGroup({ items, defaultOpen, durationMs, onRetry }: ToolCallGroupProps) {
  const { t } = useTranslation('threads')
  const summary = summarizeToolGroup(items)
  const isRunning = summary?.isRunning ?? false
  const hasError = summary?.hasError ?? false
  const [open, setOpen] = useState(defaultOpen ?? (isRunning || hasError))
  const [now, setNow] = useState(() => Date.now())
  const userToggled = useRef(false)
  const wasRunning = useRef(isRunning)

  const needsTick =
    isRunning &&
    items.some(
      (item) =>
        item.status === 'running' && item.durationMs === undefined && toEpochMs(item.startedAt) !== undefined,
    )

  useEffect(() => {
    if (!needsTick) return
    const timer = setInterval(() => setNow(Date.now()), 100)
    return () => clearInterval(timer)
  }, [needsTick])

  useEffect(() => {
    if (wasRunning.current && !isRunning && !hasError && !userToggled.current) setOpen(false)
    wasRunning.current = isRunning
  }, [isRunning, hasError])

  if (!summary) return null

  const resolvedDuration = durationMs ?? computeGroupDurationMs(items, now)
  const formattedDuration = resolvedDuration !== undefined ? formatToolDuration(resolvedDuration) : undefined
  const isPlainSingle =
    summary.count === 1 &&
    !isRunning &&
    !hasError &&
    formattedDuration === undefined &&
    !hasToolDetail(items[0])

  const recorded = items.some((item) => item.status === 'recorded')
  const heading = isRunning
    ? formattedDuration
      ? t('Tools running · {{count, number}} · {{duration}}', {
          count: summary.runningCount,
          duration: formattedDuration,
        })
      : t('Tools running · {{count, number}}', { count: summary.runningCount })
    : isPlainSingle && summary.singleName
      ? summary.singleName
      : recorded
        ? t('Tool calls · {{count, number}}', { count: summary.count })
        : formattedDuration
          ? t('Tools run · {{count, number}} · {{duration}}', {
              count: summary.count,
              duration: formattedDuration,
            })
          : t('Tools run · {{count, number}}', { count: summary.count })

  const groupStatus: ToolCallStatus = isRunning
    ? 'running'
    : hasError
      ? 'error'
      : recorded
        ? 'recorded'
        : 'completed'

  return (
    <div data-slot="tool-trace" data-state={groupStatus} className="tool-call-group my-1.5">
      <Disclosure
        open={open}
        onOpenChange={(next) => {
          userToggled.current = true
          setOpen(next)
        }}
        trigger={
          <span className="tool-group-head inline-flex min-w-0 items-center gap-2">
            <ToolStatusIcon status={groupStatus} />
            <span
              data-slot="tool-group-heading"
              data-shimmer={isRunning ? '' : undefined}
              data-text={isRunning ? heading : undefined}
              className="thinking-label truncate font-normal"
            >
              {heading}
            </span>
            {hasError && (
              <span data-slot="tool-group-errors" className="shrink-0 text-destructive">
                · {t('{{count, number}} tool calls failed', { count: summary.errorCount })}
              </span>
            )}
          </span>
        }
      >
        <ol data-slot="tool-trace-steps" className="tool-trace-steps flex flex-col">
          {items.map((item) => (
            <li key={item.id} data-slot="tool-trace-step" className="min-w-0">
              <ToolCallCard item={item} onRetry={onRetry} now={isRunning ? now : undefined} />
            </li>
          ))}
        </ol>
      </Disclosure>
    </div>
  )
}
