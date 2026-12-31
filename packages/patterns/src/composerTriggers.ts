import type { UseTranslationResponse } from 'react-i18next'
import {
  loadComposerApi,
  type Bot,
  type Command,
  type InstalledSkill,
  type MentionSearchItem,
  type MentionSearchType,
  type Schedule,
  type StructuredMentionKind,
} from '@mikka/client'

type Translate = UseTranslationResponse<'threads', undefined>['t']

export type ComposerTriggerChoice = {
  value: string
  label: string
  description?: string
  hint?: string
  group?: string
  kind?: string
  keywords?: string[]
}

export type ComposerSlashCapabilities = {
  canCompact?: boolean
  canSideQuestion?: boolean
  canNewThread?: boolean
  canStop?: boolean
  canClear?: boolean
}

export type ComposerSlashAction =
  | { kind: 'compact'; instructions?: string }
  | { kind: 'side'; question: string }
  | { kind: 'new' }
  | { kind: 'stop' }
  | { kind: 'clear' }
  | { kind: 'automation'; schedule: Schedule }

const REMOTE_MENTION_TYPES: readonly Exclude<MentionSearchType, 'bot'>[] = ['file', 'thread', 'task', 'pr']

function matchesQuery(query: string, ...fields: (string | null | undefined)[]): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return fields.some((field) => field?.toLowerCase().includes(q))
}

function encodeMentionValue(kind: StructuredMentionKind, id: string): string {
  return kind === 'bot' ? id : `${kind}:${id}`
}

export function decodeMentionChoice(choice: ComposerTriggerChoice): {
  kind: StructuredMentionKind
  id: string
  label: string
} {
  const kind = (choice.kind as StructuredMentionKind | undefined) ?? 'bot'
  const prefix = `${kind}:`
  const id = choice.value.startsWith(prefix) ? choice.value.slice(prefix.length) : choice.value
  return { kind, id, label: choice.label }
}

export function buildMentionChoices(
  t: Translate,
  bots: readonly Bot[] | undefined,
  threadFiles: readonly string[] | undefined,
  remote: readonly MentionSearchItem[],
  query: string,
): ComposerTriggerChoice[] {
  const out: ComposerTriggerChoice[] = []
  const seen = new Set<string>()
  const push = (item: ComposerTriggerChoice) => {
    if (seen.has(item.value)) return
    seen.add(item.value)
    out.push(item)
  }

  for (const bot of bots ?? []) {
    if (!matchesQuery(query, bot.name, bot.factoryName)) continue
    push({
      value: encodeMentionValue('bot', bot.id),
      label: bot.name,
      description: bot.factoryName ?? undefined,
      group: t('Bots'),
      kind: 'bot',
    })
  }

  for (const path of threadFiles ?? []) {
    if (!matchesQuery(query, path)) continue
    push({
      value: encodeMentionValue('file', path),
      label: path,
      group: t('Files'),
      kind: 'file',
    })
  }

  const groupLabels: Record<Exclude<MentionSearchType, 'bot'>, string> = {
    file: t('Files'),
    thread: t('Threads'),
    task: t('Tasks'),
    pr: t('Pull requests'),
  }

  for (const item of remote) {
    if (item.type === 'bot') continue
    const label = item.title?.trim() || item.id
    push({
      value: encodeMentionValue(item.type, item.id),
      label,
      description: item.detail ?? undefined,
      group: groupLabels[item.type],
      kind: item.type,
    })
  }

  return out
}

export function createMentionLoader({
  t,
  workspaceId,
  bots,
  threadFiles,
}: {
  t: Translate
  workspaceId: string
  bots?: readonly Bot[]
  threadFiles?: readonly string[]
}): (query: string, signal: AbortSignal) => Promise<ComposerTriggerChoice[]> {
  return async (query: string, signal: AbortSignal) => {
    const { composerApi } = await loadComposerApi()
    if (signal.aborted) return []
    const settled = await Promise.allSettled(
      REMOTE_MENTION_TYPES.map((type) => composerApi.searchMentions(workspaceId, type, query, signal)),
    )
    if (signal.aborted) return []
    const remote: MentionSearchItem[] = []
    for (const result of settled) {
      if (result.status === 'fulfilled') remote.push(...result.value.items)
    }
    return buildMentionChoices(t, bots, threadFiles, remote, query)
  }
}

