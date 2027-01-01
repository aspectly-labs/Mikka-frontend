import type { UseTranslationResponse } from 'react-i18next'
import {
  ApiError,
  loadComposerApi,
  type Bot,
  type FileMentionTarget,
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

// Only explicitly supported Mikka host commands pass through; /new, /side, /stop, /clear are owned by appendQuickActions.
const PASSTHROUGH_HOST_COMMANDS = new Set(['plan', 'goal'])

export function isSupportedSlashCommand(command: Command): boolean {
  const key = command.name.trim().toLowerCase()
  if (!key) return false
  if (command._meta.source === 'mikka') return PASSTHROUGH_HOST_COMMANDS.has(key)
  return true
}

const REMOTE_MENTION_TYPES: readonly MentionSearchType[] = ['thread', 'task', 'pr']

function encodeMentionValue(kind: StructuredMentionKind, id: string): string {
  return `${kind}:${id}`
}

export function decodeMentionChoice(choice: Pick<ComposerTriggerChoice, 'value' | 'label' | 'kind'>): {
  kind: StructuredMentionKind
  id: string
  label: string
} {
  const kind = (choice.kind as StructuredMentionKind | undefined) ?? 'bot'
  const prefix = `${kind}:`
  const id = choice.value.startsWith(prefix) ? choice.value.slice(prefix.length) : choice.value
  return { kind, id, label: choice.label }
}

function groupLabel(t: Translate, kind: StructuredMentionKind): string {
  if (kind === 'bot') return t('Bots')
  if (kind === 'file') return t('Files')
  if (kind === 'thread') return t('Threads')
  if (kind === 'task') return t('Tasks')
  return t('Pull requests')
}

function matchesQuery(query: string, ...fields: (string | null | undefined)[]): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return fields.some((field) => field?.toLowerCase().includes(needle))
}

function mentionItemToChoice(t: Translate, item: MentionSearchItem): ComposerTriggerChoice | null {
  const label = (item.title ?? item.id).trim()
  if (!label) return null
  return {
    value: encodeMentionValue(item.type, item.id),
    label,
    description: item.detail ?? undefined,
    group: groupLabel(t, item.type),
    kind: item.type,
    keywords: [item.id, item.detail ?? ''].filter(Boolean),
  }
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
  const pushUnique = (choice: ComposerTriggerChoice | null) => {
    if (!choice || seen.has(choice.value)) return
    seen.add(choice.value)
    out.push(choice)
  }

  for (const bot of bots ?? []) {
    if (!matchesQuery(query, bot.name, bot.factoryName)) continue
    pushUnique({
      value: encodeMentionValue('bot', bot.id),
      label: bot.name,
      description: bot.factoryName && bot.factoryName !== bot.name ? bot.factoryName : undefined,
      group: groupLabel(t, 'bot'),
      kind: 'bot',
      keywords: [bot.id, bot.factoryName ?? ''].filter(Boolean),
    })
  }

  for (const filePath of threadFiles ?? []) {
    if (!matchesQuery(query, filePath)) continue
    pushUnique({
      value: encodeMentionValue('file', filePath),
      label: filePath,
      group: groupLabel(t, 'file'),
      description: t('Steer only'),
      kind: 'file',
      keywords: [filePath],
    })
  }

  for (const item of remote) {
    if (item.type === 'file') continue
    pushUnique(mentionItemToChoice(t, item))
  }
  return out
}

export function createMentionLoader({
  t,
  workspaceId,
  bots,
  fileTarget,
}: {
  t: Translate
  workspaceId: string
  bots?: readonly Bot[]
  fileTarget?: FileMentionTarget
}): (query: string, signal: AbortSignal) => Promise<ComposerTriggerChoice[]> {
  return async (query: string, signal: AbortSignal) => {
    const { composerApi } = await loadComposerApi()
    if (signal.aborted) return []
    const [files, settled] = await Promise.all([
      fileTarget
        ? composerApi.workspaceFiles(fileTarget, query, signal).catch((error) => {
            // boundary-fallback: a worktree can stop while other mention sources remain available
            if (
              error instanceof ApiError &&
              [
                'workspace_not_found',
                'workspace_checkout_unavailable',
                'workspace_machine_unavailable',
                'workspace_unsupported',
              ].includes(error.code)
            )
              return []
            throw error
          })
        : undefined,
      Promise.allSettled(
        REMOTE_MENTION_TYPES.map((type) => composerApi.searchMentions(workspaceId, type, query, signal)),
      ),
    ])
    if (signal.aborted) return []
    const remote: MentionSearchItem[] = []
    for (const result of settled) {
      if (result.status === 'fulfilled') remote.push(...result.value.items)
    }
    return buildMentionChoices(t, bots, files, remote, query)
  }
}

