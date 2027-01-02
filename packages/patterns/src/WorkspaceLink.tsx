import { useTranslation } from 'react-i18next'
import { lazy, useEffect } from 'react'
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { api, type Account } from '@mikka/client'
import { Button } from '@mikka/ui'
import { needsCurrentWorkspace, useDrafts, type Drafts, type DraftStore } from './workspaceDrafts'
import { Notice } from './controls'
import { useWorkspaceSession } from './useWorkspaceSession'
import type { TabState } from './useWorkspaceController'

export const ArtifactDetailDrawer = lazy(() => import('./ArtifactDetailDrawer'))

export function workspaceLinkTarget(account: Account, id: string | undefined, drafts: Drafts) {
  if (!id || !account.accounts[0].choices.some((choice) => choice.id === id)) return 'missing'
  if (id === account.workspace.id) return 'current'
  if (Object.values(drafts).some(needsCurrentWorkspace)) {
    return 'draft'
  }
  return 'switch'
}

export function WorkspaceLink({
  slug,
  destination,
  account,
  draftStore,
}: {
  slug?: string
  destination?: TabState['linkedWorkspace']
  account: Account
  draftStore: DraftStore
}) {
  const drafts = useDrafts(draftStore)
  const link = useQuery({
    queryKey: ['workspaceLink', account.currentAccountId, slug],
    queryFn: slug ? ({ signal }) => api.workspaceLink(slug, signal) : skipToken,
    gcTime: 0,
  })
  const { mutate, isIdle, error } = useWorkspaceSession(useQueryClient(), draftStore.getAll, {
    stayOnPage: !slug,
  })
  const { t } = useTranslation('shell')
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
        {t('Opening workspace…')}
      </main>
    )
  return (
    <main className="mx-auto flex min-h-dvh max-w-84 flex-col justify-center gap-4 p-6">
      {link.error || error ? (
        <Notice error={link.error ?? error} retry={link.error ? link.refetch : undefined} />
      ) : id && target === 'switch' && destination ? (
        <>
          <p className="break-all text-sm text-muted-foreground">{account.accounts[0].email}</p>
          <Button variant="primary" onClick={() => mutate({ id })}>
            {t('Switch to {{name}} to {{action}}', {
              name: account.accounts[0].choices.find((choice) => choice.id === id)!.name,
              action: destination.label,
            })}
          </Button>
        </>
      ) : (
        <p role="alert">
          {target === 'draft'
            ? t('Resolve your drafts in the current workspace first.')
            : t('This account cannot open this workspace.')}
        </p>
      )}
      <Link to="/" replace>
        {t('Back to current workspace')}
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
  const { t } = useTranslation('shell')
  const navigate = useNavigate()
  const threadId = target.isSuccess ? target.data : undefined
  useEffect(() => {
    if (threadId) void navigate({ to: '/', search: { view: 'thread:' + threadId }, replace: true })
  }, [navigate, threadId])
  if (target.isError) return <Notice error={target.error} retry={target.refetch} />
  return <p role="status">{t('Opening thread…')}</p>
}
