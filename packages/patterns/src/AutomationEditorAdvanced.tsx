import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { api } from '@mikka/client'
import { Disclosure, Input, Switch } from '@mikka/ui'
import { Notice } from './controls'
import { Field, PickerField } from './settings/shared'
import type { AdvancedDraft } from './AutomationTriggerModel'

export function AutomationEditorAdvanced(p: {
  scope: string
  workspace: string
  allowSlackNotify: boolean
  sameThreadLocked: boolean
  draft: AdvancedDraft
  disabled?: boolean
  onChange: (next: AdvancedDraft) => void
}) {
  const { t } = useTranslation('planning')
  const { draft, disabled, allowSlackNotify, sameThreadLocked, onChange } = p
  const [open, setOpen] = useState(false)
  const slack = useQuery({
    queryKey: [p.scope, 'slackChannels', p.workspace],
    queryFn: ({ signal }) => api.slackConnection(p.workspace, signal, true),
    enabled: open && allowSlackNotify,
  })
  const patch = (diff: Partial<AdvancedDraft>) => onChange({ ...draft, ...diff })
  const channels = slack.data?.channels ?? []
  const channelItems = [
    { id: '__none__', label: '—' },
    ...channels.map((ch) => ({ id: ch.id, label: '#' + ch.name })),
    ...(draft.slackChannel && !channels.some((c) => c.id === draft.slackChannel)
      ? [{ id: draft.slackChannel, label: draft.slackChannel }]
      : []),
  ]
  return (
    <div data-slot="automation-advanced" className="rounded-xl border bg-card px-4 py-3">
      <Disclosure open={open} onOpenChange={setOpen} trigger={t('Advanced')}>
        <div className="flex flex-col gap-3 pt-3">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Field label={t('Max concurrent')}>
              <Input
                type="number"
                placeholder="1–5"
                value={sameThreadLocked ? '1' : draft.maxConcurrent}
                disabled={disabled || sameThreadLocked}
                onChange={(e) => patch({ maxConcurrent: e.currentTarget.value })}
              />
            </Field>
            <Field label={t('Max runs per day')}>
              <Input
                type="number"
                placeholder="1–500"
                value={draft.maxRunsPerDay}
                disabled={disabled}
                onChange={(e) => patch({ maxRunsPerDay: e.currentTarget.value })}
              />
            </Field>
          </div>
          {allowSlackNotify && (
            <div className="flex flex-col gap-2 border-t pt-3">
              {slack.error ? (
                <Notice error={slack.error} retry={slack.refetch} />
              ) : slack.isEnabled && slack.isPending ? (
                <p role="status" className="text-xs text-muted-foreground">
                  {t('Loading…')}
                </p>
              ) : slack.data && !slack.data.installation?.connected && !draft.slackChannel ? (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-foreground">{t('Post result to Slack')}</span>
                  <span className="text-muted-foreground">{t('Connect in Settings')}</span>
                </div>
              ) : (
                <>
                  <PickerField
                    label={t('Post result to Slack')}
                    value={draft.slackChannel || '__none__'}
                    disabled={disabled}
                    items={channelItems}
                    change={(id) => patch({ slackChannel: id === '__none__' ? '' : id })}
                  />
                  {draft.slackChannel && (
                    <Switch
                      label={t('Quiet')}
                      checked={draft.slackQuiet}
                      disabled={disabled}
                      onCheckedChange={(slackQuiet) => patch({ slackQuiet })}
                    />
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </Disclosure>
    </div>
  )
}
