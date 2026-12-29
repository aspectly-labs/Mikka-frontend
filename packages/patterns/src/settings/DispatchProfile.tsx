import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Bot, type FactoryWorker } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Notice } from '../controls'
import { WorkerMark } from '../WorkerMark'
import { PickerField, useAction } from './shared'

type ProfileOption = { id: string; name: string; enabled?: boolean }

export function DispatchProfilePicker({
  label,
  profiles,
  value,
  change,
  disabled,
}: {
  label: string
  profiles: readonly ProfileOption[]
  value: string
  change: (id: string) => void
  disabled?: boolean
}) {
  const { t } = useTranslation('settings')
  const items: { id: string; label: string; disabled?: boolean }[] = [
    { id: 'none', label: t('Default profile') },
    ...profiles.filter((p) => p.enabled !== false).map((p) => ({ id: p.id, label: p.name })),
  ]
  const unavailable = !items.some((item) => item.id === value)
  if (unavailable) items.push({ id: value, label: t('Unavailable'), disabled: true })
  return <PickerField label={label} value={value} items={items} change={change} disabled={disabled} />
}

type DefaultProps = {
  scope: string
  workspaceId: string
  factory: Bot
  workers: readonly FactoryWorker[]
  loading: boolean
}

export function FactoryDispatchDefault({ scope, workspaceId, factory, workers, loading }: DefaultProps) {
  const { t } = useTranslation('factory')
  const client = useQueryClient()
  const id = factory.id
  const key = [scope, 'botDetail', id] as const
  const bot = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.botDetail(id, workspaceId, signal),
    retry: false,
  })
  const [choice, setChoice] = useState<{ from: string; to: string } | null>(null)
  const save = useAction(
    (next: string) => JSON.stringify(['default-worker', workspaceId, id, next]),
    (next, token) =>
      api.updateBot(id, workspaceId, { defaultProfileId: next === 'none' ? null : next }, token),
    [[scope, 'bots']],
    (updated) => {
      if (updated.id === id) client.setQueryData(key, updated)
      void client.invalidateQueries({ queryKey: key })
      setChoice(null)
    },
  )
  if (bot.error) return <Notice error={bot.error} retry={bot.refetch} />
  if (bot.isPending)
    return (
      <span role="status" className="text-xs text-muted-foreground">
        {t('Loading…', { ns: 'common' })}
      </span>
    )
  if (bot.data.id !== id) return <span role="alert">{t('Unavailable', { ns: 'settings' })}</span>
  const current = bot.data.defaultProfileId ?? 'none'
  const selected = choice?.from === current ? choice.to : current
  const profiles = workers.filter((w) => w.kind === 'custom' && !w.archivedAt)
  const available = profiles.find((w) => w.id === selected && w.enabled)
  const busy = save.isPending || bot.isFetching || loading
  const canSave = !busy && current !== selected && (selected === 'none' || Boolean(available))
  return (
    <section data-slot="dispatch-default" className="flex flex-col gap-2 border-b pb-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-52">
          <h2 className="truncate text-sm font-semibold">
            {t('New tasks from {{name}}', { name: bot.data.name })}
          </h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {t('Factory chat uses this worker when a new task has no worker specified.')}
          </p>
        </div>
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
          {available && <WorkerMark worker={available} size="md" />}
          <DispatchProfilePicker
            label={t('Default worker')}
            profiles={profiles}
            value={selected}
            disabled={busy}
            change={(next) => {
              save.reset()
              setChoice({ from: current, to: next })
            }}
          />
          <Button
            disabled={!canSave}
            variant="outline"
            onClick={() => {
              if (canSave) save.mutate(selected)
            }}
          >
            {save.isPending ? t('Saving…') : t('Save default')}
          </Button>
        </div>
      </div>
      <Notice error={save.error} />
    </section>
  )
}
