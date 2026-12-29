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
        className="btn inline-flex items-center justify-center gap-1.5 rounded-lg text-sm outline-none pointer-coarse:min-h-11"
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
        className="z-50 flex flex-col gap-3 overflow-auto rounded-xl border border-transparent bg-popover p-3.5 text-sm text-popover-foreground outline-none"
      >
        {(title || description || closeLabel) && (
          <div data-slot="popover-header" className="flex items-start justify-between gap-2">
            {(title || description) && (
              <div data-slot="popover-heading" className="flex min-w-0 flex-1 flex-col gap-0.5">
                {title && (
                  <PopoverTitle
                    data-slot="popover-title"
                    className="text-sm font-medium text-foreground wrap-anywhere"
                  >
                    {title}
                  </PopoverTitle>
                )}
                {description && (
                  <PopoverDescription
                    data-slot="popover-description"
                    className="text-xs text-muted-foreground wrap-anywhere"
                  >
                    {description}
                  </PopoverDescription>
                )}
              </div>
            )}
            {closeLabel && (
              <PopoverClose
                data-slot="popover-close"
                aria-label={closeLabel}
                className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-sm text-muted-foreground outline-none hover:bg-surface-wash hover:text-foreground pointer-coarse:size-11"
              >
                ×
              </PopoverClose>
            )}
          </div>
        )}
        {children}
      </PopoverContent>
    </Primitive>
  )
}
