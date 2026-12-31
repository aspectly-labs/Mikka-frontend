import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { api, type BotDetail, type BotUpdate, type FactoryWorker } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Notice } from '../controls'
import { pickerLabels } from '../accountLabels'
import { WorkerMark } from '../WorkerMark'
import { canDispatch, dispatchRoles } from '../WorkerSetup'
import { PickerField, useAction } from './shared'

type Field = (typeof dispatchRoles)[number]['key']
type Choices = Partial<Record<Field, { from: string; to: string }>>

export function useDispatchDefaults(
  detail: BotDetail,
  workers: readonly FactoryWorker[],
  onEdit: () => void,
  disabled = false,
) {
  const { t } = useTranslation('factory')
  const [choices, setChoices] = useState<Choices>({})
  const patch: Pick<BotUpdate, Field> = {}
  let invalid = false
  const fields = dispatchRoles.map(({ key, role, label }) => {
    const current = detail[key] ?? 'none'
    const choice = choices[key]
    const value = choice?.from === current ? choice.to : current
    const options = workers.filter((w) => canDispatch(w, role))
    const name = pickerLabels(
      options,
      (w) => w.name,
      (w) => w.id,
    )
    const items = [
      { id: 'none', label: t('Builtin'), icon: <WorkerMark role={role} /> },
      ...options.map((w) => ({ id: w.id, label: name(w), icon: <WorkerMark worker={w} /> })),
    ]
    const available = items.some((item) => item.id === value)
    // Unrelated edits must never clear or resubmit a saved, unavailable assignment.
    if (value !== current) {
      if (available) patch[key] = value === 'none' ? null : value
      else invalid = true
    }
    return (
      <PickerField
        key={key}
        label={t(label)}
        value={available ? value : ''}
        placeholder={t('Unavailable', { ns: 'settings' })}
        items={items}
        disabled={disabled}
        change={(to) => {
          setChoices((prev) => ({ ...prev, [key]: { from: current, to } }))
          onEdit()
        }}
      />
    )
  })
  return { fields, patch, invalid, clear: () => setChoices({}) }
}

type DefaultProps = {
  scope: string
  workspaceId: string
  name: string
  detail: BotDetail
  workers: readonly FactoryWorker[]
  loading: boolean
}

export function FactoryDispatchDefault({ scope, workspaceId, name, detail, workers, loading }: DefaultProps) {
  const { t } = useTranslation('factory')
  const client = useQueryClient()
  const id = detail.id
  const key = [scope, 'botDetail', id] as const
  const save = useAction(
    (patch: BotUpdate) => JSON.stringify(['default-worker', workspaceId, id, patch]),
    (patch, token) => api.updateBot(id, workspaceId, patch, token),
    [
      [scope, 'bots'],
      [scope, 'factoryBlueprints', workspaceId, id],
    ],
    (updated) => {
      clear()
      client.setQueryData(key, updated)
      void client.invalidateQueries({ queryKey: key })
    },
  )
  const busy = save.isPending || loading
  const { fields, patch, invalid, clear } = useDispatchDefaults(detail, workers, save.reset, busy)
  return (
    <section data-slot="dispatch-default" className="flex flex-col gap-3 border-b pb-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="truncate text-sm font-semibold">{t('New tasks from {{name}}', { name })}</h2>
        <Button
          disabled={busy || invalid || !Object.keys(patch).length}
          variant="outline"
          onClick={() => save.mutate(patch)}
        >
          {save.isPending ? t('Saving…') : t('Save default')}
        </Button>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {fields.map((field, index) => (
          <div
            key={dispatchRoles[index].key}
            data-slot="dispatch-default-field"
            className="rounded-lg border bg-card px-3 py-2"
          >
            {field}
          </div>
        ))}
      </div>
      <Notice error={save.error} />
    </section>
  )
}
