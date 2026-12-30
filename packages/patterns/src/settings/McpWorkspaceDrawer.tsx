import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Environment, WorkspaceMcpServerDetail, WorkspaceMcpServerFull } from '@mikka/client'
import { Button, Input } from '@mikka/ui'
import { ExternalLink, RefreshCw, Trash2 } from 'lucide-react'
import { Notice } from '../controls'
import { mcpStatusText, mcpStatusTone, ToolsSwitchList } from './McpServersSection'
import { isSafeHttpsUrl, pluginsApi } from './pluginsClient'
import { Block, Field, PickerField, SettingsSkeleton, StatusPill, useAction } from './shared'

function WorkspaceModeBlock({
  data,
  busy,
  confirmSwitch,
  onPrompt,
  onCancel,
  onSwitch,
}: {
  data: WorkspaceMcpServerDetail
  busy: boolean
  confirmSwitch: boolean
  onPrompt: () => void
  onCancel: () => void
  onSwitch: (mode: 'shared' | 'member') => void
}) {
  const { t } = useTranslation('settings')
  if (data.authKind !== 'oauth') return null
  const nextMode = data.connectionMode === 'shared' ? 'member' : 'shared'
  return (
    <Block title={t('Connection mode')}>
      <div className="flex flex-col gap-2 rounded-xl border bg-card p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <StatusPill tone="working">
            {data.connectionMode === 'shared' ? t('Shared in workspace') : t('Member connection')}
          </StatusPill>
          {!confirmSwitch ? (
            <Button variant="outline" onClick={onPrompt}>
              {nextMode === 'member' ? t('Switch to member accounts') : t('Switch to shared account')}
            </Button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">
                {t('Switching clears existing OAuth connections.')}
              </span>
              <Button variant="primary" disabled={busy} onClick={() => onSwitch(nextMode)}>
                {t('Continue', { ns: 'common' })}
              </Button>
              <Button variant="outline" onClick={onCancel}>
                {t('Cancel', { ns: 'common' })}
              </Button>
            </div>
          )}
        </div>
        {data.connectionMode === 'member' && data.connections.length > 0 && (
          <div className="flex flex-col gap-1 border-t pt-2">
            <span className="text-xs font-medium">{t('Connected members')}</span>
            <span className="text-xs text-muted-foreground">
              {data.connections.map((c) => c.name || c.userId).join(' · ')}
            </span>
          </div>
        )}
      </div>
    </Block>
  )
}

function WorkspaceConnectionBlock({
  data,
  checkPending,
  connectPending,
  disconnectPending,
  onCheck,
  onConnect,
  onDisconnect,
}: {
  data: WorkspaceMcpServerDetail
  checkPending: boolean
  connectPending: boolean
  disconnectPending: boolean
  onCheck: () => void
  onConnect: () => void
  onDisconnect: () => void
}) {
  const { t } = useTranslation('settings')
  return (
    <Block title={t('Connection')}>
      <div className="flex flex-col gap-2 rounded-xl border bg-card p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <StatusPill tone={mcpStatusTone(data.status)} dot>
            {mcpStatusText(data.status, t)}
          </StatusPill>
          <span className="text-xs text-muted-foreground">{data.serverKey}</span>
        </div>
        {data.shadowedByPersonal && (
          <StatusPill tone="attention">{t('Overridden by personal server')}</StatusPill>
        )}
        {data.failureReason && <p className="text-xs text-destructive">{data.failureReason}</p>}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button variant="outline" disabled={checkPending} onClick={onCheck}>
            <RefreshCw />
            {t('Check now')}
          </Button>
          <Button variant="outline" disabled={connectPending} onClick={onConnect}>
            {t('Connect OAuth')}
          </Button>
          {data.connected && (
            <Button variant="outline" disabled={disconnectPending} onClick={onDisconnect}>
              {t('Disconnect OAuth')}
            </Button>
          )}
          {isSafeHttpsUrl(data.authorizationUrl) && (
            <a
              href={data.authorizationUrl}
              target="_blank"
              rel="noreferrer"
              className="btn inline-flex items-center gap-1 rounded-lg border px-3 py-1 text-xs font-medium"
            >
              {t('Open authorization')}
              <ExternalLink />
            </a>
          )}
        </div>
      </div>
    </Block>
  )
}

