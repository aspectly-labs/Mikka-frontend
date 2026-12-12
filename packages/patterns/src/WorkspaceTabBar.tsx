import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Button, DropdownMenu } from '@mikka/ui'
import { Bot, ChevronDown, MessageSquare, Settings, X, Plus } from 'lucide-react'
import { Icon, useMedia } from './controls'
import { pages } from './NavigationSidebar'

function symbol(view: string) {
  if (view === 'settings') return Settings
  if (view.startsWith('thread:')) return MessageSquare
  return pages.find(([key]) => key === view.split(':')[0])?.[2] ?? Bot
}

// Each slot includes the gap before the next tab or the add button.
function layout(tabs: string[], active: string, width: number, touch: boolean) {
  const available = width - (touch ? 44 : 28)
  // On narrow strips, keep readable names in the menu instead of single-letter tabs.
  const slot = (width < 480 ? 128 : touch ? 44 : 40) + 2
  const capacity = (space: number) => Math.max(1, 1 + Math.floor((space - 152) / slot))
  const count = tabs.length <= capacity(available) ? tabs.length : capacity(available - 46)
  const visible = tabs.slice(0, count)
  if (!visible.includes(active)) visible[count - 1] = active
  const hidden = tabs.filter((id) => !visible.includes(id))
  const budget = available - (hidden.length ? 46 : 0) - 2 * count
  const even = Math.min(200, budget / count)
  const selected = count === 1 ? even : Math.max(150, even)
  const other = count === 1 ? 0 : (budget - selected) / (count - 1)
  return { visible, hidden, selected, other: Math.min(200, other) }
}

export function WorkspaceTabBar({
  tabs,
  active,
  select,
  replace,
  recent,
  title,
  add,
}: {
  tabs: string[]
  active: string
  select: (id: string) => void
  replace: (tabs: string[], active: string) => void
  recent?: string
  title: (id: string) => string
  add: () => void
}) {
  const strip = useRef<HTMLElement>(null)
  const refs = useRef(new Map<string, HTMLButtonElement>())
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
  function focus(id: string) {
    requestAnimationFrame(() => refs.current.get(id)?.focus())
  }
  function keep(remaining: string[], fallback: string) {
    const next = remaining.includes(active) ? active : fallback
    replace(remaining, next)
    focus(next)
  }
  function close(index: number) {
    if (tabs.length < 2) return
    keep(tabs.toSpliced(index, 1), tabs[index + 1] ?? tabs[index - 1])
  }
  function move(index: number, next: number) {
    if (next === index || next < 0 || next >= tabs.length) return
    const id = tabs[index]
    replace(tabs.toSpliced(index, 1).toSpliced(next, 0, id), active)
    requestAnimationFrame(() => (refs.current.get(id) ?? refs.current.get(active))?.focus())
  }
  function navigate(event: KeyboardEvent, index: number) {
    const { key } = event
    if (key === 'Delete') {
      close(index)
      return
    }
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return
    event.preventDefault()
    const next =
      key === 'Home' ? 0 : key === 'End' ? tabs.length - 1 : index + (key === 'ArrowRight' ? 1 : -1)
    if (event.shiftKey) return move(index, next)
    const target = tabs[(next + tabs.length) % tabs.length]
    select(target)
    focus(target)
  }
  return (
    <nav
      ref={strip}
      aria-label="工作区标签"
      className="workspace-tabs flex flex-1 min-w-0 items-center gap-0.5"
    >
      {width > 0 &&
        visible.map((id) => {
          const index = tabs.indexOf(id)
          const name = title(id)
          const current = active === id
          const size = current ? selected : other
          const Symbol = symbol(id)
          const actions =
            tabs.length === 1
              ? []
              : [
                  { id: 'close', label: '关闭标签页', action: () => close(index) },
                  { id: 'others', label: '关闭其他标签页', action: () => keep([id], id) },
                ]
          if (index > 0)
            actions.push({ id: 'left', label: '关闭左侧标签页', action: () => keep(tabs.slice(index), id) })
          if (index < tabs.length - 1)
            actions.push({
              id: 'right',
              label: '关闭右侧标签页',
              action: () => keep(tabs.slice(0, index + 1), id),
            })
          if (recent)
            actions.push({
              id: 'reopen',
              label: '重新打开关闭的标签页',
              action: () => {
                select(recent)
                focus(recent)
              },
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
                    if (node) refs.current.set(id, node)
                    else refs.current.delete(id)
                  }}
                  onKeyDown={(event) => navigate(event, index)}
                  aria-label={name}
                  aria-current={current ? 'page' : undefined}
                  title={size < 130 ? name : undefined}
                  onClick={() => select(id)}
                >
                  {(!current || size >= 130) && <Symbol />}
                  {(current || size >= 96) && <span className="truncate">{name}</span>}
                </Button>
                {tabs.length > 1 && size >= (touch ? 130 : 96) && (
                  <Icon label={'关闭 ' + name} action={() => close(index)}>
                    <X />
                  </Icon>
                )}
              </div>
            </DropdownMenu>
          )
        })}
      <Icon label="新建标签页" action={add}>
        <Plus />
      </Icon>
      {hidden.length > 0 && (
        <DropdownMenu
          label="更多标签页"
          items={hidden.map((id) => ({
            id,
            label: title(id),
            action: () => {
              select(id)
              focus(id)
            },
          }))}
        >
          <ChevronDown />
          {hidden.length}
        </DropdownMenu>
      )}
    </nav>
  )
}
