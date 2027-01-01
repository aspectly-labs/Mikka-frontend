import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ComposioAccount, ComposioCredentialForm } from '@mikka/client'
import { Button, Input, Switch } from '@mikka/ui'
import { KeyRound, RefreshCw, Trash2 } from 'lucide-react'
import { Notice } from '../controls'
import { pluginsApi } from './pluginsClient'
import { Block, CardList, Field, PickerField, StatusPill, useAction } from './shared'

export function CredentialFormSection({
  toolkit,
  forms,
  replaceAccountId,
  accountsKey,
  onConnected,
}: {
  toolkit: string
  forms: ComposioCredentialForm[]
  replaceAccountId?: string
  accountsKey: readonly unknown[]
  onConnected: () => void
}) {
  const { t } = useTranslation('settings')
  const [schemeIdx, setSchemeIdx] = useState(0)
  const form = forms[schemeIdx] ?? forms[0]
  const [values, setValues] = useState<Record<string, string>>({})

  const buildFields = () => {
    const fields: Record<string, string> = {}
    for (const field of form?.fields ?? []) {
      const val = (values[field.name] ?? field.defaultValue ?? '').trim()
      if (val) fields[field.name] = val
    }
    return fields
  }

  const submit = useAction(
    () => JSON.stringify(['comp:cred', toolkit, form?.scheme ?? '', replaceAccountId ?? '', buildFields()]),
    (_, key) =>
      pluginsApi.connectComposioCredentials(
        {
          toolkit,
          scheme: form.scheme,
          fields: buildFields(),
          ...(replaceAccountId ? { replaceAccountId } : {}),
        },
        key,
      ),
    [accountsKey],
    () => {
      setValues({})
      onConnected()
    },
  )

  if (!form) return null
  return (
    <form
      className="flex flex-col gap-3 rounded-xl border bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (!submit.isPending) submit.mutate(undefined)
      }}
    >
      {forms.length > 1 && (
        <PickerField
          label={t('Auth scheme')}
          value={String(schemeIdx)}
          items={forms.map((f, idx) => ({ id: String(idx), label: f.scheme }))}
          change={(id) => {
            setSchemeIdx(Number(id))
            setValues({})
          }}
        />
      )}
      {form.fields.map((field) => (
        <Field key={field.name} label={field.label}>
          <Input
            type={field.secret ? 'password' : 'text'}
            name={field.name}
            required={field.required}
            autoComplete="off"
            placeholder={field.description || field.defaultValue || ''}
            value={values[field.name] ?? field.defaultValue ?? ''}
            onChange={(e) => {
              const value = e.currentTarget.value
              setValues((prev) => ({ ...prev, [field.name]: value }))
            }}
          />
        </Field>
      ))}
      <Notice error={submit.error} />
      <div className="flex justify-end">
        <Button type="submit" variant="primary" disabled={submit.isPending}>
          <KeyRound />
          {replaceAccountId ? t('Reconnect') : t('Connect')}
        </Button>
      </div>
    </form>
  )
}

