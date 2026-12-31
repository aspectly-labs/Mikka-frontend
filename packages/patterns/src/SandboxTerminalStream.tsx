import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Detail } from '@mikka/client'
import { Button, Input, Picker } from '@mikka/ui'
import { ArrowDown, Check, Copy, Terminal, X } from 'lucide-react'
import { computeToolDurationMs, formatToolDuration } from './toolCallHelpers'
import { useCopyFeedback } from './useCopyFeedback'
import { useLiveDurationMs } from './WorkerTimeline'
import {
  extractShellCommands,
  filterShellCommands,
  formatShellOutputForCopy,
  splitHighlightParts,
  type ShellCommandEntry,
} from './sandboxTerminalModel'

function HighlightedText({ text, query }: { text: string; query: string }) {
  const parts = useMemo(() => splitHighlightParts(text, query), [text, query])
  return (
    <>
      {parts.map((part, idx) =>
        part.match ? (
          <mark key={idx} className="rounded-xs bg-status-attention/25 text-foreground">
            {part.text}
          </mark>
        ) : (
          <span key={idx}>{part.text}</span>
        ),
      )}
    </>
  )
}

function CommandExitBadge({ entry }: { entry: ShellCommandEntry }) {
  const { t } = useTranslation('inspector')
  if (entry.status === 'running') {
    return (
      <span
        data-slot="terminal-exit-badge"
        className="shrink-0 rounded border bg-background px-1.5 py-0.5 text-xs font-medium text-status-working"
      >
        {t('Running')}
      </span>
    )
  }
  if (entry.exitCode !== null) {
    return entry.exitCode === 0 ? (
      <span
        data-slot="terminal-exit-badge"
        className="shrink-0 rounded border bg-background px-1.5 py-0.5 tabular-nums text-xs font-medium text-status-success"
      >
        {t('Exit {{code, number}}', { code: 0 })}
      </span>
    ) : (
      <span
        data-slot="terminal-exit-badge"
        className="shrink-0 rounded border bg-background px-1.5 py-0.5 tabular-nums text-xs font-medium text-destructive"
      >
        {t('Exit {{code, number}}', { code: entry.exitCode })}
      </span>
    )
  }
  if (entry.status === 'error') {
    return (
      <span
        data-slot="terminal-exit-badge"
        className="shrink-0 rounded border bg-background px-1.5 py-0.5 text-xs font-medium text-destructive"
      >
        {t('Error')}
      </span>
    )
  }
  return null
}

function ShellCommandBlock({ entry, query }: { entry: ShellCommandEntry; query: string }) {
  const { t } = useTranslation('inspector')
  const baseDuration = computeToolDurationMs({
    status: entry.status,
    startedAt: entry.startedAt,
    completedAt: entry.completedAt,
    durationMs: entry.durationMs,
  })
  const liveDuration = useLiveDurationMs(
    entry.status === 'running',
    entry.startedAt,
    baseDuration ?? null,
    entry.id,
  )
  const durationText = liveDuration !== null ? formatToolDuration(liveDuration) : null

  return (
    <article
      data-slot="sandbox-terminal-entry"
      data-status={entry.status}
      className="flex flex-col gap-1.5 rounded-md border bg-card p-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-1.5">
        <code
          className="min-w-0 flex-1 truncate font-mono text-xs font-medium text-foreground"
          title={entry.command}
        >
          {'$ '}
          <HighlightedText text={entry.command} query={query} />
        </code>
        <div className="flex shrink-0 items-center gap-1.5">
          {entry.outputTruncated && (
            <span className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
              {t('Truncated')}
            </span>
          )}
          {durationText && (
            <span data-slot="terminal-duration" className="tabular-nums text-xs text-muted-foreground">
              {durationText}
            </span>
          )}
          <CommandExitBadge entry={entry} />
        </div>
      </div>
      {entry.output ? (
        <pre
          data-slot="sandbox-terminal-output"
          className="m-0 overflow-x-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-foreground"
        >
          <HighlightedText text={entry.output} query={query} />
        </pre>
      ) : (
        <p className="text-xs text-muted-foreground">
          {entry.status === 'running' ? t('Waiting for output…') : '—'}
        </p>
      )}
    </article>
  )
}

function summarizeOptionCommand(command: string): string {
  const single = command.replace(/\s+/g, ' ').trim()
  return single.length > 42 ? single.slice(0, 41) + '…' : single
}

function TerminalHeader({
  count,
  runningCount,
  followTail,
  onToggleFollow,
  copyText,
  copyState,
  copyStatusText,
  onCopy,
}: {
  count: number
  runningCount: number
  followTail: boolean
  onToggleFollow: () => void
  copyText: string
  copyState?: string
  copyStatusText: string
  onCopy: () => void
}) {
  const { t } = useTranslation('inspector')
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
        <Terminal aria-hidden="true" />
        <h3>{t('Terminal output')}</h3>
        {count > 0 && (
          <span className="rounded-md bg-muted px-1.5 py-0.5 tabular-nums text-xs text-muted-foreground">
            {t('{{count, number}} commands', { count })}
          </span>
        )}
        {runningCount > 0 && (
          <span
            data-slot="terminal-live-indicator"
            className="rounded-md border bg-background px-1.5 py-0.5 text-xs font-medium text-status-working"
          >
            {t('Running')}
          </span>
        )}
      </div>
      <div className="flex items-center gap-1">
        <Button variant="outline" aria-pressed={followTail} onClick={onToggleFollow}>
          <ArrowDown aria-hidden="true" />
          {t('Follow')}
        </Button>
        <Button
          variant="icon"
          aria-label={t('Copy output', { ns: 'threads' })}
          title={t('Copy output', { ns: 'threads' })}
          disabled={!copyText}
          onClick={onCopy}
        >
          {copyState === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        </Button>
        <span role="status" className="sr-only">
          {copyStatusText}
        </span>
      </div>
    </div>
  )
}

