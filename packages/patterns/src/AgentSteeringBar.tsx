import { useTranslation } from 'react-i18next'
import { CornerDownRight, LoaderCircle, SendHorizontal, X } from 'lucide-react'
import { Button } from '@mikka/ui'
import type { Detail } from '@mikka/client'

type PendingMessage = NonNullable<Detail['delivery']>['queued'][number]
export type QueuedSteeringItem = Pick<PendingMessage, 'id' | 'text' | 'status' | 'canSendNow'> & {
  queuedAt?: number | string
  steering?: boolean
}

export type AgentSteeringBarProps = {
  items: readonly QueuedSteeringItem[]
  disabled?: boolean
  onSteerNow?: (id: string) => void
  onCancel: (id: string) => void
  onClearAll?: () => void
}

export function AgentSteeringBar({
  items,
  disabled,
  onSteerNow,
  onCancel,
  onClearAll,
}: AgentSteeringBarProps) {
  const { t } = useTranslation('threads')
  if (items.length === 0) return null
  const queued = items.every((item) => item.status === 'queued')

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
              <Button variant="ghost" disabled={disabled} onClick={onClearAll}>
                {t('Clear all')}
              </Button>
            </div>
          )}
        </div>
        <div data-slot="steering-chips" className="flex max-h-32 flex-col gap-1 overflow-y-auto">
          {items.map((item) => {
            const busy = Boolean(disabled || item.steering)
            return (
              <div
                key={item.id}
                data-slot="steering-chip"
                data-steering={item.steering ? '' : undefined}
                className="steering-chip flex min-w-0 items-center gap-2 rounded-lg bg-muted/50 py-1 pl-2.5 pr-1 text-xs text-foreground transition-colors hover:bg-muted/80"
              >
                <span aria-hidden="true" className="inline-flex shrink-0 items-center text-muted-foreground">
                  <CornerDownRight aria-hidden="true" />
                </span>
                <span data-slot="steering-chip-text" title={item.text} className="min-w-0 flex-1 truncate">
                  {item.text}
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
                  <span className="text-destructive">{t('Delivery failed')}</span>
                ) : (
                  <span className="text-muted-foreground">{t('Sending…')}</span>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
