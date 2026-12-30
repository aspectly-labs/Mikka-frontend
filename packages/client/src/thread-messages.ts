import type { DataUIPart, TextUIPart } from 'ai'
import type { Message } from './contracts'
import type { Detail, ReportedDelivery } from './thread'

type Call = {
  id: string
  name: string
  status: 'recorded' | 'running' | 'completed' | 'error'
  startedAt: string
  completedAt?: string
}
export type MessagePart = TextUIPart | DataUIPart<{ tools: Call[] }>
type Item = Pick<Message, 'from' | 'text' | 'tools' | 'id' | 'modelLabel'> & {
  delivery?: ReportedDelivery
  documents?: Detail['chunks'][number]['documents']
  parts?: MessagePart[]
  foreman?: boolean
  childThreadId?: string
}

// Only the host-scoped call id joins inputs to results. Never carry raw tool
// arguments, output or hidden reasoning into a message or its detail pane.
function collectCall(calls: Map<string, Call>, event: Detail['chunks'][number], liveRun?: string) {
  const { type, toolName, toolCallId, preliminary } = event.chunk
  const failed = type === 'tool-output-error' || type === 'tool-input-error' || type === 'tool-output-denied'
  const complete = type === 'tool-output-available' && !preliminary
  const existing = toolCallId ? calls.get(toolCallId) : undefined
  let call = existing
  if (
    !call &&
    toolName?.trim() &&
    ['tool-input-start', 'tool-input-available', 'tool-input-error'].includes(type)
  ) {
    const id = toolCallId || 'recorded-' + calls.size
    const live = liveRun && toolCallId?.startsWith(liveRun + ':')
    call = { id, name: toolName.trim(), startedAt: event.at, status: live ? 'running' : 'recorded' }
    calls.set(id, call)
  }
  if (call && (failed || complete) && !call.completedAt) {
    call.status = failed ? 'error' : 'completed'
    call.completedAt = event.at
  }
  return existing ? undefined : call
}

function runOf(id?: string) {
  const colon = id?.indexOf(':')
  return colon && colon > 0 ? id?.slice(0, colon) : undefined
}

function foremanMessages(view: Detail) {
  const turns: { at: string; row: Item }[] = []
  for (const turn of view.foreman?.turns ?? []) {
    turns.push({ at: turn.at, row: { id: turn.id, from: 'person', text: turn.message, tools: [] } })
    if (turn.outcome === 'execution' && turn.childThreadId && turn.finishedAt) {
      turns.push({
        at: turn.finishedAt,
        row: {
          id: turn.id + ':work',
          childThreadId: turn.childThreadId,
          foreman: true,
          from: 'coordinator',
          text: '',
          tools: [],
        },
      })
    } else if (turn.response && turn.finishedAt)
      turns.push({
        at: turn.finishedAt,
        row: {
          id: turn.id + ':reply',
          foreman: true,
          from: 'coordinator',
          text: turn.response,
          tools: [],
          modelLabel: turn.modelLabel,
        },
      })
  }
  return turns
}

function appendTextBlock(
  blocks: Map<Item, Map<string | undefined, TextUIPart>>,
  row: Item,
  event: Detail['chunks'][number],
  liveRun?: string,
) {
  const { type, id, text, delta } = event.chunk
  const parts = blocks.get(row) ?? new Map<string | undefined, TextUIPart>()
  blocks.set(row, parts)
  const partId = type === 'text' && !id ? '#' + parts.size : id
  let part = parts.get(partId)
  if (!part) {
    part = { type: 'text', text: '' }
    parts.set(partId, part)
    const ordered = (row.parts ??= [])
    ordered.push(part)
  }
  const streaming =
    (type === 'text-delta' || type === 'data-plan-delta') &&
    !event.copied &&
    liveRun &&
    id?.startsWith(liveRun + ':')
  part.text = type === 'text' && id && text ? text : part.text + (delta ?? text ?? '')
  part.state = streaming ? 'streaming' : 'done'
}

// A proposed plan can differ from the finished item. Resolve after
// merging pages, even when the final text arrived in a later fetch.
function collectFinalizedIds(chunks: Detail['chunks']) {
  const finalized = new Set<string>()
  for (const { chunk, copied } of chunks) {
    if (
      !copied &&
      chunk.id &&
      (chunk.type === 'text' || chunk.type === 'text-delta' || chunk.type === 'text-end')
    )
      finalized.add(chunk.id)
  }
  return finalized
}

