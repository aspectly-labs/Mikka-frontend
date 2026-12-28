import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { api, type FactoryWorker } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Bot as BotIcon, Plus } from 'lucide-react'
import { Notice } from '../controls'
import { workerSummaryMeta } from '../workerMeta'
import { Block, CardList, Row } from './shared'
import { WorkerEditorPanel } from './WorkerEditorPanel'

function WorkerRowList({
  workers,
  selectedId,
  emptyLabel,
  onToggle,
}: {
  workers: FactoryWorker[]
  selectedId: string | null
  emptyLabel?: string
  onToggle: (id: string) => void
}) {
  const { t } = useTranslation('factory')
  return (
    <CardList>
      {!workers.length && emptyLabel && <p className="p-4 text-sm text-muted-foreground">{emptyLabel}</p>}
      {workers.map((worker) => {
        const meta =
          workerSummaryMeta(worker, t) + (worker.enabled ? '' : ' · ' + t('Disabled', { ns: 'personal' }))
        const selected = selectedId === worker.id
        const label = selected ? t('Collapse') : worker.kind === 'builtin' ? t('View') : t('Configure')
        return (
          <Row
            key={worker.id}
            title={
              <span className="inline-flex items-center gap-2">
                <BotIcon aria-hidden="true" />
                <span>{worker.name}</span>
              </span>
            }
            meta={meta}
          >
            <Button
              variant="outline"
              aria-pressed={selected}
              aria-label={label + ' ' + worker.name}
              onClick={() => onToggle(worker.id)}
            >
              {label}
            </Button>
          </Row>
        )
      })}
    </CardList>
  )
}

export function WorkersPanel({ scope, workspaceId }: { scope: string; workspaceId: string }) {
  const { t } = useTranslation('factory')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  const workersQuery = useQuery({
    queryKey: [scope, 'factoryWorkers', workspaceId],
    queryFn: ({ signal }) => api.factoryWorkers(workspaceId, signal),
  })

  const workers = workersQuery.data?.workers ?? []
  const builtinWorkers = workers.filter((w) => w.kind === 'builtin')
  const customWorkers = workers.filter((w) => w.kind === 'custom')
  const selectedWorker = selectedId ? (workers.find((w) => w.id === selectedId) ?? null) : null
  const toggleWorker = (id: string) => {
    setCreating(false)
    setSelectedId((prev) => (prev === id ? null : id))
  }

  return (
    <section data-slot="workers-panel" className="flex flex-col gap-6">
      {workersQuery.isError ? (
        <Notice error={workersQuery.error} retry={workersQuery.refetch} />
      ) : workersQuery.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('Loading…', { ns: 'common' })}
        </p>
      ) : (
        <>
          <Block title={t('Core stage workers')}>
            <WorkerRowList workers={builtinWorkers} selectedId={selectedId} onToggle={toggleWorker} />
          </Block>
          <Block
            title={t('Custom workers')}
            action={
              <Button
                variant="primary"
                onClick={() => {
                  setSelectedId(null)
                  setCreating(true)
                }}
              >
                <Plus aria-hidden="true" />
                {t('New worker')}
              </Button>
            }
          >
            <WorkerRowList
              workers={customWorkers}
              selectedId={selectedId}
              emptyLabel={t('No custom workers yet')}
              onToggle={toggleWorker}
            />
          </Block>
        </>
      )}
      {(creating || selectedWorker) && (
        <WorkerEditorPanel
          key={creating ? 'new-worker' : selectedWorker!.id}
          scope={scope}
          workspaceId={workspaceId}
          worker={creating ? null : selectedWorker}
          onDone={() => {
            setCreating(false)
            setSelectedId(null)
          }}
        />
      )}
    </section>
  )
}
