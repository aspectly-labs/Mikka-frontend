import type { ReactNode } from 'react'
import { Menu, MenuTrigger, MenuContextTrigger, MenuContent, MenuItem } from '@ui-sdk/react/menu'

export function DropdownMenu({
  label,
  children,
  items,
  side = 'bottom',
  disabled,
  context,
}: {
  label: string
  children: ReactNode
  side?: 'top' | 'bottom'
  disabled?: boolean
  context?: boolean
  items: { id: string; label: ReactNode; action: () => void }[]
}) {
  return (
    <Menu onAction={(id) => items.find((item) => item.id === id)?.action()}>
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
        <MenuTrigger aria-label={label} disabled={disabled} className="btn" data-variant="row">
          {children}
        </MenuTrigger>
      )}
      <MenuContent
        align="start"
        side={side}
        sideOffset={4}
        collisionPadding={8}
        className="popup ring-foreground/10 bg-popover text-popover-foreground rounded-lg p-1 shadow-md ring-1 w-60 overflow-y-auto overflow-x-hidden outline-none"
      >
        {items.map((item) => (
          <MenuItem
            key={item.id}
            value={item.id}
            className="choice text-sm focus:bg-accent focus:text-accent-foreground"
          >
            {item.label}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  )
}
