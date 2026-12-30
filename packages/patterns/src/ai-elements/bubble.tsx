// Adapted from https://ui.shadcn.com/r/styles/radix-nova/bubble.json (MIT, see packages/ui/notices/LICENSE.shadcn.md).
import type { ReactNode } from 'react'

export function Bubble({
  variant = 'muted',
  align = 'start',
  children,
}: { children: ReactNode } & { variant?: 'muted' } & {
  align?: 'start' | 'end'
}) {
  return (
    <div
      data-slot="bubble"
      data-variant={variant}
      data-align={align}
      className="group/bubble relative flex w-fit min-w-0 flex-col gap-1"
    >
      {children}
    </div>
  )
}

export function BubbleContent({ children }: { children: ReactNode }) {
  return (
    <div
      data-slot="bubble-content"
      dir="auto"
      className="w-fit max-w-full min-w-0 overflow-hidden rounded-xl border border-transparent px-3 py-2 text-sm leading-relaxed wrap-break-word message-user whitespace-pre-wrap wrap-anywhere"
    >
      {children}
    </div>
  )
}
