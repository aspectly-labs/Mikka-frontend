// Adapted from https://ui.shadcn.com/r/styles/radix-nova/message.json (MIT, see packages/ui/notices/LICENSE.shadcn.md).
import type { ReactNode } from 'react'

export function MessageGroup({ children }: { children: ReactNode }) {
  return (
    <div data-slot="message-group" className="flex min-w-0 flex-col mx-auto w-full max-w-3xl gap-4 p-4 pb-6">
      {children}
    </div>
  )
}

export function Message({
  align = 'start',
  children,
}: { children: ReactNode } & { align?: 'start' | 'end' }) {
  return (
    <div
      data-slot="message"
      data-align={align}
      className="group/message relative flex w-full min-w-0 gap-2 text-sm"
    >
      {children}
    </div>
  )
}

export function MessageContent({ children }: { children: ReactNode }) {
  return (
    <div data-slot="message-content" className="flex w-full min-w-0 flex-col gap-1.5 wrap-break-word">
      {children}
    </div>
  )
}

export function MessageHeader({ children }: { children: ReactNode }) {
  return (
    <div
      data-slot="message-header"
      className="flex max-w-full min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground"
    >
      {children}
    </div>
  )
}

export function MessageFooter({ children, modelLabel }: { children: ReactNode; modelLabel?: string }) {
  return (
    <div
      data-slot="message-footer"
      className="flex max-w-full min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground"
    >
      {children}
      {modelLabel && (
        <span className="truncate" dir="auto" title={modelLabel}>
          {modelLabel}
        </span>
      )}
    </div>
  )
}
