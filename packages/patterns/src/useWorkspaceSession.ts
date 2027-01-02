import { useContext, type RefObject } from 'react'
import { useMutation, type QueryClient } from '@tanstack/react-query'
import { useNavigate, useRouter } from '@tanstack/react-router'
import { api, markSamlLogoutPending, type Account } from '@mikka/client'
import { useIntentKey } from './controls'
import { clearLocalShortcuts } from './usePersonalPreferences'
import { assertWorkspaceSwitch, type Drafts, WorkspaceSwitch } from './workspaceDrafts'

export function useWorkspaceSession(
  client: QueryClient,
  getDrafts: () => Drafts,
  {
    close,
    stayOnPage,
    logoutForm,
  }: { close?: () => void; stayOnPage?: boolean; logoutForm?: RefObject<HTMLFormElement | null> } = {},
) {
  const navigate = useNavigate()
  const router = useRouter()
  const switchWorkspace = useContext(WorkspaceSwitch)
  const intents = useIntentKey()
  const refresh = async (sameAccount: boolean) => {
    close?.()
    await client.cancelQueries()
    client.setQueryData(['account'], null)
    // Clearing the old workspace retires its cache. A workspace move is still pending, not a sign-out.
    if (sameAccount)
      client
        .getQueryCache()
        .find({ queryKey: ['account'] })
        ?.reset()
    if (!stayOnPage) await navigate({ to: '/', search: { view: undefined }, replace: true })
    await client.resetQueries({ queryKey: ['account'] })
  }
  return useMutation({
    mutationFn: async (target?: { id: string; accountId?: string } | { name: string; key: string }) => {
      if (target) assertWorkspaceSwitch(getDrafts())
      if (target && 'name' in target) await api.createWorkspace(target.name, target.key)
      else if (target)
        await api.switchWorkspace(
          target.id,
          target.accountId,
          intents.keyFor('switch:' + target.accountId + ':' + target.id),
        )
      else return api.signOut(intents.keyFor('signOut'), router.basepath)
    },
    onSuccess: (step, target) => {
      // A sign-out can finish after the transport already switched profiles.
      const currentAccount = client.getQueryData<Account>(['account'])
      if (!currentAccount) return
      switchWorkspace?.(
        !!target &&
          ('name' in target || !target.accountId || target.accountId === currentAccount.currentAccountId),
      )
      if (target && 'id' in target) intents.clear('switch:' + target.accountId + ':' + target.id)
      else if (!target) {
        intents.clear('signOut')
        clearLocalShortcuts(currentAccount.currentAccountId)
      }
      if (step?.url) return location.replace(step.url)
      if (step?.action) {
        const form = logoutForm?.current
        if (form) {
          markSamlLogoutPending()
          form.action = step.action
          form.submit()
        }
        return
      }
      const owner = target && 'id' in target ? target.accountId : undefined
      return refresh(!!target && (!owner || owner === currentAccount.currentAccountId))
    },
  })
}
