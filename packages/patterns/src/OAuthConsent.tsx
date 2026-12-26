import { useMutation, useQuery } from '@tanstack/react-query'
import { useLocation } from '@tanstack/react-router'
import { oauthConsent } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Logo, Notice } from './controls'

type Account = Parameters<typeof oauthConsent>[0]

export function OAuthConsent({ account, search }: { account: Account; search: string }) {
  const key = useLocation({ select: (location) => location.state.__TSR_key })
  const consent = useQuery({
    queryKey: ['oauthConsent', account.session.id, key],
    queryFn: ({ signal }) => oauthConsent(account, search, signal),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
  const decision = useMutation({
    mutationFn: (accept: boolean) => consent.data!.decide(accept),
    onSuccess: (target) => location.replace(target),
    gcTime: 0,
    retry: false,
  })
  if (consent.isPending) return <main role="status">正在读取授权请求…</main>
  const app = consent.data
  const error = consent.error ?? decision.error
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <section className="flex w-full max-w-md flex-col gap-4">
        <Logo />
        <h1 className="text-xl font-semibold">授权访问 Mikka</h1>
        {error ? (
          <>
            <p>无法确认这次授权，请从申请访问的应用重新发起。</p>
            <Notice error={error} />
          </>
        ) : (
          app && (
            <>
              <p className="break-all">
                <strong>
                  <bdi>{app.name}</bdi>
                </strong>{' '}
                请求访问账号 <bdi>{account.user.email}</bdi>。
              </p>
              <ul className="list-disc pl-5">
                {app.scopes.includes('mikka') && <li>通过 MCP 以你的身份读取数据并执行操作</li>}
                {app.scopes.includes('offline_access') && <li>在你离线时继续访问</li>}
              </ul>
              <p className="break-all text-sm text-muted-foreground">
                仅允许你信任的应用。操作后将返回 <bdi>{app.destination}</bdi>。
              </p>
              <div className="flex justify-end gap-2">
                <Button disabled={!decision.isIdle} onClick={() => decision.mutate(false)}>
                  拒绝
                </Button>
                <Button disabled={!decision.isIdle} variant="primary" onClick={() => decision.mutate(true)}>
                  允许
                </Button>
              </div>
            </>
          )
        )}
      </section>
    </main>
  )
}
