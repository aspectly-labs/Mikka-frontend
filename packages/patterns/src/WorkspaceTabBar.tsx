import { i18n } from '@mikka/i18n'
import { useTranslation } from 'react-i18next'
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { Button, DropdownMenu } from '@mikka/ui'
import { Bot, ChevronDown, MessageSquare, Settings, X, Plus, Search } from 'lucide-react'
import { Icon, useMedia } from './controls'
import { pages } from './commandRegistryBuilders'

function symbol(view: string) {
  if (view === 'tools' || view === 'main-tools') return Search
  if (view === 'settings') return Settings
  if (view.startsWith('thread:')) return MessageSquare
  return pages.find(([key]) => key === view.split(':')[0])?.[2] ?? Bot
}

// Each slot includes the gap before the next tab or the add button.
function layout(tabs: string[], active: string, width: number, touch: boolean) {
  if (!tabs.length) return { visible: [] as string[], hidden: [] as string[], selected: 0, other: 0 }
  const available = width - (touch ? 44 : 28)
  // Touch tabs reserve a permanent close target. Compact desktop tabs prioritize the title.
  const slot = (touch || width < 480 ? 144 : 66) + 6
  const capacity = (space: number) => Math.max(1, 1 + Math.floor((space - 156) / slot))
  const count = tabs.length <= capacity(available) ? tabs.length : capacity(available - 50)
  const visible = tabs.slice(0, count)
  if (active && tabs.includes(active) && !visible.includes(active)) visible[count - 1] = active
  const hidden = tabs.filter((id) => !visible.includes(id))
  const budget = available - (hidden.length ? 50 : 0) - 6 * count
  const even = Math.min(224, budget / count)
  const selected = count === 1 ? even : Math.max(150, even)
  const other = count === 1 ? 0 : (budget - selected) / (count - 1)
  return { visible, hidden, selected, other: Math.min(224, other) }
}

function buildTabActions(
  tabs: string[],
  id: string,
  index: number,
  anchor: string | undefined,
  closable: boolean,
  recent: string | undefined,
  onClose: (index: number) => void,
  onKeep: (remaining: string[], fallback: string) => void,
  onReopen: (id: string) => void,
) {
  const t = i18n.getFixedT(null, 'shell')
  const actions: { id: string; label: string; action: () => void }[] = closable
    ? [{ id: 'close', label: t('Close tab'), action: () => onClose(index) }]
    : []
  if (tabs.some((tab) => tab !== id && tab !== anchor))
    actions.push({ id: 'others', label: t('Close other tabs'), action: () => onKeep([id], id) })
  if (tabs.slice(0, index).some((tab) => tab !== anchor))
    actions.push({
      id: 'left',
      label: t('Close tabs to the left'),
      action: () => onKeep(tabs.slice(index), id),
    })
  if (tabs.slice(index + 1).some((tab) => tab !== anchor))
    actions.push({
      id: 'right',
      label: t('Close tabs to the right'),
      action: () => onKeep(tabs.slice(0, index + 1), id),
    })
  if (recent) actions.push({ id: 'reopen', label: t('Reopen closed tab'), action: () => onReopen(recent) })
  return actions
}

function renderTabItem(
  id: string,
  index: number,
  tabs: string[],
  name: string,
  current: boolean,
  size: number,
  touch: boolean,
  pane: string | undefined,
  anchor: string | undefined,
  closable: boolean,
  recent: string | undefined,
  dragOver: string | null,
  dragging: RefObject<string | null>,
  refs: RefObject<Map<string, HTMLButtonElement>>,
  onDragOver: (id: string | null) => void,
  onClose: (index: number) => void,
  onKeep: (remaining: string[], fallback: string) => void,
  onMove: (from: number, to: number) => void,
  onSelect: (id: string) => void,
  onReopen: (id: string) => void,
  onKeyDown: (event: KeyboardEvent, index: number) => void,
) {
  const Symbol = id === 'chat' ? MessageSquare : symbol(id)
  const actions = buildTabActions(tabs, id, index, anchor, closable, recent, onClose, onKeep, onReopen)
  return (
    <DropdownMenu key={id} label={name} context disabled={!actions.length} items={actions}>
      <div
        data-slot="workspace-tab"
        data-active={current || undefined}
        data-drag-over={dragOver === id || undefined}
        className="workspace-tab"
        data-tab={pane ? id : undefined}
        aria-current={current ? 'page' : undefined}
        draggable={tabs.length > 1}
        onDragStart={(event) => {
          dragging.current = id
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', id)
        }}
        onDragOver={(event) => {
          if (dragging.current) {
            event.preventDefault()
            if (dragging.current !== id) onDragOver(id)
          }
        }}
        onDragLeave={() => {
          if (dragOver === id) onDragOver(null)
        }}
        onDrop={(event) => {
          const start = tabs.indexOf(dragging.current ?? '')
          onDragOver(null)
          if (start < 0) return
          event.preventDefault()
          onMove(start, index)
        }}
        onDragEnd={() => {
          dragging.current = null
          onDragOver(null)
        }}
        onAuxClick={(event) => {
          if (event.button === 1) {
            event.preventDefault()
            onClose(index)
          }
        }}
      >
        <Button
          ref={(node) => {
            if (node) refs.current.set(id, node)
            else refs.current.delete(id)
          }}
          onKeyDown={(event) => onKeyDown(event, index)}
          aria-label={name}
          aria-current={current ? 'page' : undefined}
          title={size < 130 ? name : undefined}
          onClick={() => onSelect(id)}
        >
          {size >= (touch ? 180 : 130) && <Symbol aria-hidden="true" />}
          <span className="truncate">{name}</span>
        </Button>
        {closable && size >= 96 && (
          <Icon label={i18n.t('Close {{name}}', { ns: 'shell', name })} action={() => onClose(index)}>
            <X aria-hidden="true" />
          </Icon>
        )}
      </div>
    </DropdownMenu>
  )
}

