import type { ReactNode } from 'react'
import {
  Menu,
  MenuTrigger,
  MenuContextTrigger,
  MenuContent,
  MenuItem,
  MenuCheckboxItem,
  MenuItemIndicator,
  MenuSeparator,
  MenuSub,
  MenuSubTrigger,
  MenuSubContent,
} from '@ui-sdk/react/menu'

type MenuEntry =
  | { kind: 'separator'; id: string }
  | { kind: 'submenu'; id: string; label: ReactNode; disabled?: boolean; items: MenuEntry[] }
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
      action: () => void
      disabled?: boolean
      destructive?: boolean
    }

function renderEntries(items: MenuEntry[]): ReactNode {
  return items.map((item) => {
    if (item.kind === 'separator') {
      return (
        <MenuSeparator
          key={item.id}
          render={<hr aria-hidden="true" />}
          className="my-2 border-t border-border"
        />
      )
    }
    if (item.kind === 'submenu') {
      return (
        <MenuSub key={item.id}>
          <MenuSubTrigger
            disabled={item.disabled}
            className="choice text-sm focus:bg-accent focus:text-accent-foreground"
          >
            <span className="flex flex-1 min-w-0 items-center gap-2">{item.label}</span>
            <span aria-hidden="true" className="ml-auto text-muted-foreground">
              ›
            </span>
          </MenuSubTrigger>
          <MenuSubContent
            sideOffset={4}
            collisionPadding={8}
            className="popup ring-foreground/10 bg-popover text-popover-foreground rounded-lg p-1 shadow-md ring-1 w-60 overflow-y-auto overflow-x-hidden outline-none"
          >
            {renderEntries(item.items)}
          </MenuSubContent>
        </MenuSub>
      )
    }
    if (item.kind === 'checkbox') {
      return (
        <MenuCheckboxItem
          key={item.id}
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
          <span className="flex flex-1 min-w-0 items-center gap-2">{item.label}</span>
        </MenuCheckboxItem>
      )
    }
    return (
      <MenuItem
        key={item.id}
        value={item.id}
        disabled={item.disabled}
        destructive={item.destructive}
        onSelect={() => item.action()}
        className="choice text-sm focus:bg-accent focus:text-accent-foreground"
      >
        {item.label}
      </MenuItem>
    )
  })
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
  return (
    <Menu>
      {context ? (
        <MenuContextTrigger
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
        align={align}
        side={side}
        sideOffset={4}
        collisionPadding={8}
        className="popup ring-foreground/10 bg-popover text-popover-foreground rounded-lg p-1 shadow-md ring-1 w-60 overflow-y-auto overflow-x-hidden outline-none"
      >
        {renderEntries(items)}
      </MenuContent>
    </Menu>
  )
}
