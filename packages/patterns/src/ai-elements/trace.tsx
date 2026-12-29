// Adapted from https://ui.shadcn.com/r/styles/radix-nova/trace.json (MIT, see packages/ui/notices/LICENSE.shadcn.md).
import type { ReactNode } from 'react'

export function Trace({ children }: { children: ReactNode }) {
  return (
    <div data-slot="trace" className="flex w-full min-w-0 flex-col gap-2">
      {children}
    </div>
  )
}

export function TraceLine({
  status,
  children,
}: { children: ReactNode } & {
  status?: 'running' | 'error' | 'pending'
}) {
  return (
    <span
      data-slot="trace-line"
      data-status={status}
      className="flex w-fit max-w-full min-w-0 items-center gap-2 text-xs text-muted-foreground transition-colors"
    >
      {children}
    </span>
  )
}

export function TraceIcon({ children }: { children: ReactNode }) {
  return (
    <span
      data-slot="trace-icon"
      aria-hidden="true"
      className="flex size-4 shrink-0 items-center justify-center"
    >
      {children}
    </span>
  )
}

export function TraceTitle({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <span data-slot="trace-title" title={title} className="min-w-0 truncate">
      {children}
    </span>
  )
}

export function TraceDescription({ children }: { children: ReactNode }) {
  return (
    <span data-slot="trace-description" className="shrink-0 text-muted-foreground/70 tabular-nums">
      {children}
    </span>
  )
}
