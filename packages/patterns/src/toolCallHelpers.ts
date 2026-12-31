export function toEpochMs(value?: number | string | null): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value !== 'string') return undefined
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

export type ToolCallStatus = 'recorded' | 'running' | 'completed' | 'error'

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

export type ToolGroupSummary = {
  count: number
  runningCount: number
  errorCount: number
  isRunning: boolean
  hasError: boolean
  singleName: string | null
}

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
  // A batch can give start and finish the same persistence time. It carries no elapsed measurement.
  return end === undefined || end <= start ? undefined : end - start
}

export function computeGroupDurationMs(items: readonly ToolCallItem[], now = Date.now()): number | undefined {
  let minStart = Infinity
  let maxEnd = -Infinity
  let summed = 0
  let hasDuration = false
  for (const item of items) {
    const start = toEpochMs(item.startedAt)
    const end = item.status === 'running' ? now : toEpochMs(item.completedAt)
    if (start !== undefined && end !== undefined && end > start) {
      if (start < minStart) minStart = start
      if (end > maxEnd) maxEnd = end
    }
    if (item.durationMs !== undefined && Number.isFinite(item.durationMs)) {
      summed += Math.max(0, item.durationMs)
      hasDuration = true
    }
  }
  if (Number.isFinite(minStart) && Number.isFinite(maxEnd) && maxEnd > minStart) return maxEnd - minStart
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
  const next = /"|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g
  let start = 0
  function emit(kind: JsonTokenKind, end: number) {
    if (end > start) tokens.push({ kind, text: line.slice(start, end) })
    start = end
  }

  for (let match = next.exec(line); match; match = next.exec(line)) {
    emit('plain', match.index)
    if (match[0] !== '"') {
      emit(match[1] ? 'keyword' : 'number', next.lastIndex)
      continue
    }

    // Consume escaped pairs together. An unfinished string stays plain until its closing quote arrives.
    let end = next.lastIndex
    while (end < line.length && line[end] !== '"') end += line[end] === '\\' ? 2 : 1
    if (end >= line.length) break
    next.lastIndex = end + 1
    while (next.lastIndex < line.length && /\s/.test(line[next.lastIndex])) next.lastIndex++
    const key = line[next.lastIndex] === ':'
    emit(key ? 'key' : 'string', end + 1)
    if (key) emit('plain', ++next.lastIndex)
  }
  emit('plain', line.length)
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
      if (name) result.push({ id: `tool-${index}-${name}`, name, status: 'recorded' })
    } else if (entry.name.trim()) {
      result.push(entry)
    }
  }
  return result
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
