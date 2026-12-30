import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Bot, FactoryWorker } from '@mikka/client'
import { useWorkerSetup, WorkerSetupBanner } from '../WorkerSetup'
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
            {worker.description && (
              <span className="line-clamp-2 whitespace-normal text-xs leading-5 text-muted-foreground">
                {worker.description}
              </span>
            )}
          </span>
        </span>
        <span className="flex w-full items-center justify-between gap-2 pt-1 text-xs text-muted-foreground">
          <span className="truncate">{footerTag}</span>
          {worker.capabilityRole !== 'classifier' && worker.routing.place === 'inherit' && (
            <span className="shrink-0 text-status-attention">{t('Not configured')}</span>
          )}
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

function matchesWorkerQuery(worker: FactoryWorker, query: string, role: string): boolean {
  const haystack = [
    worker.name,
    worker.description ?? '',
    worker.id,
    worker.capabilityRole,
    role,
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

function filterWorkers(
  workers: FactoryWorker[],
  filter: string,
  label: (role: FactoryWorker['capabilityRole']) => string,
) {
  const orderedWorkers = [
    ...workers.filter((w) => w.kind === 'builtin'),
    ...workers.filter((w) => w.kind === 'custom'),
  ]
  return filter
    ? orderedWorkers.filter((w) => matchesWorkerQuery(w, filter, label(w.capabilityRole)))
    : orderedWorkers
}

export function WorkersPanel({
  scope,
  workspaceId,
  initialWorker: selectedId,
  openWorker,
  openSettings,
  factory,
}: {
  scope: string
  workspaceId: string
  initialWorker?: string
  openWorker: (id?: string) => void
  openSettings: (section: 'computers' | 'models') => void
  factory?: Bot
}) {
  const { t } = useTranslation('factory')
  const creating = selectedId === 'new'
  const [search, setSearch] = useState('')

  const { query, bot, workers, defaults, pending, reviewConflict } = useWorkerSetup(
    scope,
    workspaceId,
    factory?.id,
  )
  const { isError, error } = query
  const filter = search.trim().toLowerCase()
  const visibleWorkers = filterWorkers(workers, filter, (role) => workerRoleLabel(role, t))
  const selectedWorker = workers.find((w) => w.id === selectedId) ?? null
  const detail = useRef<HTMLDivElement>(null)
  const detailId = creating ? 'new-worker' : selectedWorker?.id
  useEffect(() => {
    if (!detailId || isError) return
    detail.current?.focus({ preventScroll: true })
    detail.current?.scrollIntoView({ block: 'nearest' })
  }, [detailId, isError])

  return (
    <section data-slot="workers-panel" className="flex flex-col gap-6">
      <WorkersHeader
        search={search}
        setSearch={setSearch}
        onCreate={isError ? undefined : () => openWorker('new')}
      />
      <WorkerSetupBanner
        pending={pending}
        reviewConflict={reviewConflict}
        open={detailId || !(pending[0] ?? reviewConflict)?.id ? undefined : openWorker}
      />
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
            openSettings={openSettings}
            onDone={() => openWorker()}
            onSaved={() =>
              openWorker(
                pending.some((w) => w.id === selectedId)
                  ? pending.find((w) => w.id !== selectedId)?.id
                  : undefined,
              )
            }
          />
        </div>
      )}
      {bot.isError && <Notice error={bot.error} retry={bot.refetch} />}
      {factory && defaults && query.isSuccess && (
        <FactoryDispatchDefault
          key={factory.id}
          scope={scope}
          workspaceId={workspaceId}
          name={factory.name}
          detail={defaults}
          workers={workers}
          loading={query.isFetching || bot.isFetching}
        />
      )}
      <p className="text-xs text-muted-foreground">
        {t('Custom workers are reusable across your factories in this workspace.')}
      </p>
      {isError ? (
        <Notice error={error} retry={query.refetch} />
      ) : query.isPending ? (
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
              onToggle={(id) => openWorker(selectedId === id ? undefined : id)}
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-4 text-sm text-muted-foreground">
          <span>{filter ? t('No matching workers') : t('No workers yet')}</span>
          {filter && (
            <Button variant="outline" onClick={() => setSearch('')}>
              {t('Clear search', { ns: 'personal' })}
            </Button>
          )}
        </div>
      )}
    </section>
  )
}
