import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, isValidHeadSha } from '@mikka/client'
import type { PullDetail, PullLifecycleAction, PullMergeMethod } from '@mikka/client'
import { Button, Modal, Picker, SectionTabs } from '@mikka/ui'
import { ChevronDown, ExternalLink, GitBranch, GitMerge, RefreshCw } from 'lucide-react'
import { ConfirmActionModal, Icon, Notice, useIntentKey } from './controls'
import { AgentBrandMark } from './ProviderMark'
import { SemanticPill } from './PlanningBadges'
import * as pull from './PullReviewSections'

export type PullDetailDrawerProps = { scope: string; target: pull.PullTarget; close: () => void }
type PullTabId = 'overview' | 'review' | 'files'

function PullHeaderSummary(p: { detail: PullDetail; refreshing: boolean; onRefresh: () => void }) {
  const { t } = useTranslation('inspector')
  const { detail } = p
  const stateMeta = pull.pullStateMeta(pull.resolveEffectivePullState(detail))
  const rollup = pull.pullChecksRollupMeta(detail.checks, detail.checkRuns)
  const decision = pull.pullReviewDecisionMeta(detail.reviewDecision)
  const updated = pull.formatPullTimestamp(detail.updatedAt)

  return (
    <section
      data-slot="pull-header-summary"
      className="flex flex-col gap-2 rounded-xl border bg-card p-3 text-xs"
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className="flex min-w-0 flex-1 items-center gap-1 font-mono font-medium text-muted-foreground"
          title={`${detail.repo} #${detail.number}`}
        >
          <span className="min-w-0 truncate">{detail.repo}</span>
          <span className="shrink-0 tabular-nums text-foreground">#{detail.number}</span>
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <Icon label={t('Refresh PR details')} action={p.onRefresh} disabled={p.refreshing}>
            <RefreshCw aria-hidden="true" />
          </Icon>
          {pull.isSafeGitHubPullUrl(detail.url) && (
            <a
              data-slot="pull-github-link"
              href={detail.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t('Open PR on GitHub')}
              className="btn text-muted-foreground hover:text-foreground"
              data-variant="icon"
            >
              <AgentBrandMark brand="github" />
            </a>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <SemanticPill slot="pull-state-pill" label={stateMeta.label} tone={stateMeta.tone} />
        <SemanticPill slot="pull-rollup-pill" label={rollup.label} tone={rollup.tone} />
        {decision && (
          <SemanticPill slot="pull-review-decision-pill" label={decision.label} tone={decision.tone} />
        )}
      </div>
      {(detail.head || detail.base) && (
        <div className="flex items-start gap-1.5 text-muted-foreground">
          <span className="mt-1 shrink-0">
            <GitBranch aria-hidden="true" />
          </span>
          <code className="min-w-0 flex-1 wrap-anywhere rounded bg-muted px-1.5 py-0.5 font-mono text-foreground">
            {detail.head || 'head'} → {detail.base || 'base'}
          </code>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
        <span className="truncate">
          {detail.author ? t('Author · {{author}}', { author: detail.author }) : t('Author unknown')}
          {updated ? ` · ${t('Updated {{time}}', { time: updated })}` : ''}
        </span>
        <pull.PullDiffStats detail={detail} />
      </div>
      {detail.labels.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          {detail.labels.map((label) => (
            <SemanticPill key={label} label={label} tone="neutral" />
          ))}
        </div>
      )}
    </section>
  )
}

type MergeConfirmState = { failing: number; headSha: string }
type MergeSubmitArgs = { confirmFailedChecks: boolean; expectedHeadSha: string }

function usePullMerge(detail: PullDetail, method: PullMergeMethod | undefined, onMutated: () => void) {
  const { t } = useTranslation('inspector')
  const intents = useIntentKey()
  const [confirmFailing, setConfirmFailing] = useState<MergeConfirmState | null>(null)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [merged, setMerged] = useState<{ sha?: string } | null>(null)
  const intentFor = (arg: MergeSubmitArgs) =>
    `merge:${detail.repo}:${detail.number}:${arg.expectedHeadSha}:${method ?? ''}:${String(arg.confirmFailedChecks)}`

  const mutation = useMutation({
    mutationFn: (arg: MergeSubmitArgs) =>
      api.mergePull(
        {
          repo: detail.repo,
          number: detail.number,
          expectedHeadSha: arg.expectedHeadSha,
          method,
          ...(arg.confirmFailedChecks ? { confirmFailedChecks: true } : {}),
        },
        intents.keyFor(intentFor(arg)),
      ),
    onSuccess: (res, arg) => {
      intents.clear(intentFor(arg))
      if (res.kind === 'needs_confirm') {
        setRefusal(null)
        setConfirmFailing({ failing: res.failing, headSha: arg.expectedHeadSha })
        return
      }
      setConfirmFailing(null)
      if (res.kind === 'refused') return setRefusal(res.code)
      setRefusal(null)
      setMerged({ sha: res.mergeCommitSha?.slice(0, 7) })
      onMutated()
    },
  })
  const clear = () => {
    setRefusal(null)
    setMerged(null)
  }
  const submit = (confirmFailedChecks: boolean, pinnedHeadSha?: string) => {
    clear()
    mutation.mutate({
      confirmFailedChecks,
      expectedHeadSha: pinnedHeadSha ?? detail.headSha ?? '',
    })
  }
  const dismissConfirm = () => {
    mutation.reset()
    setConfirmFailing(null)
  }
  const status = !merged
    ? ''
    : merged.sha
      ? t('Merged ({{sha}})', { sha: merged.sha })
      : t('Merged', { ns: 'factory' })
  return { mutation, confirmFailing, refusal, status, clear, submit, dismissConfirm }
}

function PullMergeSection({ detail, onMutated }: { detail: PullDetail; onMutated: () => void }) {
  const { t } = useTranslation('inspector')
  const methods = pull.resolveMergeMethods(detail.mergeSettings)
  const fallback = methods.includes('squash') ? 'squash' : methods[0]
  const [selected, setSelected] = useState<PullMergeMethod | undefined>(fallback)
  const method = selected && methods.includes(selected) ? selected : fallback
  const merge = usePullMerge(detail, method, onMutated)
  const mergeable = pull.pullMergeableMeta(detail.mergeable)
  const queueUrl = detail.mergeSettings?.mergeQueueUrl
  const guard = pull.canDirectMerge(detail, method, merge.mutation.isPending)
  const closed = detail.state === 'merged' || detail.state === 'closed'

  return (
    <section
      data-slot="pull-merge-section"
      className="flex flex-col gap-2.5 rounded-xl border bg-card p-3 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-medium text-foreground">
          <GitMerge aria-hidden="true" />
          {t('Merge')}
        </h3>
        <div className="flex flex-wrap items-center gap-1.5">
          {detail.isInMergeQueue && <SemanticPill label={t('In merge queue')} tone="working" />}
          {!closed && <SemanticPill label={mergeable.label} tone={mergeable.tone} />}
        </div>
      </div>
      {detail.mergeSettings?.mergeQueueEnabled && pull.isSafeExternalCheckUrl(queueUrl) && (
        <a
          href={queueUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground hover:underline"
        >
          <span>{t('View merge queue')}</span>
          <ExternalLink aria-hidden="true" />
        </a>
      )}
      {!closed && (
        <div className="flex flex-wrap items-center gap-2">
          {methods.length > 1 && method ? (
            <Picker
              label={t('Merge method')}
              value={method}
              disabled={merge.mutation.isPending}
              items={methods.map((id) => ({ id, label: pull.PULL_MERGE_METHOD_LABELS[id] }))}
              change={(next) => {
                if (next === 'merge' || next === 'squash' || next === 'rebase') {
                  merge.clear()
                  setSelected(next)
                }
              }}
            >
              <span className="truncate">{pull.PULL_MERGE_METHOD_LABELS[method]}</span>
              <ChevronDown aria-hidden="true" />
            </Picker>
          ) : (
            method && <span className="text-muted-foreground">{pull.PULL_MERGE_METHOD_LABELS[method]}</span>
          )}
          <Button variant="primary" disabled={!guard.allowed} onClick={() => merge.submit(false)}>
            <GitMerge aria-hidden="true" />
            {merge.mutation.isPending ? t('Merging…') : t('Merge PR')}
          </Button>
        </div>
      )}
      {!guard.allowed && guard.reason && !closed && <p className="text-muted-foreground">{guard.reason}</p>}
      <pull.PullStatusBadge status={merge.status} />
      {merge.confirmFailing === null && (
        <pull.PullRefusalBanner error={merge.mutation.error} refusedCode={merge.refusal} />
      )}
      {merge.confirmFailing !== null && (
        <ConfirmActionModal
          slot="pull-confirm-modal"
          title={t('Force merge with failing checks?')}
          description={t('{{count, number}} CI checks failing. Force merge?', {
            count: merge.confirmFailing.failing,
          })}
          confirmLabel={t('Force merge')}
          pendingLabel={t('Merging…')}
          isPending={merge.mutation.isPending}
          banner={<pull.PullRefusalBanner error={merge.mutation.error} refusedCode={merge.refusal} />}
          onCancel={merge.dismissConfirm}
          onConfirm={() => merge.submit(true, merge.confirmFailing?.headSha)}
        />
      )}
    </section>
  )
}

export type PullLifecycleOption = {
  action: PullLifecycleAction
  label: string
  requiresHeadSha?: boolean
  destructive?: boolean
}

export function availableLifecycleActions(
  detail: Pick<PullDetail, 'state' | 'isDraft' | 'viewerCanUpdateBranch' | 'headSha'>,
): PullLifecycleOption[] {
  const ti = i18n.getFixedT(null, 'inspector')
  if (detail.state === 'merged') return []
  if (detail.state === 'closed') return [{ action: 'reopen', label: ti('Reopen') }]
  const actions: PullLifecycleOption[] = [
    detail.isDraft || detail.state === 'draft'
      ? { action: 'mark_ready', label: ti('Mark ready for review') }
      : { action: 'convert_to_draft', label: ti('Convert to draft') },
  ]
  if (detail.viewerCanUpdateBranch)
    actions.push({ action: 'update_branch', label: ti('Update branch'), requiresHeadSha: true })
  actions.push({ action: 'close', label: ti('Close PR'), destructive: true })
  return actions
}

function PullLifecycleBar({ detail, onMutated }: { detail: PullDetail; onMutated: () => void }) {
  const { t } = useTranslation('inspector')
  const [confirmClose, setConfirmClose] = useState(false)
  const actions = availableLifecycleActions(detail)
  const expectedHeadSha = isValidHeadSha(detail.headSha) ? detail.headSha : undefined
  const lifecycle = pull.useRefusableMutation({
    intentFor: (action: PullLifecycleAction) =>
      `lifecycle:${detail.repo}:${detail.number}:${action}:${detail.headSha ?? ''}`,
    run: (action, key) =>
      api.mutatePullLifecycle(
        {
          repo: detail.repo,
          number: detail.number,
          action,
          ...(action === 'update_branch' && expectedHeadSha ? { expectedHeadSha } : {}),
        },
        key,
      ),
    onAccepted: (res) => {
      setConfirmClose(false)
      lifecycle.setStatus(
        res.kind === 'updated' && res.message ? { raw: res.message } : { key: 'PR status updated' },
      )
    },
    onRefused: () => setConfirmClose(false),
    onMutated,
  })
  if (!actions.length) return null
  const dismissClose = () => {
    lifecycle.mutation.reset()
    setConfirmClose(false)
  }
  return (
    <section
      data-slot="pull-lifecycle-actions"
      className="flex flex-col gap-2 rounded-xl border bg-card p-3 text-xs"
    >
      <span className="font-medium text-muted-foreground">{t('Status')}</span>
      <div className="flex flex-wrap items-center gap-2">
        {actions.map((opt) => (
          <Button
            key={opt.action}
            variant="outline"
            disabled={lifecycle.mutation.isPending || Boolean(opt.requiresHeadSha && !expectedHeadSha)}
            onClick={() => {
              lifecycle.clear()
              if (opt.destructive) setConfirmClose(true)
              else lifecycle.mutation.mutate(opt.action)
            }}
          >
            {opt.label}
          </Button>
        ))}
      </div>
      <pull.PullStatusBadge status={lifecycle.status} />
      {!confirmClose && (
        <pull.PullRefusalBanner error={lifecycle.mutation.error} refusedCode={lifecycle.refusal} />
      )}
      {confirmClose && (
        <ConfirmActionModal
          slot="pull-confirm-modal"
          title={t('Close PR')}
          description={t('Close "{{title}}"? You can reopen anytime.', {
            title: detail.title || `#${detail.number}`,
          })}
          confirmLabel={t('Confirm close')}
          pendingLabel={t('Closing…')}
          isPending={lifecycle.mutation.isPending}
          banner={<pull.PullRefusalBanner error={lifecycle.mutation.error} refusedCode={lifecycle.refusal} />}
          onCancel={dismissClose}
          onConfirm={() => lifecycle.mutation.mutate('close')}
        />
      )}
    </section>
  )
}

function PullDetailBody(p: {
  scope: string
  failed: boolean
  detail: PullDetail
  refreshing: boolean
  onRefresh: () => void
  onMutated: () => void
}) {
  const { t } = useTranslation('inspector')
  const [tab, setTab] = useState<PullTabId>('overview')
  const description = (p.detail.bodyMarkdown || p.detail.body || '').trim()
  const discussionBadge =
    pull.buildDiscussionTimeline(p.detail.issueComments, p.detail.reviews).length +
    pull.summarizeReviewThreads(p.detail.reviewThreads ?? []).unresolved
  const overview = (
    <div className="flex flex-col gap-3">
      <p
        data-slot="pull-description"
        className="rounded-xl border bg-card p-3 whitespace-pre-wrap text-xs leading-5 text-foreground wrap-anywhere"
      >
        {description || t('No PR description')}
      </p>
      <pull.PullChecksSection detail={p.detail} />
      <PullMergeSection detail={p.detail} onMutated={p.onMutated} />
      <PullLifecycleBar detail={p.detail} onMutated={p.onMutated} />
    </div>
  )
  const review = (
    <div className="flex flex-col gap-3">
      <pull.PullReviewThreadsSection detail={p.detail} onMutated={p.onMutated} />
      <pull.PullDiscussionAndReviewSection detail={p.detail} onMutated={p.onMutated} />
    </div>
  )
  const files = !p.failed && (
    <pull.PullDiffSection scope={p.scope} detail={p.detail} active={tab === 'files'} />
  )
  return (
    <>
      <PullHeaderSummary detail={p.detail} refreshing={p.refreshing} onRefresh={p.onRefresh} />
      <SectionTabs
        label={t('PR detail tabs')}
        activation="manual"
        value={tab}
        onValueChange={(next) => {
          if (next === 'overview' || next === 'review' || next === 'files') setTab(next)
        }}
        items={[
          { value: 'overview', label: t('Overview'), content: overview },
          { value: 'review', label: t('Discussion'), badge: discussionBadge, content: review },
          { value: 'files', label: t('Files'), badge: p.detail.changedFiles, content: files },
        ]}
      />
    </>
  )
}

export function PullDetailDrawer({ scope, target, close }: PullDetailDrawerProps) {
  const { t } = useTranslation('inspector')
  const client = useQueryClient()
  const detailKey = [scope, 'pullDetail', target.repo, target.number]
  const { data, error, refetch, isPending, isFetching } = useQuery({
    queryKey: detailKey,
    queryFn: ({ signal }) => api.pullDetail(target.repo, target.number, signal),
    retry: false,
  })
  const detail = pull.canShowPullDetail(error) ? data : null
  const filesKey = [scope, 'pullFiles', target.repo, target.number]
  const refresh = () => {
    void refetch()
    void client.invalidateQueries({ queryKey: filesKey })
  }
  const onMutated = () => {
    for (const queryKey of [detailKey, filesKey, [scope, 'pulls'], [scope, 'directory']])
      void client.invalidateQueries({ queryKey })
  }

  return (
    <Modal
      side="right"
      closeLabel={t('Close', { ns: 'shell' })}
      title={detail?.title || (!error && target.title) || `${target.repo} #${target.number}`}
      close={close}
    >
      <div data-slot="pull-detail" className="flex flex-col gap-4 wrap-anywhere">
        <Notice error={error} retry={refresh} />
        {isPending && (
          <p role="status" className="text-xs text-muted-foreground">
            {t('Loading PR details…')}
          </p>
        )}
        {detail && (
          <PullDetailBody
            key={`${scope}:${detail.repo}#${detail.number}`}
            scope={scope}
            detail={detail}
            refreshing={isFetching}
            failed={Boolean(error)}
            onRefresh={refresh}
            onMutated={onMutated}
          />
        )}
      </div>
    </Modal>
  )
}

export default PullDetailDrawer
