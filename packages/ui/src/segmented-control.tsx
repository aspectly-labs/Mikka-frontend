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
  options: { value: string; label: string }[]
}) {
  return (
    <Primitive
      data-slot="segmented-control"
      aria-label={label}
      value={value}
      onValueChange={(next) => {
        if (next) onValueChange(next)
      }}
      className="inline-flex items-center gap-0.5 rounded-lg bg-muted p-0.5 text-xs"
    >
      <SegmentedControlIndicator
        data-slot="segmented-control-indicator"
        className="pointer-events-none rounded-md bg-background shadow-sm transition-transform duration-200 ease-out motion-reduce:transition-none"
      />
      {options.map((option) => (
        <SegmentedControlItem
          key={option.value}
          value={option.value}
          data-slot="segmented-control-item"
          className="relative inline-flex min-h-7 items-center justify-center rounded-md px-2.5 font-normal text-secondary-foreground whitespace-nowrap cursor-pointer outline-none transition-colors duration-150 hover:text-foreground data-checked:font-medium data-checked:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
        >
          {option.label}
        </SegmentedControlItem>
      ))}
    </Primitive>
  )
}