function useElementWidth(ref: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    setWidth(element.clientWidth)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => setWidth(element.clientWidth))
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return width
}

function handleTabKeyDown(
  event: KeyboardEvent,
  index: number,
  tabs: string[],
  close: (index: number) => void,
  move: (index: number, next: number) => void,
  select: (id: string) => void,
  focus: (id: string) => void,
) {
  if (event.nativeEvent.isComposing) return
  const { key } = event
  if (key === 'Delete' && !event.altKey && !event.ctrlKey && !event.metaKey) {
    event.preventDefault()
    close(index)
    return
  }
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return
  event.preventDefault()
  const next = key === 'Home' ? 0 : key === 'End' ? tabs.length - 1 : index + (key === 'ArrowRight' ? 1 : -1)
  if (event.shiftKey) return move(index, next)
  const target = tabs[(next + tabs.length) % tabs.length]
  select(target)
  focus(target)
}

export function WorkspaceTabBar({
  tabs,
  active,
  select,
  replace,
  recent,
  title,
  add,
  pane,
  anchor,
  onEmpty,
}: {
  tabs: string[]
  active: string
  select: (id: string) => void
  replace: (tabs: string[], active: string) => void
  recent?: string
  title: (id: string) => string
  add: () => void
  pane?: string
  anchor?: string
  onEmpty?: (id: string) => void
}) {
  const { t } = useTranslation('shell')
  const strip = useRef<HTMLElement>(null)
  const refs = useRef(new Map<string, HTMLButtonElement>())
  const dragging = useRef<string | null>(null)
  const [dragOver, setDragOver] = useState<string | null>(null)
  const width = useElementWidth(strip)
  const touch = useMedia('(pointer: coarse)')
  const { visible, hidden, selected, other } = layout(tabs, active, width, touch)
  const focus = (id: string) => requestAnimationFrame(() => refs.current.get(id)?.focus())
  function keep(remaining: string[], fallback: string) {
    if (anchor && !remaining.includes(anchor)) remaining.unshift(anchor)
    const next = remaining.includes(active) ? active : fallback
    replace(remaining, next)
    focus(next)
  }
  function close(index: number) {
    if (tabs[index] === anchor) return
    if (tabs.length < 2) return onEmpty?.(tabs[index])
    keep(tabs.toSpliced(index, 1), tabs[index + 1] ?? tabs[index - 1])
  }
  function move(index: number, next: number) {
    if (next === index || next < 0 || next >= tabs.length) return
    const id = tabs[index]
    replace(tabs.toSpliced(index, 1).toSpliced(next, 0, id), active)
    requestAnimationFrame(() => (refs.current.get(id) ?? refs.current.get(active))?.focus())
  }
  const reopen = (id: string) => {
    select(id)
    focus(id)
  }
  const navigate = (event: KeyboardEvent, idx: number) =>
    handleTabKeyDown(event, idx, tabs, close, move, select, focus)
  return (
    <nav
      ref={strip}
      data-slot="workspace-tab-bar"
      aria-label={pane ?? t('Workspace tabs')}
      className="workspace-tabs flex flex-1 min-w-0 items-center gap-1.5"
    >
      {width > 0 &&
        visible.map((id) => {
          const index = tabs.indexOf(id)
          const current = active === id
          return renderTabItem(
            id,
            index,
            tabs,
            title(id),
            current,
            current ? selected : other,
            touch,
            pane,
            anchor,
            id !== anchor && (tabs.length > 1 || !!onEmpty),
            recent,
            dragOver,
            dragging,
            refs,
            setDragOver,
            close,
            keep,
            move,
            select,
            reopen,
            navigate,
          )
        })}
      <Icon label={pane ? t('Add tools to {{pane}}', { pane }) : t('New tab')} action={add}>
        <Plus aria-hidden="true" />
      </Icon>
      {hidden.length > 0 && (
        <DropdownMenu
          label={pane ? t('More {{pane}}', { pane }) : t('More tabs')}
          items={hidden.map((id) => ({ id, label: title(id), action: () => reopen(id) }))}
        >
          <ChevronDown aria-hidden="true" />
          {hidden.length}
        </DropdownMenu>
      )}
    </nav>
  )
}
