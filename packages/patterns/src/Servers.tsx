import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { serverControls, type ServerInfo, type ServerControls, type ServerState } from '@mikka/client'
import { Button, Input, Modal } from '@mikka/ui'
import { ConfirmActionModal, Notice } from './controls'
import { Block, CardList, Field, Row } from './settings/shared'

const refusal = {
  invalid_address: '请检查服务器地址',
  https_required: '请使用 HTTPS 地址',
  unreachable: '无法连接服务器，请检查网络和地址',
  not_mikka: '此地址不是 Mikka 服务器',
  server_update_required: '请联系管理员更新服务器',
  app_update_required: '请更新 Mikka 后再连接',
  web_disabled: '此服务器未启用网页连接',
}

function ServerProbe({
  servers,
  choose,
  pending,
}: {
  servers: ServerControls
  choose: (server: ServerInfo) => void
  pending: boolean
}) {
  const [address, setAddress] = useState('')
  const probe = useMutation({ mutationFn: () => servers.probe(address.trim()) })
  const result = probe.data
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (address.trim() && !probe.isPending && !pending) probe.mutate()
      }}
    >
      <Field label="自托管服务器地址">
        <Input
          value={address}
          autoComplete="off"
          placeholder="https://mikka.example.com"
          disabled={probe.isPending || pending}
          maxLength={2048}
          onChange={(event) => {
            probe.reset()
            setAddress(event.currentTarget.value)
          }}
        />
      </Field>
      <Notice error={probe.error} />
      {result && result.status !== 'ok' && <p role="alert">{refusal[result.status]}</p>}
      {result?.status === 'ok' ? (
        <Row title={result.server.name} meta={result.server.url}>
          <Button variant="primary" disabled={pending} onClick={() => choose(result.server)}>
            确认使用
          </Button>
        </Row>
      ) : (
        <Button type="submit" variant="outline" disabled={!address.trim() || probe.isPending || pending}>
          {probe.isPending ? '正在检查…' : '检查服务器'}
        </Button>
      )}
    </form>
  )
}

type Props = { servers?: ServerControls; manage?: boolean; addAccount?: () => void }

export default function Servers({ servers = serverControls(), manage, addAccount }: Props) {
  if (!servers) return null
  return <ServerSelection servers={servers} manage={manage} addAccount={addAccount} />
}

function ServerSelection({ servers, manage, addAccount }: Props & { servers: ServerControls }) {
  const client = useQueryClient()
  const [choosing, setChoosing] = useState(false)
  const [leaving, setLeaving] = useState<ServerInfo>()
  const queryKey = ['servers']
  const state = useQuery({ queryKey, queryFn: () => servers.state() })
  const change = useMutation({
    mutationFn: (operation: Promise<ServerState>) => operation,
    onSuccess: async (next) => {
      await client.cancelQueries({ queryKey })
      client.setQueryData(queryKey, next)
      await client.invalidateQueries({ queryKey: ['signInConfig'] })
      setChoosing(false)
      setLeaving(undefined)
      if (!leaving) addAccount?.()
    },
  })
  const close = () => {
    change.reset()
    setChoosing(false)
    setLeaving(undefined)
  }
  if (!state.data) return <Notice error={state.error} retry={state.refetch} />
  const { current, target, servers: known } = state.data
  const shown = manage ? current : target
  // Web opens its authentication popup synchronously in this click.
  const choose = (server: ServerInfo, userId?: string) =>
    change.mutate(
      userId ? servers.select(server.url, userId) : servers.select(server.cloud ? null : server.url),
    )
  const label = (server: ServerInfo) => (server.cloud ? 'Mikka Cloud' : server.name || server.url)
  const edit = (
    <Button variant="outline" onClick={() => setChoosing(true)}>
      更改服务器
    </Button>
  )
  return (
    <>
      <Notice error={state.error} retry={state.refetch} />
      {manage ? (
        <Block title="服务器" action={edit}>
          <CardList>
            {known.map((server) => (
              <Row key={server.url} title={label(server)} meta={server.url}>
                {server.url === shown.url && <span>当前服务器</span>}
                {!server.readonly && server.accounts > 0 && (
                  <Button aria-label={'断开 ' + server.url} onClick={() => setLeaving(server)}>
                    断开
                  </Button>
                )}
              </Row>
            ))}
          </CardList>
        </Block>
      ) : (
        <Row title={label(shown)} meta={shown.url}>
          {edit}
        </Row>
      )}
      {choosing && (
        <Modal title="选择登录服务器" close={close} dismissible={!change.isPending}>
          <div className="grid gap-4">
            <CardList>
              {known.map((server) => (
                <Row key={server.url} title={label(server)} meta={server.url}>
                  <div className="grid gap-2">
                    {server.users?.map((user) => (
                      <Button
                        key={user.id}
                        disabled={change.isPending}
                        onClick={() => choose(server, user.id)}
                      >
                        {user.email}
                      </Button>
                    ))}
                    <Button disabled={change.isPending} onClick={() => choose(server)}>
                      {server.users?.length ? '登录其他账号' : '选择'}
                    </Button>
                  </div>
                </Row>
              ))}
            </CardList>
            <Notice error={change.error} />
            <ServerProbe servers={servers} choose={choose} pending={change.isPending} />
          </div>
        </Modal>
      )}
      {leaving && (
        <ConfirmActionModal
          slot="disconnect-server"
          title="断开服务器？"
          description={'将退出 ' + leaving.url + ' 上的全部 ' + leaving.accounts + ' 个账号。'}
          confirmLabel="确认断开"
          pendingLabel="正在断开…"
          isPending={change.isPending}
          banner={<Notice error={change.error} />}
          onCancel={close}
          onConfirm={() => change.mutate(servers.disconnect(leaving.url))}
        />
      )}
    </>
  )
}
