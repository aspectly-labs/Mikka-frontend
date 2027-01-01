import { useTranslation } from 'react-i18next'
import { useEffect, useState } from 'react'
import { api } from '@mikka/client'
import { useInfiniteQuery } from '@tanstack/react-query'
import { usePlanningSelection } from './schedule'
import { factoryDirectoryFilters, threadContexts, type ThreadContext } from './directoryProjection'
import { taskCommand, threadCommand } from './commandRegistryBuilders'
import { shortcutHint } from './usePersonalPreferences'
import { Button, CommandMenu, Kbd, KbdGroup, Modal } from '@mikka/ui'
import {
  AppWindow,
  Bot,
  Clock3,
  Cpu,
  CreditCard,
  FileDiff,
  Folder,
  GitPullRequest,
  Inbox,
  Keyboard,
  Link2,
  ListTodo,
  MessageSquare,
  MessagesSquare,
  Palette,
  PanelLeft,
  PanelRight,
  Plug,
  Settings,
  Square,
  SquarePen,
  SunMoon,
  Users,
  Workflow,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import { Notice, useDirectory } from './controls'
import {
  commandRegistry,
  filterCommands,
  groupCommands,
  type CommandIconId,
  type CommandItem,
  type CommandRegistryContext,
} from './commandRegistry'

const COMMAND_ICONS: Record<CommandIconId, LucideIcon> = {
  'new-thread': SquarePen,
  sidebar: PanelLeft,
  inspector: PanelRight,
  stop: Square,
  link: Link2,
  diff: FileDiff,
  theme: SunMoon,
  settings: Settings,
  inbox: Inbox,
  tasks: ListTodo,
  pulls: GitPullRequest,
  threads: MessagesSquare,
  automations: Clock3,
  environments: Folder,
  factory: Workflow,
  appearance: Palette,
  shortcuts: Keyboard,
  models: Cpu,
  billing: CreditCard,
  'skills-mcp': Wrench,
  integrations: Plug,
  members: Users,
  bots: Bot,
  workers: Cpu,
  bot: Bot,
  thread: MessageSquare,
  tab: AppWindow,
}

function CommandIcon({ id }: { id: CommandIconId }) {
  const Symbol = COMMAND_ICONS[id]
  return <Symbol aria-hidden="true" />
}

function toMenuSections(
  contexts: Map<string, ThreadContext>,
  sections: { id: string; label: string; items: CommandItem[] }[],
) {
  return sections.map((section) => ({
    id: section.id,
    label: section.label,
    items: section.items.map((item) => {
      const context = item.thread && contexts.get(item.thread.threadId)
      const shortcut = item.shortcut ? shortcutHint(item.shortcut) : undefined
      return {
        shortcut: shortcut?.aria,
        id: item.id,
        label: context ? item.label + ' · ' + context.label : item.label,
        content: (
          <>
            <CommandIcon id={item.icon} />
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {context ? (
              <span className="max-w-1/2 truncate text-xs text-secondary-foreground">{context.short}</span>
            ) : (
              item.subtitle && (
                <span className="shrink-0 text-xs text-secondary-foreground">{item.subtitle}</span>
              )
            )}
            {shortcut && (
              <span className="hidden shrink-0 pointer-coarse:hidden sm:flex">
                <KbdGroup keys={shortcut.labels} aria-hidden />
              </span>
            )}
          </>
        ),
      }
    }),
  }))
}

function useSearch(scope: string, workspace: string, q: string, botId?: string) {
  const [settled, setSettled] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setSettled(q), 200)
    return () => clearTimeout(timer)
  }, [q])
  const ready = !!q && settled === q
  const threads = useDirectory(
    scope,
    { botId, search: ready ? q : '', state: 'all', pullState: 'all' },
    ready,
  )
  // parseSearchQuery accepts a single CJK character or a positive task number.
  const eligible =
    [...q].length > 1 ||
    /^[1-9\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]$/u.test(q)
  const tasks = useInfiniteQuery({
    queryKey: [scope, 'tasks', 'search', botId, q],
    enabled: ready && eligible,
    gcTime: 0,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => api.searchTasks(workspace, q, pageParam, signal, botId),
    getNextPageParam: (page) => page.nextCursor,
  })
  const pending = !!q && (!ready || !threads.query.isFetchedAfterMount || tasks.isLoading)
  return { threads, tasks, ready, pending }
}

