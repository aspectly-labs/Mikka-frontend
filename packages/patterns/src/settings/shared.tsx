import { useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button, Modal, Picker } from '@mikka/ui'
import { Check, ChevronDown, Copy } from 'lucide-react'
import { Notice, useIntentKey } from '../controls'

export const agentLabel = (id: string) =>
  id === 'claude_code' ? 'Claude Code' : id === 'codex' ? 'Codex' : id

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

export function PickerField({
  label,
  value,
  items,
  change,
  disabled,
}: {
  label: string
  value: string
  items: { id: string; label: string }[]
  change: (next: string) => void
  disabled?: boolean
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs font-medium">{label}</span>
      <Picker disabled={disabled} label={label} value={value} items={items} change={change}>
        <span className="truncate">{items.find((i) => i.id === value)?.label}</span>
        <ChevronDown />
      </Picker>
    </div>
  )
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)

  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setFailed(false)
          navigator.clipboard.writeText(text).then(
            () => {
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            },
            () => setFailed(true),
          )
        }}
      >
        {copied ? <Check /> : <Copy />}
        {copied ? '已复制' : label}
      </Button>
      {failed && <span className="text-xs text-destructive">复制失败</span>}
    </>
  )
}

export function renderConfirmModal(
  title: string,
  message: string,
  confirmLabel: string,
  error: unknown,
  isPending: boolean,
  onClose: () => void,
  onConfirm: () => void,
) {
  return (
    <Modal title={title} close={onClose}>
      <p className="text-sm text-muted-foreground">{message}</p>
      <Notice error={error} />
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          取消
        </Button>
        <Button variant="primary" disabled={isPending} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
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
