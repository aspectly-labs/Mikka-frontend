import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ApiError, type ServiceIdentity } from '@mikka/client'
import { Button, Input, Modal } from '@mikka/ui'
import { KeyRound, Plus, RefreshCw } from 'lucide-react'
import { Notice, useIntentKey } from '../controls'
import { developerApi } from './pluginsClient'
import {
  Block,
  CardList,
  CopyButton,
  EmptyStateCard,
  Field,
  PickerField,
  SettingsSkeleton,
  StatusPill,
  useAction,
} from './shared'

function ServiceRowActions({
  enabled,
  configured,
  busy,
  days,
  onDays,
  onRotate,
  onRevoke,
  onToggleRename,
  onToggleEnabled,
}: {
  enabled: boolean
  configured: boolean
  busy: boolean
  days: string
  onDays: (v: string) => void
  onRotate: () => void
  onRevoke: () => void
  onToggleRename: () => void
  onToggleEnabled: () => void
}) {
  const { t } = useTranslation('settings')
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <PickerField
        label={t('Expiration')}
        value={days}
        disabled={busy || !enabled}
        items={[
          { id: '30', label: t('30 days') },
          { id: '90', label: t('90 days') },
          { id: '365', label: t('365 days') },
          { id: 'never', label: t('Never expires') },
        ]}
        change={onDays}
      />
      <Button variant="outline" disabled={busy || !enabled} onClick={onRotate}>
        <RefreshCw />
        {t('Rotate key')}
      </Button>
      {configured && (
        <Button variant="outline" disabled={busy} onClick={onRevoke}>
          {t('Revoke key')}
        </Button>
      )}
      <Button variant="outline" disabled={busy} onClick={onToggleRename}>
        {t('Rename')}
      </Button>
      <Button variant="outline" disabled={busy} onClick={onToggleEnabled}>
        {enabled ? t('Disable') : t('Restore')}
      </Button>
    </div>
  )
}

function useServiceIdentityActions(
  scope: string,
  workspaceId: string,
  identity: ServiceIdentity,
  nameDraft: string,
  expiresAt: string | null,
  onRotated: (token: string) => void,
  onRenamed: () => void,
  onChanged: () => void,
) {
  const intents = useIntentKey()
  const cred = useQuery({
    queryKey: [scope, 'serviceIdentities', workspaceId, identity.id, 'cred'],
    queryFn: ({ signal }) => developerApi.serviceCredential(workspaceId, identity.id, signal),
    gcTime: 0,
  })
  const update = useAction(
    (action: 'rename' | 'disable' | 'restore') =>
      [
        'svc:u',
        identity.id,
        action,
        String(identity.revision),
        action === 'rename' ? nameDraft.trim() : '',
      ].join(':'),
    (action, key) =>
      action === 'rename'
        ? developerApi.updateServiceIdentity(
            workspaceId,
            identity.id,
            { action: 'rename', revision: identity.revision, name: nameDraft.trim() },
            key,
          )
        : developerApi.updateServiceIdentity(
            workspaceId,
            identity.id,
            { action, revision: identity.revision },
            key,
          ),
    [[scope, 'serviceIdentities', workspaceId]],
    () => {
      onRenamed()
      onChanged()
    },
  )
  // Keep rotated plaintext strictly in React modal state, never in TanStack cache.
  const rotate = useMutation({
    networkMode: 'always',
    gcTime: 0,
    retry: false,
    mutationFn: async () => {
      const rev = cred.data?.revision ?? identity.revision
      const intent = 'svc:rot:' + identity.id + ':' + String(rev) + ':' + (expiresAt ?? 'never')
      const res = await developerApi.rotateServiceCredential(
        workspaceId,
        identity.id,
        { revision: rev, expiresAt },
        intents.keyFor(intent),
      )
      intents.clear(intent)
      onRotated(res.token)
    },
    onSettled: () => {
      void cred.refetch()
      onChanged()
    },
  })
  const revoke = useAction(
    () => 'svc:rev:' + identity.id + ':' + String(cred.data?.revision ?? identity.revision),
    (_, key) =>
      developerApi.revokeServiceCredential(
        workspaceId,
        identity.id,
        cred.data?.revision ?? identity.revision,
        key,
      ),
    [[scope, 'serviceIdentities', workspaceId]],
    () => {
      void cred.refetch()
      onChanged()
    },
  )
  return { cred, update, rotate, revoke }
}

