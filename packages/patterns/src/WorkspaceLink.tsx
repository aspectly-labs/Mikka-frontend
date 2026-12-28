import { lazy, useEffect } from 'react'
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { api, type Account } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Notice } from './controls'
import { useWorkspaceSession, type Drafts, type TabState } from './useWorkspaceController'

export const ArtifactDetailDrawer = lazy(() => import('./ArtifactDetailDrawer'))

export function workspaceLinkTarget(account: Account, id: string | undefined, drafts: Drafts) {
  if (!id || !account.accounts[0].choices.some((choice) => choice.id === id)) return 'missing'
  if (id === account.workspace.id) return 'current'
  if (
    Object.values(drafts).some(
      (d) => d.text || d.image || d.pendingStart || (d.taskDispatch && d.taskDispatch.state !== 'confirmed'),
    )
  )
    return 'draft'
  return 'switch'
}

export function WorkspaceLink({
  slug,
  destination,
  account,
  drafts,
}: {
  slug?: string
  destination?: TabState['linkedWorkspace']
  account: Account
  drafts: Drafts
}) {
  const link = useQuery({
    queryKey: ['workspaceLink', account.currentAccountId, slug],
    queryFn: slug ? ({ signal }) => api.workspaceLink(slug, signal) : skipToken,
    gcTime: 0,
  })
  const { mutate, isIdle, error } = useWorkspaceSession(useQueryClient(), { stayOnPage: !slug })
  const navigate = useNavigate()
  const resolved = link.isSuccess && !link.isFetching ? link.data?.workspaceId : undefined
  const id = slug ? resolved : (destination?.id ?? undefined)
  const target = workspaceLinkTarget(account, id, drafts)
  useEffect(() => {
    if (!slug || !isIdle || !id) return
    if (target === 'current') void navigate({ to: '/', replace: true })
    else if (target === 'switch') mutate({ id })
  }, [slug, id, isIdle, mutate, navigate, target])

  const opening = slug && (link.isPending || link.isFetching || target === 'current')
  if (!link.error && !error && (opening || (target === 'switch' && (slug || !isIdle))))
    return (
      <main role="status" className="p-6">
        正在打开工作区…
      </main>
    )
  return (
    <main className="mx-auto flex min-h-dvh max-w-84 flex-col justify-center gap-4 p-6">
      {link.error || error ? (
        <Notice error={link.error ?? error} retry={link.error ? link.refetch : undefined} />
      ) : id && target === 'switch' ? (
        <>
          <p className="break-all text-sm text-muted-foreground">{account.accounts[0].email}</p>
          <Button variant="primary" onClick={() => mutate({ id })}>
            切换至 {account.accounts[0].choices.find((choice) => choice.id === id)?.name} {destination?.label}
          </Button>
        </>
      ) : (
        <p role="alert">{target === 'draft' ? '请先处理当前工作区的草稿。' : '当前账号无法打开此工作区。'}</p>
      )}
      <Link to="/" replace>
        返回当前工作区
      </Link>
    </main>
  )
}

export function LinkedThread({ scope, directoryId }: { scope: string; directoryId: string }) {
  const target = useQuery({
    queryKey: ['threadLink', scope, directoryId],
    queryFn: ({ signal }) => api.resolveThreadId(directoryId, signal),
    gcTime: 0,
    retry: false,
  })
  const navigate = useNavigate()
  const threadId = target.isSuccess ? target.data : undefined
  useEffect(() => {
    if (threadId) void navigate({ to: '/', search: { view: 'thread:' + threadId }, replace: true })
  }, [navigate, threadId])
  if (target.isError) return <Notice error={target.error} retry={target.refetch} />
  return <p role="status">正在打开线程…</p>
}
