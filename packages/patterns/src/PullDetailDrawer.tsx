import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type PullDetail, type PullLifecycleAction, type PullMergeMethod } from '@mikka/client'
import { Button, Modal, Picker, SectionTabs } from '@mikka/ui'
import { ChevronDown, ExternalLink, GitBranch, GitMerge, RefreshCw } from 'lucide-react'
import { Icon, Notice, useIntentKey } from './controls'
import { SemanticPill } from './PlanningBadges'
import * as pull from './PullReviewSections'

export type PullDetailDrawerProps = {
  scope: string
  target: pull.PullTarget
  threadId?: string
  close: () => void
}
type PullTabId = 'overview' | 'review' | 'files'

function PullConfirmModal(p: {
  title: string
  description: string
  confirmLabel: string
  pendingLabel: string
  isPending: boolean
  error: unknown
  refusedCode: string | null
  onCancel: () => void
  onConfirm: () => void
}) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const id = requestAnimationFrame(() => cancelRef.current?.focus())
    return () => cancelAnimationFrame(id)
  }, [])
  return (
    <Modal title={p.title} close={p.onCancel}>
      <div data-slot="pull-confirm-modal" className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">{p.description}</p>
        <pull.PullRefusalBanner error={p.error} refusedCode={p.refusedCode} />
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button ref={cancelRef} variant="outline" disabled={p.isPending} onClick={p.onCancel}>
            取消
          </Button>
          <Button variant="primary" disabled={p.isPending} onClick={p.onConfirm}>
            {p.isPending ? p.pendingLabel : p.confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function PullHeaderSummary(p: { detail: PullDetail; refreshing: boolean; onRefresh: () => void }) {
  const { detail } = p
  const stateMeta = pull.pullStateMeta(pull.resolveEffectivePullState(detail))
  const rollup = pull.pullChecksRollupMeta(detail.checks, detail.checkRuns)
  const decision = pull.pullReviewDecisionMeta(detail.reviewDecision)
  const safeUrl = pull.isSafeGitHubPullUrl(detail.url) ? detail.url : null
  const updated = pull.formatPullTimestamp(detail.updatedAt)

  return (
    <section
      data-slot="pull-header-summary"
      className="flex flex-col gap-2 rounded-xl border bg-card p-3 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 font-mono font-medium text-muted-foreground break-all">
          {detail.repo} #{detail.number}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <Icon label="刷新 PR 详情" action={p.onRefresh} disabled={p.refreshing}>
            <RefreshCw aria-hidden="true" />
          </Icon>
          {safeUrl && (
            <a
              data-slot="pull-github-link"
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="在 GitHub 打开 PR"
              className="btn text-muted-foreground hover:text-foreground"
              data-variant="icon"
            >
              <ExternalLink aria-hidden="true" />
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
        <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
          <GitBranch aria-hidden="true" />
          <code className="break-all rounded bg-muted px-1.5 py-0.5 font-mono text-foreground">
            {detail.head || 'head'} → {detail.base || 'base'}
          </code>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
        <span className="truncate">
          {detail.author ? `作者 · ${detail.author}` : '作者未知'}
          {updated ? ` · 更新于 ${updated}` : ''}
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

function usePullMerge(detail: PullDetail, method: PullMergeMethod | undefined, onMutated: () => void) {
  const intents = useIntentKey()
  const [confirmFailing, setConfirmFailing] = useState<number | null>(null)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  const intentFor = (force: boolean) =>
    `merge:${detail.repo}:${detail.number}:${detail.headSha ?? ''}:${method ?? ''}:${String(force)}`

  const mutation = useMutation({
    mutationFn: (confirmFailedChecks: boolean) =>
      api.mergePull(
        {
          repo: detail.repo,
          number: detail.number,
          expectedHeadSha: detail.headSha ?? '',
          method,
          ...(confirmFailedChecks ? { confirmFailedChecks: true } : {}),
        },
        intents.keyFor(intentFor(confirmFailedChecks)),
      ),
    onSuccess: (res, confirmFailedChecks) => {
      intents.clear(intentFor(confirmFailedChecks))
      if (res.kind === 'needs_confirm') {
        setRefusal(null)
        setConfirmFailing(res.failing)
        return
      }
      setConfirmFailing(null)
      if (res.kind === 'refused') return setRefusal(res.code)
      setRefusal(null)
      setStatus(res.mergeCommitSha ? `已合并 (${res.mergeCommitSha.slice(0, 7)})` : '已合并')
      onMutated()
    },
  })
  const clear = () => {
    setRefusal(null)
    setStatus('')
  }
  const submit = (force: boolean) => {
    clear()
    mutation.mutate(force)
  }
  const dismissConfirm = () => {
    mutation.reset()
    setConfirmFailing(null)
  }
  return { mutation, confirmFailing, refusal, status, clear, submit, dismissConfirm }
}

function PullMergeSection({ detail, onMutated }: { detail: PullDetail; onMutated: () => void }) {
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
          合并操作
        </h3>
        <div className="flex flex-wrap items-center gap-1.5">
          {detail.isInMergeQueue && <SemanticPill label="合并队列中" tone="working" />}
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
          <span>查看仓库合并队列</span>
          <ExternalLink aria-hidden="true" />
        </a>
      )}
      {!closed && (
        <div className="flex flex-wrap items-center gap-2">
          {methods.length > 1 && method ? (
            <Picker
              label="合并方式"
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
            {merge.mutation.isPending ? '合并中…' : '合并 PR'}
          </Button>
        </div>
      )}
      {!guard.allowed && guard.reason && !closed && <p className="text-muted-foreground">{guard.reason}</p>}
      <pull.PullStatusBadge status={merge.status} />
      <pull.PullRefusalBanner error={merge.mutation.error} refusedCode={merge.refusal} />
      {merge.confirmFailing !== null && (
        <PullConfirmModal
          title="存在失败检查，确认强制合并？"
          description={`当前有 ${merge.confirmFailing} 项 CI 检查未通过，强制合并可能引入回归问题。确认继续合并？`}
          confirmLabel="确认强制合并"
          pendingLabel="合并中…"
          isPending={merge.mutation.isPending}
          error={merge.mutation.error}
          refusedCode={merge.refusal}
          onCancel={merge.dismissConfirm}
          onConfirm={() => merge.mutation.mutate(true)}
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
  if (detail.state === 'merged') return []
  if (detail.state === 'closed') return [{ action: 'reopen', label: '重新打开' }]
  const actions: PullLifecycleOption[] = [
    detail.isDraft || detail.state === 'draft'
      ? { action: 'mark_ready', label: '标记为可审查' }
      : { action: 'convert_to_draft', label: '转为草稿' },
  ]
  if (detail.viewerCanUpdateBranch)
    actions.push({ action: 'update_branch', label: '更新分支', requiresHeadSha: true })
  actions.push({ action: 'close', label: '关闭 PR', destructive: true })
  return actions
}

function PullLifecycleBar({ detail, onMutated }: { detail: PullDetail; onMutated: () => void }) {
  const [confirmClose, setConfirmClose] = useState(false)
  const actions = availableLifecycleActions(detail)
  const lifecycle = pull.useRefusableMutation({
    intentFor: (action: PullLifecycleAction) =>
      `lifecycle:${detail.repo}:${detail.number}:${action}:${detail.headSha ?? ''}`,
    run: (action, key) =>
      api.mutatePullLifecycle(
        {
          repo: detail.repo,
          number: detail.number,
          action,
          ...(action === 'update_branch' && pull.isValidHeadSha(detail.headSha)
            ? { expectedHeadSha: detail.headSha }
            : {}),
        },
        key,
      ),
    onAccepted: (res) => {
      setConfirmClose(false)
      lifecycle.setStatus((res.kind === 'updated' && res.message) || '已更新 PR 状态')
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
      <span className="font-medium text-muted-foreground">状态管理</span>
      <div className="flex flex-wrap items-center gap-2">
        {actions.map((opt) => (
          <Button
            key={opt.action}
            variant="outline"
            disabled={
              lifecycle.mutation.isPending ||
              Boolean(opt.requiresHeadSha && !pull.isValidHeadSha(detail.headSha))
            }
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
      <pull.PullRefusalBanner error={lifecycle.mutation.error} refusedCode={lifecycle.refusal} />
      {confirmClose && (
        <PullConfirmModal
          title="关闭拉取请求"
          description={`关闭「${detail.title || `#${detail.number}`}」后将停止合并，可随时重新打开。确认关闭？`}
          confirmLabel="确认关闭"
          pendingLabel="关闭中…"
          isPending={lifecycle.mutation.isPending}
          error={lifecycle.mutation.error}
          refusedCode={lifecycle.refusal}
          onCancel={dismissClose}
          onConfirm={() => lifecycle.mutation.mutate('close')}
        />
      )}
    </section>
  )
}

function PullDetailBody(p: {
  scope: string
  threadId?: string
  detail: PullDetail
  refreshing: boolean
  onRefresh: () => void
  onMutated: () => void
}) {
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
        {description || '暂无 PR 描述'}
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
  const files = (
    <pull.PullDiffSection scope={p.scope} threadId={p.threadId} detail={p.detail} active={tab === 'files'} />
  )
  return (
    <>
      <PullHeaderSummary detail={p.detail} refreshing={p.refreshing} onRefresh={p.onRefresh} />
      <SectionTabs
        label="PR 详情视图"
        activation="manual"
        value={tab}
        onValueChange={(next) => {
          if (next === 'overview' || next === 'review' || next === 'files') setTab(next)
        }}
        items={[
          { value: 'overview', label: '总览', content: overview },
          { value: 'review', label: '讨论', badge: discussionBadge, content: review },
          { value: 'files', label: '文件', badge: p.detail.changedFiles, content: files },
        ]}
      />
    </>
  )
}

export function PullDetailDrawer({ scope, target, threadId, close }: PullDetailDrawerProps) {
  const client = useQueryClient()
  const detailKey = [scope, 'pullDetail', target.repo, target.number]
  const detailQuery = useQuery({
    queryKey: detailKey,
    queryFn: ({ signal }) => api.pullDetail(target.repo, target.number, signal),
    retry: false,
  })
  const detail = detailQuery.data ?? null
  const onMutated = () => {
    void client.invalidateQueries({ queryKey: detailKey })
    void client.invalidateQueries({ queryKey: [scope, 'pulls'] })
    void client.invalidateQueries({ queryKey: [scope, 'directory'] })
  }

  return (
    <Modal
      side="right"
      title={detail?.title || target.title || `${target.repo} #${target.number}`}
      close={close}
    >
      <div data-slot="pull-detail" className="flex flex-col gap-4 wrap-anywhere">
        <Notice error={detailQuery.error} retry={() => void detailQuery.refetch()} />
        {detailQuery.isPending && (
          <p role="status" className="text-xs text-muted-foreground">
            正在加载 PR 详情…
          </p>
        )}
        {detail && (
          <PullDetailBody
            key={`${detail.repo}#${detail.number}`}
            scope={scope}
            threadId={threadId}
            detail={detail}
            refreshing={detailQuery.isFetching}
            onRefresh={() => void detailQuery.refetch()}
            onMutated={onMutated}
          />
        )}
      </div>
    </Modal>
  )
}

export default PullDetailDrawer
