import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { ManagedApiKey, SharedApiKey } from '@mikka/client'
import { Button, Switch } from '@mikka/ui'
import { KeyRound, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { Notice } from '../controls'
import { AgentBrandMark, providerBrand } from '../ProviderMark'
import { ModelApiKeyModal } from './ModelApiKeyModal'
import { modelKeysApi, providerLabel } from './pluginsClient'
import {
  Block,
  CardList,
  EmptyStateCard,
  renderConfirmModal,
  SettingsSkeleton,
  StatusPill,
  useAction,
} from './shared'

function ManagedKeyRow({
  item,
  busy,
  onRefresh,
  onEdit,
  onDelete,
}: {
  item: ManagedApiKey
  busy: boolean
  onRefresh: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  const { t } = useTranslation('settings')
  return (
    <div
      data-slot="model-api-key-row"
      className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
    >
      <div className="flex min-w-0 items-center gap-3">
        <AgentBrandMark brand={providerBrand(item.provider)} size="md" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-foreground wrap-anywhere">
              {item.name || providerLabel(item.provider, t)}
            </span>
            <code className="text-xs text-muted-foreground">…{item.last4}</code>
            {item.modelsError === 'invalid' ? (
              <StatusPill tone="destructive">{t('Invalid key')}</StatusPill>
            ) : item.modelsError === 'unavailable' ? (
              <StatusPill tone="attention">{t('Unavailable')}</StatusPill>
            ) : (
              <StatusPill tone="success">
                {t('{{count, number}} models', { count: item.models.length })}
              </StatusPill>
            )}
          </div>
          {item.baseUrl && (
            <span className="text-xs text-muted-foreground wrap-anywhere">
              {item.baseUrl + ' · ' + item.protocol}
            </span>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button variant="outline" disabled={busy} onClick={onRefresh}>
          <RefreshCw />
          {t('Refresh models')}
        </Button>
        <Button variant="outline" disabled={busy} onClick={onEdit}>
          {t('Edit', { ns: 'personal' })}
        </Button>
        <Button variant="outline" disabled={busy} onClick={onDelete}>
          <Trash2 />
          {t('Delete')}
        </Button>
      </div>
    </div>
  )
}

function ReadOnlySharedKeyRow({ item }: { item: SharedApiKey }) {
  const { t } = useTranslation('settings')
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
      <div className="flex min-w-0 items-center gap-3">
        <AgentBrandMark brand={providerBrand(item.provider)} size="md" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-foreground wrap-anywhere">
              {item.name || providerLabel(item.provider, t)}
            </span>
            <code className="text-xs text-muted-foreground">…{item.last4}</code>
            <StatusPill tone="working">{t('Read-only · {{owner}}', { owner: item.ownerName })}</StatusPill>
          </div>
          <span className="text-xs text-muted-foreground">
            {t('{{count, number}} models', { count: item.models.length })}
          </span>
        </div>
      </div>
    </div>
  )
}

function WorkspaceKeysBlock({
  canShare,
  workspaceKeys,
  readOnlyShared,
  busy,
  onAdd,
  onRefresh,
  onEdit,
  onDelete,
}: {
  canShare: boolean
  workspaceKeys: ManagedApiKey[]
  readOnlyShared: SharedApiKey[]
  busy: boolean
  onAdd: () => void
  onRefresh: (id: string) => void
  onEdit: (item: ManagedApiKey) => void
  onDelete: (item: ManagedApiKey) => void
}) {
  const { t } = useTranslation('settings')
  if (!canShare && !workspaceKeys.length && !readOnlyShared.length) return null
  return (
    <Block
      title={t('Workspace API keys')}
      action={
        canShare ? (
          <Button variant="outline" onClick={onAdd}>
            <Plus />
            {t('Add workspace key')}
          </Button>
        ) : undefined
      }
    >
      {workspaceKeys.length || readOnlyShared.length ? (
        <CardList>
          {workspaceKeys.map((item) => (
            <ManagedKeyRow
              key={item.id}
              item={item}
              busy={busy}
              onRefresh={() => onRefresh(item.id)}
              onEdit={() => onEdit(item)}
              onDelete={() => onDelete(item)}
            />
          ))}
          {readOnlyShared.map((item) => (
            <ReadOnlySharedKeyRow key={item.id} item={item} />
          ))}
        </CardList>
      ) : (
        <EmptyStateCard icon={<KeyRound />} title={t('No workspace API keys')} />
      )}
    </Block>
  )
}

function PersonalKeysBlock({
  personalKeys,
  apiKeyWebSearch,
  busy,
  webSearchPending,
  onAdd,
  onRefresh,
  onEdit,
  onDelete,
  onToggleWebSearch,
}: {
  personalKeys: ManagedApiKey[]
  apiKeyWebSearch: boolean
  busy: boolean
  webSearchPending: boolean
  onAdd: () => void
  onRefresh: (id: string) => void
  onEdit: (item: ManagedApiKey) => void
  onDelete: (item: ManagedApiKey) => void
  onToggleWebSearch: (checked: boolean) => void
}) {
  const { t } = useTranslation('settings')
  return (
    <Block
      title={t('Personal API keys')}
      action={
        <Button variant="outline" onClick={onAdd}>
          <Plus />
          {t('Add personal key')}
        </Button>
      }
    >
      {personalKeys.length ? (
        <CardList>
          {personalKeys.map((item) => (
            <ManagedKeyRow
              key={item.id}
              item={item}
              busy={busy}
              onRefresh={() => onRefresh(item.id)}
              onEdit={() => onEdit(item)}
              onDelete={() => onDelete(item)}
            />
          ))}
        </CardList>
      ) : (
        <EmptyStateCard icon={<KeyRound />} title={t('No personal API keys')} />
      )}
      <div className="rounded-xl border bg-card px-4 py-3">
        <Switch
          label={t('Web search with API keys')}
          checked={apiKeyWebSearch}
          disabled={webSearchPending}
          onCheckedChange={onToggleWebSearch}
        />
      </div>
    </Block>
  )
}

export function ModelApiKeysSection({ scope, workspaceId }: { scope: string; workspaceId: string }) {
  const { t } = useTranslation('settings')
  const client = useQueryClient()
  const keysKey = [scope, 'modelApiKeys', workspaceId] as const
  const invalidateKeys = [keysKey, [scope, 'modelOrder'], [scope, 'models'], [scope, 'threadModels']] as const
  const [modal, setModal] = useState<{
    targetScope: 'personal' | 'workspace'
    editing?: ManagedApiKey
  } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<ManagedApiKey | null>(null)

  const query = useQuery({
    queryKey: keysKey,
    queryFn: ({ signal }) => modelKeysApi.list(workspaceId, signal),
  })
  const refetchModels = useAction(
    (id: string) => 'mkey:ref:' + id,
    (id, key) => modelKeysApi.refetchModels(id, workspaceId, key),
    invalidateKeys,
    (page) => client.setQueryData(keysKey, page),
  )
  const setWebSearch = useAction(
    (on: boolean) => 'mkey:ws:' + String(on),
    (on, key) => modelKeysApi.setWebSearch(on, workspaceId, key),
    [keysKey],
    (page) => client.setQueryData(keysKey, page),
  )
  const removeKey = useAction(
    (id: string) => 'mkey:del:' + id,
    (id, key) => modelKeysApi.remove(id, workspaceId, key),
    invalidateKeys,
    () => setConfirmDelete(null),
  )

  const data = query.data
  const personalKeys = (data?.keys ?? []).filter((k) => !k.shared)
  const workspaceKeys = (data?.keys ?? []).filter((k) => k.shared)
  const busy = refetchModels.isPending || removeKey.isPending

  return (
    <div data-slot="model-api-keys-section" className="flex flex-col gap-5">
      <Notice
        error={query.error ?? refetchModels.error ?? setWebSearch.error ?? removeKey.error}
        retry={() => {
          refetchModels.reset()
          setWebSearch.reset()
          removeKey.reset()
          void query.refetch()
        }}
      />
      {query.isPending && <SettingsSkeleton label={t('Loading subscriptions')} variant="rows" count={2} />}
      {data && (
        <>
          <PersonalKeysBlock
            personalKeys={personalKeys}
            apiKeyWebSearch={data.apiKeyWebSearch}
            busy={busy}
            webSearchPending={setWebSearch.isPending}
            onAdd={() => setModal({ targetScope: 'personal' })}
            onRefresh={(id) => refetchModels.mutate(id)}
            onEdit={(editing) => setModal({ targetScope: 'personal', editing })}
            onDelete={setConfirmDelete}
            onToggleWebSearch={(checked) => setWebSearch.mutate(checked)}
          />
          <WorkspaceKeysBlock
            canShare={data.canShare}
            workspaceKeys={workspaceKeys}
            readOnlyShared={data.sharedKeys}
            busy={busy}
            onAdd={() => setModal({ targetScope: 'workspace' })}
            onRefresh={(id) => refetchModels.mutate(id)}
            onEdit={(editing) => setModal({ targetScope: 'workspace', editing })}
            onDelete={setConfirmDelete}
          />
        </>
      )}
      {modal && (
        <ModelApiKeyModal
          workspaceId={workspaceId}
          targetScope={modal.targetScope}
          editing={modal.editing}
          invalidateKeys={invalidateKeys}
          close={() => setModal(null)}
        />
      )}
      {confirmDelete &&
        renderConfirmModal(
          t('Delete {{name}}', { name: confirmDelete.name || providerLabel(confirmDelete.provider, t) }),
          '…' + confirmDelete.last4,
          t('Confirm delete'),
          removeKey.error,
          removeKey.isPending,
          () => {
            removeKey.reset()
            setConfirmDelete(null)
          },
          () => removeKey.mutate(confirmDelete.id),
        )}
    </div>
  )
}