function ServiceIdentityRow({
  scope,
  workspaceId,
  identity,
  onRotated,
  onChanged,
}: {
  scope: string
  workspaceId: string
  identity: ServiceIdentity
  onRotated: (token: string) => void
  onChanged: () => void
}) {
  const { t, i18n } = useTranslation('settings')
  const [renaming, setRenaming] = useState(false)
  const [nameDraft, setNameDraft] = useState(identity.name)
  const [days, setDays] = useState('90')
  const [expiryBase, setExpiryBase] = useState(Date.now)
  const expiresAt = days === 'never' ? null : new Date(expiryBase + Number(days) * 86400000).toISOString()

  const { cred, update, rotate, revoke } = useServiceIdentityActions(
    scope,
    workspaceId,
    identity,
    nameDraft,
    expiresAt,
    (token) => {
      setExpiryBase(Date.now())
      onRotated(token)
    },
    () => setRenaming(false),
    onChanged,
  )
  const busy = update.isPending || rotate.isPending || revoke.isPending
  const configured = Boolean(cred.data?.configured)

  return (
    <div data-slot="service-identity-row" className="flex flex-col gap-2 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground wrap-anywhere">{identity.name}</span>
            <StatusPill tone={identity.enabled ? 'success' : 'neutral'} dot>
              {identity.enabled ? t('Enabled') : t('Disabled')}
            </StatusPill>
            {cred.data && (
              <StatusPill tone={configured ? 'working' : 'neutral'}>
                {configured ? t('Key configured') : t('No active key')}
              </StatusPill>
            )}
          </div>
          {cred.data?.expiresAt && (
            <span className="text-xs text-muted-foreground">
              {t('Expires {{date}}', {
                date: new Date(cred.data.expiresAt).toLocaleString(i18n.language),
              })}
            </span>
          )}
        </div>
        <ServiceRowActions
          enabled={identity.enabled}
          configured={configured}
          busy={busy}
          days={days}
          onDays={(next) => {
            setDays(next)
            setExpiryBase(Date.now())
          }}
          onRotate={() => rotate.mutate()}
          onRevoke={() => revoke.mutate(undefined)}
          onToggleRename={() => {
            setRenaming((v) => !v)
            setNameDraft(identity.name)
          }}
          onToggleEnabled={() => update.mutate(identity.enabled ? 'disable' : 'restore')}
        />
      </div>
      {renaming && (
        <form
          className="flex flex-wrap items-center gap-2 pt-1"
          onSubmit={(e) => {
            e.preventDefault()
            if (nameDraft.trim() && !busy) update.mutate('rename')
          }}
        >
          <div className="min-w-0 flex-1">
            <Input
              aria-label={t('Name', { ns: 'shell' })}
              maxLength={100}
              required
              value={nameDraft}
              onChange={(e) => setNameDraft(e.currentTarget.value)}
            />
          </div>
          <Button type="submit" variant="primary" disabled={busy || !nameDraft.trim()}>
            {t('Save')}
          </Button>
          <Button variant="outline" onClick={() => setRenaming(false)}>
            {t('Cancel', { ns: 'common' })}
          </Button>
        </form>
      )}
      <Notice
        error={cred.error ?? update.error ?? rotate.error ?? revoke.error}
        retry={() => {
          update.reset()
          rotate.reset()
          revoke.reset()
          void cred.refetch()
          onChanged()
        }}
      />
    </div>
  )
}

