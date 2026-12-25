import type { ReactNode } from 'react'
import { Dialog, DialogBackdrop, DialogContent, DialogTitle, DialogClose } from '@ui-sdk/react/dialog'
export function Modal({
  title,
  children,
  close,
  side,
}: {
  title: string
  children: ReactNode
  close: () => void
  side?: 'left' | 'right'
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogBackdrop
        data-slot="dialog-backdrop"
        className="modal-backdrop bg-foreground/10 supports-backdrop-filter:backdrop-blur-xs fixed inset-0 isolate z-40"
      />
      <DialogContent
        data-slot="dialog-content"
        className="modal bg-popover text-popover-foreground ring-foreground/10 gap-4 p-4 text-sm ring-1 fixed z-50 overflow-y-auto outline-none"
        data-side={side}
      >
        <div data-slot="dialog-header" className="flex items-center justify-between gap-3">
          <DialogTitle className="truncate text-base font-semibold">{title}</DialogTitle>
          <DialogClose aria-label="关闭" className="btn text-lg" data-variant="icon">
            ×
          </DialogClose>
        </div>
        {children}
      </DialogContent>
    </Dialog>
  )
}