export function parseQuickSlashSubmit(
  rawText: string,
  capabilities: ComposerSlashCapabilities,
): ComposerSlashAction | null {
  const trimmed = rawText.trim()
  if (!trimmed.startsWith('/')) return null
  const match = /^\/([A-Za-z0-9][A-Za-z0-9:_.-]*)(?:\s+([\s\S]*))?$/.exec(trimmed)
  if (!match) return null
  const name = match[1].toLowerCase()
  const args = (match[2] ?? '').trim()
  if (name === 'clear' && !args && capabilities.canClear) return { kind: 'clear' }
  if (name === 'new' && !args && capabilities.canNewThread) return { kind: 'new' }
  if (name === 'stop' && !args && capabilities.canStop) return { kind: 'stop' }
  if (name === 'compact' && capabilities.canCompact) {
    return { kind: 'compact', instructions: args || undefined }
  }
  if ((name === 'side' || name === 'btw') && args && capabilities.canSideQuestion) {
    return { kind: 'side', question: args }
  }
  return null
}

function appendQuickActions(
  t: Translate,
  capabilities: ComposerSlashCapabilities,
  add: (key: string, choice: ComposerTriggerChoice) => void,
) {
  if (capabilities.canCompact) {
    add('compact', {
      value: 'compact',
      label: 'compact',
      description: t('Compact thread context'),
      group: t('Quick actions'),
      kind: 'quick',
    })
  }
  if (capabilities.canSideQuestion) {
    add('side', {
      value: 'side',
      label: 'side',
      hint: '<question>',
      description: t('Ask a side question without interrupting'),
      group: t('Quick actions'),
      kind: 'quick',
      keywords: ['btw'],
    })
  }
  if (capabilities.canStop) {
    add('stop', {
      value: 'stop',
      label: 'stop',
      description: t('Stop the active thread'),
      group: t('Quick actions'),
      kind: 'quick-immediate',
    })
  }
  if (capabilities.canNewThread) {
    add('new', {
      value: 'new',
      label: 'new',
      description: t('Start a new thread'),
      group: t('Quick actions'),
      kind: 'quick-immediate',
    })
  }
  if (capabilities.canClear) {
    add('clear', {
      value: 'clear',
      label: 'clear',
      description: t('Clear composer draft'),
      group: t('Quick actions'),
      kind: 'quick-immediate',
    })
  }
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
    capabilities: ComposerSlashCapabilities
  },
): ComposerTriggerChoice[] {
  const out: ComposerTriggerChoice[] = []
  const seen = new Set<string>()
  const add = (key: string, choice: ComposerTriggerChoice) => {
    const normalized = key.toLowerCase()
    if (seen.has(normalized)) return
    seen.add(normalized)
    out.push(choice)
  }

  for (const command of commands ?? []) {
    if (!isSupportedSlashCommand(command)) continue
    const key = command.name.trim().toLowerCase()
    if (key === 'compact' && capabilities.canCompact) continue
    add(command.name, {
      value: command.name,
      label: command.name,
      description: key === 'compact' ? t('Compact thread context') : command.description || undefined,
      hint: command.input?.hint,
      group: command._meta.source === 'skill' ? t('Skills') : t('Commands'),
      kind: command._meta.source,
    })
  }

  // Append capability-gated frontend quick actions (/compact, /side, /stop, /new, /clear)
  // after backend pass-through commands; unsupported mikka host commands are filtered above.
  appendQuickActions(t, capabilities, add)

  for (const skill of skills ?? []) {
    if (!skill.enabled || !skill.slug.trim()) continue
    add(skill.slug, {
      value: skill.slug,
      label: skill.slug,
      description: skill.name !== skill.slug ? skill.name : undefined,
      group: t('Skills'),
      kind: 'skill',
      keywords: [skill.name, skill.slug],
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
