import { UnconfirmedMessage } from './SendFailure'
import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowUpDown, Check, CornerDownRight, LoaderCircle, Pencil, SendHorizontal, X } from 'lucide-react'
import { Button, DropdownMenu, Textarea } from '@mikka/ui'
import { personMessageFiles, type Detail } from '@mikka/client'
import { isImeConfirming } from './shortcutGuards'
import { shortcutHint } from './usePersonalPreferences'
import { COMPOSER_MAX_LENGTH } from './composerShared'

type PendingMessage = NonNullable<Detail['delivery']>['queued'][number]
export type QueuedSteeringItem = Pick<
  PendingMessage,
  'id' | 'text' | 'status' | 'canSendNow' | 'moveUpToken' | 'moveDownToken'
> & {
  queuedAt?: number | string
  steering?: boolean
}

export type AgentSteeringBarProps = {
  items: readonly QueuedSteeringItem[]
  disabled?: boolean
  onMove?: (id: string, action: 'moveUp' | 'moveDown') => void
  onSteerNow?: (id: string) => void
  onEdit?: (id: string, text: string) => boolean | void | Promise<boolean | void>
  onCancel: (id: string) => void
  onClearAll?: () => void
}

function SteeringEditRow({
  value,
  refs,
  names,
  disabled,
  onChange,
  onSave,
  onAbort,
}: {
  value: string
  refs: string
  names: string
  disabled: boolean
  onChange: (next: string) => void
  onSave: (next: string) => void
  onAbort: () => void
}) {
  const { t } = useTranslation('threads')
  const shortcut = shortcutHint('Mod+Enter')
  const prefix = refs ? refs + '\n\n' : ''
  const next = (prefix + value).trim()
  const canSave = !disabled && next.length > 0 && next.length <= COMPOSER_MAX_LENGTH
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (canSave) onSave(next)
  }
  return (
    <form onSubmit={handleSubmit} className="steering-edit-form flex min-w-0 flex-1 items-center gap-1">
      <div className="min-w-0 flex-1">
        {names && (
          <div className="truncate text-muted-foreground" title={names}>
            {names}
          </div>
        )}
        <Textarea
          rows={3}
          aria-label={t('Edit queued message')}
          value={value}
          maxLength={Math.max(0, COMPOSER_MAX_LENGTH - prefix.length)}
          disabled={disabled}
          autoFocus
          onChange={(event) => onChange(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (isImeConfirming(event) || event.repeat) return
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault()
              if (canSave) onSave(next)
            } else if (event.key === 'Escape') {
              event.preventDefault()
              onAbort()
            }
          }}
        />
      </div>
      <Button
        type="submit"
        variant="icon"
        aria-label={t('Save queued message')}
        aria-keyshortcuts={shortcut.aria}
        title={t('Save queued message')}
        disabled={!canSave}
      >
        <Check aria-hidden="true" />
      </Button>
      <Button
        variant="icon"
        aria-label={t('Cancel edit')}
        aria-keyshortcuts="Escape"
        title={t('Cancel edit')}
        disabled={disabled}
        onClick={onAbort}
      >
        <X aria-hidden="true" />
      </Button>
    </form>
  )
}

type SteeringChipProps = {
  item: QueuedSteeringItem
  busy: boolean
  isEditing: boolean
  editDraft: string
  onEditDraftChange: (value: string) => void
  onStartEdit: (text: string) => void
  onSaveEdit: (next: string) => void
  onAbortEdit: () => void
  onMove?: AgentSteeringBarProps['onMove']
  onSteerNow?: (id: string) => void
  onEdit?: (id: string, text: string) => boolean | void | Promise<boolean | void>
  onCancel: (id: string) => void
}

