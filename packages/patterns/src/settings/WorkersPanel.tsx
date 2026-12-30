import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { api, type Bot, type FactoryWorker } from '@mikka/client'
import { Button, Input } from '@mikka/ui'
import { Plus } from 'lucide-react'
import { WorkerMark } from '../WorkerMark'
import { Notice } from '../controls'
import { isWorkAreaAccessDenied } from '../workAreaModel'
import { workerRoleLabel, workerSummaryMeta } from '../workerMeta'
import { FactoryDispatchDefault } from './DispatchProfile'
import { WorkerEditorPanel } from './WorkerEditorPanel'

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
  const actionLabel = selected
    ? t('Collapse')
    : worker.capabilityRole === 'classifier'
      ? t('View')
      : t('Configure')
  const description = worker.description?.trim() || workerSummaryMeta(worker, t)
  const kindLabel = worker.kind === 'builtin' ? t('Builtin') : t('Custom')
  const roleLabel = workerRoleLabel(worker.capabilityRole, t)
  const footerTag = worker.routing.model
    ? workerSummaryMeta(worker, t)
    : worker.kind === 'builtin' && worker.name.trim().toLowerCase() === roleLabel.trim().toLowerCase()
      ? kindLabel
      : kindLabel + ' · ' + roleLabel

  const content = (
    <Button
      variant="row"
      aria-pressed={selected}
      aria-label={actionLabel + ' ' + worker.name}
      onClick={() => onToggle(worker.id)}
    >
      <span className="flex h-full w-full min-w-0 flex-col items-start justify-between gap-3 px-1.5 py-3 text-left">
        <span className="flex w-full min-w-0 flex-col gap-3">
          <span
            data-slot="worker-icon-badge"
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted"
          >
            <WorkerMark worker={worker} size="lg" preview={worker.enabled} />
          </span>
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
  )

  return selected ? (
    <article
      data-slot="worker-card"
      data-worker-id={worker.id}
      data-selected="true"
      className="relative grid grid-cols-1 overflow-hidden rounded-xl border border-status-working bg-card shadow-sm"
    >
      {content}
    </article>
  ) : (
    <article
      data-slot="worker-card"
      data-worker-id={worker.id}
      className="relative grid grid-cols-1 overflow-hidden rounded-xl border bg-card shadow-sm"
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

function WorkersHeader({
  search,
  setSearch,
  onCreate,
}: {
  search: string
  setSearch: (value: string) => void
  onCreate?: () => void
}) {
  const { t } = useTranslation('factory')
  return (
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
        <Button variant="primary" disabled={!onCreate} onClick={onCreate}>
          <Plus aria-hidden="true" />
          {t('New worker')}
        </Button>
      </div>
    </header>
  )
}

export function WorkersPanel({
  scope,
  workspaceId,
  initialWorker: selectedId,
  openWorker,
  factory,
}: {
  scope: string
  workspaceId: string
  initialWorker?: string
  openWorker: (id?: string) => void
  factory?: Bot
}) {
  const { t } = useTranslation('factory')
  const creating = selectedId === 'new'
  const [search, setSearch] = useState('')

  const workersQuery = useQuery({
    queryKey: [scope, 'factoryWorkers', workspaceId],
    queryFn: ({ signal }) => api.factoryWorkers(workspaceId, signal),
  })

  const { data, isError, error } = workersQuery
  const workers = data?.workers ?? []
  const orderedWorkers = [
    ...workers.filter((w) => w.kind === 'builtin'),
    ...workers.filter((w) => w.kind === 'custom'),
  ]
  const query = search.trim().toLowerCase()
  const visibleWorkers = query ? orderedWorkers.filter((w) => matchesWorkerQuery(w, query)) : orderedWorkers
  const selectedWorker = workers.find((w) => w.id === selectedId) ?? null
  const detail = useRef<HTMLDivElement>(null)
  const detailId = creating ? 'new-worker' : selectedWorker?.id
  useEffect(() => {
    if (!detailId || isError) return
    detail.current?.focus({ preventScroll: true })
    detail.current?.scrollIntoView({ block: 'nearest' })
  }, [detailId, isError])
  const toggleWorker = (id: string) => {
    openWorker(selectedId === id ? undefined : id)
  }

  return (
    <section data-slot="workers-panel" className="flex flex-col gap-6">
      <WorkersHeader
        search={search}
        setSearch={setSearch}
        onCreate={isError ? undefined : () => openWorker('new')}
      />
      {factory && workersQuery.isSuccess && (
        <FactoryDispatchDefault
          key={factory.id}
          scope={scope}
          workspaceId={workspaceId}
          factory={factory}
          workers={workers}
          loading={workersQuery.isFetching}
        />
      )}
      <p className="text-xs text-muted-foreground">
        {t('Custom workers are reusable across your factories in this workspace.')}
      </p>
      {isError ? (
        <Notice error={error} retry={workersQuery.refetch} />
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
      {detailId && !isWorkAreaAccessDenied(error) && (
        <div
          hidden={isError}
          ref={detail}
          tabIndex={-1}
          className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <WorkerEditorPanel
            key={scope + ':' + detailId}
            stale={isError}
            scope={scope}
            workspaceId={workspaceId}
            worker={creating ? null : selectedWorker}
            onDone={() => openWorker()}
          />
        </div>
      )}
    </section>
  )
}
