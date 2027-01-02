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

export const roles = [...dispatchRoles, { id: 'reviewer', key: undefined, role: 'reviewer' }] as const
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

export function FactoryAssignmentNotice({
  scope,
  workspaceId,
  factoryId,
  open,
}: {
  scope: string
  workspaceId: string
  factoryId: string
  open: (id?: string) => void
}) {
  const { query, bot, pending, reviewConflict } = useWorkerSetup(scope, workspaceId, factoryId)
  if (query.isError) return <Notice error={query.error} retry={query.refetch} />
  if (bot.isError) return <Notice error={bot.error} retry={bot.refetch} />
  return <WorkerSetupBanner pending={pending} reviewConflict={reviewConflict} open={open} />
}

export function WorkerSetupBanner({
  pending,
  reviewConflict,
  open,
}: {
  pending: Pending[]
  reviewConflict?: FactoryWorker
  open?: (worker?: string) => void
}) {
  const { t } = useTranslation('factory')
  const missing = pending.find((w) => !w.id)
  if (!missing && !reviewConflict) return null
  return (
    <section
      data-slot={missing ? 'assignment-warning' : 'review-device-warning'}
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3"
    >
      <p role="status" className="min-w-0 flex-1 basis-52 text-sm text-status-attention">
        {missing
          ? t('The default {{name}} is unavailable. Choose another worker.', { name: missing.name })
          : workerSetupFailure('executionReviewDeviceMismatch')}
      </p>
      {open && (
        <Button variant="outline" onClick={() => open(missing ? undefined : reviewConflict?.id)}>
          {missing ? t('Configure workers') : t('Set up {{name}}', { name: reviewConflict!.name })}
        </Button>
      )}
    </section>
  )
}
