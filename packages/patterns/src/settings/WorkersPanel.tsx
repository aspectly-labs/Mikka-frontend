import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { api, type FactoryWorker } from '@mikka/client'
import { Button, DropdownMenu, Input } from '@mikka/ui'
import {
  Bot as BotIcon,
  Code2,
  FileDiff,
  FileText,
  ListFilter,
  MoreVertical,
  Plus,
  Search,
} from 'lucide-react'
import { Notice } from '../controls'
import { workerRoleLabel, workerSummaryMeta } from '../workerMeta'
import { WorkerEditorPanel } from './WorkerEditorPanel'

function WorkerIconBadge({ worker }: { worker: FactoryWorker }) {
  if (worker.kind === 'custom')
    return (
      <span
        data-slot="worker-icon-badge"
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-diff-add-bg text-diff-add-fg"
      >
        <BotIcon aria-hidden="true" />
      </span>
    )
  if (worker.id === 'planner' || worker.stageIds.includes('spec'))
    return (
      <span
        data-slot="worker-icon-badge"
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-status-attention"
      >
        <FileText aria-hidden="true" />
      </span>
    )
  if (worker.capabilityRole === 'implementer')
    return (
      <span
        data-slot="worker-icon-badge"
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-status-working/10 text-status-working"
      >
        <Code2 aria-hidden="true" />
      </span>
    )
  if (worker.capabilityRole === 'reviewer')
    return (
      <span
        data-slot="worker-icon-badge"
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-diff-remove-bg text-diff-remove-fg"
      >
        <FileDiff aria-hidden="true" />
      </span>
    )
  if (worker.capabilityRole === 'classifier')
    return (
      <span
        data-slot="worker-icon-badge"
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground"
      >
        <ListFilter aria-hidden="true" />
      </span>
    )
  return (
    <span
      data-slot="worker-icon-badge"
      className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground"
    >
      <Search aria-hidden="true" />
    </span>
  )
}

function WorkerCard({
  worker,
  selected,
  onToggle,
}: {
  worker: FactoryWorker
  selected: boolean
  onToggle: (id: string) => void
}) {
  const { t } = useTranslation('factory')
  const actionLabel = selected ? t('Collapse') : worker.kind === 'builtin' ? t('View') : t('Configure')
  const description = worker.description?.trim() || workerSummaryMeta(worker, t)
  const kindLabel = worker.kind === 'builtin' ? t('Builtin') : t('Custom')
  const roleLabel = workerRoleLabel(worker.capabilityRole, t)
  const footerTag =
    worker.kind === 'builtin' && worker.name.trim().toLowerCase() === roleLabel.trim().toLowerCase()
      ? kindLabel
      : kindLabel + ' · ' + roleLabel

  const content = (
    <>
      <div className="flex flex-1 flex-col">
        <Button
          variant="row"
          aria-pressed={selected}
          aria-label={actionLabel + ' ' + worker.name}
          onClick={() => onToggle(worker.id)}
        >
          <span className="flex w-full min-w-0 flex-col items-start justify-between gap-3 px-1.5 py-3 text-left">
            <span className="flex w-full min-w-0 flex-col gap-3">
              <WorkerIconBadge worker={worker} />
              <span className="flex w-full min-w-0 flex-col gap-1">
                <span className="truncate text-sm font-semibold text-foreground">{worker.name}</span>
                <span className="line-clamp-2 whitespace-normal text-xs leading-5 text-muted-foreground">
                  {description}
                </span>
              </span>
            </span>
            <span className="flex w-full items-center justify-between gap-2 pt-1 text-xs text-muted-foreground">
              <span className="truncate">{footerTag}</span>
              {!worker.enabled && (
                <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                  {t('Disabled', { ns: 'personal' })}
                </span>
              )}
            </span>
          </span>
        </Button>
      </div>
      <div data-slot="worker-card-actions" className="absolute top-0 right-0 z-10 p-2">
        <DropdownMenu
          variant="icon"
          align="end"
          label={t('Worker actions') + ' · ' + worker.name}
          title={actionLabel}
          items={[{ id: 'toggle', label: actionLabel, action: () => onToggle(worker.id) }]}
        >
          <MoreVertical aria-hidden="true" />
        </DropdownMenu>
      </div>
    </>
  )

  return selected ? (
    <article
      data-slot="worker-card"
      data-worker-id={worker.id}
      data-selected="true"
      className="relative flex flex-col overflow-hidden rounded-xl border border-status-working bg-card shadow-sm"
    >
      {content}
    </article>
  ) : (
    <article
      data-slot="worker-card"
      data-worker-id={worker.id}
      className="relative flex flex-col overflow-hidden rounded-xl border bg-card shadow-sm"
    >
      {content}
    </article>
  )
}

function matchesWorkerQuery(worker: FactoryWorker, query: string): boolean {
  const haystack = [
    worker.name,
    worker.description ?? '',
    worker.id,
    worker.capabilityRole,
    ...worker.stageIds,
  ]
    .join(' ')
    .toLowerCase()
  return haystack.includes(query)
}

export function WorkersPanel({ scope, workspaceId }: { scope: string; workspaceId: string }) {
  const { t } = useTranslation('factory')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [search, setSearch] = useState('')

  const workersQuery = useQuery({
    queryKey: [scope, 'factoryWorkers', workspaceId],
    queryFn: ({ signal }) => api.factoryWorkers(workspaceId, signal),
  })

  const workers = workersQuery.data?.workers ?? []
  const orderedWorkers = [
    ...workers.filter((w) => w.kind === 'builtin'),
    ...workers.filter((w) => w.kind === 'custom'),
  ]
  const query = search.trim().toLowerCase()
  const visibleWorkers = query ? orderedWorkers.filter((w) => matchesWorkerQuery(w, query)) : orderedWorkers
  const selectedWorker = selectedId ? (workers.find((w) => w.id === selectedId) ?? null) : null
  const toggleWorker = (id: string) => {
    setCreating(false)
    setSelectedId((prev) => (prev === id ? null : id))
  }

  return (
    <section data-slot="workers-panel" className="flex flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
        <h1 className="text-2xl font-semibold tracking-tight">{t('Workers', { ns: 'personal' })}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-60 max-w-full">
            <Input
              type="search"
              aria-label={t('Search workers')}
              placeholder={t('Search workers')}
              maxLength={80}
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
            />
          </div>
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
        </div>
      </header>
      {workersQuery.isError ? (
        <Notice error={workersQuery.error} retry={workersQuery.refetch} />
      ) : workersQuery.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('Loading…', { ns: 'common' })}
        </p>
      ) : visibleWorkers.length > 0 ? (
        <div data-slot="workers-grid" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleWorkers.map((worker) => (
            <WorkerCard
              key={worker.id}
              worker={worker}
              selected={selectedId === worker.id}
              onToggle={toggleWorker}
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-4 text-sm text-muted-foreground">
          <span>{query ? t('No matching workers') : t('No workers yet')}</span>
          {query && (
            <Button variant="outline" onClick={() => setSearch('')}>
              {t('Clear search', { ns: 'personal' })}
            </Button>
          )}
        </div>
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
