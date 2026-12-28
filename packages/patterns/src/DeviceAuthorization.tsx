import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ApiError, deviceAuthorization } from '@mikka/client'
import { Button, Input } from '@mikka/ui'
import { useIntentKey } from './usePersonalPreferences'

type Account = Parameters<typeof deviceAuthorization.decide>[0]
type Review = Parameters<typeof deviceAuthorization.decide>[1]
type Decision = Parameters<typeof deviceAuthorization.decide>[2]

function deviceLabel(device: Review, unnamed: string) {
  const platform = device.device_platform
  const name =
    platform === 'darwin'
      ? 'macOS'
      : platform === 'linux'
        ? 'Linux'
        : platform === 'win32'
          ? 'Windows'
          : platform
  return [device.device_name || unnamed, name, device.client_version && 'daemon ' + device.client_version]
    .filter(Boolean)
    .join(' · ')
}

export function DeviceReview({
  device,
  linked,
  confirmed,
  confirm,
  decide,
  pending,
}: {
  device: Review
  linked: boolean
  confirmed: boolean
  confirm: (value: boolean) => void
  decide: (decision: Decision) => void
  pending: Decision | null
}) {
  const { t } = useTranslation('settings')
  return (
    <>
      <p data-slot="device-request" className="break-all">
        {deviceLabel(device, t('Unnamed device'))}
      </p>
      <p className="text-sm">
        {t('Approving links this device to your account. Approve only your own requests.')}
      </p>
      <p className="break-all text-center font-mono text-xl">{device.user_code}</p>
      {linked && (
        <label className="flex items-center gap-2 text-sm">
          <span className="w-5 shrink-0">
            <Input
              type="checkbox"
              disabled={!!pending}
              onChange={(event) => confirm(event.currentTarget.checked)}
            />
          </span>
          {t('Matches code shown in terminal')}
        </label>
      )}
      <Button variant="primary" disabled={!!pending || !confirmed} onClick={() => decide('approve')}>
        {pending === 'approve' ? t('Approving…', { ns: 'factory' }) : t('Allow')}
      </Button>
      <Button disabled={!!pending} onClick={() => decide('deny')}>
        {pending === 'deny' ? t('Denying…') : t('Deny')}
      </Button>
    </>
  )
}

function ReviewRequest({
  account,
  code,
  linked,
  reset,
}: {
  account: Account
  code: string
  linked: boolean
  reset: () => void
}) {
  const { t } = useTranslation('settings')
  const [confirmed, confirm] = useState(!linked)
  const intent = useIntentKey()
  const review = useQuery({
    queryKey: ['deviceAuthorization', account.session.id, code],
    queryFn: ({ signal }) => deviceAuthorization.review(account, code, signal),
    networkMode: 'always',
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const decision = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: (action: Decision) => {
      if (!review.data) throw new ApiError(400)
      return deviceAuthorization.decide(account, review.data, action, confirmed, intent.keyFor(action))
    },
  })
  if (decision.isSuccess) return <h2>{decision.variables === 'approve' ? t('Approved') : t('Denied')}</h2>
  if (decision.isError)
    return <p role="alert">{t('Authorization unconfirmed. Refresh and verify account.')}</p>
  if (review.isPending) return <p role="status">{t('Checking device…')}</p>
  if (review.error instanceof ApiError && review.error.status === 403)
    return <p role="alert">{t('Unable to verify this account. Refresh the page.', { ns: 'auth' })}</p>
  if (review.isError && !(review.error instanceof ApiError && review.error.status === 400))
    return (
      <>
        <p role="alert">{t('Connection failed')}</p>
        <Button disabled={review.isFetching} onClick={() => void review.refetch()}>
          {t('Retry', { ns: 'common' })}
        </Button>
      </>
    )
  if (!review.data)
    return (
      <>
        <p role="alert">{t('Code is invalid or expired')}</p>
        <Button onClick={reset}>{t('Try another code')}</Button>
      </>
    )
  return (
    <DeviceReview
      device={review.data}
      linked={linked}
      confirmed={confirmed}
      confirm={confirm}
      decide={decision.mutate}
      pending={decision.isPending ? decision.variables : null}
    />
  )
}

export function DeviceAuthorization({ account, search }: { account: Account; search: string }) {
  const { t } = useTranslation('settings')
  const [link, setLink] = useState(() => deviceAuthorization.linkCode(search))
  const [code, setCode] = useState<string | null>(null)
  const [input, setInput] = useState('')
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <section aria-label={t('Connect this computer')} className="flex w-full max-w-84 flex-col gap-4">
        <h1 className="text-xl font-medium">{t('Connect this computer')}</h1>
        <p className="break-all">{account.user.email}</p>
        {code === null && link !== '' ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              setCode(link ?? input.trim().toUpperCase())
              setInput('')
            }}
          >
            {link ? (
              <p className="break-all text-center font-mono text-xl">{link}</p>
            ) : (
              <label>
                {t('Terminal code')}
                <Input
                  value={input}
                  autoComplete="off"
                  onChange={(event) => setInput(event.currentTarget.value)}
                />
              </label>
            )}
            <p className="text-sm">{t('Continue to link this code. You can still deny after review.')}</p>
            <Button type="submit" variant="primary">
              {link ? t('Review device') : t('Continue', { ns: 'common' })}
            </Button>
          </form>
        ) : (
          <ReviewRequest
            account={account}
            code={code ?? ''}
            linked={link !== null}
            reset={() => {
              setCode(null)
              setLink(null)
            }}
          />
        )}
      </section>
    </main>
  )
}
