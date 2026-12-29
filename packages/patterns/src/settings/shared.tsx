import { useState, type ReactNode } from 'react'
import { useTranslation, type UseTranslationResponse } from 'react-i18next'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button, Modal, Picker } from '@mikka/ui'
import { Check, ChevronDown, Copy } from 'lucide-react'
import { Notice, useIntentKey } from '../controls'

export type SettingsT = UseTranslationResponse<'settings', undefined>['t']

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
      <span className="text-lg font-semibold tabular-nums">{value}</span>
      {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
    </div>
  )
}

export type Tone = 'neutral' | 'success' | 'working' | 'calm' | 'attention' | 'over' | 'destructive'

export function StatusPill({
  tone = 'neutral',
  dot,
  children,
}: {
  tone?: Tone
  dot?: boolean
  children: ReactNode
}) {
  return (
    <span data-slot="status-pill" data-tone={tone} className="settings-pill">
      {dot && <span aria-hidden="true" data-tone={tone} className="settings-dot" />}
      <span>{children}</span>
    </span>
  )
}

export function IconTile({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span aria-hidden="true" data-slot="icon-tile" data-tone={tone} className="settings-tile">
      {children}
    </span>
  )
}

export function SettingsSkeleton({
  label,
  variant = 'cards',
  count = 2,
}: {
  label: string
  variant?: 'hero' | 'cards' | 'rows'
  count?: number
}) {
  const slots = Array.from({ length: count }, (_, idx) => idx)
  return (
    <div data-slot="settings-skeleton" className="flex flex-col gap-3">
      <span role="status" className="sr-only">
        {label}
      </span>
      {variant === 'hero' ? (
        <div
          aria-busy="true"
          aria-hidden="true"
          className="flex flex-col gap-4 rounded-xl border bg-card p-5"
        >
          <div className="flex items-center justify-between gap-3">
            <span className="settings-skeleton-bar h-7 w-48" />
            <span className="settings-skeleton-bar h-5 w-20" />
          </div>
          <span className="settings-skeleton-bar h-4 w-64" />
          <span className="settings-skeleton-bar h-32 w-full" />
        </div>
      ) : variant === 'cards' ? (
        <div aria-busy="true" aria-hidden="true" className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {slots.map((slot) => (
            <div key={slot} className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <div className="flex items-center gap-3">
                <span className="settings-skeleton-bar size-9 shrink-0" />
                <div className="flex flex-1 flex-col gap-1.5">
                  <span className="settings-skeleton-bar h-4 w-28" />
                  <span className="settings-skeleton-bar h-3 w-40" />
                </div>
              </div>
              <span className="settings-skeleton-bar h-3 w-full" />
              <div className="flex justify-end border-t pt-3">
                <span className="settings-skeleton-bar h-8 w-24" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div aria-busy="true" aria-hidden="true" className="flex flex-col divide-y rounded-xl border bg-card">
          {slots.map((slot) => (
            <div key={slot} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="flex flex-col gap-1.5">
                <span className="settings-skeleton-bar h-4 w-36" />
                <span className="settings-skeleton-bar h-3 w-52" />
              </div>
              <span className="settings-skeleton-bar h-7 w-20" />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function EmptyStateCard({
  icon,
  title,
  action,
}: {
  icon: ReactNode
  title: string
  action?: ReactNode
}) {
  return (
    <div
      data-slot="empty-state"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4"
    >
      <div className="flex items-center gap-3 min-w-0">
        <IconTile>{icon}</IconTile>
        <p className="text-xs text-muted-foreground">{title}</p>
      </div>
      {action}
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
  const { t } = useTranslation('common')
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
        {copied ? t('Copied') : label}
      </Button>
      {failed && <span className="text-xs text-destructive">{t('Copy failed')}</span>}
    </>
  )
}

function ConfirmModal({
  title,
  message,
  confirmLabel,
  error,
  isPending,
  onClose,
  onConfirm,
}: {
  title: string
  message: string
  confirmLabel: string
  error: unknown
  isPending: boolean
  onClose: () => void
  onConfirm: () => void
}) {
  const { t } = useTranslation('common')
  return (
    <Modal title={title} closeLabel={t('Close', { ns: 'shell' })} close={onClose}>
      <p className="text-sm text-muted-foreground">{message}</p>
      <Notice error={error} />
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button variant="primary" disabled={isPending} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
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
    <ConfirmModal
      title={title}
      message={message}
      confirmLabel={confirmLabel}
      error={error}
      isPending={isPending}
      onClose={onClose}
      onConfirm={onConfirm}
    />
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