function CreateServiceIdentityModal({
  workspaceId,
  listKey,
  close,
}: {
  workspaceId: string
  listKey: readonly unknown[]
  close: () => void
}) {
  const { t } = useTranslation('settings')
  const [name, setName] = useState('')
  const create = useAction(
    () => 'svc:c:' + workspaceId + ':' + name.trim(),
    (_, key) => developerApi.createServiceIdentity(workspaceId, name.trim(), key, key),
    [listKey],
    close,
  )
  return (
    <Modal title={t('New service identity')} closeLabel={t('Close', { ns: 'shell' })} close={close}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim() && !create.isPending) create.mutate(undefined)
        }}
      >
        <Field label={t('Name', { ns: 'shell' })}>
          <Input maxLength={100} required value={name} onChange={(e) => setName(e.currentTarget.value)} />
        </Field>
        <Notice error={create.error} />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={close}>
            {t('Cancel', { ns: 'common' })}
          </Button>
          <Button type="submit" variant="primary" disabled={!name.trim() || create.isPending}>
            {t('Create', { ns: 'shell' })}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export function ServiceIdentitiesTab({
  scope,
  workspaceId,
  workspaceKind,
}: {
  scope: string
  workspaceId: string
  workspaceKind: 'personal' | 'team'
}) {
  const { t } = useTranslation('settings')
  const [creating, setCreating] = useState(false)
  const [issuedToken, setIssuedToken] = useState('')
  const listKey = [scope, 'serviceIdentities', workspaceId] as const

  const list = useQuery({
    queryKey: listKey,
    queryFn: ({ signal }) => developerApi.listServiceIdentities(workspaceId, null, signal),
    enabled: workspaceKind === 'team',
  })

  if (workspaceKind !== 'team') {
    return <EmptyStateCard icon={<KeyRound />} title={t('Service keys require team admin access.')} />
  }

  const listDenied =
    list.error instanceof ApiError && list.error.status === 403 && list.error.code === 'governance_denied'

  return (
    <Block
      title={t('Service identities')}
      action={
        <Button variant="outline" disabled={listDenied} onClick={() => setCreating(true)}>
          <Plus />
          {t('New')}
        </Button>
      }
    >
      <Notice error={list.error} retry={list.refetch} />
      {list.isPending ? (
        <SettingsSkeleton label={t('Loading tokens…')} variant="rows" count={2} />
      ) : list.data && !list.data.identities.length ? (
        <EmptyStateCard
          icon={<KeyRound />}
          title={t('No service identities')}
          action={
            <Button variant="outline" disabled={listDenied} onClick={() => setCreating(true)}>
              <Plus />
              {t('New')}
            </Button>
          }
        />
      ) : list.data ? (
        <CardList>
          {list.data.identities.map((identity) => (
            <ServiceIdentityRow
              key={identity.id}
              scope={scope}
              workspaceId={workspaceId}
              identity={identity}
              onRotated={setIssuedToken}
              onChanged={() => void list.refetch()}
            />
          ))}
        </CardList>
      ) : null}

      {creating && (
        <CreateServiceIdentityModal
          workspaceId={workspaceId}
          listKey={listKey}
          close={() => setCreating(false)}
        />
      )}
      {issuedToken && (
        <Modal
          title={t('Service key created')}
          description={t('Copy now. You won’t see this token again.')}
          closeLabel={t('Close', { ns: 'shell' })}
          close={() => setIssuedToken('')}
        >
          <Field label={t('Token')}>
            <Input
              readOnly
              autoComplete="off"
              value={issuedToken}
              onFocus={(e) => e.currentTarget.select()}
            />
          </Field>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <CopyButton text={issuedToken} label={t('Copy')} />
            <Button variant="primary" onClick={() => setIssuedToken('')}>
              {t('Done')}
            </Button>
          </div>
        </Modal>
      )}
    </Block>
  )
}
