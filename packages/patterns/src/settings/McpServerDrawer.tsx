import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  api,
  type Environment,
  type McpConnectionDetails,
  type McpServer,
  type WorkspaceMcpServerFull,
} from '@mikka/client'
import { Button, Modal } from '@mikka/ui'
import { ExternalLink, RefreshCw } from 'lucide-react'
import { Notice } from '../controls'
import { McpDrawerNameDeleteFooter, mcpStatusText, mcpStatusTone, ToolsSwitchList } from './McpServersSection'
import { WorkspaceMcpDrawerBody } from './McpWorkspaceDrawer'
import { isSafeHttpsUrl, pluginsApi } from './pluginsClient'
import { Block, PickerField, SettingsSkeleton, StatusPill, useAction } from './shared'

export type McpDrawerTarget =
  | { kind: 'personal'; server: McpServer }
  | { kind: 'workspace'; server: WorkspaceMcpServerFull }

export type McpDrawerSelection = { kind: 'personal' | 'workspace'; id: string }

export function resolveMcpDrawerTarget(
  selection: McpDrawerSelection | null,
  personalServers: McpServer[],
  workspaceServers: WorkspaceMcpServerFull[],
): McpDrawerTarget | null {
  if (!selection) return null
  if (selection.kind === 'personal') {
    const server = personalServers.find((s) => s.id === selection.id)
    return server ? { kind: 'personal', server } : null
  }
  const server = workspaceServers.find((s) => s.id === selection.id)
  return server ? { kind: 'workspace', server } : null
}

