import type { ReactNode } from 'react'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'

export function Disclosure({
  defaultOpen,
  open,
  onOpenChange,
  trigger,
  children,
}: {
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  trigger: ReactNode
  children: ReactNode
}) {
  return (
    <Collapsible
      data-slot="collapsible"
      defaultOpen={defaultOpen}
      open={open}
      onOpenChange={onOpenChange ? (next) => onOpenChange(next) : undefined}
      className="flex min-w-0 flex-col"
    >
      <CollapsibleTrigger
        data-slot="collapsible-trigger"
        className="group/disclosure flex w-full min-w-0 items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-muted-foreground cursor-pointer outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">{trigger}</span>
        <span
          aria-hidden="true"
          data-slot="disclosure-chevron"
          className="shrink-0 text-muted-foreground transition-transform group-data-open/disclosure:rotate-90"
        >
          ›
        </span>
      </CollapsibleTrigger>
      <CollapsiblePanel data-slot="collapsible-panel" className="flex min-w-0 flex-col">
        {children}
      </CollapsiblePanel>
    </Collapsible>
  )
}
