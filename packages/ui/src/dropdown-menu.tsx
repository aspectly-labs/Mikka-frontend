import { useEffect, useState, type ReactNode } from 'react'
import {
  Menu,
  MenuTrigger,
  MenuContextTrigger,
  MenuContent,
  MenuItem,
  MenuCheckboxItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuItemIndicator,
  MenuSeparator,
  MenuGroup,
  MenuGroupLabel,
  MenuSub,
  MenuSubTrigger,
  MenuSubContent,
} from '@ui-sdk/react/menu'

type MenuEntry =
  | { kind: 'separator'; id: string }
  | { kind: 'group'; id: string; label?: string; items: MenuEntry[] }
  | {
      kind: 'radio-group'
      id: string
      value: string
      onValueChange: (value: string) => void
      items: { id: string; label: ReactNode; disabled?: boolean }[]
    }
  | {
      kind: 'submenu'
      id: string
      label: ReactNode
      icon?: ReactNode
      disabled?: boolean
      items: MenuEntry[]
    }
  | {
      kind: 'checkbox'
      id: string
      label: ReactNode
      checked: boolean
      onCheckedChange: (checked: boolean) => void
      disabled?: boolean
      closeOnSelect?: boolean
    }
  | {
      kind?: 'item'
      id: string
      label: ReactNode
      icon?: ReactNode
      action: () => void
      disabled?: boolean
      destructive?: boolean
    }

function needsSlot(items: MenuEntry[]): boolean {
  return items.some(
    (item) =>
      item.kind === 'checkbox' ||
      item.kind === 'radio-group' ||
      (item.kind === 'submenu' && !!item.icon) ||
      ((item.kind === undefined || item.kind === 'item') && !!item.icon) ||
      (item.kind === 'group' && needsSlot(item.items)),
  )
}

function renderRadioGroup(item: Extract<MenuEntry, { kind: 'radio-group' }>): ReactNode {
  return (
    <MenuRadioGroup
      key={item.id}
      data-slot="dropdown-menu-radio-group"
      value={item.value}
      onValueChange={(next) => {
        if (next) item.onValueChange(next)
      }}
    >
      {item.items.map((choice) => (
        <MenuRadioItem
          key={choice.id}
          data-slot="dropdown-menu-radio-item"
          value={choice.id}
          disabled={choice.disabled}
          closeOnSelect
          className="choice text-sm focus:bg-accent focus:text-accent-foreground"
        >
          <span aria-hidden="true" className="inline-flex size-4 shrink-0 items-center justify-center">
            <MenuItemIndicator>✓</MenuItemIndicator>
          </span>
          <span className="flex-1 min-w-0 truncate">{choice.label}</span>
        </MenuRadioItem>
      ))}
    </MenuRadioGroup>
  )
}

function renderSubmenu(
  item: Extract<MenuEntry, { kind: 'submenu' }>,
  narrow: boolean,
  alignSlot: boolean,
): ReactNode {
  return (
    <MenuSub key={item.id}>
      <MenuSubTrigger
        data-slot="dropdown-menu-sub-trigger"
        disabled={item.disabled}
        className="choice text-sm focus:bg-accent focus:text-accent-foreground"
      >
        {alignSlot && (
          <span aria-hidden="true" className="inline-flex size-4 shrink-0 items-center justify-center">
            {item.icon}
          </span>
        )}
        <span className="flex-1 min-w-0 truncate">{item.label}</span>
        <span aria-hidden="true" className="ml-auto text-muted-foreground">
          ›
        </span>
      </MenuSubTrigger>
      <MenuSubContent
        data-slot="dropdown-menu-sub-content"
        side={narrow ? 'bottom' : 'right'}
        align="start"
        sideOffset={narrow ? 2 : 4}
        collisionPadding={8}
        className="popup bg-popover text-popover-foreground rounded-lg p-1 shadow-md overflow-y-auto overflow-x-hidden outline-none"
      >
        {renderEntries(item.items, narrow)}
      </MenuSubContent>
    </MenuSub>
  )
}

