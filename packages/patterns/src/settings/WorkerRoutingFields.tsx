import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api, type FactoryWorker, type WorkerRouting, type WorkerEffort } from '@mikka/client'
import { Button, Picker } from '@mikka/ui'
import { ChevronDown } from 'lucide-react'
import { EffortPicker } from '../ModelPicker'
import { Notice } from '../controls'
import { AgentBrandMark, agentLabel, executionAgents, harnessBrand } from '../ProviderMark'
import { PickerField } from './shared'

type Scope = { scope: string; workspaceId: string }
const inherit: WorkerRouting = {
  harness: 'inherit',
  place: 'inherit',
  model: null,
  provider: null,
  effort: null,
}

export function WorkerRoutingFields({
  scope,
  workspaceId,
  value = inherit,
  change,
}: Scope & {
  value?: WorkerRouting
  change: (route: WorkerRouting) => void
}) {
  const { t } = useTranslation('factory')
  const order = useQuery({
    queryKey: [scope, 'modelOrder'],
    queryFn: ({ signal }) => api.modelOrder(workspaceId, signal),
  })
  const candidates = order.data?.candidates ?? []
  const models = Array.from(
    new Map(
      candidates.filter((item) => item.harness === value.harness).map((item) => [item.model, item]),
    ).values(),
  )
  const current = models.find((item) => item.model === value.model)
  const following = value.harness === 'inherit'
  const options = executionAgents.filter((agent) => candidates.some((item) => item.harness === agent.id))
  const label = following ? t('Workspace default') : agentLabel(value.harness)
  const unavailable = !following && order.isSuccess && !current
  return (
    <div data-slot="worker-routing" className="grid gap-3 border-t pt-3">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="text-xs font-medium">{t('Harness')}</span>
        <Picker
          label={t('Harness')}
          value={value.harness}
          disabled={following && !options.length}
          selectedIcon={!following && <AgentBrandMark brand={harnessBrand(value.harness)} />}
          items={[{ id: 'inherit', label: t('Workspace default') }, ...options]}
          change={(harness) => {
            if (harness === 'inherit') return change(inherit)
            if (harness !== 'claude_code' && harness !== 'codex') return
            const first = candidates.find((item) => item.harness === harness)
            if (first && harness !== value.harness) change({ ...inherit, harness, model: first.model })
          }}
        >
          <span className="truncate">{label}</span>
          <ChevronDown />
        </Picker>
      </div>
      {!following && (
        <PickerField
          label={t('Worker model')}
          value={value.model ?? ''}
          items={[
            ...(value.model && !current ? [{ id: value.model, label: value.model }] : []),
            ...models.map((option) => ({ id: option.model, label: option.name || option.model })),
          ]}
          disabled={!models.length}
          change={(model) => change({ ...value, model, effort: null })}
        />
      )}
      {current?.capabilities?.efforts.length ? (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium">{t('Reasoning effort', { ns: 'threads' })}</span>
          <EffortPicker
            capabilities={current.capabilities}
            disabled={false}
            value={value.effort ?? undefined}
            change={(effort) => change({ ...value, effort: (effort as WorkerEffort | undefined) ?? null })}
          />
        </div>
      ) : null}
      {unavailable && (
        <p role="alert" className="text-xs text-destructive">
          {t('This model is unavailable')}
        </p>
      )}
      <Notice error={order.error} />
    </div>
  )
}

export function StageWorkerSettings({
  scope,
  workspaceId,
  worker,
  onDone,
}: Scope & { worker: FactoryWorker; onDone: () => void }) {
  const { t } = useTranslation('factory')
  const client = useQueryClient()
  const initial = useRef(worker).current
  const [route, setRoute] = useState(initial.routing)
  const save = useMutation({
    mutationFn: () =>
      api.updateFactoryWorker(workspaceId, initial.id, { version: initial.version ?? 1, routing: route }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: [scope, 'factoryWorkers', workspaceId] })
      onDone()
    },
  })
  return (
    <div inert={save.isPending} className="grid gap-3">
      <WorkerRoutingFields
        scope={scope}
        workspaceId={workspaceId}
        value={route}
        change={(next) => {
          setRoute(next)
          save.reset()
        }}
      />
      <Notice error={save.error} />
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-muted-foreground">{t('New assignments use these settings.')}</span>
        <Button
          variant="primary"
          disabled={save.isPending || route === initial.routing}
          onClick={() => save.mutate()}
        >
          {t('Save')}
        </Button>
      </div>
    </div>
  )
}
