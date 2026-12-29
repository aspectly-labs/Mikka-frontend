import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, Check, CheckCircle2, Copy, LoaderCircle, RotateCcw, Wrench } from 'lucide-react'
import { Button, Disclosure } from '@mikka/ui'
import { toEpochMs } from './ThinkingLoader'
import { useCopyFeedback } from './useCopyFeedback'

export type ToolCallStatus = 'running' | 'completed' | 'error'

export type ToolCallItem = {
  id: string
  name: string
  summary?: string
  status: ToolCallStatus
  startedAt?: number | string
  completedAt?: number | string
  durationMs?: number
  args?: unknown
  output?: unknown
  error?: string
}

export type JsonTokenKind = 'key' | 'string' | 'number' | 'keyword' | 'plain'
export type JsonToken = { kind: JsonTokenKind; text: string }

const JSON_TOKEN_PATTERN =
  /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g

export function formatToolDuration(ms: number): string {
  const safe = Math.max(0, ms)
  if (safe < 1000) return `${Math.round(safe)}ms`
  if (safe < 59_950) return `${(safe / 1000).toFixed(1)}s`
  const totalSeconds = Math.round(safe / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`
}

export function computeToolDurationMs(
  item: Pick<ToolCallItem, 'durationMs' | 'startedAt' | 'completedAt' | 'status'>,
  now = Date.now(),
): number | undefined {
  if (item.durationMs !== undefined && Number.isFinite(item.durationMs)) return Math.max(0, item.durationMs)
  const start = toEpochMs(item.startedAt)
  if (start === undefined) return undefined
  const end = item.status === 'running' ? now : toEpochMs(item.completedAt)
  if (end === undefined) return undefined
  return Math.max(0, end - start)
}

export function computeGroupDurationMs(items: readonly ToolCallItem[], now = Date.now()): number | undefined {
  let minStart = Infinity
  let maxEnd = -Infinity
  let summed = 0
  let hasDuration = false
  for (const item of items) {
    const start = toEpochMs(item.startedAt)
    const end = item.status === 'running' ? now : toEpochMs(item.completedAt)
    if (start !== undefined && end !== undefined) {
      if (start < minStart) minStart = start
      if (end > maxEnd) maxEnd = end
    }
    if (item.durationMs !== undefined && Number.isFinite(item.durationMs)) {
      summed += Math.max(0, item.durationMs)
      hasDuration = true
    }
  }
  if (Number.isFinite(minStart) && Number.isFinite(maxEnd) && maxEnd >= minStart) return maxEnd - minStart
  return hasDuration ? summed : undefined
}

export function formatToolPayload(value: unknown): string {
  if (typeof value === 'string') return value
  if (value === undefined) return ''
  try {
    return JSON.stringify(value, null, 2) ?? String(value)
  } catch {
    // boundary-fallback: arbitrary tool payloads may contain circular references or BigInt values
    return String(value)
  }
}

export function tokenizeJsonLine(line: string): JsonToken[] {
  const tokens: JsonToken[] = []
  let lastIndex = 0
  for (const match of line.matchAll(JSON_TOKEN_PATTERN)) {
    const index = match.index ?? 0
    if (index > lastIndex) tokens.push({ kind: 'plain', text: line.slice(lastIndex, index) })
    const [full, quoted, colon, keyword] = match
    if (quoted !== undefined) {
      if (colon) {
        tokens.push({ kind: 'key', text: quoted })
        tokens.push({ kind: 'plain', text: colon })
      } else {
        tokens.push({ kind: 'string', text: quoted })
      }
    } else if (keyword !== undefined) {
      tokens.push({ kind: 'keyword', text: keyword })
    } else {
      tokens.push({ kind: 'number', text: full })
    }
    lastIndex = index + full.length
  }
  if (lastIndex < line.length) tokens.push({ kind: 'plain', text: line.slice(lastIndex) })
  return tokens
}

export function hasToolDetail(item: ToolCallItem): boolean {
  return item.args !== undefined || item.output !== undefined || Boolean(item.error)
}

export function normalizeToolCalls(tools: readonly (string | ToolCallItem)[]): ToolCallItem[] {
  const result: ToolCallItem[] = []
  for (let index = 0; index < tools.length; index++) {
    const entry = tools[index]
    if (typeof entry === 'string') {
      const name = entry.trim()
      if (name) result.push({ id: `tool-${index}-${name}`, name, status: 'completed' })
    } else if (entry.name.trim()) {
      result.push(entry)
    }
  }
  return result
}

export type ToolGroupSummary = {
  count: number
  runningCount: number
  errorCount: number
  isRunning: boolean
  hasError: boolean
  singleName: string | null
}

export function summarizeToolGroup(items: readonly ToolCallItem[]): ToolGroupSummary | null {
  if (items.length === 0) return null
  let runningCount = 0
  let errorCount = 0
  for (const item of items) {
    if (item.status === 'running') runningCount++
    else if (item.status === 'error') errorCount++
  }
  return {
    count: items.length,
    runningCount,
    errorCount,
    isRunning: runningCount > 0,
    hasError: errorCount > 0,
    singleName: items.length === 1 ? items[0].name : null,
  }
}

function ToolStatusIcon({ status }: { status: ToolCallStatus }) {
  if (status === 'running') {
    return (
      <span
        data-slot="tool-status-icon"
        className="thinking-spinner inline-flex shrink-0 items-center text-status-working"
      >
        <LoaderCircle aria-hidden="true" />
      </span>
    )
  }
  if (status === 'error') {
    return (
      <span data-slot="tool-status-icon" className="inline-flex shrink-0 items-center text-destructive">
        <AlertCircle aria-hidden="true" />
      </span>
    )
  }
  return (
    <span data-slot="tool-status-icon" className="inline-flex shrink-0 items-center text-status-success">
      <CheckCircle2 aria-hidden="true" />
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
      className="tool-payload copyable rounded-lg border bg-muted/40"
    >
      <div className="tool-payload-header flex items-center justify-between gap-2 border-b px-2.5 py-1 text-xs text-muted-foreground">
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
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          </Button>
        </span>
      </div>
      <pre
        data-slot="code-block-scroll"
        tabIndex={0}
        data-error={isError ? '' : undefined}
        className="capy-scroll code-block-scroll m-0 px-2.5 py-2 font-mono text-xs leading-5 text-foreground data-error:text-destructive"
      >
        <code>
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
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <ToolStatusIcon status={item.status} />
      <span data-slot="tool-call-name" className="shrink-0 font-mono text-foreground">
        {item.name}
      </span>
      {item.summary && (
        <span data-slot="tool-call-summary" className="min-w-0 truncate text-muted-foreground">
          {item.summary}
        </span>
      )}
      {durationLabel && (
        <span data-slot="tool-call-duration" className="ml-auto shrink-0 tabular-nums text-muted-foreground">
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
        className="flex min-w-0 items-center justify-between gap-2 py-0.5 text-xs"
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
        <div data-slot="tool-call-details" className="mt-1.5 flex flex-col gap-2 pl-5 pb-1">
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

  const heading = isRunning
    ? formattedDuration
      ? t('Running {{count, number}} tools · {{duration}}', {
          count: summary.count,
          duration: formattedDuration,
        })
      : t('Running {{count, number}} tools', { count: summary.count })
    : isPlainSingle && summary.singleName
      ? summary.singleName
      : formattedDuration
        ? t('Ran {{count, number}} tools · {{duration}}', {
            count: summary.count,
            duration: formattedDuration,
          })
        : t('Ran {{count, number}} tools', { count: summary.count })

  return (
    <div
      data-slot="tool-trace"
      data-state={isRunning ? 'running' : hasError ? 'error' : 'completed'}
      className="trace-panel tool-call-group my-2"
    >
      <Disclosure
        open={open}
        onOpenChange={(next) => {
          userToggled.current = true
          setOpen(next)
        }}
        trigger={
          <span className="inline-flex min-w-0 items-center gap-2">
            {isRunning ? (
              <span className="thinking-spinner inline-flex shrink-0 items-center text-status-working">
                <LoaderCircle aria-hidden="true" />
              </span>
            ) : hasError ? (
              <span className="inline-flex shrink-0 items-center text-destructive">
                <AlertCircle aria-hidden="true" />
              </span>
            ) : (
              <Wrench aria-hidden="true" />
            )}
            <span data-slot="tool-group-heading" className="truncate">
              {heading}
            </span>
            {hasError && (
              <span data-slot="tool-group-errors" className="shrink-0 text-destructive">
                {t('{{count, number}} tool calls failed', { count: summary.errorCount })}
              </span>
            )}
          </span>
        }
      >
        <ol
          data-slot="tool-trace-steps"
          className="mt-1.5 ml-2 flex flex-col gap-1 border-l pl-3 text-xs text-muted-foreground"
        >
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
