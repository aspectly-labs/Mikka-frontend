import type { ReactNode } from 'react'
import {
  Popover as Primitive,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from '@ui-sdk/react/popover'

export function Popover({
  trigger,
  triggerLabel,
  triggerVariant = 'outline',
  title,
  contentLabel,
  description,
  children,
  open,
  defaultOpen,
  onOpenChange,
  side = 'bottom',
  align = 'start',
  sideOffset = 6,
  collisionPadding = 8,
  modal = false,
  dismissible = true,
  closeLabel,
  disabled,
}: {
  trigger: ReactNode
  triggerLabel?: string
  triggerVariant?: 'primary' | 'icon' | 'ghost' | 'outline' | 'row'
  title?: string
  contentLabel?: string
  description?: string
  children: ReactNode
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  side?: 'top' | 'bottom' | 'left' | 'right'
  align?: 'start' | 'center' | 'end'
  sideOffset?: number
  collisionPadding?: number
  modal?: boolean | 'trap-focus'
  dismissible?: boolean
  closeLabel?: string
  disabled?: boolean
}) {
  const dialogLabel = title
    ? undefined
    : (contentLabel ?? triggerLabel ?? (typeof trigger === 'string' ? trigger : undefined))
  return (
    <Primitive
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={onOpenChange ? (next) => onOpenChange(next) : undefined}
      modal={modal}
      dismissible={dismissible}
    >
      <PopoverTrigger
        data-slot="popover-trigger"
        data-variant={triggerVariant}
        aria-label={triggerLabel}
        disabled={disabled}
        className="btn inline-flex items-center justify-center gap-1.5 rounded-lg text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring pointer-coarse:min-h-11"
      >
        {trigger}
      </PopoverTrigger>
      <PopoverContent
        data-slot="popover-content"
        aria-label={dialogLabel}
        side={side}
        align={align}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className="z-50 flex flex-col gap-2.5 overflow-auto rounded-xl border border-border bg-popover p-3 text-sm text-popover-foreground shadow-md outline-none"
      >
        {(title || closeLabel) && (
          <div data-slot="popover-header" className="flex items-center justify-between gap-2">
            {title && (
              <PopoverTitle data-slot="popover-title" className="truncate text-sm font-semibold">
                {title}
              </PopoverTitle>
            )}
            {closeLabel && (
              <PopoverClose
                data-slot="popover-close"
                aria-label={closeLabel}
                className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-base text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:size-11"
              >
                ×
              </PopoverClose>
            )}
          </div>
        )}
        {description && (
          <PopoverDescription data-slot="popover-description" className="text-xs text-muted-foreground">
            {description}
          </PopoverDescription>
        )}
        {children}
      </PopoverContent>
    </Primitive>
  )
}
