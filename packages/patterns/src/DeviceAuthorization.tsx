import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ApiError, deviceAuthorization } from '@mikka/client'
import { Button, Input } from '@mikka/ui'
import { useIntentKey } from './usePersonalPreferences'

type Account = Parameters<typeof deviceAuthorization.decide>[0]
type Review = Parameters<typeof deviceAuthorization.decide>[1]
type Decision = Parameters<typeof deviceAuthorization.decide>[2]

function deviceLabel(device: Review) {
  const platform = device.device_platform
  const name =
    platform === 'darwin'
      ? 'macOS'
      : platform === 'linux'
        ? 'Linux'
        : platform === 'win32'
          ? 'Windows'
          : platform
  return [
    device.device_name || '未报告名称',
    name,
    device.client_version && 'daemon ' + device.client_version,
  ]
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
  return (
    <>
      <p data-slot="device-request" className="break-all">
        {deviceLabel(device)}
      </p>
      <p className="text-sm">
        允许后，这台电脑将连接到你的账号。请只授权你自己发起的请求，不要使用他人发来的验证码。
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
          终端里显示的也是这个验证码
        </label>
      )}
      <Button variant="primary" disabled={!!pending || !confirmed} onClick={() => decide('approve')}>
        {pending === 'approve' ? '正在批准…' : '允许'}
      </Button>
      <Button disabled={!!pending} onClick={() => decide('deny')}>
        {pending === 'deny' ? '正在拒绝…' : '拒绝'}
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
  if (decision.isSuccess) return <h2>{decision.variables === 'approve' ? '已批准' : '已拒绝'}</h2>
  if (decision.isError) return <p role="alert">无法确认授权结果，请刷新页面并重新核对账号和设备。</p>
  if (review.isPending) return <p role="status">正在核对设备…</p>
  if (review.error instanceof ApiError && review.error.status === 403)
    return <p role="alert">无法确认此账号，请刷新页面。</p>
  if (review.isError && !(review.error instanceof ApiError && review.error.status === 400))
    return (
      <>
        <p role="alert">连接失败</p>
        <Button disabled={review.isFetching} onClick={() => void review.refetch()}>
          重试
        </Button>
      </>
    )
  if (!review.data)
    return (
      <>
        <p role="alert">验证码无效或已过期</p>
        <Button onClick={reset}>重新输入</Button>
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
  const [link, setLink] = useState(() => deviceAuthorization.linkCode(search))
  const [code, setCode] = useState<string | null>(null)
  const [input, setInput] = useState('')
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <section aria-label="连接这台电脑" className="flex w-full max-w-84 flex-col gap-4">
        <h1 className="text-xl font-medium">连接这台电脑</h1>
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
                终端验证码
                <Input
                  value={input}
                  autoComplete="off"
                  onChange={(event) => setInput(event.currentTarget.value)}
                />
              </label>
            )}
            <p className="text-sm">继续后，验证码将绑定到此账号。核对设备后，你仍可拒绝连接。</p>
            <Button type="submit" variant="primary">
              {link ? '核对设备' : '继续'}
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
