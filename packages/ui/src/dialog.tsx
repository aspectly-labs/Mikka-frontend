import type { ReactNode } from 'react'
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@ui-sdk/react/dialog'

export function Modal({
  title,
  description,
  children,
  close,
  side,
  closeLabel = 'Close',
  dismissible = true,
  alert = false,
}: {
  title: string
  description?: string
  children: ReactNode
  close: () => void
  side?: 'left' | 'right'
  closeLabel?: string
  dismissible?: boolean
  alert?: boolean
}) {
  return (
    <Dialog
      open
      dismissible={dismissible}
      closeOnOutsidePress={alert ? false : dismissible}
      onOpenChange={(open, details) => {
        if (open) return
        if (!dismissible) {
          details?.cancel?.()
          return
        }
        close()
      }}
    >
      <DialogBackdrop
        data-slot="dialog-backdrop"
        className="modal-backdrop bg-foreground/20 fixed inset-0 isolate z-40"
      />
      <DialogContent
        data-slot="dialog-content"
        className="modal bg-popover text-popover-foreground ring-foreground/10 gap-4 p-4 text-sm ring-1 fixed z-50 overflow-y-auto outline-none"
        data-side={side}
      >
        <div data-slot="dialog-header" className="flex items-center justify-between gap-3">
          <DialogTitle className="min-w-0 wrap-anywhere text-base font-semibold">{title}</DialogTitle>
          <DialogClose
            aria-label={closeLabel}
            disabled={!dismissible}
            className="btn text-lg"
            data-variant="icon"
          >
            ×
          </DialogClose>
        </div>
        {description && (
          <DialogDescription className="wrap-anywhere text-sm text-muted-foreground">
            {description}
          </DialogDescription>
        )}
        {children}
      </DialogContent>
    </Dialog>
  )
}