function sourceGroupLabel(t: Translate, source: string): string {
  if (source === 'skill') return t('Skills')
  if (source === 'mikka') return t('Quick actions')
  return t('Commands')
}

export function buildSlashCommandChoices(
  t: Translate,
  {
    commands,
    skills,
    automations,
    capabilities,
  }: {
    commands?: readonly Command[]
    skills?: readonly InstalledSkill[]
    automations?: readonly Schedule[]
    capabilities?: ComposerSlashCapabilities
  },
): ComposerTriggerChoice[] {
  const out: ComposerTriggerChoice[] = []
  const claimed = new Set<string>()
  const claim = (choice: ComposerTriggerChoice) => {
    const key = choice.label.toLowerCase()
    if (!key || claimed.has(key)) return
    claimed.add(key)
    out.push(choice)
  }

  for (const cmd of commands ?? []) {
    claim({
      value: cmd.name,
      label: cmd.name,
      description: cmd.description || undefined,
      hint: cmd.input?.hint,
      group: sourceGroupLabel(t, cmd._meta.source),
      kind: cmd._meta.source,
    })
  }

  for (const skill of skills ?? []) {
    if (!skill.enabled || !skill.slug.trim()) continue
    claim({
      value: skill.slug.trim(),
      label: skill.slug.trim(),
      description: skill.name || undefined,
      group: t('Skills'),
      kind: 'skill',
      keywords: skill.name ? [skill.name] : undefined,
    })
  }

  if (capabilities?.canCompact) {
    claim({
      value: 'compact',
      label: 'compact',
      description: t('Compact conversation context'),
      hint: '[instructions]',
      group: t('Quick actions'),
      kind: 'quick',
    })
  }
  if (capabilities?.canSideQuestion) {
    claim({
      value: 'side',
      label: 'side',
      description: t('Ask a side question without interrupting'),
      hint: '<question>',
      group: t('Quick actions'),
      kind: 'quick',
      keywords: ['btw'],
    })
  }
  if (capabilities?.canStop) {
    claim({
      value: 'stop',
      label: 'stop',
      description: t('Stop the active thread'),
      group: t('Quick actions'),
      kind: 'quick-immediate',
    })
  }
  if (capabilities?.canNewThread) {
    claim({
      value: 'new',
      label: 'new',
      description: t('Start a new thread'),
      group: t('Quick actions'),
      kind: 'quick-immediate',
    })
  }
  if (capabilities?.canClear) {
    claim({
      value: 'clear',
      label: 'clear',
      description: t('Clear composer draft'),
      group: t('Quick actions'),
      kind: 'quick-immediate',
    })
  }

  for (const schedule of automations ?? []) {
    if (schedule.deleted || schedule.status === 'cancelled') continue
    const title = schedule.definition.title.trim()
    if (!title) continue
    out.push({
      value: `automation:${schedule.id}`,
      label: title,
      description: t('Run automation'),
      group: t('Automations'),
      kind: 'automation',
      keywords: [schedule.id, title],
    })
  }

  return out
}

export function parseQuickSlashSubmit(
  rawText: string,
  capabilities?: ComposerSlashCapabilities,
): ComposerSlashAction | null {
  const trimmed = rawText.trim()
  if (!trimmed.startsWith('/')) return null
  const match = /^\/([A-Za-z0-9][A-Za-z0-9:_.-]*)(?:\s+([\s\S]*))?$/.exec(trimmed)
  if (!match) return null
  const name = match[1].toLowerCase()
  const args = (match[2] ?? '').trim()
  if (name === 'clear' && !args && capabilities?.canClear) return { kind: 'clear' }
  if (name === 'new' && !args && capabilities?.canNewThread) return { kind: 'new' }
  if (name === 'stop' && !args && capabilities?.canStop) return { kind: 'stop' }
  if (name === 'compact' && capabilities?.canCompact) {
    return { kind: 'compact', instructions: args || undefined }
  }
  if ((name === 'side' || name === 'btw') && args && capabilities?.canSideQuestion) {
    return { kind: 'side', question: args }
  }
  return null
}
