import type { ComponentProps, ReactNode } from 'react'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'

export function Disclosure({
  defaultOpen,
  open,
  onOpenChange,
  onTriggerKeyDown,
  trigger,
  trailing,
  children,
}: {
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onTriggerKeyDown?: ComponentProps<typeof CollapsibleTrigger>['onKeyDown']
  trigger: ReactNode
  trailing?: ReactNode
  children: ReactNode
}) {
  const triggerControl = (
    <CollapsibleTrigger
      data-slot="collapsible-trigger"
      onKeyDown={onTriggerKeyDown}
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
  )
  return (
    <Collapsible
      data-slot="collapsible"
      defaultOpen={defaultOpen}
      open={open}
      onOpenChange={onOpenChange ? (next) => onOpenChange(next) : undefined}
      className="flex min-w-0 flex-col"
    >
      {trailing ? (
        <div data-slot="collapsible-header" className="flex min-w-0 items-center gap-1">
          <div className="min-w-0 flex-1">{triggerControl}</div>
          <div data-slot="collapsible-trailing" className="flex shrink-0 items-center gap-1">
            {trailing}
          </div>
        </div>
      ) : (
        triggerControl
      )}
      <CollapsiblePanel data-slot="collapsible-panel" className="flex min-w-0 flex-col">
        {children}
      </CollapsiblePanel>
    </Collapsible>
  )
}
