import type { UseTranslationResponse } from 'react-i18next'
import {
  ApiError,
  describeError,
  loadComposerApi,
  type Bot,
  type FileMentionTarget,
  type Command,
  type InstalledSkill,
  type MentionSearchItem,
  type MentionSearchType,
  type RepoFileMentionItem,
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
  repositoryKey?: string
  path?: string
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
const WORKSPACE_FILES_UNAVAILABLE = new Set([
  'workspace_not_found',
  'workspace_checkout_unavailable',
  'workspace_machine_unavailable',
  'workspace_unsupported',
])

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

function encodeMentionValue(kind: StructuredMentionKind, id: string): string {
  return `${kind}:${id}`
}

export function decodeMentionChoice(
  choice: Pick<ComposerTriggerChoice, 'value' | 'label' | 'kind' | 'repositoryKey' | 'path'>,
): {
  kind: StructuredMentionKind
  id: string
  label: string
  repositoryKey?: string
  path?: string
} {
  const kind = (choice.kind as StructuredMentionKind | undefined) ?? 'bot'
  const prefix = `${kind}:`
  const id = choice.value.startsWith(prefix) ? choice.value.slice(prefix.length) : choice.value
  return {
    kind,
    id,
    label: choice.label,
    ...(choice.repositoryKey ? { repositoryKey: choice.repositoryKey } : {}),
    ...(choice.path ? { path: choice.path } : {}),
  }
}

const GROUP_LABELS = {
  bot: 'Bots',
  file: 'Files',
  thread: 'Threads',
  task: 'Tasks',
  pr: 'Pull requests',
} as const

function groupLabel(t: Translate, kind: StructuredMentionKind): string {
  return t(GROUP_LABELS[kind])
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

function appendFileChoices(
  t: Translate,
  threadFiles: readonly (string | RepoFileMentionItem)[] | undefined,
  query: string,
  multiRepo: boolean,
  pushUnique: (choice: ComposerTriggerChoice | null) => void,
) {
  if (!threadFiles?.length) return
  const showRepo =
    multiRepo ||
    new Set(threadFiles.map((item) => (typeof item === 'string' ? '' : item.repositoryKey)).filter(Boolean))
      .size > 1
  for (const entry of threadFiles) {
    if (typeof entry === 'string') {
      if (!matchesQuery(query, entry)) continue
      pushUnique({
        value: encodeMentionValue('file', entry),
        label: entry,
        group: groupLabel(t, 'file'),
        description: t('Steer only'),
        kind: 'file',
        keywords: [entry],
      })
      continue
    }
    const qualified = `${entry.repository}/${entry.path}`
    if (!matchesQuery(query, entry.path, entry.repository, qualified)) continue
    pushUnique({
      value: encodeMentionValue('file', entry.id),
      label: entry.path,
      description: showRepo ? entry.repository : undefined,
      group: groupLabel(t, 'file'),
      kind: 'file',
      repositoryKey: entry.repositoryKey,
      path: entry.path,
      keywords: [entry.path, entry.repository, qualified, entry.repositoryKey],
    })
  }
}

export function buildMentionChoices(
  t: Translate,
  bots: readonly Bot[] | undefined,
  threadFiles: readonly (string | RepoFileMentionItem)[] | undefined,
  remote: readonly MentionSearchItem[],
  query: string,
  multiRepo = false,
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

  appendFileChoices(t, threadFiles, query, multiRepo, pushUnique)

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
  onError,
}: {
  t: Translate
  workspaceId: string
  bots?: readonly Bot[]
  fileTarget?: FileMentionTarget
  onError?: (message: string | undefined) => void
}): (query: string, signal: AbortSignal) => Promise<ComposerTriggerChoice[]> {
  let reportedError = false
  return async (query: string, signal: AbortSignal) => {
    const { composerApi } = await loadComposerApi()
    if (signal.aborted) return []
    const [fileResult, ...remoteResults] = await Promise.allSettled([
      fileTarget?.kind === 'live'
        ? composerApi.workspaceFiles(fileTarget, query, signal)
        : fileTarget?.kind === 'repo'
          ? composerApi.searchRepositoryFiles(fileTarget, query, signal).then((res) => res.items)
          : Promise.resolve(undefined),
      ...REMOTE_MENTION_TYPES.map((type) => composerApi.searchMentions(workspaceId, type, query, signal)),
    ])
    if (signal.aborted) return []
    let lookupError: unknown
    let files: (string | RepoFileMentionItem)[] | undefined
    if (fileResult.status === 'fulfilled') {
      files = fileResult.value
    } else if (
      !(
        fileTarget?.kind === 'live' &&
        fileResult.reason instanceof ApiError &&
        WORKSPACE_FILES_UNAVAILABLE.has(fileResult.reason.code)
      ) &&
      !isAbortError(fileResult.reason)
    ) {
      lookupError = fileResult.reason
    }
    const remote: MentionSearchItem[] = []
    for (const result of remoteResults) {
      if (result.status === 'fulfilled') remote.push(...result.value.items)
      else if (!lookupError && !isAbortError(result.reason)) lookupError = result.reason
    }
    if (lookupError) {
      reportedError = true
      onError?.(describeError(lookupError))
    } else if (reportedError) {
      reportedError = false
      onError?.(undefined)
    }
    const multiRepo = fileTarget?.kind === 'repo' && (fileTarget.repositoryKeys?.length ?? 0) > 1
    return buildMentionChoices(t, bots, files, remote, query, multiRepo)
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

const QUICK_ACTIONS = [
  ['canCompact', 'compact', 'Compact thread context', 'quick', undefined, undefined],
  ['canSideQuestion', 'side', 'Ask a side question without interrupting', 'quick', '<question>', ['btw']],
  ['canStop', 'stop', 'Stop the active thread', 'quick-immediate', undefined, undefined],
  ['canNewThread', 'new', 'Start a new thread', 'quick-immediate', undefined, undefined],
  ['canClear', 'clear', 'Clear composer draft', 'quick-immediate', undefined, undefined],
] as const

function appendQuickActions(
  t: Translate,
  capabilities: ComposerSlashCapabilities,
  add: (key: string, choice: ComposerTriggerChoice) => void,
) {
  const group = t('Quick actions')
  for (const [cap, name, desc, kind, hint, keywords] of QUICK_ACTIONS) {
    if (!capabilities[cap]) continue
    add(name, {
      value: name,
      label: name,
      hint,
      description: t(desc),
      group,
      kind,
      keywords: keywords ? [...keywords] : undefined,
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
    if (schedule.code_review || schedule.deleted || schedule.status === 'cancelled') continue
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
