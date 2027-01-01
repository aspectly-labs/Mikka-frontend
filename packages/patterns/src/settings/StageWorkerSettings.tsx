import { useRef, useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  api,
  ApiError,
  type FactoryWorker,
  type FactoryWorkerCreateInput,
  type WorkerRouting,
} from '@mikka/client'
import { Button } from '@mikka/ui'
import { Notice } from '../controls'
import { editableRoute, useWorkerRouting, type RoutingDraft, type OpenSettings } from './WorkerRoutingFields'

export function StageWorkerSettings({
  scope,
  workspaceId,
  worker,
  setup,
  onSaved,
  openSettings,
}: {
  scope: string
  workspaceId: string
  worker: FactoryWorker
  setup?: {
    saveLabel: string
    noMachine: ReactNode
    previous: ReactNode
    resume: ReactNode
    reviewAfter?: WorkerRouting
  }
  onSaved: () => void
  openSettings: OpenSettings
}) {
  const { t } = useTranslation('factory')
  const client = useQueryClient()
  const initial = useRef(worker).current
  const [route, setRoute] = useState<RoutingDraft>()
  const [intent, setIntent] = useState(() => crypto.randomUUID())
  const invalidateKeys = [
    [scope, 'factoryWorkers', workspaceId],
    [scope, 'factoryBlueprints', workspaceId],
    [scope, 'agentProfiles'],
  ] as const
  const save = useMutation({
    mutationFn: (routing: FactoryWorkerCreateInput['routing']) =>
      api.updateFactoryWorker(workspaceId, initial.id, { version: initial.version ?? 1, routing }, intent),
    onSuccess: () => Promise.all(invalidateKeys.map((queryKey) => client.invalidateQueries({ queryKey }))),
    onError: (err) => {
      if (err instanceof ApiError && err.status === 409) {
        void client.invalidateQueries({ queryKey: [scope, 'factoryWorkers', workspaceId] })
      }
    },
  })
  const { fields, assignment, empty } = useWorkerRouting(
    scope,
    workspaceId,
    route ?? editableRoute(initial.routing),
    save.error,
    (next) => {
      setRoute(next)
      setIntent(crypto.randomUUID())
      save.reset()
    },
    openSettings,
    setup?.reviewAfter,
  )
  if (setup && empty && !save.error)
    return (
      <>
        {setup.noMachine}
        {setup.previous}
      </>
    )
  return (
    <div inert={save.isPending} className="grid min-w-0 grid-cols-1 gap-3">
      {fields}
      <Notice error={save.error} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        {setup ? (
          <div>{route && setup.resume ? setup.resume : setup.previous}</div>
        ) : (
          <span className="text-xs text-muted-foreground">{t('New assignments use these settings.')}</span>
        )}
        {setup?.resume && !route ? (
          setup.resume
        ) : (
          <Button
            variant="primary"
            disabled={!assignment || save.isPending || !route}
            onClick={() => assignment && save.mutate(assignment, { onSuccess: onSaved })}
          >
            {save.isPending ? t('Saving…') : (setup?.saveLabel ?? t('Save'))}
          </Button>
        )}
      </div>
    </div>
  )
}
