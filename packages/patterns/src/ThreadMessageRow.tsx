import { lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { Clock } from 'lucide-react'
import { billingRefusalKey, type Detail } from '@mikka/client'
import { Notice, type DiffView } from './controls'
import { MessageRenderer } from './MessageRenderer'
import { ModelSettingsLink } from './ModelPicker'
import { agentLabel, harnessBrand } from './ProviderMark'
import { threadFailure, type WorkThreadState } from './useWorkThread'
import { WorkerArtifactChips } from './WorkerArtifactChips'
import { WorkerMark } from './WorkerMark'
import { workerSetupFailure } from './WorkerSetup'

const TurnChanges = lazy(() => import('./TurnChanges').then((m) => ({ default: m.TurnChanges })))

export function ThreadStreamStatus({
  thread,
  isEmpty,
  working,
  error,
}: {
  thread: Detail['thread']
  isEmpty: boolean
  working: boolean
  error: unknown
}) {
  const { t } = useTranslation('threads')
  const blocked = thread.issueId === null && thread.factoryFlow?.workStatus === 'blocked'
  const interrupted = thread.status === 'stopped' || thread.status === 'cancelled'
  const billing = billingRefusalKey(thread.error)
  const setup = workerSetupFailure(thread.error, thread.ownedByCurrentUser ? thread.detail.botId : null)
  const failureSummary = setup ?? (billing ? t(billing) : threadFailure(t, thread))
  return (
    <>
      {isEmpty && !blocked && !working && !interrupted && thread.status !== 'failed' && (
        <p className="text-muted-foreground">{t('No messages yet')}</p>
      )}
      {working && (
        <div role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
          {thread.stopping || thread.status === 'queued' ? (
            <Clock aria-hidden="true" />
          ) : (
            <WorkerMark working />
          )}
          {thread.stopping ? t('Stopping…') : thread.status === 'queued' ? t('Queued') : t('Working…')}
        </div>
      )}
      {interrupted && (
        <p role="status" data-slot="thread-interrupted" className="text-xs text-muted-foreground">
          {billing
            ? failureSummary
            : thread.stopRequestedAt || thread.status === 'stopped'
              ? t('Stopped')
              : t('Interrupted')}
        </p>
      )}
      {blocked && !interrupted && thread.status !== 'failed' && (
        <p role="status" data-slot="thread-blocked" className="text-xs text-status-attention wrap-anywhere">
          {failureSummary ||
            (thread.status === 'queued'
              ? t('This task is blocked in the queue.')
              : t('This turn is blocked. No completed result was recorded.'))}
        </p>
      )}
      {thread.status === 'failed' && (
        <div role="alert" data-slot="thread-failed" className="flex flex-col gap-1 text-xs">
          <p className="text-destructive">{t('Execution failed', { ns: 'factory' })}</p>
          {failureSummary && <p className="text-muted-foreground wrap-anywhere">{failureSummary}</p>}
          {thread.ownedByCurrentUser && thread.error === 'modelRouteDenied' && <ModelSettingsLink />}
        </div>
      )}
      <Notice error={error} />
    </>
  )
}

export function ThreadMessage({
  item,
  scope,
  thread,
  diffView,
  onFork,
  onRestoreCheckpoint,
}: {
  item: WorkThreadState['rows'][number]
  scope: string
  thread: Detail['thread']
  diffView: DiffView
  onFork?: () => void
  onRestoreCheckpoint?: () => void
}) {
  const brand = harnessBrand(thread.detail.harness)
  const name = thread.detail.profile?.name ?? thread.detail.agentName
  return (
    <MessageRenderer
      name={item.foreman ? 'Mikka' : (name ?? (brand === 'neutral' ? 'Mikka' : agentLabel(brand)))}
      item={item}
      onFork={onFork}
      onRestoreCheckpoint={onRestoreCheckpoint}
      attachment={
        <>
          {item.delivery && (
            <Suspense fallback={null}>
              <TurnChanges
                scope={scope}
                threadId={thread.threadId}
                owned={thread.ownedByCurrentUser}
                delivery={item.delivery}
                layout={diffView}
              />
            </Suspense>
          )}
          {item.documents?.length && thread.ownedByCurrentUser && (
            <WorkerArtifactChips
              scope={scope}
              slot="turn-documents"
              items={item.documents.map((doc) => ({ ...doc, kind: 'document', artifactId: doc.id }))}
            />
          )}
        </>
      }
    />
  )
}