function PersonalConnectionBlock({
  server,
  data,
  devices,
  activeDeviceId,
  authLink,
  checkPending,
  oauthPending,
  onDevice,
  onCheck,
  onOAuth,
}: {
  server: McpServer
  data: McpConnectionDetails
  devices: { id: string; name: string }[]
  activeDeviceId: string
  authLink: string
  checkPending: boolean
  oauthPending: boolean
  onDevice: (id: string) => void
  onCheck: () => void
  onOAuth: () => void
}) {
  const { t } = useTranslation('settings')
  return (
    <Block title={t('Connection')}>
      <div className="flex flex-col gap-2 rounded-xl border bg-card p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <StatusPill tone={mcpStatusTone(data.status)} dot>
            {mcpStatusText(data.status, t)}
          </StatusPill>
          <span className="text-xs text-muted-foreground">{server.transport.toUpperCase()}</span>
        </div>
        {data.failureReason && <p className="text-xs text-destructive">{data.failureReason}</p>}
        {data.deviceCheck && (
          <p role="status" className="text-xs text-muted-foreground">
            {data.deviceCheck.status === 'pending' ? t('Device check pending') : t('Device check expired')}
          </p>
        )}
        {server.transport === 'stdio' && devices.length > 0 && (
          <PickerField
            label={t('Device for STDIO check')}
            value={activeDeviceId}
            items={devices.map((d) => ({ id: d.id, label: d.name }))}
            change={onDevice}
            placeholder={t('Select device')}
          />
        )}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button
            variant="outline"
            disabled={checkPending || (server.transport === 'stdio' && !activeDeviceId)}
            onClick={onCheck}
          >
            <RefreshCw />
            {t('Check now')}
          </Button>
          {server.transport !== 'stdio' && (
            <Button variant="outline" disabled={oauthPending} onClick={onOAuth}>
              {t('Connect OAuth')}
            </Button>
          )}
          {isSafeHttpsUrl(authLink) && (
            <a
              href={authLink}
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

function PersonalEnvBindingsBlock({
  environments,
  boundIds,
  disabled,
  onSave,
}: {
  environments: Environment[]
  boundIds: string[]
  disabled: boolean
  onSave: (next: string[]) => void
}) {
  const { t } = useTranslation('settings')
  if (!environments.length) return null
  return (
    <Block title={t('Environment bindings')}>
      <div className="flex flex-wrap gap-2">
        {environments.map((env) => {
          const bound = boundIds.includes(env.id)
          const next = bound ? boundIds.filter((id) => id !== env.id) : [...boundIds, env.id]
          return (
            <Button
              key={env.id}
              variant="outline"
              aria-pressed={bound}
              disabled={disabled}
              onClick={() => onSave(next)}
            >
              {env.name + ' · ' + (bound ? t('Assigned') : t('Unassigned'))}
            </Button>
          )
        })}
      </div>
    </Block>
  )
}

function usePersonalMcpActions(
  workspaceId: string,
  server: McpServer,
  detailKey: readonly unknown[],
  activeDeviceId: string,
  invalidateKeys: readonly (readonly unknown[])[],
  onOAuthUrl: (url: string) => void,
  onDeleted: () => void,
) {
  const client = useQueryClient()
  const check = useAction(
    () => 'mcp:chk:' + server.id + ':' + activeDeviceId,
    (_, key) =>
      pluginsApi.checkMcp(
        server.id,
        server.transport === 'stdio' ? activeDeviceId || undefined : undefined,
        key,
      ),
    [detailKey],
    (data) => {
      client.setQueryData(detailKey, data)
      if (data.status === 'connected') onOAuthUrl('')
    },
  )
  const startOAuth = useAction(
    () => 'mcp:oauth:' + server.id,
    (_, key) => pluginsApi.startMcpOAuth(server.id, key),
    [detailKey],
    (res) => {
      if ('status' in res) {
        client.setQueryData(detailKey, res)
        if (res.status === 'connected') onOAuthUrl('')
        else if (res.authorizationUrl) onOAuthUrl(res.authorizationUrl)
      } else if (res.authorizationUrl) {
        onOAuthUrl(res.authorizationUrl)
      }
    },
  )
  const setTool = useAction(
    ({ name, enabled }: { name: string; enabled: boolean; prev: boolean }) =>
      'mcp:tool:' + server.id + ':' + name + ':' + String(enabled),
    ({ name, enabled, prev }, key) => pluginsApi.setMcpTool(server.id, name, enabled, prev, key),
    [detailKey],
    (data) => client.setQueryData(detailKey, data),
  )
  const setEnvs = useAction(
    (envIds: string[]) => 'mcp:env:' + server.id + ':' + [...envIds].sort().join(','),
    (envIds, key) => api.setMcpEnvironments(server.id, workspaceId, envIds, key),
    [detailKey, ...invalidateKeys],
  )
  const rename = useAction(
    (next: string) => 'mcp:ren:' + server.id + ':' + next,
    (next, key) => pluginsApi.updatePersonalMcp({ id: server.id, name: next }, key),
    [detailKey, ...invalidateKeys],
  )
  const remove = useAction(
    () => 'mcp:del:' + server.id,
    (_, key) => api.deleteMcpServer(server.id, key),
    invalidateKeys,
    onDeleted,
  )
  return { check, startOAuth, setTool, setEnvs, rename, remove }
}

function PersonalMcpDrawerBody({
  scope,
  workspaceId,
  server,
  environments,
  invalidateKeys,
  onDeleted,
}: {
  scope: string
  workspaceId: string
  server: McpServer
  environments: Environment[]
  invalidateKeys: readonly (readonly unknown[])[]
  onDeleted: () => void
}) {
  const { t } = useTranslation('settings')
  const detailKey = [scope, 'mcpDetail', 'personal', server.id, workspaceId] as const
  const [deviceId, setDeviceId] = useState('')
  const [oauthUrl, setOauthUrl] = useState('')

  const detail = useQuery({
    queryKey: detailKey,
    queryFn: ({ signal }) => pluginsApi.mcpDetail(server.id, workspaceId, signal),
  })
  const devices = useQuery({
    queryKey: [scope, 'devices'],
    queryFn: ({ signal }) => api.devices(signal),
    enabled: server.transport === 'stdio',
  })
  const activeDeviceId = deviceId || devices.data?.[0]?.id || ''
  const { check, startOAuth, setTool, setEnvs, rename, remove } = usePersonalMcpActions(
    workspaceId,
    server,
    detailKey,
    activeDeviceId,
    invalidateKeys,
    setOauthUrl,
    onDeleted,
  )

  const data = detail.data
  useEffect(() => {
    if (data?.status === 'connected') setOauthUrl('')
  }, [data?.status])

  const wsEnvIds = new Set(environments.map((e) => e.id))
  const boundIds = (data?.environmentIds ?? []).filter((id) => wsEnvIds.has(id))
  const err =
    detail.error ??
    check.error ??
    startOAuth.error ??
    setTool.error ??
    setEnvs.error ??
    rename.error ??
    remove.error

  return (
    <div data-slot="mcp-detail-drawer" className="flex flex-col gap-4">
      <Notice
        error={err}
        retry={() => {
          check.reset()
          startOAuth.reset()
          setTool.reset()
          setEnvs.reset()
          rename.reset()
          remove.reset()
          void detail.refetch()
        }}
      />
      {detail.isPending && <SettingsSkeleton label={t('Loading skills and MCP')} variant="rows" count={2} />}
      {data && (
        <>
          <PersonalConnectionBlock
            server={server}
            data={data}
            devices={devices.data ?? []}
            activeDeviceId={activeDeviceId}
            authLink={data.status === 'connected' ? '' : oauthUrl || data.authorizationUrl || ''}
            checkPending={check.isPending}
            oauthPending={startOAuth.isPending}
            onDevice={setDeviceId}
            onCheck={() => check.mutate(undefined)}
            onOAuth={() => startOAuth.mutate(undefined)}
          />
          <Block title={t('Tools')}>
            <ToolsSwitchList
              tools={data.tools}
              disabled={setTool.isPending}
              onToggle={(name, enabled, prev) => setTool.mutate({ name, enabled, prev })}
            />
          </Block>
          <PersonalEnvBindingsBlock
            environments={environments}
            boundIds={boundIds}
            disabled={setEnvs.isPending}
            onSave={(next) => setEnvs.mutate(next)}
          />
          <McpDrawerNameDeleteFooter
            slot="confirm-delete-personal-mcp"
            currentName={server.name}
            savePending={rename.isPending}
            deletePending={remove.isPending}
            deleteError={remove.error}
            onSaveName={(name) => rename.mutate(name)}
            onDelete={() => remove.mutate(undefined)}
            onResetDelete={remove.reset}
          />
        </>
      )}
    </div>
  )
}

export function McpServerDrawer({
  scope,
  workspaceId,
  target,
  environments,
  invalidateKeys,
  close,
}: {
  scope: string
  workspaceId: string
  target: McpDrawerTarget
  environments: Environment[]
  invalidateKeys: readonly (readonly unknown[])[]
  close: () => void
}) {
  const { t } = useTranslation('settings')
  return (
    <Modal side="right" title={target.server.name} closeLabel={t('Close', { ns: 'shell' })} close={close}>
      {target.kind === 'personal' ? (
        <PersonalMcpDrawerBody
          key={target.server.id}
          scope={scope}
          workspaceId={workspaceId}
          server={target.server}
          environments={environments}
          invalidateKeys={invalidateKeys}
          onDeleted={close}
        />
      ) : (
        <WorkspaceMcpDrawerBody
          key={target.server.id}
          scope={scope}
          workspaceId={workspaceId}
          server={target.server}
          environments={environments}
          invalidateKeys={invalidateKeys}
          onDeleted={close}
        />
      )}
    </Modal>
  )
}
