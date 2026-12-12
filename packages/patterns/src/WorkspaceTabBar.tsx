import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Button, DropdownMenu } from '@mikka/ui'
import { Bot, ChevronDown, MessagesSquare, Settings, X, Plus, Search } from 'lucide-react'
import { Icon, useMedia } from './controls'
import { pages } from './NavigationSidebar'

function symbol(view: string) {
  if (view === 'tools' || view === 'main-tools') return Search
  if (view === 'settings') return Settings
  if (view === 'chat' || view.startsWith('thread:')) return MessagesSquare
  return pages.find(([key]) => key === view.split(':')[0])?.[2] ?? Bot
}

// Each slot includes the gap before the next tab or the add button.
function layout(tabs: string[], active: string, width: number, touch: boolean) {
  const available = width - (touch ? 44 : 28)
  // Touch tabs reserve a permanent close target. Compact desktop tabs prioritize the title.
  const slot = (touch || width < 480 ? 144 : 72) + 6
  const capacity = (space: number) => Math.max(1, 1 + Math.floor((space - 156) / slot))
  const count = tabs.length <= capacity(available) ? tabs.length : capacity(available - 50)
  const visible = tabs.slice(0, count)
  if (!visible.includes(active)) visible[count - 1] = active
  const hidden = tabs.filter((id) => !visible.includes(id))
  const budget = available - (hidden.length ? 50 : 0) - 6 * count
  const even = Math.min(224, budget / count)
  const selected = count === 1 ? even : Math.max(150, even)
  const other = count === 1 ? 0 : (budget - selected) / (count - 1)
  return { visible, hidden, selected, other: Math.min(224, other) }
}

export function WorkspaceTabBar({
  shared,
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
  shared?: Map<string, HTMLButtonElement>
  tabs: string[]
  active: string
  select: (id: string) => void
  replace: (tabs: string[], active: string) => void
  recent?: string
  title: (id: string) => string
  add: () => void
  pane?: string
  anchor?: string
  onEmpty?: () => void
}) {
  const strip = useRef<HTMLElement>(null)
  const [refs] = useState(() => shared ?? new Map<string, HTMLButtonElement>())
  const dragging = useRef<string | null>(null)
  const [width, setWidth] = useState(0)
  const touch = useMedia('(pointer: coarse)')
  useLayoutEffect(() => {
    const element = strip.current!
    const observer = new ResizeObserver(() => setWidth(element.clientWidth))
    observer.observe(element)
    setWidth(element.clientWidth)
    return () => observer.disconnect()
  }, [])
  const { visible, hidden, selected, other } = layout(tabs, active, width, touch)
  function focus(id: string, previous?: HTMLButtonElement) {
    requestAnimationFrame(() => {
      const button = refs.get(id)
      if (!previous) (button ?? refs.get(active))?.focus()
      // Ref callbacks also detach on ordinary renders. Only restore a replaced tab.
      else if (button !== previous && document.activeElement === document.body) button?.focus()
    })
  }
  function open(id: string) {
    select(id)
    focus(id)
  }
  function keep(remaining: string[], fallback: string) {
    if (anchor && !remaining.includes(anchor)) remaining.unshift(anchor)
    const next = remaining.includes(active) ? active : fallback
    replace(remaining, next)
    focus(next)
  }
  function close(index: number) {
    if (tabs[index] === anchor) return
    if (tabs.length < 2) return onEmpty?.()
    keep(tabs.toSpliced(index, 1), tabs[index + 1] ?? tabs[index - 1])
  }
  function move(index: number, next: number) {
    if (next === index || next < 0 || next >= tabs.length) return
    const id = tabs[index]
    replace(tabs.toSpliced(index, 1).toSpliced(next, 0, id), active)
    focus(id)
  }
  function navigate(event: KeyboardEvent, index: number) {
    const { key } = event
    if (key === 'Delete') {
      close(index)
      return
    }
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: tabs.length - 1 }[key]
    if (typeof next !== 'number') return
    event.preventDefault()
    if (event.shiftKey) return move(index, next)
    open(tabs[(next + tabs.length) % tabs.length])
  }
  return (
    <nav
      ref={strip}
      aria-label={pane ?? '工作区标签'}
      className="workspace-tabs flex flex-1 min-w-0 items-center gap-1.5"
    >
      {width > 0 &&
        visible.map((id) => {
          const index = tabs.indexOf(id)
          const name = title(id)
          const current = active === id
          const size = current ? selected : other
          const Symbol = symbol(id)
          const closable = id !== anchor && (tabs.length > 1 || !!onEmpty)
          const actions = closable ? [{ id: 'close', label: '关闭标签页', action: () => close(index) }] : []
          if (tabs.some((tab) => tab !== id && tab !== anchor))
            actions.push({ id: 'others', label: '关闭其他标签页', action: () => keep([id], id) })
          if (tabs.slice(0, index).some((tab) => tab !== anchor))
            actions.push({ id: 'left', label: '关闭左侧标签页', action: () => keep(tabs.slice(index), id) })
          if (tabs.slice(index + 1).some((tab) => tab !== anchor))
            actions.push({
              id: 'right',
              label: '关闭右侧标签页',
              action: () => keep(tabs.slice(0, index + 1), id),
            })
          if (recent)
            actions.push({
              id: 'reopen',
              label: '重新打开关闭的标签页',
              action: () => open(recent),
            })
          return (
            <DropdownMenu key={id} label={name} context disabled={!actions.length} items={actions}>
              <div
                className="workspace-tab"
                aria-current={current ? 'page' : undefined}
                draggable={tabs.length > 1}
                onDragStart={(event) => {
                  dragging.current = id
                  event.dataTransfer.effectAllowed = 'move'
                }}
                onDragOver={(event) => {
                  if (dragging.current) event.preventDefault()
                }}
                onDrop={(event) => {
                  const start = tabs.indexOf(dragging.current ?? '')
                  if (start < 0) return
                  event.preventDefault()
                  move(start, index)
                }}
                onDragEnd={() => {
                  dragging.current = null
                }}
                onAuxClick={(event) => {
                  if (event.button === 1) close(index)
                }}
              >
                <Button
                  ref={(node) => {
                    if (node) refs.set(id, node)
                    else {
                      const previous = refs.get(id)
                      if (shared && previous === document.activeElement) focus(id, previous)
                      refs.delete(id)
                    }
                  }}
                  onKeyDown={(event) => navigate(event, index)}
                  aria-label={name}
                  aria-current={current ? 'page' : undefined}
                  title={size < 130 ? name : undefined}
                  onClick={() => select(id)}
                >
                  {size >= (touch ? 180 : 130) && <Symbol />}
                  <span className="truncate">{name}</span>
                </Button>
                {closable && size >= 96 && (
                  <Icon label={'关闭 ' + name} action={() => close(index)}>
                    <X />
                  </Icon>
                )}
              </div>
            </DropdownMenu>
          )
        })}
      <Icon label={pane ? pane + '添加工具' : '新建标签页'} action={add}>
        <Plus />
      </Icon>
      {hidden.length > 0 && (
        <DropdownMenu
          label={pane ? '更多' + pane : '更多标签页'}
          items={hidden.map((id) => ({
            id,
            label: title(id),
            action: () => open(id),
          }))}
        >
          <ChevronDown />
          {hidden.length}
        </DropdownMenu>
      )}
    </nav>
  )
}
