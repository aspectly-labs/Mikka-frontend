import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { loadAutomationsApi, type Schedule } from '@mikka/client'
import { Button, Input, Switch } from '@mikka/ui'
import { Globe, Link2, RotateCcw, X } from 'lucide-react'
import { Notice, useIntentKey } from './controls'
import { CopyButton, Field, StatusPill } from './settings/shared'
import type { TriggerDraft } from './AutomationTriggerModel'

function WebhookUrlPanel(p: { scope: string; workspace: string; item: Schedule; canManageKey: boolean }) {
  const { t } = useTranslation('planning')
  const { scope, workspace, item, canManageKey } = p
  const client = useQueryClient()
  const intents = useIntentKey()
  const [revealedUrl, setRevealedUrl] = useState<string | null>(null)
  const [confirmRotate, setConfirmRotate] = useState(false)

  const generate = useMutation({
    mutationFn: async (version: number) => {
      const { automationsApi } = await loadAutomationsApi()
      const key = intents.keyFor('webhook-key:' + item.id + ':' + version)
      const res = await automationsApi.generateWebhookKey(workspace, item.id, version, key)
      return { schedule: res.schedule, url: automationsApi.webhookUrl(res.key), version }
    },
    onSuccess: ({ schedule, url, version }) => {
      intents.clear('webhook-key:' + item.id + ':' + version)
      setConfirmRotate(false)
      setRevealedUrl(url)
      client.setQueryData<{ automation: Schedule | null } | undefined>(
        [scope, 'automationDetail', schedule.id],
        (prev) => ({
          automation: prev?.automation ? { ...prev.automation, ...schedule } : schedule,
        }),
      )
    },
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: [scope, 'automationDetail', item.id] }),
        client.invalidateQueries({ queryKey: [scope, 'schedules'] }),
      ]),
  })

  return (
    <div className="flex flex-col gap-2">
      {revealedUrl ? (
        <div
          data-slot="webhook-url-reveal"
          role="region"
          aria-label={t('Webhook')}
          className="flex flex-col gap-2 rounded-lg border bg-muted p-2.5 text-xs"
        >
          <span className="font-medium text-muted-foreground">{t('Shown once')}</span>
          <code className="break-all text-foreground">{revealedUrl}</code>
          <div className="flex flex-wrap items-center gap-2">
            <CopyButton text={revealedUrl} label={t('Copy URL')} />
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/50 px-3 py-2 text-xs">
          <span className="truncate text-muted-foreground">
            {item.webhook_key_set ? '••••••••••••••••••••••••' : t('No URL yet')}
          </span>
          {canManageKey && !confirmRotate && (
            <Button
              variant="outline"
              disabled={generate.isPending}
              onClick={() => {
                generate.reset()
                if (item.webhook_key_set) setConfirmRotate(true)
                else generate.mutate(item.version)
              }}
            >
              {item.webhook_key_set ? <RotateCcw aria-hidden="true" /> : <Link2 aria-hidden="true" />}
              {generate.isPending
                ? t('Generating…')
                : item.webhook_key_set
                  ? t('Rotate URL')
                  : t('Generate URL')}
            </Button>
          )}
        </div>
      )}
      {canManageKey && confirmRotate && (
        <div
          data-slot="webhook-rotate-confirm"
          role="region"
          aria-label={t('Rotate URL')}
          className="flex flex-col gap-2 rounded-lg border bg-muted p-2.5 text-xs"
        >
          <p className="text-foreground">{t('Previous URL will stop working.')}</p>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button variant="outline" disabled={generate.isPending} onClick={() => setConfirmRotate(false)}>
              {t('Cancel', { ns: 'common' })}
            </Button>
            <Button
              variant="primary"
              disabled={generate.isPending}
              onClick={() => generate.mutate(item.version)}
            >
              {generate.isPending ? t('Generating…') : t('Confirm rotate')}
            </Button>
          </div>
        </div>
      )}
      <Notice error={generate.error} />
    </div>
  )
}

export function AutomationWebhookCard(p: {
  scope: string
  workspace: string
  item?: Schedule
  webhook: TriggerDraft['webhook']
  disabled?: boolean
  canManageKey?: boolean
  onChange: (next: TriggerDraft['webhook']) => void
  onRemove: () => void
}) {
  const { t } = useTranslation('planning')
  const { item, webhook, disabled, onChange, onRemove } = p
  const [grouping, setGrouping] = useState(() => Number(webhook.batchMinutes) > 0)
  const [syncedVersion, setSyncedVersion] = useState(item?.version)
  if (item?.version !== syncedVersion) {
    setSyncedVersion(item?.version)
    setGrouping(Number(webhook.batchMinutes) > 0)
  }
  const hasPersistedWebhook = Boolean(item?.definition.webhook)

  return (
    <div data-slot="automation-webhook" className="flex flex-col gap-3 rounded-xl border bg-card px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Globe aria-hidden="true" />
          <span className="text-sm font-medium text-foreground">{t('Request received')}</span>
          {hasPersistedWebhook && item && (
            <StatusPill tone={item.webhook_key_set && item.status === 'active' ? 'success' : 'neutral'}>
              {item.webhook_key_set
                ? item.status === 'active'
                  ? t('URL active')
                  : t('URL configured')
                : t('No URL yet')}
            </StatusPill>
          )}
        </div>
        <Button variant="icon" aria-label={t('Remove trigger')} disabled={disabled} onClick={onRemove}>
          <X aria-hidden="true" />
        </Button>
      </div>
      {hasPersistedWebhook && item ? (
        <WebhookUrlPanel
          scope={p.scope}
          workspace={p.workspace}
          item={item}
          canManageKey={Boolean(p.canManageKey)}
        />
      ) : (
        <p className="text-xs text-muted-foreground">{t('Generate URL after saving')}</p>
      )}
      <div className="flex flex-col gap-2.5 border-t pt-3">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-foreground">{t('Group events')}</span>
          <Switch
            aria-label={t('Group events')}
            checked={grouping}
            disabled={disabled}
            onCheckedChange={(checked) => {
              setGrouping(checked)
              onChange({
                ...webhook,
                batchMinutes: checked ? (Number(webhook.batchMinutes) > 0 ? webhook.batchMinutes : '5') : '0',
              })
            }}
          />
        </div>
        {grouping && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">{t('Wait time')}</span>
            <div className="w-20">
              <Input
                type="number"
                aria-label={t('Wait time')}
                value={webhook.batchMinutes}
                disabled={disabled}
                onChange={(e) => onChange({ ...webhook, batchMinutes: e.currentTarget.value })}
              />
            </div>
            <span className="text-xs text-muted-foreground">{t('min')}</span>
          </div>
        )}
      </div>
      <Field label={t('Run condition')}>
        <Input
          value={webhook.runWhen}
          placeholder={t('Optional condition')}
          maxLength={500}
          disabled={disabled}
          onChange={(e) => onChange({ ...webhook, runWhen: e.currentTarget.value })}
        />
      </Field>
    </div>
  )
}