function renderMenuEntry(item: MenuEntry, narrow: boolean, alignSlot: boolean): ReactNode {
  if (item.kind === 'separator') {
    return (
      <MenuSeparator
        key={item.id}
        data-slot="dropdown-menu-separator"
        render={<hr aria-hidden="true" />}
        className="my-2 border-t border-border"
      />
    )
  }
  if (item.kind === 'group') {
    return (
      <MenuGroup key={item.id} data-slot="dropdown-menu-group">
        {item.label && (
          <MenuGroupLabel
            data-slot="dropdown-menu-label"
            className="px-3 py-1 text-xs font-medium text-muted-foreground"
          >
            {item.label}
          </MenuGroupLabel>
        )}
        {renderEntries(item.items, narrow, alignSlot)}
      </MenuGroup>
    )
  }
  if (item.kind === 'radio-group') return renderRadioGroup(item)
  if (item.kind === 'submenu') return renderSubmenu(item, narrow, alignSlot)
  if (item.kind === 'checkbox') {
    return (
      <MenuCheckboxItem
        key={item.id}
        data-slot="dropdown-menu-checkbox-item"
        value={item.id}
        checked={item.checked}
        disabled={item.disabled}
        closeOnSelect={item.closeOnSelect ?? false}
        onCheckedChange={(checked) => item.onCheckedChange(checked)}
        className="choice text-sm focus:bg-accent focus:text-accent-foreground"
      >
        <span aria-hidden="true" className="inline-flex size-4 shrink-0 items-center justify-center">
          <MenuItemIndicator>✓</MenuItemIndicator>
        </span>
        <span className="flex-1 min-w-0 truncate">{item.label}</span>
      </MenuCheckboxItem>
    )
  }
  return (
    <MenuItem
      key={item.id}
      data-slot="dropdown-menu-item"
      value={item.id}
      disabled={item.disabled}
      destructive={item.destructive}
      onSelect={() => item.action()}
      className="choice text-sm focus:bg-accent focus:text-accent-foreground"
    >
      {alignSlot && (
        <span aria-hidden="true" className="inline-flex size-4 shrink-0 items-center justify-center">
          {item.icon}
        </span>
      )}
      <span className="flex flex-1 min-w-0 items-center gap-2">{item.label}</span>
    </MenuItem>
  )
}

function renderEntries(items: MenuEntry[], narrow: boolean, alignSlot = needsSlot(items)): ReactNode {
  return items.map((item) => renderMenuEntry(item, narrow, alignSlot))
}

export function DropdownMenu({
  label,
  title,
  children,
  items,
  side = 'bottom',
  align = 'start',
  disabled,
  variant = 'row',
  context,
}: {
  label: string
  title?: string
  children: ReactNode
  side?: 'top' | 'bottom' | 'left' | 'right'
  align?: 'start' | 'end'
  disabled?: boolean
  variant?: 'row' | 'icon' | 'outline'
  context?: boolean
  items: MenuEntry[]
}) {
  const [narrow, setNarrow] = useState(() => matchMedia('(max-width: 767px)').matches)
  useEffect(() => {
    const media = matchMedia('(max-width: 767px)')
    const update = () => setNarrow(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  return (
    <Menu>
      {context ? (
        <MenuContextTrigger
          data-slot="dropdown-menu-trigger"
          disabled={disabled}
          aria-label={label}
          onKeyDown={(event) => {
            // Some platforms don't emit the contextmenu event for Shift+F10.
            if (disabled || event.defaultPrevented || !event.shiftKey || event.key !== 'F10') return
            event.preventDefault()
            event.target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
          }}
        >
          {children}
        </MenuContextTrigger>
      ) : (
        <MenuTrigger
          data-slot="dropdown-menu-trigger"
          aria-label={label}
          title={title}
          aria-description={title}
          disabled={disabled}
          className="btn"
          data-variant={variant}
        >
          {children}
        </MenuTrigger>
      )}
      <MenuContent
        data-slot="dropdown-menu-content"
        align={align}
        side={side}
        sideOffset={4}
        collisionPadding={8}
        className="popup bg-popover text-popover-foreground rounded-lg p-1 shadow-md overflow-y-auto overflow-x-hidden outline-none"
      >
        {renderEntries(items, narrow)}
      </MenuContent>
    </Menu>
  )
}
