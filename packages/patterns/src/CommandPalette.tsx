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
} from 'lucide-react'
import { useDirectory, type ShortcutAction } from './controls'
import {
  commandRegistry,
  filterCommands,
  groupCommands,
  type CommandIconId,
  type CommandSettingsSectionId,
} from './commandRegistry'

export function isImeComposingKey(event: {
  isComposing?: boolean
  keyCode?: number
  defaultPrevented?: boolean
  repeat?: boolean
  shiftKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
}): boolean {
  return Boolean(
    event.defaultPrevented ||
    event.isComposing ||
    event.keyCode === 229 ||
    event.repeat ||
    event.shiftKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey,
  )
}

function CommandIcon({ id }: { id: CommandIconId }) {
  switch (id) {
    case 'new-thread':
      return <SquarePen aria-hidden="true" />
    case 'sidebar':
      return <PanelLeft aria-hidden="true" />
    case 'theme':
      return <SunMoon aria-hidden="true" />
    case 'settings':
      return <Settings aria-hidden="true" />
    case 'inbox':
      return <Inbox aria-hidden="true" />
    case 'tasks':
      return <ListTodo aria-hidden="true" />
    case 'pulls':
      return <GitPullRequest aria-hidden="true" />
    case 'threads':
      return <MessagesSquare aria-hidden="true" />
    case 'automations':
      return <Clock3 aria-hidden="true" />
    case 'environments':
      return <Folder aria-hidden="true" />
    case 'appearance':
      return <Palette aria-hidden="true" />
    case 'shortcuts':
      return <Keyboard aria-hidden="true" />
    case 'models':
      return <Cpu aria-hidden="true" />
    case 'billing':
      return <CreditCard aria-hidden="true" />
    case 'skills-mcp':
      return <Wrench aria-hidden="true" />
    case 'integrations':
      return <Plug aria-hidden="true" />
    case 'members':
      return <Users aria-hidden="true" />
    case 'bots':
    case 'bot':
      return <Bot aria-hidden="true" />
    case 'thread':
      return <MessageSquare aria-hidden="true" />
    case 'tab':
      return <AppWindow aria-hidden="true" />
  }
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

  const menuSections = useMemo(
    () =>
      sections.map((section) => ({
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
      })),
    [sections],
  )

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
