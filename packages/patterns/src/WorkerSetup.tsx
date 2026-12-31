import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api, workerSetupMessage, type BotDetail, type FactoryWorker } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Notice } from './controls'

export function useWorkspaceWorkers(scope: string, workspaceId: string, enabled = true) {
  return useQuery({
    queryKey: [scope, 'factoryWorkers', workspaceId],
    queryFn: ({ signal }) => api.factoryWorkers(workspaceId, signal),
    enabled,
  })
}

export function useBotDetail(scope: string, workspaceId: string, id?: string) {
  return useQuery({
    queryKey: [scope, 'botDetail', id],
    queryFn: ({ signal }) => api.botDetail(id!, workspaceId, signal),
    enabled: !!id,
    retry: false,
  })
}

export const dispatchRoles = [
  { id: 'planner', role: 'analyst', key: 'defaultPlannerId', label: 'Default planner' },
  { id: 'implementer', role: 'implementer', key: 'defaultProfileId', label: 'Default implementer' },
] as const

export function canDispatch(worker: FactoryWorker, role: FactoryWorker['capabilityRole']) {
  return (
    worker.kind === 'custom' &&
    worker.capabilityRole === role &&
    worker.enabled &&
    !worker.archivedAt &&
    worker.routing.place !== 'inherit'
  )
}

const roles = [...dispatchRoles, { id: 'reviewer', key: undefined, role: 'reviewer' }] as const
type Pending = { id?: string; name: string }

export function workerSetupStatus(
  workers: readonly FactoryWorker[],
  defaults?: Pick<BotDetail, 'defaultPlannerId' | 'defaultProfileId'>,
) {
  const pending: Pending[] = []
  let implementer: FactoryWorker | undefined
  let reviewer: FactoryWorker | undefined
  for (const { id, role, key } of roles) {
    const builtin = workers.find((w) => w.kind === 'builtin' && w.id === id)
    if (!builtin) continue
    const selected = key && defaults?.[key]
    const worker = selected ? workers.find((w) => w.id === selected && canDispatch(w, role)) : builtin
    // An unavailable custom default must be replaced in Factory settings.
    if (!worker) pending.push({ name: builtin.name })
    else if (worker.routing.place === 'inherit') pending.push(worker)
    else if (id === 'implementer') implementer = worker
    else if (id === 'reviewer') reviewer = worker
  }
  const reviewConflict =
    implementer &&
    reviewer?.routing.place === 'device' &&
    (implementer.routing.place !== 'device' || reviewer.routing.deviceId !== implementer.routing.deviceId)
      ? reviewer
      : undefined
  return { pending, reviewConflict }
}

export function workerSetupFailure(code?: string | null, factoryId?: string | null) {
  const message = workerSetupMessage(code)
  return (
    message && (
      <WorkerSetupHelp
        message={message}
        factoryId={factoryId}
        reviewer={code === 'executionReviewDeviceMismatch'}
      />
    )
  )
}

function WorkerSetupHelp({
  message,
  factoryId,
  reviewer,
}: {
  message: NonNullable<ReturnType<typeof workerSetupMessage>>
  factoryId?: string | null
  reviewer: boolean
}) {
  const { t } = useTranslation('factory')
  return (
    <>
      {t(message, { ns: 'common' })}{' '}
      {factoryId && (
        <Link
          to="/"
          search={{
            view: 'settings',
            factory: factoryId,
            section: 'workers',
            worker: reviewer ? 'reviewer' : undefined,
          }}
        >
          <span className="font-medium underline underline-offset-4">{t('Configure workers')}</span>
        </Link>
      )}
    </>
  )
}

export function useWorkerSetup(scope: string, workspaceId: string, factoryId?: string) {
  const query = useWorkspaceWorkers(scope, workspaceId)
  const bot = useBotDetail(scope, workspaceId, factoryId)
  const workers = query.data?.workers ?? []
  const defaults = bot.isSuccess ? bot.data : undefined
  const setup = workerSetupStatus(query.isError || (factoryId && !defaults) ? [] : workers, defaults)
  return { query, workers, bot, defaults, ...setup }
}

// No redirect or sticky dismissal. Opening a deep link or switching accounts
// must never land on another page when the server finishes loading this list.
export function WorkerSetup({
  scope,
  workspaceId,
  factoryId,
  open,
  framed,
}: {
  scope: string
  workspaceId: string
  factoryId?: string
  open: (worker?: string) => void
  framed?: boolean
}) {
  const { query, bot, pending, reviewConflict } = useWorkerSetup(scope, workspaceId, factoryId)
  if (query.isError) return <Notice error={query.error} retry={query.refetch} />
  if (bot.isError) return <Notice error={bot.error} retry={bot.refetch} />
  return <WorkerSetupBanner pending={pending} reviewConflict={reviewConflict} open={open} framed={framed} />
}

export function WorkerSetupBanner({
  pending,
  reviewConflict,
  open,
  framed,
}: {
  pending: Pending[]
  reviewConflict?: FactoryWorker
  open?: (worker?: string) => void
  framed?: boolean
}) {
  const { t } = useTranslation('factory')
  const next = pending[0]
  if (!next && reviewConflict) {
    const body = (
      <>
        <p role="status" className="min-w-0 flex-1 basis-52 text-sm text-status-attention">
          {workerSetupFailure('executionReviewDeviceMismatch')}
        </p>
        {open && (
          <Button variant="outline" onClick={() => open(reviewConflict.id)}>
            {t('Set up {{name}}', { name: reviewConflict.name })}
          </Button>
        )}
      </>
    )
    return framed ? (
      <section
        data-slot="review-device-warning"
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3"
      >
        {body}
      </section>
    ) : (
      <section
        data-slot="review-device-warning"
        className="flex flex-wrap items-center justify-between gap-2 border-b bg-background px-4 py-3"
      >
        {body}
      </section>
    )
  }
  if (!next) return null
  const content = (
    <>
      <div className="min-w-0 flex-1 basis-52" role="status">
        <h2 className="text-sm font-semibold">
          {t('Set up workers')} · {roles.length - pending.length}/{roles.length}
        </h2>
        <p className="text-xs leading-5 text-muted-foreground">
          {next.id
            ? t('Choose a machine, agent, model and account for each role.')
            : t('The default {{name}} is unavailable. Choose another worker.', { name: next.name })}
        </p>
      </div>
      {open && (
        <Button variant="primary" onClick={() => open(next.id)}>
          {next.id ? t('Set up {{name}}', { name: next.name }) : t('Configure workers')}
        </Button>
      )}
    </>
  )
  return framed ? (
    <section
      data-slot="worker-setup"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3"
    >
      {content}
    </section>
  ) : (
    <section
      data-slot="worker-setup"
      className="flex flex-wrap items-center justify-between gap-2 border-b bg-background px-4 py-3"
    >
      {content}
    </section>
  )
}
