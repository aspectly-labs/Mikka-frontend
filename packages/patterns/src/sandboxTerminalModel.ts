import type { Detail } from '@mikka/client'

const SHELL_TOOL_NAMES = new Set([
  'bash',
  'shell',
  'execute',
  'exec_command',
  'execute_command',
  'local_shell',
  'run_command',
  'terminal',
])

const ESC = '\u001B'
const BEL = '\u0007'
const ANSI_OSC_RE = new RegExp(`${ESC}\\][^${BEL}${ESC}]*(?:${BEL}|${ESC}\\\\)`, 'g')
const ANSI_DCS_RE = new RegExp(`${ESC}[PX^_][\\s\\S]*?${ESC}\\\\`, 'g')
const ANSI_CSI_RE = new RegExp(`${ESC}\\[[0-?]*[ -/]*[@-~]`, 'g')
const ANSI_SINGLE_RE = new RegExp(`${ESC}[@-Z\\\\-_]`, 'g')

export type ShellCommandStatus = 'running' | 'completed' | 'error' | 'recorded'

export type ShellCommandEntry = {
  id: string
  toolName: string
  command: string
  status: ShellCommandStatus
  preliminary: boolean
  output: string
  outputTruncated: boolean
  exitCode: number | null
  startedAt: string
  completedAt?: string
  durationMs?: number
}

export function isShellToolName(name: string | undefined): boolean {
  return Boolean(name && SHELL_TOOL_NAMES.has(name.trim().toLowerCase()))
}

export function stripAnsi(raw: string): string {
  if (!raw) return ''
  const cleaned = raw
    .replace(ANSI_OSC_RE, '')
    .replace(ANSI_DCS_RE, '')
    .replace(ANSI_CSI_RE, '')
    .replace(ANSI_SINGLE_RE, '')
    .replace(/\r\n/g, '\n')
  if (!cleaned.includes('\r')) return cleaned
  return cleaned
    .split('\n')
    .map((line) => {
      if (!line.includes('\r')) return line
      const segments = line.split('\r')
      for (let i = segments.length - 1; i >= 0; i--) {
        if (segments[i].length > 0) return segments[i]
      }
      return ''
    })
    .join('\n')
}

function extractCommandText(input: unknown, fallbackName: string): string {
  if (typeof input === 'string' && input.trim()) return input.trim()
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    const rec = input as Record<string, unknown>
    for (const key of ['command', 'cmd']) {
      const value = rec[key]
      if (typeof value === 'string' && value.trim()) return value.trim()
      if (Array.isArray(value)) {
        const joined = value
          .filter((part): part is string => typeof part === 'string')
          .join(' ')
          .trim()
        if (joined) return joined
      }
    }
  }
  return fallbackName
}

function extractOutputAndExit(
  output: unknown,
  errorText: string | undefined,
): { text: string; exitCode: number | null } {
  let exitCode: number | null = null
  let text = ''
  if (typeof output === 'string') {
    text = stripAnsi(output)
  } else if (output && typeof output === 'object' && !Array.isArray(output)) {
    const rec = output as Record<string, unknown>
    if (typeof rec.exitCode === 'number' && Number.isInteger(rec.exitCode)) {
      exitCode = rec.exitCode
    }
    if (typeof rec.output === 'string') {
      text = stripAnsi(rec.output)
    } else if (typeof rec.stdout === 'string' || typeof rec.stderr === 'string') {
      const parts = [rec.stdout, rec.stderr].filter((v): v is string => typeof v === 'string' && v.length > 0)
      text = stripAnsi(parts.join('\n'))
    } else {
      try {
        text = stripAnsi(JSON.stringify(output, null, 2) ?? '')
      } catch {
        // boundary-fallback: arbitrary tool output objects may contain circular references or BigInt
        text = stripAnsi(String(output))
      }
    }
  }
  if (errorText) {
    const cleanErr = stripAnsi(errorText)
    text = text ? `${text}\n${cleanErr}` : cleanErr
  }
  return { text, exitCode }
}