function SteeringChip({
  item,
  busy,
  isEditing,
  editDraft,
  onEditDraftChange,
  onStartEdit,
  onSaveEdit,
  onAbortEdit,
  onMove,
  onSteerNow,
  onEdit,
  onCancel,
}: SteeringChipProps) {
  const { t } = useTranslation('threads')
  const { files, text } = personMessageFiles(item.text)
  const names = files.map((file) => file.name).join(', ')
  const preview = [names, text].filter(Boolean).join('\n')
  return (
    <div
      data-slot="steering-chip"
      data-steering={item.steering ? '' : undefined}
      className="steering-chip flex min-w-0 items-center gap-2 rounded-lg bg-muted/50 py-1 pl-2.5 pr-1 text-xs text-foreground transition-colors hover:bg-muted/80"
    >
      {item.status !== 'failed' && (
        <span aria-hidden="true" className="inline-flex shrink-0 items-center text-muted-foreground">
          <CornerDownRight aria-hidden="true" />
        </span>
      )}
      {isEditing ? (
        <SteeringEditRow
          value={editDraft}
          names={names}
          refs={item.text.slice(0, item.text.length - text.length).trimEnd()}
          disabled={busy}
          onChange={onEditDraftChange}
          onSave={onSaveEdit}
          onAbort={onAbortEdit}
        />
      ) : (
        <>
          <span
            data-slot="steering-chip-text"
            title={preview}
            className="min-w-0 flex-1 line-clamp-2 whitespace-pre-wrap wrap-anywhere"
          >
            {preview}
          </span>
          {item.status === 'queued' ? (
            <div className="flex shrink-0 items-center gap-1">
              {onSteerNow && item.canSendNow === true && (
                <Button variant="outline" disabled={busy} onClick={() => onSteerNow(item.id)}>
                  {item.steering ? (
                    <span className="thinking-spinner inline-flex items-center text-status-working">
                      <LoaderCircle aria-hidden="true" />
                    </span>
                  ) : (
                    <SendHorizontal aria-hidden="true" />
                  )}
                  {item.steering ? t('Steering…') : t('Steer now')}
                </Button>
              )}
              {onMove && (item.moveUpToken || item.moveDownToken) && (
                <DropdownMenu
                  variant="icon"
                  label={t('Reorder queued message')}
                  title={t('Reorder queued message')}
                  align="end"
                  disabled={busy}
                  items={[
                    { id: 'up', label: t('Move up'), action: () => onMove(item.id, 'moveUp') },
                    { id: 'down', label: t('Move down'), action: () => onMove(item.id, 'moveDown') },
                  ].filter(({ id }) => (id === 'up' ? item.moveUpToken : item.moveDownToken))}
                >
                  <ArrowUpDown aria-hidden="true" />
                </DropdownMenu>
              )}
              {onEdit && (
                <Button
                  variant="icon"
                  aria-label={t('Edit queued message')}
                  title={t('Edit queued message')}
                  disabled={busy}
                  onClick={() => onStartEdit(text)}
                >
                  <Pencil aria-hidden="true" />
                </Button>
              )}
              <Button
                variant="icon"
                aria-label={t('Cancel queued message')}
                title={t('Cancel queued message')}
                disabled={busy}
                onClick={() => onCancel(item.id)}
              >
                <X aria-hidden="true" />
              </Button>
            </div>
          ) : item.status === 'failed' ? (
            <UnconfirmedMessage text={item.text} />
          ) : (
            <span className="text-muted-foreground">{t('Sending…')}</span>
          )}
        </>
      )}
    </div>
  )
}

export function AgentSteeringBar({
  items,
  disabled,
  onMove,
  onSteerNow,
  onEdit,
  onCancel,
  onClearAll,
}: AgentSteeringBarProps) {
  const { t } = useTranslation('threads')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!editingId) return
    const active = items.find((item) => item.id === editingId)
    if (!active || active.status !== 'queued') setEditingId(null)
  }, [items, editingId])

  if (items.length === 0) return null
  const queued = items.every((item) => item.status === 'queued')

  const saveEdit = (item: QueuedSteeringItem, next: string) => {
    if (next === item.text.trim() || !onEdit) {
      setEditingId(null)
      return
    }
    const result = onEdit(item.id, next)
    if (result && typeof (result as Promise<unknown>).then === 'function') {
      setSaving(true)
      void (result as Promise<boolean | void>)
        .then((ok) => {
          if (ok !== false) setEditingId((cur) => (cur === item.id ? null : cur))
        })
        .finally(() => setSaving(false))
      return
    }
    if (result !== false) setEditingId(null)
  }

  return (
    <div
      role="region"
      aria-label={t('Queued steering messages')}
      aria-live="polite"
      data-slot="agent-steering-bar"
      className="steering-bar w-full pb-2"
    >
      <div className="steering-surface flex flex-col gap-1.5 rounded-2xl border border-border/80 bg-card px-3 py-2 shadow-xs">
        <div className="flex items-center justify-between gap-2 px-0.5 text-xs text-muted-foreground">
          <div className="flex min-w-0 items-center gap-2">
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-working" />
            <span data-slot="steering-heading" className="truncate font-medium text-foreground">
              {queued ? t('Queued for next step') : t('Message queue')}
            </span>
            {items.length > 1 && (
              <span
                data-slot="steering-count"
                className="rounded-sm bg-muted px-1.5 py-0.5 text-xs tabular-nums text-muted-foreground"
              >
                {items.length}
              </span>
            )}
          </div>
          {queued && onClearAll && items.length > 1 && (
            <div className="steering-bar-actions">
              <Button variant="ghost" disabled={disabled || saving} onClick={onClearAll}>
                {t('Clear all')}
              </Button>
            </div>
          )}
        </div>
        <div data-slot="steering-chips" className="flex max-h-40 flex-col gap-1 overflow-y-auto">
          {items.map((item) => (
            <SteeringChip
              key={item.id}
              item={item}
              busy={Boolean(disabled || saving || item.steering)}
              isEditing={editingId === item.id && item.status === 'queued' && Boolean(onEdit)}
              editDraft={editDraft}
              onEditDraftChange={setEditDraft}
              onStartEdit={(text) => {
                setEditingId(item.id)
                setEditDraft(text)
              }}
              onSaveEdit={(next) => saveEdit(item, next)}
              onAbortEdit={() => setEditingId(null)}
              onMove={onMove}
              onSteerNow={onSteerNow}
              onEdit={onEdit}
              onCancel={onCancel}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
