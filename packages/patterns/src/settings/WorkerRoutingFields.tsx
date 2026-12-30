import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api, ApiError, type FactoryWorker, type WorkerRouting, type WorkerEffort } from '@mikka/client'
import { Button, Picker } from '@mikka/ui'
import { ChevronDown } from 'lucide-react'
import { modelAccountSuffixes } from '../accountLabels'
import { EffortPicker, workerKey } from '../ModelPicker'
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

export function useWorkerRouting(
  scope: string,
  workspaceId: string,
  value: WorkerRouting = inherit,
  error: unknown,
  change: (route: WorkerRouting) => void,
) {
  const { t } = useTranslation('factory')
  const order = useQuery({
    queryKey: [scope, 'modelOrder'],
    queryFn: ({ signal }) => api.modelOrder(workspaceId, signal),
  })
  const rejected = error instanceof ApiError && error.code === 'agentProfileModelUnavailable'
  const { refetch } = order
  useEffect(() => {
    if (rejected) void refetch()
  }, [rejected, refetch])
  const candidates = order.isSuccess ? order.data.candidates : []
  const models = new Map(
    candidates.filter((item) => item.harness === value.harness).map((item) => [workerKey(item), item]),
  )
  const { model, source, effort } = value
  const id = model && source ? workerKey({ model, source }) : ''
  const offered = models.get(id)
  const current =
    !rejected && (!effort || offered?.capabilities?.efforts.includes(effort)) ? offered : undefined
  const following = value.harness === 'inherit'
  const options = executionAgents.filter((agent) => candidates.some((item) => item.harness === agent.id))
  const inheritLabel = t('Inherit task settings')
  const unavailable = !following && order.isSuccess && model && !current
  const suffix = modelAccountSuffixes([...models.values()])
  const labels = new Map<string, number>()
  const items = Array.from(models, ([id, item]) => {
    const type = item.source.kind === 'api_key' ? 'API key' : 'Subscription'
    const account = item.accountLabel || t(type, { ns: 'settings' })
    const label = (item.name || item.model) + ' · ' + account + suffix(item)
    labels.set(label, (labels.get(label) ?? 0) + 1)
    return { id, label, model: item.model }
  })
  const fields = (
    <div data-slot="worker-routing" className="grid gap-3 border-t pt-3">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="text-xs font-medium">{t('Harness')}</span>
        <Picker
          label={t('Harness')}
          value={value.harness}
          disabled={following && !options.length}
          selectedIcon={!following && <AgentBrandMark brand={harnessBrand(value.harness)} />}
          items={[{ id: 'inherit', label: inheritLabel }, ...options]}
          change={(harness) => {
            if (harness === 'inherit') return change(inherit)
            if (harness !== 'claude_code' && harness !== 'codex') return
            if (harness !== value.harness) change({ ...inherit, harness })
          }}
        >
          <span className="truncate">{following ? inheritLabel : agentLabel(value.harness)}</span>
          <ChevronDown />
        </Picker>
      </div>
      {!following && (
        <PickerField
          label={t('Worker model')}
          value={current ? id : ''}
          placeholder={model ?? t('Choose model', { ns: 'threads' })}
          items={items.map(({ id, label, model }) => ({
            id,
            label: labels.get(label) === 1 ? label : label + ' · ' + model,
          }))}
          disabled={!models.size}
          change={(id) => {
            const { model, source } = models.get(id)!
            change({ ...inherit, harness: value.harness, model, source })
          }}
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
          {offered
            ? t('The execution model or effort is unavailable. Choose again.', { ns: 'threads' })
            : t('Execution account unavailable. Reconnect or select an account.', { ns: 'threads' })}
        </p>
      )}
      <Notice error={order.error} retry={order.refetch} />
    </div>
  )
  return { fields, ready: following || !!current }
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
  const [intent, setIntent] = useState(() => crypto.randomUUID())
  const save = useMutation({
    mutationFn: () =>
      api.updateFactoryWorker(
        workspaceId,
        initial.id,
        { version: initial.version ?? 1, routing: route },
        intent,
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: [scope, 'factoryWorkers', workspaceId] }),
  })
  const routing = useWorkerRouting(scope, workspaceId, route, save.error, (next) => {
    setRoute(next)
    setIntent(crypto.randomUUID())
    save.reset()
  })
  return (
    <div inert={save.isPending} className="grid gap-3">
      {routing.fields}
      <Notice error={save.error} />
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-muted-foreground">{t('New assignments use these settings.')}</span>
        <Button
          variant="primary"
          disabled={!routing.ready || save.isPending || route === initial.routing}
          onClick={() => save.mutate(undefined, { onSuccess: onDone })}
        >
          {t('Save')}
        </Button>
      </div>
    </div>
  )
}