function ComposioAccountRow({
  acc,
  canSetDefault,
  busy,
  renaming,
  aliasDraft,
  onAliasDraft,
  onToggle,
  onSetDefault,
  onStartRename,
  onSaveRename,
  onCancelRename,
  onReconnect,
  onDisconnect,
}: {
  acc: ComposioAccount
  canSetDefault: boolean
  busy: boolean
  renaming: boolean
  aliasDraft: string
  onAliasDraft: (v: string) => void
  onToggle: (enabled: boolean) => void
  onSetDefault: () => void
  onStartRename: () => void
  onSaveRename: () => void
  onCancelRename: () => void
  onReconnect: () => void
  onDisconnect: () => void
}) {
  const { t } = useTranslation('settings')
  const accountLabel = acc.alias || acc.email || acc.id
  return (
    <div className="flex flex-col gap-2 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-foreground wrap-anywhere">{accountLabel}</span>
            {acc.isDefault && <StatusPill tone="success">{t('Default')}</StatusPill>}
            <StatusPill tone={acc.status === 'ACTIVE' ? 'success' : 'attention'}>{acc.status}</StatusPill>
          </div>
          {acc.email && acc.alias && (
            <span className="text-xs text-muted-foreground wrap-anywhere">{acc.email}</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Switch
            size="sm"
            aria-label={accountLabel}
            checked={acc.enabled}
            disabled={busy}
            onCheckedChange={onToggle}
          />
          {canSetDefault && (
            <Button variant="outline" disabled={busy} onClick={onSetDefault}>
              {t('Set default')}
            </Button>
          )}
          <Button variant="outline" onClick={onStartRename}>
            {t('Rename')}
          </Button>
          <Button variant="outline" onClick={onReconnect}>
            <RefreshCw />
            {t('Reconnect')}
          </Button>
          <Button variant="outline" disabled={busy} onClick={onDisconnect}>
            <Trash2 />
            {t('Disconnect')}
          </Button>
        </div>
      </div>
      {renaming && (
        <form
          className="flex flex-wrap items-center gap-2 pt-1"
          onSubmit={(e) => {
            e.preventDefault()
            if (aliasDraft.trim() && !busy) onSaveRename()
          }}
        >
          <div className="min-w-0 flex-1">
            <Input
              aria-label={t('Alias')}
              maxLength={60}
              required
              value={aliasDraft}
              onChange={(e) => onAliasDraft(e.currentTarget.value)}
            />
          </div>
          <Button type="submit" variant="primary" disabled={busy || !aliasDraft.trim()}>
            {t('Save')}
          </Button>
          <Button variant="outline" onClick={onCancelRename}>
            {t('Cancel', { ns: 'common' })}
          </Button>
        </form>
      )}
    </div>
  )
}

export function ConnectedAccountsBlock({
  accounts,
  accountsKey,
  onReconnect,
}: {
  accounts: ComposioAccount[]
  accountsKey: readonly unknown[]
  onReconnect: (accountId: string) => void
}) {
  const { t } = useTranslation('settings')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [aliasDraft, setAliasDraft] = useState('')

  const patch = useAction(
    (input: { accountId: string; enabled?: boolean; alias?: string; default?: true }) =>
      'comp:p:' + input.accountId + ':' + JSON.stringify(input),
    (input, key) => {
      if (input.enabled !== undefined)
        return pluginsApi.updateComposioAccount({ accountId: input.accountId, enabled: input.enabled }, key)
      if ('default' in input)
        return pluginsApi.updateComposioAccount({ accountId: input.accountId, default: true }, key)
      return pluginsApi.updateComposioAccount({ accountId: input.accountId, alias: input.alias ?? '' }, key)
    },
    [accountsKey],
    () => setRenamingId(null),
  )
  const disconnect = useAction(
    (accountId: string) => 'comp:d:' + accountId,
    (accountId, key) => pluginsApi.disconnectComposioAccount(accountId, key),
    [accountsKey],
  )

  if (!accounts.length) return null
  return (
    <Block title={t('Connected accounts')}>
      <Notice
        error={patch.error ?? disconnect.error}
        retry={() => {
          patch.reset()
          disconnect.reset()
        }}
      />
      <CardList>
        {accounts.map((acc) => (
          <ComposioAccountRow
            key={acc.id}
            acc={acc}
            canSetDefault={!acc.isDefault && accounts.length > 1}
            busy={patch.isPending || disconnect.isPending}
            renaming={renamingId === acc.id}
            aliasDraft={aliasDraft}
            onAliasDraft={setAliasDraft}
            onToggle={(enabled) => patch.mutate({ accountId: acc.id, enabled })}
            onSetDefault={() => patch.mutate({ accountId: acc.id, default: true })}
            onStartRename={() => {
              setRenamingId(acc.id)
              setAliasDraft(acc.alias ?? '')
            }}
            onSaveRename={() => patch.mutate({ accountId: acc.id, alias: aliasDraft.trim() })}
            onCancelRename={() => setRenamingId(null)}
            onReconnect={() => onReconnect(acc.id)}
            onDisconnect={() => disconnect.mutate(acc.id)}
          />
        ))}
      </CardList>
    </Block>
  )
}
