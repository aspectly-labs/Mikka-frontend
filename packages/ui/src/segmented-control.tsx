import type { ReactNode } from 'react'
import {
  SegmentedControl as Primitive,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control'

export function SegmentedControl({
  label,
  value,
  onValueChange,
  options,
}: {
  label: string
  value: string
  onValueChange: (next: string) => void
  options: { value: string; label: string; icon?: ReactNode }[]
}) {
  return (
    <Primitive
      data-slot="segmented-control"
      aria-label={label}
      value={value}
      onValueChange={(next) => {
        if (next) onValueChange(next)
      }}
      className="inline-flex max-w-full min-w-0 items-center gap-0.5 overflow-x-auto rounded-lg bg-surface-wash p-0.5 text-xs select-none"
    >
      <SegmentedControlIndicator
        data-slot="segmented-control-indicator"
        className="pointer-events-none rounded-md bg-surface-pill shadow-control"
      />
      {options.map((option) => (
        <SegmentedControlItem
          key={option.value}
          value={option.value}
          data-slot="segmented-control-item"
          className="relative inline-flex min-h-7 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2.5 font-medium whitespace-nowrap text-muted-foreground outline-none hover:text-foreground data-checked:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
        >
          {option.icon}
          <span>{option.label}</span>
        </SegmentedControlItem>
      ))}
    </Primitive>
  )
}
