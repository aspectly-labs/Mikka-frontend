import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, Navigate } from '@tanstack/react-router'
import { api, type Account } from '@mikka/client'
import { Notice } from './controls'
import { useWorkspaceSession, type Drafts } from './useWorkspaceController'

export function workspaceLinkTarget(account: Account, id: string | undefined, drafts: Drafts) {
  if (!id || !account.accounts[0].choices.some((choice) => choice.id === id)) return 'missing'
  if (id === account.workspace.id) return 'current'
  if (
    Object.values(drafts).some(
      (d) => d.text || d.image || d.pendingStart || d.pendingDispatch || d.awaitingReceipt,
    )
  )
    return 'draft'
  return 'switch'
}

export function WorkspaceLink({ slug, account, drafts }: { slug: string; account: Account; drafts: Drafts }) {
  const link = useQuery({
    queryKey: ['workspaceLink', account.currentAccountId, slug],
    queryFn: ({ signal }) => api.workspaceLink(slug, signal),
    gcTime: 0,
  })
  const { mutate, isIdle, error } = useWorkspaceSession(useQueryClient())
  const id = link.isSuccess && !link.isFetching ? link.data?.workspaceId : undefined
  const target = workspaceLinkTarget(account, id, drafts)
  useEffect(() => {
    if (isIdle && id && target === 'switch') mutate({ id })
  }, [id, isIdle, mutate, target])

  if (!link.error && !error) {
    if (link.isPending || link.isFetching || target === 'switch')
      return (
        <main role="status" className="p-6">
          正在打开工作区…
        </main>
      )
    if (target === 'current') return <Navigate to="/" replace />
  }
  return (
    <main className="grid gap-4 p-6">
      {link.error || error ? (
        <Notice error={link.error ?? error} retry={link.error ? link.refetch : undefined} />
      ) : (
        <p role="alert">{target === 'draft' ? '请先处理当前工作区的草稿。' : '当前账号无法打开此工作区。'}</p>
      )}
      <Link to="/" replace>
        返回当前工作区
      </Link>
    </main>
  )
}
