import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Bot, Environment } from '@mikka/client'
import { SplitView } from '@mikka/ui'
import { PanelRight } from 'lucide-react'
import { ContextPanel } from './ContextPanel'
import { EnvironmentList } from './EnvironmentList'
import { Icon, openView, type OpenView } from './controls'
import { WorkspaceTabBar } from './WorkspaceTabBar'

const Directory = lazy(() => import('./Directory').then((m) => ({ default: m.Directory })))

type Group = { tabs: string[]; active: string }
type Layout = { main: Group; side: Group; visible: boolean; focus: 'main' | 'side'; order: string[] }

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
    ) {
      const tabs = [...saved.main.tabs, ...saved.side.tabs]
      const order = [...new Set([...(Array.isArray(saved.order) ? saved.order : []), ...tabs])].filter((id) =>
        tabs.includes(id),
      )
      return { ...saved, order }
    }
  } catch {
    // boundary-fallback: browser sessionStorage may be blocked or contain corrupt layout JSON
  }
  return {
    main: { tabs: ['chat'], active: 'chat' },
    side: { tabs: ['tools'], active: 'tools' },
    visible: matchMedia('(min-width: 1360px)').matches,
    focus: 'main',
    order: ['chat', 'tools'],
  }
}

function weave(order: string[], owned: string[], next: string[]) {
  const queue = [...next]
  const woven = order.flatMap((id) => {
    if (!owned.includes(id)) return [id]
    const replacement = queue.shift()
    return replacement ? [replacement] : []
  })
  return [...woven, ...queue]
}

function insert(order: string[], target: string, owned: string[]) {
  const at = order.findLastIndex((id) => owned.includes(id))
  if (at < 0) return [...order, target]
  return [...order.slice(0, at + 1), target, ...order.slice(at + 1)]
}

type FocusTarget = { id: string; close: boolean }

function focusedControl(): FocusTarget | null {
  const active = document.activeElement
  if (!(active instanceof HTMLElement)) return null
  const tab = active.closest('[data-tab]')
  if (tab) {
    // The select button is first; a second button is the close control.
    const buttons = tab.querySelectorAll('button')
    return {
      id: tab.getAttribute('data-tab') ?? '',
      close: buttons.length > 1 && active === buttons[buttons.length - 1],
    }
  }
  return active.closest('[data-context-toggle]') ? { id: 'toggle', close: false } : null
}

function control(target: FocusTarget) {
  if (target.id === 'toggle') return document.querySelector<HTMLElement>('[data-context-toggle] button')
  const buttons = document.querySelector(`[data-tab="${target.id}"]`)?.querySelectorAll<HTMLElement>('button')
  if (!buttons?.length) return null
  if (target.close && buttons.length > 1) return buttons[buttons.length - 1]
  return buttons[0]
}

function focusControl(target: FocusTarget, fallback: string) {
  requestAnimationFrame(() => (control(target) ?? control({ id: fallback, close: false }))?.focus())
}

function usePeerTitle(scope: string, id: string) {
  useQuery({
    queryKey: [scope, 'thread', id.startsWith('thread:') ? id.slice(7) : undefined],
    enabled: false,
    notifyOnChangeProps: ['data', 'error'],
  })
}

type ConversationPanesProps = {
  scope: string
  workspaceId: string
  owner: string
  bot?: Bot
  threadId?: string
  environments: Environment[]
  narrow: boolean
  selection: RefObject<number>
  sideRequest?: { seq: number; target: string }
  conversation: (key: string) => ReactNode
  open: OpenView
  title: (view: string) => string
  create: () => void
  onStartThread?: (environmentId: string) => void
}

