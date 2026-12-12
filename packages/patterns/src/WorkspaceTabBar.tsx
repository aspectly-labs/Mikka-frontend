import { useEffect, useRef, type KeyboardEvent } from 'react'
import { Button } from '@mikka/ui'
import { X, Plus } from 'lucide-react'
import { Icon } from './controls'

export function WorkspaceTabBar({
  tabs,
  active,
  select,
  replace,
  title,
  add,
}: {
  tabs: string[]
  active: string
  select: (id: string) => void
  replace: (tabs: string[]) => void
  title: (id: string) => string
  add: () => void
}) {
  const refs = useRef(new Map<string, HTMLButtonElement>())
  useEffect(
    () => refs.current.get(active)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
    [active, tabs],
  )
  function close(id: string) {
    const remaining = tabs.filter((key) => key !== id)
    const next =
      active === id ? (remaining[Math.min(tabs.indexOf(id), remaining.length - 1)] ?? 'home') : active
    replace(remaining.length ? remaining : ['home'])
    if (next !== active) select(next)
    requestAnimationFrame(() => refs.current.get(next)?.focus())
  }
  function navigate(event: KeyboardEvent, index: number) {
    const { key } = event
    if (key === 'Delete') {
      close(tabs[index])
      return
    }
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return
    event.preventDefault()
    const next =
      key === 'Home'
        ? 0
        : key === 'End'
          ? tabs.length - 1
          : (index + (key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
    if (event.shiftKey) {
      const reordered = tabs.toSpliced(index, 1).toSpliced(next, 0, tabs[index])
      replace(reordered)
    } else {
      select(tabs[next])
      refs.current.get(tabs[next])?.focus()
    }
  }
  return (
    <nav aria-label="工作区标签" className="flex flex-1 min-w-0 items-center gap-1">
      <div className="flex gap-1 overflow-x-auto min-w-0">
        {tabs.map((id, index) => (
          <div className="workspace-tab" aria-current={active === id ? 'page' : undefined} key={id}>
            <Button
              ref={(node) => {
                if (node) refs.current.set(id, node)
                else refs.current.delete(id)
              }}
              onKeyDown={(e) => navigate(e, index)}
              aria-current={active === id ? 'page' : undefined}
              title={title(id)}
              onClick={() => select(id)}
            >
              <span className="truncate">{title(id)}</span>
            </Button>
            <Icon label={'关闭 ' + title(id)} action={() => close(id)}>
              <X />
            </Icon>
          </div>
        ))}
      </div>
      <Icon label="打开工作区页面" action={add}>
        <Plus />
      </Icon>
    </nav>
  )
}
