import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Check } from 'lucide-react'
import { accountSuffixes } from './accountLabels'
import { Notice } from './controls'
import type { WorkThreadState } from './useWorkThread'

export default function QuotaRecovery({ recovery }: { recovery: NonNullable<WorkThreadState['quota']> }) {
  const { t, i18n } = useTranslation('threads')
  const { scope, paused, waiting, refresh } = recovery
  const { runId, keys, resetsAt, plan, subscription } = paused
  const offers = JSON.stringify(keys)
  const [selection, select] = useState<{ keyId: string; offers: string } | null>()
  const choice = selection?.keyId
  const client = useQueryClient()
  const mutationKey = [scope, 'quota', runId]
  const resume = useMutation({
    mutationKey,
    networkMode: 'always',
    mutationFn: ({ keyId, intent }: { keyId: string | null; intent: string }) =>
      api.resumeThread(runId, keyId, intent),
    onSettled: refresh,
  })
  const busy = waiting || resume.isPending || resume.isSuccess
  const selected = keys.find((item) => item.keyId === choice)
  if (selection && selection.offers !== offers) select(selected ? undefined : null)
  const suffix = accountSuffixes(
    keys,
    (key) => key.last4,
    (key) => key.keyId,
    8,
    ' · ',
  )
  function submit(keyId: string | null) {
    if (busy || client.isMutating({ mutationKey })) return
    if (!keyId) select(undefined)
    const intent = resume.variables?.keyId === keyId ? resume.variables.intent : crypto.randomUUID()
    resume.mutate({ keyId, intent })
  }
  return (
    <div data-slot="quota-recovery" className="factory-handoff">
      <div className="wrap-anywhere">
        <p className="font-medium">
          {t('Paused · {{subscription}} quota exhausted', {
            subscription: [subscription === 'codex' ? 'Codex' : 'Claude', plan].filter(Boolean).join(' '),
          })}
        </p>
        <p className="text-xs text-muted-foreground">
          {resetsAt
            ? t('Quota resets {{time}}', { time: new Date(resetsAt).toLocaleString(i18n.language) })
            : t('Reset time unknown')}
        </p>
      </div>
      <Button variant="outline" disabled={busy} onClick={() => submit(null)}>
        {t('Retry with original account')}
      </Button>
      {keys.length > 0 && (
        <div className="w-full min-w-0">
          <p className="text-xs text-muted-foreground">{t('Choose a paid API key')}</p>
          {keys.map((key) => (
            <Button
              key={key.keyId}
              variant="row"
              aria-pressed={choice === key.keyId}
              disabled={busy}
              onClick={() => {
                select(key.keyId === choice ? undefined : { keyId: key.keyId, offers })
                resume.reset()
              }}
            >
              <span className="whitespace-normal wrap-anywhere">
                {[key.name, key.provider, '••••' + key.last4, key.model].filter(Boolean).join(' · ')}
                {suffix(key)}
              </span>
              {choice === key.keyId && <Check aria-hidden="true" />}
            </Button>
          ))}
        </div>
      )}
      {selected && (
        <Button variant="primary" disabled={busy} onClick={() => submit(selected.keyId)}>
          <span className="whitespace-normal wrap-anywhere">
            {t('Pay with ••••{{last4}} and continue', { last4: selected.last4 + suffix(selected) })}
          </span>
        </Button>
      )}
      {selection === null && !resume.error && (
        <p role="alert">{t('This API key is no longer available.', { ns: 'common' })}</p>
      )}
      <Notice error={resume.error} />
    </div>
  )
}