export function ConversationPanes({
  scope,
  workspaceId,
  owner,
  bot,
  threadId,
  environments,
  narrow,
  selection,
  sideRequest,
  conversation,
  open,
  title,
  create,
  onStartThread,
}: ConversationPanesProps) {
  const key = scope + ':panes:' + owner
  const [layout, setLayout] = useState(() => restore(key, owner))
  const { main, side, visible, focus, order } = layout
  const handledSide = useRef(0)
  useEffect(() => {
    if (!sideRequest || sideRequest.seq === handledSide.current) return
    handledSide.current = sideRequest.seq
    const target = sideRequest.target === owner ? 'chat' : sideRequest.target
    setLayout((prev) => {
      const place: 'main' | 'side' = prev.main.tabs.includes(target) ? 'main' : 'side'
      const owned = prev[place].tabs
      return {
        ...prev,
        order: prev.order.includes(target) ? prev.order : insert(prev.order, target, owned),
        [place]: { tabs: owned.includes(target) ? owned : [...owned, target], active: target },
        visible: prev.visible || place === 'side',
        focus: place,
      }
    })
  }, [sideRequest, owner])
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
      // boundary-fallback: browser sessionStorage can throw on quota exceeded or blocked storage
    }
  }, [key, layout])
  const selectedSide = narrow && visible && focus === 'side'
  const selected = selectedSide ? side.active : main.active
  const resizeControl = useRef<{ target: FocusTarget; element: Element | null } | null>(null)
  const restoreControl = useRef<FocusTarget | null>(null)
  // Capture before resize handlers let the media query update unmount the side strip.
  useLayoutEffect(() => {
    const capture = () => {
      const target = focusedControl()
      resizeControl.current = target ? { target, element: document.activeElement } : null
    }
    addEventListener('resize', capture, true)
    return () => removeEventListener('resize', capture, true)
  }, [])
  useLayoutEffect(() => {
    const captured = resizeControl.current
    resizeControl.current = null
    if (!captured) return
    // A control that survives the breakpoint in place keeps focus by itself.
    if (document.activeElement === captured.element) return
    focusControl(captured.target, main.active)
    // The capture is only meaningful across the narrow breakpoint, not after unrelated tab activation.
  }, [narrow])
  useLayoutEffect(() => {
    const target = restoreControl.current
    restoreControl.current = null
    if (target) focusControl(target, main.active)
  }, [visible, main.active])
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
    const owned = layout[place].tabs
    setLayout({
      ...layout,
      order: order.includes(target) ? order : insert(order, target, owned),
      [place]: { tabs: owned.includes(target) ? owned : [...owned, target], active: target },
      visible: visible || place === 'side',
      focus: place,
    })
  }
  function hide() {
    restoreControl.current = { id: 'toggle', close: false }
    setLayout({ ...layout, visible: false, focus: 'main' })
  }
  function ordered(group: Group) {
    return order.filter((tab) => group.tabs.includes(tab))
  }
  function strip(place: 'main' | 'side') {
    const group = layout[place]
    const merged = narrow && visible
    function replace(tabs: string[], active: string) {
      if (!merged) {
        const reordered = tabs.length === group.tabs.length
        setLayout({
          ...layout,
          order: reordered
            ? weave(order, group.tabs, tabs)
            : order.filter((tab) => !group.tabs.includes(tab) || tabs.includes(tab)),
          [place]: { tabs, active },
          focus: place,
        })
        return
      }
      function remaining(old: Group) {
        const kept = tabs.filter((tab) => old.tabs.includes(tab))
        const fallback = kept.includes(old.active) ? old.active : kept[0]
        return { tabs: kept, active: kept.includes(active) ? active : fallback }
      }
      const next = remaining(side)
      setLayout({
        main: remaining(main),
        side: next.tabs.length ? next : { tabs: ['tools'], active: 'tools' },
        visible: !!next.tabs.length,
        focus: next.tabs.includes(active) ? 'side' : 'main',
        order: tabs,
      })
    }
    return (
      <div className="flex items-center min-h-11 shrink-0 px-2 border-b">
        <WorkspaceTabBar
          pane={place === 'main' ? '线程标签' : '侧栏标签'}
          tabs={merged ? order : ordered(group)}
          active={merged ? selected : group.active}
          anchor={place === 'main' ? 'chat' : undefined}
          onEmpty={
            place === 'side'
              ? (id) => {
                  restoreControl.current = { id, close: false }
                  setLayout({
                    ...layout,
                    side: { tabs: ['tools'], active: 'tools' },
                    visible: false,
                    focus: 'main',
                    order: order.filter((tab) => tab !== id),
                  })
                }
              : undefined
          }
          replace={replace}
          select={(id) => activate(place, id)}
          title={name}
          add={() =>
            narrow || place === 'side' ? activate('side', 'tools') : activate('main', 'main-tools')
          }
        />
        {(narrow || !visible || place === 'side') && (
          <span className="contents" data-context-toggle>
            <Icon
              label="线程上下文"
              pressed={visible}
              action={visible ? hide : () => activate('side', side.active)}
            >
              <PanelRight />
            </Icon>
          </span>
        )}
      </div>
    )
  }
  function resource(id: string, place: 'main' | 'side') {
    const choose = openView(selection, (view) => {
      if (view === 'new') void open(view)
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
          route={open}
          tabs={ordered(layout[place])
            .filter((tab) => tab !== id)
            .map((tab) => ({ id: tab, label: name(tab) }))}
          summary={place === 'side' || !visible || side.active !== 'tools' || narrow}
        />
      )
    if (id === 'environments')
      return (
        <div className="capy-scroll h-full px-4">
          <EnvironmentList
            environments={environments}
            create={create}
            scope={scope}
            workspaceId={workspaceId}
            onStartThread={onStartThread}
          />
        </div>
      )
    if (id.startsWith('thread:')) return conversation(id)
    return (
      <Suspense
        fallback={
          <p role="status" className="p-4 text-muted-foreground">
            正在加载…
          </p>
        }
      >
        <Directory key={id} scope={scope} pulls={id === 'pulls'} open={choose} />
      </Suspense>
    )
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
