import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ServerInfo, ServerControls, ServerState } from '@mikka/client'
import { Button, Input, Modal } from '@mikka/ui'
import { ConfirmActionModal, Notice } from './controls'
import { Block, CardList, Field, Row } from './settings/shared'

const refusal = {
  invalid_address: 'Check the server address.',
  https_required: 'Use an HTTPS address.',
  unreachable: 'Unable to connect. Check your network and server address.',
  not_mikka: 'This is not a Mikka server.',
  server_update_required: 'Ask an administrator to update the server.',
  app_update_required: 'Update Mikka before connecting.',
  web_disabled: 'Web connections are disabled on this server.',
} as const

function ServerProbe({
  servers,
  choose,
  pending,
}: {
  servers: ServerControls
  choose: (server: ServerInfo) => void
  pending: boolean
}) {
  const { t } = useTranslation('auth')
  const [address, setAddress] = useState('')
  const url = address.trim()
  const probe = useMutation({ mutationFn: () => servers.probe(url) })
  const canProbe = !!url && !probe.isPending && !pending
  const result = probe.data
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (canProbe) probe.mutate()
      }}
    >
      <Field label={t('Self-hosted server address')}>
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
      {result && result.status !== 'ok' && <p role="alert">{t(refusal[result.status])}</p>}
      {result?.status === 'ok' ? (
        <Row title={result.server.name} meta={result.server.url}>
          <Button variant="primary" disabled={pending} onClick={() => choose(result.server)}>
            {t('Use this server')}
          </Button>
        </Row>
      ) : (
        <Button type="submit" variant="outline" disabled={!canProbe}>
          {probe.isPending ? t('Checking…') : t('Check server')}
        </Button>
      )}
    </form>
  )
}

type Props = { servers: ServerControls; manage?: boolean; addAccount?: () => void }

export default function Servers({ servers, manage, addAccount }: Props) {
  const { t } = useTranslation('auth')
  const client = useQueryClient()
  const [dialog, setDialog] = useState<'choose' | ServerInfo>()
  const leaving = dialog !== 'choose' && dialog
  const queryKey = ['servers']
  const state = useQuery({ queryKey, queryFn: () => servers.state() })
  const change = useMutation({
    mutationFn: ({ run }: { run: Promise<ServerState>; openSignIn: boolean }) => run,
    onSuccess: async (next, { openSignIn }) => {
      await client.cancelQueries({ queryKey })
      client.setQueryData(queryKey, next)
      await client.invalidateQueries({ queryKey: ['signInConfig'] })
      setDialog(undefined)
      if (openSignIn) addAccount?.()
    },
  })
  const close = () => {
    change.reset()
    setDialog(undefined)
  }
  if (!state.data) return <Notice error={state.error} retry={state.refetch} />
  const { current, target, servers: known } = state.data
  const shown = manage ? current : target
  // Web opens its authentication popup synchronously in this click.
  const choose = (server: ServerInfo, userId?: string) =>
    change.mutate({
      run: userId ? servers.select(server.url, userId) : servers.select(server.cloud ? null : server.url),
      openSignIn: !userId,
    })
  const label = (server: ServerInfo) => (server.cloud ? 'Mikka Cloud' : server.name || server.url)
  const edit = (
    <Button variant="outline" onClick={() => setDialog('choose')}>
      {t('Change server')}
    </Button>
  )
  return (
    <>
      <Notice error={state.error} retry={state.refetch} />
      {manage ? (
        <Block title={t('Servers')} action={edit}>
          <CardList>
            {known.map((server) => (
              <Row key={server.url} title={label(server)} meta={server.url}>
                {server.url === shown.url && <span>{t('Current server')}</span>}
                {!server.readonly && server.accounts > 0 && (
                  <Button
                    aria-label={t('Disconnect {{server}}', { server: server.url })}
                    onClick={() => setDialog(server)}
                  >
                    {t('Disconnect')}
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
      {dialog === 'choose' && (
        <Modal
          closeLabel={t('Close', { ns: 'shell' })}
          title={t('Select a sign-in server')}
          close={close}
          dismissible={!change.isPending}
        >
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
                      {server.users?.length ? t('Sign in with another account') : t('Select')}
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
          title={t('Disconnect server?')}
          description={t('You will sign out of all {{count, number}} accounts on {{server}}.', {
            count: leaving.accounts,
            server: leaving.url,
          })}
          confirmLabel={t('Confirm disconnect')}
          pendingLabel={t('Disconnecting…')}
          isPending={change.isPending}
          banner={<Notice error={change.error} />}
          onCancel={close}
          onConfirm={() => change.mutate({ run: servers.disconnect(leaving.url), openSignIn: false })}
        />
      )}
    </>
  )
}
