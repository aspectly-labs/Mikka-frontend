import type { ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useIntentKey } from '../controls'

export function CardList({ children }: { children: ReactNode }) {
  return <div className="flex flex-col divide-y rounded-xl border bg-card">{children}</div>
}

export function Row({ title, meta, children }: { title: ReactNode; meta?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
      <div className="flex flex-col min-w-0">
        <span className="font-medium wrap-anywhere">{title}</span>
        {meta && <span className="text-xs text-muted-foreground wrap-anywhere">{meta}</span>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  )
}

export function StatCard({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border bg-card p-4">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-lg font-semibold">{value}</span>
      {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
    </div>
  )
}

export function Block({
  title,
  action,
  children,
}: {
  title: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium">{title}</h2>
        {action}
      </div>
      {children}
    </div>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1 text-xs font-medium">
      {label}
      {children}
    </label>
  )
}

export function useAction<TArgs, TRes = unknown>(
  intent: (args: TArgs) => string,
  fn: (args: TArgs, key: string) => Promise<TRes>,
  invalidate?: readonly (readonly unknown[])[],
  done?: (data: TRes, args: TArgs) => void,
) {
  const client = useQueryClient()
  const intents = useIntentKey()
  return useMutation({
    mutationFn: (args: TArgs) => fn(args, intents.keyFor(intent(args))),
    onSuccess: (data, args) => {
      intents.clear(intent(args))
      if (invalidate) {
        for (const queryKey of invalidate) void client.invalidateQueries({ queryKey })
      }
      done?.(data, args)
    },
  })
}
