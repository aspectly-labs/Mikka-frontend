import { Fragment, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useLocation } from '@tanstack/react-router'
import { oauthConsent } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Logo, Notice } from './controls'

type Account = Parameters<typeof oauthConsent>[0]

function formatRich(template: string, slots: Record<string, ReactNode>) {
  return template
    .split(/(__[A-Z]+__)/)
    .map((part, index) =>
      Object.hasOwn(slots, part) ? <Fragment key={index}>{slots[part]}</Fragment> : part,
    )
}

export function OAuthConsent({ account, search }: { account: Account; search: string }) {
  const { t } = useTranslation('settings')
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
  if (consent.isPending) return <main role="status">{t('Loading authorization request…')}</main>
  const app = consent.data
  const error = consent.error ?? decision.error
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <section className="flex w-full max-w-md flex-col gap-4">
        <Logo />
        <h1 className="text-xl font-semibold">{t('Authorize Mikka access')}</h1>
        {error ? (
          <>
            <p>{t('Authorization invalid. Restart from the app.')}</p>
            <Notice error={error} />
          </>
        ) : (
          app && (
            <>
              <p className="break-all">
                {formatRich(
                  t('{{app}} requests access to {{email}}.', { app: '__APP__', email: '__EMAIL__' }),
                  {
                    __APP__: (
                      <strong>
                        <bdi>{app.name}</bdi>
                      </strong>
                    ),
                    __EMAIL__: <bdi>{account.user.email}</bdi>,
                  },
                )}
              </p>
              <ul className="list-disc pl-5">
                {app.scopes.includes('mikka') && <li>{t('Access data and act as you via MCP')}</li>}
                {app.scopes.includes('offline_access') && <li>{t('Keep access while you are offline')}</li>}
              </ul>
              <p className="break-all text-sm text-muted-foreground">
                {formatRich(
                  t('Allow trusted apps only. Returns to {{destination}}.', {
                    destination: '__DEST__',
                  }),
                  { __DEST__: <bdi>{app.destination}</bdi> },
                )}
              </p>
              <div className="flex justify-end gap-2">
                <Button disabled={!decision.isIdle} onClick={() => decision.mutate(false)}>
                  {t('Deny')}
                </Button>
                <Button disabled={!decision.isIdle} variant="primary" onClick={() => decision.mutate(true)}>
                  {t('Allow')}
                </Button>
              </div>
            </>
          )
        )}
      </section>
    </main>
  )
}