function useWorkspaceMcpActions(
  workspaceId: string,
  serverId: string,
  detailKey: readonly unknown[],
  invalidateKeys: readonly (readonly unknown[])[],
  onUpdated: () => void,
  onDeleted: () => void,
) {
  const client = useQueryClient()
  const check = useAction(
    () => 'wsmcp:chk:' + serverId,
    (_, key) => pluginsApi.checkWorkspaceMcp(workspaceId, serverId, key),
    [detailKey, ...invalidateKeys],
    (data) => client.setQueryData(detailKey, data),
  )
  const connect = useAction(
    () => 'wsmcp:con:' + serverId,
    (_, key) => pluginsApi.connectWorkspaceMcp(workspaceId, serverId, key),
    [detailKey, ...invalidateKeys],
    (data) => client.setQueryData(detailKey, data),
  )
  const disconnect = useAction(
    () => 'wsmcp:dis:' + serverId,
    (_, key) => pluginsApi.disconnectWorkspaceMcp(workspaceId, serverId, key),
    [detailKey, ...invalidateKeys],
    (data) => client.setQueryData(detailKey, data),
  )
  const update = useAction(
    (patch: {
      name?: string
      environmentId?: string | null
      connectionMode?: 'shared' | 'member'
      expectedRevision: number
    }) => 'wsmcp:upd:' + serverId + ':' + JSON.stringify(patch),
    (patch, key) => pluginsApi.updateWorkspaceMcp(workspaceId, serverId, patch, key),
    [detailKey, ...invalidateKeys],
    (data) => {
      client.setQueryData(detailKey, data)
      onUpdated()
    },
  )
  const setTool = useAction(
    ({ name, enabled }: { name: string; enabled: boolean; prev: boolean }) =>
      'wsmcp:tool:' + serverId + ':' + name + ':' + String(enabled),
    ({ name, enabled, prev }, key) =>
      pluginsApi.setWorkspaceMcpTool(workspaceId, serverId, name, enabled, prev, key),
    [detailKey, ...invalidateKeys],
    (data) => client.setQueryData(detailKey, data),
  )
  const remove = useAction(
    () => 'wsmcp:del:' + serverId,
    (_, key) => pluginsApi.deleteWorkspaceMcp(workspaceId, serverId, key),
    invalidateKeys,
    onDeleted,
  )
  return { check, connect, disconnect, update, setTool, remove }
}

export function WorkspaceMcpDrawerBody({
  scope,
  workspaceId,
  server,
  environments,
  invalidateKeys,
  onDeleted,
}: {
  scope: string
  workspaceId: string
  server: WorkspaceMcpServerFull
  environments: Environment[]
  invalidateKeys: readonly (readonly unknown[])[]
  onDeleted: () => void
}) {
  const { t } = useTranslation('settings')
  const detailKey = [scope, 'mcpDetail', 'workspace', workspaceId, server.id] as const
  const [nameDraft, setNameDraft] = useState(server.name)
  const [confirmModeSwitch, setConfirmModeSwitch] = useState(false)

  const detail = useQuery({
    queryKey: detailKey,
    queryFn: ({ signal }) => pluginsApi.workspaceMcpDetail(workspaceId, server.id, signal),
  })
  const { check, connect, disconnect, update, setTool, remove } = useWorkspaceMcpActions(
    workspaceId,
    server.id,
    detailKey,
    invalidateKeys,
    () => setConfirmModeSwitch(false),
    onDeleted,
  )

  const data = detail.data
  const err =
    detail.error ??
    check.error ??
    connect.error ??
    disconnect.error ??
    update.error ??
    setTool.error ??
    remove.error

  return (
    <div data-slot="mcp-detail-drawer" className="flex flex-col gap-4">
      <Notice error={err} retry={detail.refetch} />
      {detail.isPending && <SettingsSkeleton label={t('Loading skills and MCP')} variant="rows" count={2} />}
      {data && (
        <>
          <WorkspaceConnectionBlock
            data={data}
            checkPending={check.isPending}
            connectPending={connect.isPending}
            disconnectPending={disconnect.isPending}
            onCheck={() => check.mutate(undefined)}
            onConnect={() => connect.mutate(undefined)}
            onDisconnect={() => disconnect.mutate(undefined)}
          />
          <WorkspaceModeBlock
            data={data}
            busy={update.isPending}
            confirmSwitch={confirmModeSwitch}
            onPrompt={() => setConfirmModeSwitch(true)}
            onCancel={() => setConfirmModeSwitch(false)}
            onSwitch={(connectionMode) => update.mutate({ connectionMode, expectedRevision: data.revision })}
          />
          <Block title={t('Tools')}>
            <ToolsSwitchList
              tools={data.tools}
              disabled={setTool.isPending}
              onToggle={(name, enabled, prev) => setTool.mutate({ name, enabled, prev })}
            />
          </Block>
          <PickerField
            label={t('Environment')}
            value={data.environmentId ?? 'all'}
            disabled={update.isPending}
            items={[
              { id: 'all', label: t('All environments') },
              ...environments.map((env) => ({ id: env.id, label: env.name })),
            ]}
            change={(id) =>
              update.mutate({ environmentId: id === 'all' ? null : id, expectedRevision: data.revision })
            }
          />
          <form
            className="flex flex-wrap items-end gap-2 border-t pt-3"
            onSubmit={(e) => {
              e.preventDefault()
              if (nameDraft.trim() && nameDraft.trim() !== data.name && !update.isPending)
                update.mutate({ name: nameDraft.trim(), expectedRevision: data.revision })
            }}
          >
            <div className="min-w-0 flex-1">
              <Field label={t('Name', { ns: 'shell' })}>
                <Input
                  maxLength={80}
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.currentTarget.value)}
                />
              </Field>
            </div>
            <Button
              type="submit"
              variant="outline"
              disabled={update.isPending || !nameDraft.trim() || nameDraft.trim() === data.name}
            >
              {t('Save')}
            </Button>
            <Button variant="outline" disabled={remove.isPending} onClick={() => remove.mutate(undefined)}>
              <Trash2 />
              {t('Delete')}
            </Button>
          </form>
        </>
      )}
    </div>
  )
}