export function projectRunParts(
  view: Detail,
  runId: string,
): { parts: MessagePart[]; text: string; tools: string[] } {
  const prefix = runId + ':'
  const liveRun =
    !view.thread.stopping && view.thread.status === 'running' && view.thread.latestRunId === runId
      ? runId
      : undefined
  const scoped = view.chunks
    .filter(
      (event) =>
        !event.copied && (event.chunk.id?.startsWith(prefix) || event.chunk.toolCallId?.startsWith(prefix)),
    )
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  const finalized = collectFinalizedIds(scoped)
  const calls = new Map<string, Call>()
  const blocks = new Map<Item, Map<string | undefined, TextUIPart>>()
  const row: Item = { id: runId, from: 'coordinator', text: '', tools: [] }
  for (const event of scoped) {
    const { type, delta, text } = event.chunk
    const call = type.startsWith('tool-') ? collectCall(calls, event, liveRun) : undefined
    const draft = type === 'data-plan-delta' && Boolean(event.chunk.id && !finalized.has(event.chunk.id))
    const content = type === 'text-delta' || draft ? delta : type === 'text' ? text : undefined
    if (type === 'text-end') {
      const part = blocks.get(row)?.get(event.chunk.id)
      if (part) part.state = 'done'
    }
    if (call) {
      row.tools.push(call.name)
      const parts = (row.parts ??= [])
      const group = parts.at(-1)
      if (group?.type === 'data-tools') group.data.push(call)
      else parts.push({ type: 'data-tools', data: [call] })
    }
    if (content) appendTextBlock(blocks, row, event, liveRun)
  }
  const parts = (row.parts ?? []).filter((part) => part.type !== 'text' || part.text.trim())
  const textParts = blocks.get(row)
  const text = textParts
    ? [...textParts.values()]
        .map((part) => part.text)
        .filter((value) => value.trim())
        .join('\n\n')
    : ''
  return { parts, text, tools: row.tools }
}

export function threadMessages(view: Detail) {
  const models = new Map(view.thread.attempts?.map((attempt) => [attempt.runId, attempt.modelLabel]))
  // A fork keeps the original content under the child run's namespace.
  // Its calls, text streams and model attribution must stay separate.
  const calls = new Map<string, Call>()
  const copies = new Map<string, Call>()
  let copied: boolean | undefined
  const liveRun =
    !view.thread.stopping && view.thread.status === 'running'
      ? (view.thread.latestRunId ?? undefined)
      : undefined
  const rows: Item[] = []
  // IDs are scoped by the host to a run. A new part starts its own Markdown
  // document. Leading whitespace may be intentional code within the same part.
  const blocks = new Map<Item, Map<string | undefined, TextUIPart>>()
  if (view.thread.prompt)
    rows.push({ id: view.thread.threadId, from: 'person', text: view.thread.prompt, tools: [] })
  const turns = foremanMessages(view)
  const finalized = collectFinalizedIds(view.chunks)
  const events = [...turns, ...view.messages, ...view.chunks].sort(
    (a, b) => Date.parse(a.at) - Date.parse(b.at),
  )
  for (const event of events) {
    if ('row' in event) {
      rows.push(event.row)
      continue
    }
    if ('mine' in event) {
      rows.push({
        id: event.id,
        from: event.mine ? 'person' : 'event',
        text: event.mine ? event.text : event.author + ' · ' + event.text,
        tools: [],
      })
      continue
    }
    const { type, delta, text } = event.chunk
    const call = type.startsWith('tool-')
      ? event.copied
        ? collectCall(copies, event)
        : collectCall(calls, event, liveRun)
      : undefined
    const draft =
      type === 'data-plan-delta' && !event.copied && Boolean(event.chunk.id && !finalized.has(event.chunk.id))
    const content = type === 'text-delta' || draft ? delta : type === 'text' ? text : undefined
    if (type === 'text-end') {
      const last = rows.at(-1)
      const part = last && blocks.get(last)?.get(event.chunk.id)
      if (part) part.state = 'done'
    }
    if (call || content || event.delivery || event.documents?.length) {
      // A CLI can announce text, run tools and then submit a result. They
      // share a reply until a person, another run or a final receipt intervenes.
      let last = rows.at(-1)
      const id = event.chunk.id ?? call?.id
      const run = runOf(id) ?? event.delivery?.turnRunId
      const prior = runOf(last?.id)
      if (
        last?.from !== 'coordinator' ||
        last.foreman ||
        copied !== event.copied ||
        last.delivery ||
        last.documents ||
        (run && prior && run !== prior)
      ) {
        copied = event.copied
        last = {
          id,
          from: 'coordinator',
          text: '',
          tools: [],
          modelLabel: !copied && run ? models.get(run) : undefined,
        }
        rows.push(last)
      }
      if (call) {
        last.tools.push(call.name)
        // Only adjacent calls share a disclosure. Their results update the
        // existing cards without moving them across the assistant's prose.
        const parts = (last.parts ??= [])
        const group = parts.at(-1)
        if (group?.type === 'data-tools') group.data.push(call)
        else parts.push({ type: 'data-tools', data: [call] })
      }
      if (content) appendTextBlock(blocks, last, event, liveRun)
      if (event.delivery) last.delivery = event.delivery
      if (event.documents?.length) last.documents = event.documents
    }
  }
  for (const [row, parts] of blocks) {
    row.parts = row.parts?.filter((part) => part.type !== 'text' || part.text.trim())
    row.text = [...parts.values()]
      .map((part) => part.text)
      .filter((text) => text.trim())
      .join('\n\n')
  }
  return rows.filter(
    (row) =>
      row.from !== 'coordinator' ||
      row.text.trim() ||
      row.tools.length ||
      row.delivery ||
      row.documents ||
      row.childThreadId,
  )
}
