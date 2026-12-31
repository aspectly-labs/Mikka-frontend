import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery } from '@tanstack/react-query'
import { api, apiScopes } from '@mikka/client'
import { Button, Input, Modal } from '@mikka/ui'
import { Notice, useIntentKey } from '../controls'
import { Block, CardList, CopyButton, Field, PickerField, Row, type SettingsT } from './shared'

type Selection = 'create' | { id: string; name: string; hint: string }

type TokenDialogProps = {
  selection: Selection
  workspaceId: string
  close: () => void
  refresh: () => void
}

type ApiScope = (typeof apiScopes)[number]

function renderCreateTokenFields(
  t: SettingsT,
  language: string,
  name: string,
  setName: (value: string) => void,
  days: string,
  setDays: (value: string) => void,
  expiresAt: string | null,
  scopes: ApiScope[],
  setScopes: (next: ApiScope[]) => void,
  disabled: boolean,
) {
  const lifetimes = [
    { id: '30', label: t('30 days') },
    { id: '90', label: t('90 days') },
    { id: '365', label: t('365 days') },
    { id: 'never', label: t('Never expires') },
  ]
  return (
    <>
      <Field label={t('Name', { ns: 'shell' })}>
        <Input
          maxLength={64}
          disabled={disabled}
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
        />
      </Field>
      <PickerField
        label={t('Expiration')}
        value={days}
        items={lifetimes}
        change={setDays}
        disabled={disabled}
      />
      <p>
        {expiresAt
          ? t('Expires {{date}}', { date: new Date(expiresAt).toLocaleString(language) })
          : t('Leaked non-expiring tokens stay active until revoked.')}
      </p>
      <Block
        title={t('Select needed scopes only')}
        action={
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              variant="outline"
              disabled={disabled}
              onClick={() => setScopes(apiScopes.filter((scope) => scope.endsWith(':read')))}
            >
              {t('Read-only')}
            </Button>
            <Button variant="outline" disabled={disabled} onClick={() => setScopes([...apiScopes])}>
              {t('Full access')}
            </Button>
          </div>
        }
      >
        <div className="grid grid-cols-2 gap-2">
          {apiScopes.map((scope) => (
            <label key={scope} className="flex items-center gap-2 text-sm">
              <span className="w-5 shrink-0">
                <Input
                  type="checkbox"
                  disabled={disabled}
                  checked={scopes.includes(scope)}
                  onChange={(e) =>
                    setScopes(
                      e.currentTarget.checked ? [...scopes, scope] : scopes.filter((s) => s !== scope),
                    )
                  }
                />
              </span>
              {scope}
            </label>
          ))}
        </div>
      </Block>
    </>
  )
}

function TokenDialog({ selection, workspaceId, close, refresh }: TokenDialogProps) {
  const { t, i18n } = useTranslation('settings')
  const [name, setName] = useState('')
  const [scopes, setScopes] = useState(() => apiScopes.filter((scope) => scope.endsWith(':read')))
  const [start] = useState(Date.now)
  const [days, setDays] = useState('30')
  const expiresAt = days === 'never' ? null : new Date(start + Number(days) * 86400000).toISOString()
  const [token, setToken] = useState('')
  const intents = useIntentKey()
  // Never queue credential changes across sign-ins or return plaintext to the mutation cache.
  const change = useMutation({
    networkMode: 'always',
    gcTime: 0,
    retry: false,
    mutationFn: async () => {
      if (selection === 'create') {
        const input = { name: name.trim(), scopes, expiresAt }
        const issued = await api.createAccessToken(workspaceId, input, intents.keyFor(JSON.stringify(input)))
        setToken(issued.token)
      } else {
        await api.revokeAccessToken(workspaceId, selection.id, intents.keyFor(selection.id))
        close()
      }
    },
    onSettled: refresh,
  })

  if (token)
    return (
      <Modal
        title={t('Personal access token created')}
        description={t('Copy now. You won’t see this token again.')}
        closeLabel={t('Close', { ns: 'shell' })}
        close={close}
      >
        <Field label={t('Token')}>
          <Input readOnly autoComplete="off" value={token} onFocus={(e) => e.currentTarget.select()} />
        </Field>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <CopyButton text={token} label={t('Copy')} />
          <Button variant="primary" onClick={close}>
            {t('Done')}
          </Button>
        </div>
      </Modal>
    )
  const create = selection === 'create'
  return (
    <Modal
      title={create ? t('New personal access token') : t('Revoke personal access token')}
      alert={!create}
      dismissible={!change.isPending}
      closeLabel={t('Close', { ns: 'shell' })}
      close={close}
    >
      {create ? (
        renderCreateTokenFields(
          t,
          i18n.language,
          name,
          setName,
          days,
          setDays,
          expiresAt,
          scopes,
          setScopes,
          change.isPending,
        )
      ) : (
        <p className="wrap-anywhere">
          {t('Revoke "{{name}}" (mkp_…{{hint}})? Apps lose access immediately.', {
            name: selection.name,
            hint: selection.hint,
          })}
        </p>
      )}
      <Notice error={change.error} />
      <div className="flex justify-end gap-2">
        <Button variant="outline" disabled={change.isPending} onClick={close}>
          {t('Cancel', { ns: 'common' })}
        </Button>
        <Button
          variant="primary"
          disabled={change.isPending || (create && (!name.trim() || !scopes.length))}
          onClick={() => change.mutate()}
        >
          {create ? t('New') : t('Revoke')}
        </Button>
      </div>
    </Modal>
  )
}

export function AccessTokensPanel({ scope, workspaceId }: { scope: string; workspaceId: string }) {
  const { t, i18n } = useTranslation('settings')
  const [selection, select] = useState<Selection>()
  const tokens = useQuery({
    queryKey: [scope, 'access-tokens'],
    queryFn: ({ signal }) => api.listAccessTokens(workspaceId, signal),
    gcTime: 0,
  })
  if (tokens.error) return <Notice error={tokens.error} retry={() => void tokens.refetch()} />
  if (!tokens.data) return <p>{t('Loading tokens…')}</p>
  return (
    <Block
      title={t('Personal access tokens')}
      action={
        <Button variant="outline" onClick={() => select('create')}>
          {t('New')}
        </Button>
      }
    >
      <p>{t('Tokens access workspace API as you.')}</p>
      {tokens.data.length ? (
        <CardList>
          {tokens.data.map((row) => (
            <Row
              key={row.id}
              title={row.name}
              meta={
                <>
                  mkp_…{row.hint} ·{' '}
                  {row.lastUsedAt
                    ? t('Last used {{date}}', {
                        date: new Date(row.lastUsedAt).toLocaleString(i18n.language),
                      })
                    : t('Never used')}{' '}
                  ·{' '}
                  {row.expired
                    ? t('Expired')
                    : row.expiresAt
                      ? t('Expires {{date}}', { date: new Date(row.expiresAt).toLocaleString(i18n.language) })
                      : t('Never expires')}
                  <br />
                  {row.legacy ? t('Legacy token, legacy API only') : row.scopes.join(' · ')}
                </>
              }
            >
              <Button variant="outline" onClick={() => select(row)}>
                {t('Revoke')}
              </Button>
            </Row>
          ))}
        </CardList>
      ) : (
        <p>{t('No tokens yet.')}</p>
      )}
      {selection && (
        <TokenDialog
          workspaceId={workspaceId}
          selection={selection}
          refresh={() => void tokens.refetch()}
          close={() => select(undefined)}
        />
      )}
    </Block>
  )
}
