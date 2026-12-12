import { useEffect, useLayoutEffect, useState, type ReactNode, type RefObject } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Bot, Environment } from '@mikka/client'
import { SplitView } from '@mikka/ui'
import { PanelRight } from 'lucide-react'
import { ContextPanel } from './ContextPanel'
import { Directory, EnvironmentList } from './Directory'
import { Icon, openView, type OpenView } from './controls'
import { WorkspaceTabBar } from './WorkspaceTabBar'

type Group = { tabs: string[]; active: string }
type Layout = { main: Group; side: Group; visible: boolean; focus: 'main' | 'side'; order?: string[] }

// The merged strip can interleave groups without moving the conversation or either tool picker.
function mergedTabs({ main, side, order }: Layout) {
  const tabs = [...main.tabs, ...side.tabs]
  if (!Array.isArray(order)) return tabs
  return [...new Set([...order.filter((id) => tabs.includes(id)), ...tabs])]
}

function restore(key: string, owner: string): Layout {
  function valid(group: Group, anchor: string) {
    return (
      Array.isArray(group.tabs) &&
      group.tabs.includes(group.active) &&
      new Set(group.tabs).size === group.tabs.length &&
      group.tabs.every(
        (id) =>
          typeof id === 'string' &&
          id !== owner &&
          (id === anchor ||
            (anchor === 'chat' && id === 'main-tools') ||
            /^(threads|pulls|environments|thread:[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12})$/i.test(id)),
      )
    )
  }
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (
      saved &&
      valid(saved.main, 'chat') &&
      saved.main.tabs.includes('chat') &&
      valid(saved.side, 'tools') &&
      typeof saved.visible === 'boolean' &&
      ['main', 'side'].includes(saved.focus) &&
      !saved.main.tabs.some((id: string) => saved.side.tabs.includes(id))
    )
      return saved
  } catch {
    // Use the initial layout if storage is unavailable or stale.
  }
  return {
    main: { tabs: ['chat'], active: 'chat' },
    side: { tabs: ['tools'], active: 'tools' },
    visible: matchMedia('(min-width: 1360px)').matches,
    focus: 'main',
  }
}

function usePeerTitle(scope: string, id: string) {
  useQuery({
    queryKey: [scope, 'thread', id.startsWith('thread:') ? id.slice(7) : undefined],
    enabled: false,
    notifyOnChangeProps: ['data', 'error'],
  })
}