function applyShellChunk(entry: ShellCommandEntry, event: Detail['chunks'][number]): void {
  const { type, input, output, errorText, preliminary, toolDurationMs, outputTruncated } = event.chunk
  if (input !== undefined) {
    entry.command = extractCommandText(input, entry.toolName)
  }
  const isPreliminary = type === 'tool-output-available' && preliminary === true
  const isSettled = entry.status === 'completed' || entry.status === 'error'
  if (isPreliminary && isSettled) return
  if (output !== undefined || errorText) {
    const parsed = extractOutputAndExit(output, errorText)
    entry.output = parsed.text
    if (parsed.exitCode !== null) entry.exitCode = parsed.exitCode
  }
  if (outputTruncated === true) entry.outputTruncated = true
  else if (type === 'tool-output-available' && !isPreliminary && outputTruncated === false) {
    entry.outputTruncated = false
  }
  if (typeof toolDurationMs === 'number' && Number.isFinite(toolDurationMs) && toolDurationMs >= 0) {
    entry.durationMs = toolDurationMs
  }
  if (isPreliminary) {
    entry.preliminary = true
    return
  }
  const complete = type === 'tool-output-available' && !preliminary
  const failed =
    type === 'tool-output-error' ||
    type === 'tool-input-error' ||
    type === 'tool-output-denied' ||
    (complete && entry.exitCode !== null && entry.exitCode !== 0)
  if (complete || failed) {
    entry.preliminary = false
    entry.status = failed ? 'error' : 'completed'
    entry.completedAt = event.at
  }
}

export function extractShellCommands(chunks: Detail['chunks'], liveRunId?: string): ShellCommandEntry[] {
  const entries = new Map<string, ShellCommandEntry>()
  const ordered: ShellCommandEntry[] = []
  const sorted = [...chunks]
    .filter((event) => !event.copied && event.chunk.type.startsWith('tool-'))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))

  for (const event of sorted) {
    const { type, toolName, toolCallId } = event.chunk
    let entry = toolCallId ? entries.get(toolCallId) : undefined
    if (
      !entry &&
      isShellToolName(toolName) &&
      (type === 'tool-input-start' || type === 'tool-input-available' || type === 'tool-input-error')
    ) {
      const id = toolCallId || 'shell-' + ordered.length
      const name = toolName!.trim()
      const isLive = Boolean(liveRunId && toolCallId?.startsWith(liveRunId + ':'))
      entry = {
        id,
        toolName: name,
        command: extractCommandText(event.chunk.input, name),
        status: isLive ? 'running' : 'recorded',
        preliminary: false,
        output: '',
        outputTruncated: false,
        exitCode: null,
        startedAt: event.at,
      }
      entries.set(id, entry)
      ordered.push(entry)
    }
    if (entry) applyShellChunk(entry, event)
  }
  return ordered
}

export function filterShellCommands(
  entries: readonly ShellCommandEntry[],
  { selectedId, query }: { selectedId: string; query: string },
): ShellCommandEntry[] {
  const scoped = selectedId === 'all' ? entries : entries.filter((entry) => entry.id === selectedId)
  const trimmed = query.trim().toLowerCase()
  if (!trimmed) return [...scoped]
  return scoped.filter(
    (entry) => entry.command.toLowerCase().includes(trimmed) || entry.output.toLowerCase().includes(trimmed),
  )
}

export type HighlightPart = { text: string; match: boolean }

export function splitHighlightParts(text: string, query: string): HighlightPart[] {
  const trimmed = query.trim()
  if (!trimmed || !text) return [{ text, match: false }]
  const lowerText = text.toLowerCase()
  const lowerQuery = trimmed.toLowerCase()
  const parts: HighlightPart[] = []
  let cursor = 0
  while (cursor < text.length) {
    const idx = lowerText.indexOf(lowerQuery, cursor)
    if (idx < 0) {
      parts.push({ text: text.slice(cursor), match: false })
      break
    }
    if (idx > cursor) parts.push({ text: text.slice(cursor, idx), match: false })
    parts.push({ text: text.slice(idx, idx + trimmed.length), match: true })
    cursor = idx + trimmed.length
  }
  return parts
}

export function formatShellOutputForCopy(entries: readonly ShellCommandEntry[]): string {
  return entries
    .map((entry) => (entry.output ? `$ ${entry.command}\n${entry.output}` : `$ ${entry.command}`))
    .join('\n\n')
}
