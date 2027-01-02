import { lazy, Suspense, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { i18n, loadI18nNamespace } from '@mikka/i18n'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, isValidHeadSha, type Pull } from '@mikka/client'
import { Button, Modal } from '@mikka/ui'
import { ChevronRight, GitPullRequest, RefreshCw } from 'lucide-react'
import { Notice, useIntentKey } from './controls'
import { AgentBrandMark } from './ProviderMark'
import type { PullTarget } from './PullDiffSections'

const PullDetailDrawer = lazy(() =>
  Promise.all([import('./PullDetailDrawer'), loadI18nNamespace('thread-inspector')]).then(([m]) => m),
)

export const pullState = {
  get open() {
    return i18n.t('Open', { ns: 'inspector' })
  },
  get draft() {
    return i18n.t('Draft', { ns: 'inspector' })
  },
  get merged() {
    return i18n.t('Merged', { ns: 'factory' })
  },
  get closed() {
    return i18n.t('Closed', { ns: 'inspector' })
  },
}

function InspectorPullRow({
  pull,
  pending,
  onOpenDetail,
  onToggleMerge,
}: {
  pull: Pull
  pending: boolean
  onOpenDetail: (target: PullTarget) => void
  onToggleMerge: (pull: Pull) => void
}) {
  const { t } = useTranslation('inspector')
  const displayTitle = pull.title || `${pull.repo} #${pull.number}`
  const canAutoMerge = pull.autoMerge || (pull.state === 'open' && isValidHeadSha(pull.headSha))
  return (
    <article data-slot="inspector-pull-item" className="flex flex-col gap-2 border-t py-3">
      <div className="flex items-start justify-between gap-1.5">
        <div className="min-w-0 flex-1">
          <Button
            variant="row"
            aria-label={t('View PR details {{title}}', { title: displayTitle })}
            onClick={() =>
              onOpenDetail({
                repo: pull.repo,
                number: pull.number,
                title: pull.title ?? undefined,
                url: pull.url,
              })
            }
          >
            <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
              <span className="truncate font-medium text-foreground">{displayTitle}</span>
              <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                <span className="min-w-0 truncate">{pull.repo}</span>
                <span className="shrink-0 tabular-nums">
                  #{pull.number} · {pullState[pull.state]}
                </span>
              </span>
            </span>
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
        {pull.url.startsWith('https://github.com/') && (
          <a
            data-slot="inspector-pull-link"
            className="btn shrink-0 text-muted-foreground hover:text-foreground"
            data-variant="icon"
            href={pull.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={pull.title || pull.url}
            title={t('Open on GitHub')}
          >
            <AgentBrandMark brand="github" />
          </a>
        )}
      </div>
      {canAutoMerge && (
        <Button variant="outline" disabled={pending} onClick={() => onToggleMerge(pull)}>
          {pull.autoMerge ? t('Cancel auto-merge') : t('Merge when checks pass')}
        </Button>
      )}
    </article>
  )
}

export function InspectorPullsSection({
  scope,
  threadId,
  pulls,
  pullsError,
  pullsPending,
  refetchPulls,
}: {
  scope: string
  threadId: string
  pulls: Pull[] | null | undefined
  pullsError: unknown
  pullsPending: boolean
  refetchPulls: () => void
}) {
  const { t } = useTranslation('inspector')
  const client = useQueryClient()
  const intents = useIntentKey()
  const pullsKey = [scope, 'pulls', threadId]
  const [selectedPull, setSelectedPull] = useState<PullTarget | null>(null)
  const [prevThreadId, setPrevThreadId] = useState(threadId)
  if (threadId !== prevThreadId) {
    setPrevThreadId(threadId)
    setSelectedPull(null)
  }

  const change = useMutation({
    mutationFn: async (pull: Pull | null) => {
      if (pull) {
        const intent = 'merge:' + pull.repo + ':' + pull.number + ':' + String(pull.autoMerge)
        const result = await api.setMerge(threadId, pull, intents.keyFor(intent))
        intents.clear(intent)
        if (!result?.state || (pull.autoMerge && result.state !== 'cancelled'))
          return 'Check latest status' as const
        if (result.state === 'cancelled') return 'Auto-merge cancelled' as const
        if (result.outcome?.outcome === 'failed') return 'Merge failed' as const
        if (result.outcome?.outcome === 'refused') return 'Merge request declined' as const
        if (result.outcome?.outcome === 'merged') return 'Merged' as const
        return 'Auto-merge enabled' as const
      }
      const intent = 'sync:' + threadId
      const result = await api.syncMerges(threadId, intents.keyFor(intent))
      intents.clear(intent)
      if (!result) return 'Sync failed' as const
      if (result.some((row) => row.outcome === 'refused')) return 'Some merge requests declined' as const
      if (result.some((row) => row.outcome === 'failed')) return 'Some merges failed' as const
      return result.length ? ('Synced' as const) : ('Nothing to sync' as const)
    },
    onSettled: () => client.invalidateQueries({ queryKey: pullsKey }),
  })
  const resetChange = change.reset
  useEffect(() => {
    resetChange()
  }, [threadId, resetChange])

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center gap-2 pb-1">
        <GitPullRequest aria-hidden="true" />
        <h3 className="font-medium">{t('Pull requests')}</h3>
      </div>
      <Notice error={pullsError} retry={refetchPulls} />
      {pullsPending && <p role="status">{t('Loading…')}</p>}
      {!pullsError && pulls === null && <p>{t('Unable to load pull requests')}</p>}
      {!pullsError && pulls?.length === 0 && <p className="text-muted-foreground">{t('No pull requests')}</p>}
      {!pullsError &&
        pulls?.map((p, i) => (
          <InspectorPullRow
            key={p.url + i}
            pull={p}
            pending={change.isPending}
            onOpenDetail={setSelectedPull}
            onToggleMerge={(target) => change.mutate(target)}
          />
        ))}
      {!pullsError && pulls?.some((p) => p.autoMerge) && (
        <Button disabled={change.isPending} onClick={() => change.mutate(null)}>
          <RefreshCw aria-hidden="true" />
          {t('Sync and merge')}
        </Button>
      )}
      <Notice error={change.error} />
      {change.isSuccess && (
        <p role="status">{change.data === 'Merged' ? t('Merged', { ns: 'factory' }) : t(change.data)}</p>
      )}
      {selectedPull && (
        <Suspense
          fallback={
            <Modal
              side="right"
              closeLabel={t('Close', { ns: 'shell' })}
              title={selectedPull.title || `${selectedPull.repo} #${selectedPull.number}`}
              close={() => setSelectedPull(null)}
            >
              <p role="status" className="text-xs text-muted-foreground">
                {t('Loading PR details…')}
              </p>
            </Modal>
          }
        >
          <PullDetailDrawer scope={scope} target={selectedPull} close={() => setSelectedPull(null)} />
        </Suspense>
      )}
    </section>
  )
}