export function ConversationPanes({
  scope,
  owner,
  bot,
  threadId,
  environments,
  narrow,
  selection,
  conversation,
  open,
  title,
  create,
}: {
  scope: string
  owner: string
  bot?: Bot
  threadId?: string
  environments: Environment[]
  narrow: boolean
  selection: RefObject<number>
  conversation: (key: string) => ReactNode
  open: OpenView
  title: (view: string) => string
  create: () => void
}) {
  const key = scope + ':panes:' + owner
  const [layout, setLayout] = useState(() => restore(key, owner))
  const [tabButtons] = useState(() => new Map<string, HTMLButtonElement>())
  const { main, side, visible, focus } = layout
  useLayoutEffect(
    () => () => {
      selection.current++
    },
    [layout, selection],
  )
  useEffect(() => {
    try {
      sessionStorage.setItem(key, JSON.stringify(layout))
    } catch {
      // Drafts and panels still work in memory.
    }
  }, [key, layout])
  const selectedSide = narrow && visible && focus === 'side'
  const selected = selectedSide ? side.active : main.active
  // Subscribe to the title loaded by ThreadScreen, including newly resolved historical rows.
  usePeerTitle(scope, main.active)
  usePeerTitle(scope, side.active)
  function name(id: string) {
    if (id === 'chat') return '聊天'
    if (id === 'main-tools') return '主区工具'
    if (id === 'tools') return '工具'
    return title(id)
  }
  function activate(group: 'main' | 'side', id: string) {
    const target = id === owner ? 'chat' : id
    const place = main.tabs.includes(target) ? 'main' : side.tabs.includes(target) ? 'side' : group
    const tabs = [...new Set([...layout[place].tabs, target])]
    setLayout({
      ...layout,
      [place]: { tabs, active: target },
      visible: visible || place === 'side',
      focus: place,
    })
  }
  function hide(reset = false) {
    if (!narrow) tabButtons.get(main.active)?.focus()
    setLayout({
      main,
      side: reset ? { tabs: ['tools'], active: 'tools' } : side,
      order: reset ? undefined : layout.order,
      visible: false,
      focus: 'main',
    })
  }
  function toggle() {
    if (visible) return hide()
    activate('side', side.active)
    if (!narrow)
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) tabButtons.get(side.active)?.focus()
      })
  }
  function strip(place: 'main' | 'side') {
    const group = layout[place]
    const merged = narrow && visible
    function replace(tabs: string[], active: string) {
      if (!merged) {
        // When sorting a desktop group, update just its slots in the merged strip.
        let index = 0
        const order = mergedTabs(layout)
          .filter((id) => !group.tabs.includes(id) || tabs.includes(id))
          .map((id) => (group.tabs.includes(id) ? tabs[index++] : id))
        setLayout({ ...layout, [place]: { tabs, active }, order, focus: place })
        return
      }
      function remaining(old: Group) {
        const kept = tabs.filter((tab) => old.tabs.includes(tab))
        const fallback = kept.includes(old.active) ? old.active : kept[0]
        return { tabs: kept, active: kept.includes(active) ? active : fallback }
      }
      const next = remaining(side)
      setLayout({
        order: tabs,
        main: remaining(main),
        side: next.tabs.length ? next : { tabs: ['tools'], active: 'tools' },
        visible: !!next.tabs.length,
        focus: next.tabs.includes(active) ? 'side' : 'main',
      })
    }
    return (
      <div className="flex items-center min-h-11 shrink-0 px-2 border-b">
        <WorkspaceTabBar
          shared={tabButtons}
          pane={place === 'main' ? '对话标签' : '侧栏标签'}
          tabs={merged ? mergedTabs(layout) : group.tabs}
          active={merged ? selected : group.active}
          anchor={place === 'main' ? 'chat' : undefined}
          onEmpty={place === 'side' ? () => hide(true) : undefined}
          replace={replace}
          select={(id) => activate(place, id)}
          title={name}
          add={() =>
            narrow || place === 'side' ? activate('side', 'tools') : activate('main', 'main-tools')
          }
        />
        {(narrow || !visible || place === 'side') && (
          <Icon label="线程上下文" pressed={visible} action={toggle}>
            <PanelRight />
          </Icon>
        )}
      </div>
    )
  }
  function resource(id: string, place: 'main' | 'side') {
    const choose = openView(selection, (view) => {
      if (view === 'new' || (id === 'pulls' && view !== owner)) void open(view)
      else activate(place, view)
    })
    if (id === 'tools' || id === 'main-tools')
      return (
        <ContextPanel
          scope={scope}
          bot={bot}
          threadId={threadId}
          environments={environments}
          open={choose}
          openPull={open}
          tabs={layout[place].tabs.filter((tab) => tab !== id).map((tab) => ({ id: tab, label: name(tab) }))}
          summary={place === 'side' || !visible || side.active !== 'tools' || narrow}
        />
      )
    if (id === 'environments')
      return (
        <div className="h-full overflow-y-auto px-4">
          <EnvironmentList environments={environments} create={create} />
        </div>
      )
    if (id.startsWith('thread:')) return conversation(id)
    return <Directory key={id} scope={scope} pulls={id === 'pulls'} open={choose} />
  }
  return (
    <SplitView
      primary="conversation"
      storageKey={key}
      detail={
        !narrow && visible ? (
          <div className="flex flex-col h-full">
            {strip('side')}
            <div className="flex-1 min-h-0 flex flex-col">{resource(side.active, 'side')}</div>
          </div>
        ) : undefined
      }
    >
      <div className="flex flex-col h-full">
        {strip('main')}
        <div className="flex-1 min-h-0 relative">
          <div className="flex flex-col h-full" inert={selected !== 'chat'} aria-hidden={selected !== 'chat'}>
            {conversation(owner)}
          </div>
          {selected !== 'chat' && (
            <div className="absolute inset-0 bg-background flex flex-col">
              {resource(selected, selectedSide ? 'side' : 'main')}
            </div>
          )}
        </div>
      </div>
    </SplitView>
  )
}