function TerminalFilters({
  entries,
  selectedId,
  onSelectId,
  query,
  onQueryChange,
}: {
  entries: readonly ShellCommandEntry[]
  selectedId: string
  onSelectId: (next: string) => void
  query: string
  onQueryChange: (next: string) => void
}) {
  const { t } = useTranslation('inspector')
  const pickerItems = useMemo(
    () => [
      { id: 'all', label: t('All commands') },
      ...entries.map((entry, idx) => ({
        id: entry.id,
        label: `${idx + 1}. $ ${summarizeOptionCommand(entry.command)}`,
      })),
    ],
    [entries, t],
  )
  const activePickerLabel = pickerItems.find((item) => item.id === selectedId)?.label ?? t('All commands')

  return (
    <div className="flex flex-wrap items-center gap-2">
      {entries.length > 1 && (
        <Picker label={t('Filter command')} value={selectedId} items={pickerItems} change={onSelectId}>
          <span className="max-w-44 truncate text-xs">{activePickerLabel}</span>
        </Picker>
      )}
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <Input
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={t('Search output…')}
          aria-label={t('Search terminal output')}
        />
        {query && (
          <Button
            variant="icon"
            aria-label={t('Clear filter')}
            title={t('Clear filter')}
            onClick={() => onQueryChange('')}
          >
            <X aria-hidden="true" />
          </Button>
        )}
      </div>
    </div>
  )
}

export function SandboxTerminalStream({
  chunks,
  latestRunId,
  threadRunning,
}: {
  chunks: Detail['chunks']
  latestRunId: string
  threadRunning: boolean
}) {
  const { t } = useTranslation('inspector')
  const [selectedId, setSelectedId] = useState('all')
  const [query, setQuery] = useState('')
  const [prevRunId, setPrevRunId] = useState(latestRunId)
  if (latestRunId !== prevRunId) {
    setPrevRunId(latestRunId)
    setSelectedId('all')
    setQuery('')
  }
  const [followTail, setFollowTail] = useState(true)
  const viewportRef = useRef<HTMLDivElement>(null)
  const copyFeedback = useCopyFeedback()

  const entries = useMemo(
    () => extractShellCommands(chunks, threadRunning ? latestRunId : undefined),
    [chunks, threadRunning, latestRunId],
  )
  const activeSelectedId =
    selectedId === 'all' || entries.some((entry) => entry.id === selectedId) ? selectedId : 'all'
  const filtered = useMemo(
    () => filterShellCommands(entries, { selectedId: activeSelectedId, query }),
    [entries, activeSelectedId, query],
  )
  const runningCount = entries.filter((entry) => entry.status === 'running').length
  const copyText = useMemo(() => formatShellOutputForCopy(filtered), [filtered])
  const streamSignature = filtered
    .map((entry) => `${entry.id}:${entry.output.length}:${entry.status}:${entry.preliminary ? 1 : 0}`)
    .join('|')

  useEffect(() => {
    if (!followTail) return
    const el = viewportRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [followTail, streamSignature])

  function handleScroll() {
    const el = viewportRef.current
    if (!el) return
    const gap = el.scrollHeight - el.scrollTop - el.clientHeight
    if (gap > 24 && followTail) setFollowTail(false)
    else if (gap <= 8 && !followTail) setFollowTail(true)
  }

  return (
    <section data-slot="sandbox-terminal" className="flex flex-col gap-2 border-t pt-3">
      <TerminalHeader
        count={entries.length}
        runningCount={runningCount}
        followTail={followTail}
        onToggleFollow={() => setFollowTail((prev) => !prev)}
        copyText={copyText}
        copyState={copyFeedback.state}
        copyStatusText={copyFeedback.statusText}
        onCopy={() => void copyFeedback.copy(copyText)}
      />
      {entries.length > 0 && (
        <TerminalFilters
          entries={entries}
          selectedId={activeSelectedId}
          onSelectId={setSelectedId}
          query={query}
          onQueryChange={setQuery}
        />
      )}
      {entries.length === 0 ? (
        <p
          data-slot="sandbox-terminal-empty"
          className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground"
        >
          {t('No shell commands yet')}
        </p>
      ) : filtered.length === 0 ? (
        <p
          data-slot="sandbox-terminal-no-match"
          className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground"
        >
          {t('No matching output')}
        </p>
      ) : (
        <div
          ref={viewportRef}
          onScroll={handleScroll}
          data-slot="sandbox-terminal-stream"
          data-follow={followTail ? 'true' : 'false'}
          className="capy-scroll flex max-h-80 flex-col gap-2 overflow-auto rounded-lg border bg-muted/40 p-2"
        >
          {filtered.map((entry) => (
            <ShellCommandBlock key={entry.id} entry={entry} query={query} />
          ))}
        </div>
      )}
    </section>
  )
}
