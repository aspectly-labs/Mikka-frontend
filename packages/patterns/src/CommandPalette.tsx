import { useMemo, useState } from 'react'
import type { Bot as BotRecord, ThreadRow } from '@mikka/client'
import { CommandMenu, Modal } from '@mikka/ui'
import {
  AppWindow,
  Bot,
  Clock3,
  Cpu,
  CreditCard,
  Folder,
  GitPullRequest,
  Inbox,
  Keyboard,
  ListTodo,
  MessageSquare,
  MessagesSquare,
  Palette,
  PanelLeft,
  Plug,
  Settings,
  SquarePen,
  SunMoon,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import { useDirectory, type ShortcutAction } from './controls'
import {
  commandRegistry,
  filterCommands,
  groupCommands,
  type CommandIconId,
  type CommandItem,
  type CommandSettingsSectionId,
} from './commandRegistry'

const COMMAND_ICONS: Record<CommandIconId, LucideIcon> = {
  'new-thread': SquarePen,
  sidebar: PanelLeft,
  theme: SunMoon,
  settings: Settings,
  inbox: Inbox,
  tasks: ListTodo,
  pulls: GitPullRequest,
  threads: MessagesSquare,
  automations: Clock3,
  environments: Folder,
  appearance: Palette,
  shortcuts: Keyboard,
  models: Cpu,
  billing: CreditCard,
  'skills-mcp': Wrench,
  integrations: Plug,
  members: Users,
  bots: Bot,
  bot: Bot,
  thread: MessageSquare,
  tab: AppWindow,
}

function CommandIcon({ id }: { id: CommandIconId }) {
  const Symbol = COMMAND_ICONS[id]
  return <Symbol aria-hidden="true" />
}

function toMenuSections(sections: { id: string; label: string; items: CommandItem[] }[]) {
  return sections.map((section) => ({
    id: section.id,
    label: section.label,
    items: section.items.map((item) => ({
      id: item.id,
      label: item.label,
      content: (
        <>
          <CommandIcon id={item.icon} />
          <span className="min-w-0 flex-1 truncate">{item.label}</span>
          {item.subtitle && (
            <span className="shrink-0 text-xs text-secondary-foreground">{item.subtitle}</span>
          )}
          {item.shortcut && (
            <kbd className="hidden shrink-0 rounded border bg-background px-1.5 py-0.5 text-xs font-sans text-foreground pointer-coarse:hidden sm:inline-flex">
              {item.shortcut}
            </kbd>
          )}
        </>
      ),
    })),
  }))
}

export function CommandPalette({
  scope,
  bots,
  tabs,
  shortcuts,
  dark,
  close,
  createThread,
  toggleSidebar,
  toggleTheme,
  openSettings,
  openView,
  openSettingsSection,
  openThread,
}: {
  scope: string
  bots: Pick<BotRecord, 'id' | 'name' | 'coordinator'>[]
  tabs: { id: string; label: string }[]
  shortcuts: Partial<Record<ShortcutAction, string>>
  dark: boolean
  close: () => void
  createThread: () => void
  toggleSidebar: () => void
  toggleTheme: () => void
  openSettings: () => void
  openView: (view: string) => void
  openSettingsSection: (section: CommandSettingsSectionId) => void
  openThread: (row: ThreadRow) => void
}) {
  const [query, setQuery] = useState('')
  const directory = useDirectory(scope)
  const directoryThreads = useMemo(
    () => (directory.error ? [] : (directory.data?.pages.flatMap((page) => page.items) ?? [])),
    [directory.error, directory.data],
  )
  const threadLookup = useMemo(
    () => new Map(directoryThreads.map((row) => [row.directoryId, row])),
    [directoryThreads],
  )

  const allCommands = useMemo(
    () =>
      commandRegistry({
        actions: {
          createThread,
          toggleSidebar,
          toggleTheme,
          openSettings,
          openView,
          openSettingsSection,
          openThread: (ref) => {
            const full = threadLookup.get(ref.directoryId)
            if (full) openThread(full)
            else if (ref.threadId) openView('thread:' + ref.threadId)
          },
        },
        shortcuts,
        dark,
        bots,
        tabs,
        threads: directoryThreads.slice(0, 12),
      }),
    [
      createThread,
      toggleSidebar,
      toggleTheme,
      openSettings,
      openView,
      openSettingsSection,
      openThread,
      threadLookup,
      shortcuts,
      dark,
      bots,
      tabs,
      directoryThreads,
    ],
  )

  const commandMap = useMemo(() => new Map(allCommands.map((item) => [item.id, item])), [allCommands])
  const trimmed = query.trim()
  const filtered = useMemo(() => filterCommands(allCommands, trimmed), [allCommands, trimmed])
  const sections = useMemo(() => {
    if (!trimmed) return groupCommands(filtered)
    return filtered.length ? [{ id: 'search', label: '匹配结果', items: filtered }] : []
  }, [filtered, trimmed])
  const menuSections = useMemo(() => toMenuSections(sections), [sections])

  return (
    <Modal title="命令面板" close={close}>
      <div data-slot="command-palette" className="flex flex-col gap-3">
        <CommandMenu
          label="搜索命令与页面"
          placeholder="搜索命令、设置项或线程…"
          query={query}
          onQueryChange={setQuery}
          sections={menuSections}
          empty="未找到匹配的命令或线程"
          onSelect={(id) => {
            const selected = commandMap.get(id)
            if (!selected) return
            close()
            selected.run()
          }}
        />
        <div className="hidden items-center justify-between border-t pt-2 text-xs text-muted-foreground sm:flex">
          <span>↑↓ 选择 · Enter 执行 · Esc 关闭</span>
          <span>{filtered.length} 项</span>
        </div>
      </div>
    </Modal>
  )
}
