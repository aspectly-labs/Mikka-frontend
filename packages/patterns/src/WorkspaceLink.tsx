import { useEffect } from 'react'
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { api, type Account } from '@mikka/client'
import { Button } from '@mikka/ui'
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

export function WorkspaceLink({
  slug,
  workspaceId,
  section,
  account,
  drafts,
}: {
  slug?: string
  workspaceId?: string | null
  section?: string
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
  const id = slug ? resolved : (workspaceId ?? undefined)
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
            切换至 {account.accounts[0].choices.find((choice) => choice.id === id)?.name} 查看
            {section === 'billing' ? '账单' : ' Slack'}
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
