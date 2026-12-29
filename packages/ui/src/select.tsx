import type { ReactNode } from 'react'
import { Select, SelectTrigger, SelectContent, SelectItem } from '@ui-sdk/react/select'
export function Picker({
  label,
  value,
  items,
  selectedIcon,
  change,
  children,
  disabled,
}: {
  label: string
  value: string
  items: { id: string; label: string; disabled?: boolean; icon?: ReactNode }[]
  selectedIcon?: ReactNode
  change: (id: string) => void
  children: ReactNode
  disabled?: boolean
}) {
  return (
    <Select
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (next) change(next)
      }}
    >
      <SelectTrigger
        data-slot="select-trigger"
        className="btn data-placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring gap-1.5 rounded-lg bg-transparent py-2 pe-2 ps-2.5 text-sm select-none focus-visible:ring-3 flex w-fit items-center justify-between whitespace-nowrap outline-none disabled:cursor-not-allowed disabled:opacity-50"
        data-size="default"
        aria-label={label}
      >
        {selectedIcon ?? items.find((item) => item.id === value)?.icon}
        {children}
      </SelectTrigger>
      <SelectContent
        data-slot="select-content"
        className="popup bg-popover text-popover-foreground ring-foreground/10 rounded-lg shadow-md ring-1 relative isolate overflow-y-auto overflow-x-hidden"
        align="start"
        side="bottom"
        sideOffset={4}
        alignItemWithTrigger
      >
        {items.map((item) => (
          <SelectItem
            className="choice focus:bg-accent focus:text-accent-foreground hover:bg-accent hover:text-accent-foreground data-highlighted:bg-accent data-highlighted:text-accent-foreground"
            key={item.id}
            value={item.id}
            label={item.label}
            disabled={item.disabled}
          >
            {item.icon}
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
