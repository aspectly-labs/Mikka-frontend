import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
  createCommandController,
} from '@ui-sdk/react/command'

const IME_SAFARI_TIMESTAMP_WINDOW_MS = 50

function isBlockedCommandEnter(
  event: Pick<
    KeyboardEvent,
    'key' | 'isComposing' | 'keyCode' | 'repeat' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey' | 'timeStamp'
  >,
  lastCompositionEndAt: number | null,
) {
  if (event.key !== 'Enter') return false
  return (
    event.isComposing ||
    event.keyCode === 229 ||
    event.repeat ||
    event.shiftKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    (lastCompositionEndAt !== null &&
      Math.abs(event.timeStamp - lastCompositionEndAt) < IME_SAFARI_TIMESTAMP_WINDOW_MS)
  )
}

type CommandSection = {
  id: string
  label: string
  items: { id: string; label: string; shortcut?: string; content: ReactNode }[]
}

function renderCommandSections(sections: CommandSection[], activeId: string | null) {
  return (
    <CommandList
      data-slot="command-list"
      className="workspace-nav flex min-w-0 flex-col gap-3 pb-3 outline-none"
    >
      {sections.map((section) => (
        <CommandGroup key={section.id} data-slot="command-group" className="flex min-w-0 flex-col gap-0.5">
          <CommandGroupLabel
            data-slot="command-group-label"
            className="px-2 py-1 text-xs font-medium text-muted-foreground"
          >
            {section.label}
          </CommandGroupLabel>
          {section.items.map((item) => (
            <CommandItem
              key={item.id}
              value={item.id}
              label={item.label}
              aria-keyshortcuts={item.shortcut}
              data-slot="command-item"
              data-command-id={item.id}
              data-active={activeId === item.id ? 'true' : undefined}
              className="flex min-h-9 min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground cursor-pointer outline-none hover:bg-accent hover:text-accent-foreground data-highlighted:bg-accent data-highlighted:text-accent-foreground pointer-coarse:min-h-11"
            >
              {item.content}
            </CommandItem>
          ))}
        </CommandGroup>
      ))}
    </CommandList>
  )
}

export function CommandMenu({
  label,
  placeholder,
  query,
  onQueryChange,
  sections,
  empty,
  onSelect,
}: {
  label: string
  placeholder?: string
  query: string
  onQueryChange: (next: string) => void
  sections: CommandSection[]
  empty: ReactNode
  onSelect: (id: string) => void
}) {
  const [controller] = useState(createCommandController)
  const lastCompositionEndAt = useRef<number | null>(null)
  const firstId = sections[0]?.items[0]?.id ?? null
  const allIds = useMemo(
    () => new Set(sections.flatMap((section) => section.items.map((item) => item.id))),
    [sections],
  )
  const [highlighted, setHighlighted] = useState<string | null>(firstId)
  const activeId = highlighted && allIds.has(highlighted) ? highlighted : firstId

  useEffect(() => {
    const frame = requestAnimationFrame(() => controller.focus())
    return () => cancelAnimationFrame(frame)
  }, [controller])

  return (
    <Command
      data-slot="command"
      controller={controller}
      filter={false}
      autoHighlight
      loop
      value={activeId}
      onValueChange={(next) => setHighlighted(next)}
      query={query}
      onQueryChange={(next) => onQueryChange(next)}
      onAction={(value, details) => {
        if (
          details.event instanceof KeyboardEvent &&
          isBlockedCommandEnter(details.event, lastCompositionEndAt.current)
        )
          return
        onSelect(String(value))
      }}
      className="flex min-w-0 flex-col gap-3"
    >
      <CommandInput
        data-slot="command-input"
        aria-label={label}
        placeholder={placeholder}
        maxLength={120}
        onCompositionEnd={(event) => {
          lastCompositionEndAt.current = event.nativeEvent.timeStamp
        }}
        onKeyDownCapture={(event) => {
          if (
            event.key === 'Enter' &&
            (event.defaultPrevented || isBlockedCommandEnter(event.nativeEvent, lastCompositionEndAt.current))
          )
            event.stopPropagation()
        }}
        className="dark:bg-input/30 border-input focus-visible:border-ring focus-visible:ring-ring h-9 w-full min-w-0 rounded-lg border bg-transparent px-2.5 py-1 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-3 md:text-sm"
      />
      {sections.length === 0 && (
        <CommandEmpty
          data-slot="command-empty"
          className="px-2 py-6 text-center text-xs text-muted-foreground"
        >
          {empty}
        </CommandEmpty>
      )}
      <div
        data-slot="command-scroll"
        tabIndex={sections.length > 0 ? 0 : undefined}
        role="region"
        aria-label={label}
        className="capy-scroll max-h-80 scroll-pb-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        {renderCommandSections(sections, activeId)}
      </div>
    </Command>
  )
}
