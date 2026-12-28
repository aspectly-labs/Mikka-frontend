import { useTranslation, type UseTranslationResponse } from 'react-i18next'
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
import {
  activatePaneTab,
  focusControl,
  focusedControl,
  insertTab,
  replacePaneTabs,
  restorePaneLayout,
  type FocusTarget,
  type PaneGroup,
  type PaneLayout,
} from './paneLayout'
import { WorkspaceTabBar } from './WorkspaceTabBar'

type Translate = UseTranslationResponse<'shell', undefined>['t']

const Directory = lazy(() => import('./Directory').then((m) => ({ default: m.Directory })))

function usePeerTitle(scope: string, id: string) {
  useQuery({
    queryKey: [scope, 'thread', id.startsWith('thread:') ? id.slice(7) : undefined],
    enabled: false,
    notifyOnChangeProps: ['data', 'error'],
  })
}

function usePaneFocusRestore(
  narrow: boolean,
  visible: boolean,
  mainActive: string,
  restoreControl: RefObject<FocusTarget | null>,
) {
  const resizeControl = useRef<{ target: FocusTarget; element: Element | null } | null>(null)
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
    focusControl(captured.target, mainActive)
    // The capture is only meaningful across the narrow breakpoint, not after unrelated tab activation.
  }, [narrow])
  useLayoutEffect(() => {
    const target = restoreControl.current
    restoreControl.current = null
    if (target) focusControl(target, mainActive)
  }, [visible, mainActive, restoreControl])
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

function renderPaneStrip(
  t: Translate,
  place: 'main' | 'side',
  layout: PaneLayout,
  narrow: boolean,
  selected: string,
  ordered: (group: PaneGroup) => string[],
  name: (id: string) => string,
  onReplace: (place: 'main' | 'side', merged: boolean, tabs: string[], active: string) => void,
  onEmptySide: (id: string) => void,
  onSelect: (place: 'main' | 'side', id: string) => void,
  onAdd: (place: 'main' | 'side') => void,
  onToggleContext: () => void,
) {
  const group = layout[place]
  const merged = narrow && layout.visible
  return (
    <div className="flex items-center min-h-11 shrink-0 px-2 border-b">
      <WorkspaceTabBar
        pane={place === 'main' ? t('Thread tabs') : t('Side tabs')}
        tabs={merged ? layout.order : ordered(group)}
        active={merged ? selected : group.active}
        anchor={place === 'main' ? 'chat' : undefined}
        onEmpty={place === 'side' ? onEmptySide : undefined}
        replace={(tabs, active) => onReplace(place, merged, tabs, active)}
        select={(id) => onSelect(place, id)}
        title={name}
        add={() => onAdd(place)}
      />
      {(narrow || !layout.visible || place === 'side') && (
        <span className="contents" data-context-toggle>
          <Icon label={t('Thread context')} pressed={layout.visible} action={onToggleContext}>
            <PanelRight />
          </Icon>
        </span>
      )}
    </div>
  )
}

function renderPaneResource(
  t: Translate,
  id: string,
  place: 'main' | 'side',
  scope: string,
  workspaceId: string,
  bot: Bot | undefined,
  threadId: string | undefined,
  environments: Environment[],
  narrow: boolean,
  selection: RefObject<number>,
  conversation: (key: string) => ReactNode,
  open: OpenView,
  create: () => void,
  onStartThread: ((environmentId: string) => void) | undefined,
  layout: PaneLayout,
  ordered: (group: PaneGroup) => string[],
  name: (id: string) => string,
  activate: (group: 'main' | 'side', id: string) => void,
) {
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
        summary={place === 'side' || !layout.visible || layout.side.active !== 'tools' || narrow}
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
          {t('Loading…', { ns: 'common' })}
        </p>
      }
    >
      <Directory key={id} scope={scope} pulls={id === 'pulls'} open={choose} />
    </Suspense>
  )
}

function useConversationPaneState(
  scope: string,
  owner: string,
  narrow: boolean,
  selection: RefObject<number>,
  sideRequest?: { seq: number; target: string },
) {
  const key = scope + ':panes:' + owner
  const [layout, setLayout] = useState(() => restorePaneLayout(key, owner))
  const handledSide = useRef(0)
  const restoreControl = useRef<FocusTarget | null>(null)
  useEffect(() => {
    if (!sideRequest || sideRequest.seq === handledSide.current) return
    handledSide.current = sideRequest.seq
    const target = sideRequest.target === owner ? 'chat' : sideRequest.target
    setLayout((prev) => {
      const place: 'main' | 'side' = prev.main.tabs.includes(target) ? 'main' : 'side'
      const owned = prev[place].tabs
      return {
        ...prev,
        order: prev.order.includes(target) ? prev.order : insertTab(prev.order, target, owned),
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
  const { main, side, visible, order } = layout
  usePaneFocusRestore(narrow, visible, main.active, restoreControl)
  // Subscribe to the title loaded by ThreadScreen, including newly resolved historical rows.
  usePeerTitle(scope, main.active)
  usePeerTitle(scope, side.active)
  const activate = (group: 'main' | 'side', id: string) =>
    setLayout(activatePaneTab(layout, owner, group, id))
  const onToggleContext = () => {
    if (visible) {
      restoreControl.current = { id: 'toggle', close: false }
      setLayout({ ...layout, visible: false, focus: 'main' })
    } else activate('side', side.active)
  }
  const onEmptySide = (id: string) => {
    restoreControl.current = { id, close: false }
    setLayout({
      ...layout,
      side: { tabs: ['tools'], active: 'tools' },
      visible: false,
      focus: 'main',
      order: order.filter((tab) => tab !== id),
    })
  }
  const onAdd = (place: 'main' | 'side') =>
    narrow || place === 'side' ? activate('side', 'tools') : activate('main', 'main-tools')
  const onReplace = (place: 'main' | 'side', merged: boolean, tabs: string[], active: string) =>
    setLayout(replacePaneTabs(layout, place, merged, tabs, active))
  return [key, layout, activate, onToggleContext, onEmptySide, onAdd, onReplace] as const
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
  const { t } = useTranslation('shell')
  const [key, layout, activate, onToggleContext, onEmptySide, onAdd, onReplace] = useConversationPaneState(
    scope,
    owner,
    narrow,
    selection,
    sideRequest,
  )
  const { main, side, visible, focus, order } = layout
  const selectedSide = narrow && visible && focus === 'side'
  const selected = selectedSide ? side.active : main.active
  const name = (id: string) =>
    id === 'chat'
      ? t('Chat')
      : id === 'main-tools'
        ? t('Main tools')
        : id === 'tools'
          ? t('Tools')
          : title(id)
  const ordered = (group: PaneGroup) => order.filter((tab) => group.tabs.includes(tab))
  const strip = (place: 'main' | 'side') =>
    renderPaneStrip(
      t,
      place,
      layout,
      narrow,
      selected,
      ordered,
      name,
      onReplace,
      onEmptySide,
      activate,
      onAdd,
      onToggleContext,
    )
  const resource = (id: string, place: 'main' | 'side') =>
    renderPaneResource(
      t,
      id,
      place,
      scope,
      workspaceId,
      bot,
      threadId,
      environments,
      narrow,
      selection,
      conversation,
      open,
      create,
      onStartThread,
      layout,
      ordered,
      name,
      activate,
    )
  return (
    <SplitView
      primary="conversation"
      resizeLabel={t('Resize details')}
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