type PaletteProps = Omit<CommandRegistryContext, 'actions' | 'threads'> &
  CommandRegistryContext['actions'] & {
    workspace: string
    scope: string
    botId?: string
    close: () => void
  }

export function CommandPalette({
  workspace,
  scope,
  botId,
  bots,
  tabs,
  shortcuts,
  dark,
  diffView,
  activeThread,
  close,
  ...actions
}: PaletteProps) {
  const { t } = useTranslation('shell')
  const [query, setQuery] = useState('')
  const trimmed = query.trim()
  const { threads, tasks, ready, pending } = useSearch(scope, workspace, trimmed, botId)
  const [, openTask] = usePlanningSelection('issue', botId ?? 'home')
  const { rows: directoryThreads } = useDirectory(scope, factoryDirectoryFilters(botId))
  const commands = commandRegistry({
    actions,
    shortcuts,
    dark,
    diffView,
    activeThread,
    botId,
    bots,
    tabs,
    threads: ready && threads.query.isError ? [] : directoryThreads.slice(0, 12),
  })
  const commandMap = new Map(filterCommands(commands, trimmed).map((item) => [item.id, item]))
  if (ready) {
    // Server matches can come from associated metadata rather than the displayed title.
    for (const row of threads.query.isFetchedAfterMount ? threads.rows : []) {
      const item = threadCommand(row, actions.openView)
      if (commandMap.has('tab:' + item.id)) continue
      commandMap.set(item.id, item)
    }
    if (tasks.isSuccess)
      for (const page of tasks.data.pages)
        for (const row of page.items) {
          const item = taskCommand(row, openTask)
          commandMap.set(item.id, item)
        }
  }
  const sources = [
    [t('Thread search failed'), t('Load more threads'), threads.query],
    [t('Task search failed'), t('Load more tasks'), tasks],
  ] as const
  const filtered = [...commandMap.values()]
  const sections = !trimmed
    ? groupCommands(filtered)
    : filtered.length
      ? [{ id: 'search', label: t('Search results'), items: filtered }]
      : []
  const menuSections = toMenuSections(
    threadContexts(
      filtered.flatMap((item) => item.thread ?? []),
      bots,
    ),
    sections,
  )

  return (
    <Modal title={t('Command palette')} closeLabel={t('Close')} close={close}>
      <div data-slot="command-palette" className="flex flex-col gap-3">
        <CommandMenu
          label={t('Search commands and pages')}
          placeholder={t('Search threads, tasks, actions, settings…')}
          query={query}
          onQueryChange={setQuery}
          sections={menuSections}
          empty={
            pending
              ? t('Searching…')
              : sources.some(([, , list]) => list.isError || list.hasNextPage)
                ? null
                : t('No matching commands, tasks or threads')
          }
          onSelect={(id) => {
            const selected = commandMap.get(id)
            if (!selected) return
            close()
            selected.run()
          }}
        />
        {ready &&
          sources.map(([label, more, list]) =>
            list.isError ? (
              <div key={label}>
                {label}
                <Notice error={list.error} retry={() => void list.refetch()} />
              </div>
            ) : (
              list.hasNextPage && (
                <Button key={label} disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>
                  {more}
                </Button>
              )
            ),
          )}
        <div className="hidden items-center justify-end border-t pt-2 text-xs text-muted-foreground sm:flex">
          <span>
            <Kbd>↑</Kbd> <Kbd>↓</Kbd> {t('Select')} · <Kbd>Enter</Kbd> {t('Open')} · <Kbd>Esc</Kbd>{' '}
            {t('Close')}
          </span>
        </div>
      </div>
    </Modal>
  )
}
