import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { api, type ComposioAccount, type McpServer, type WorkspaceMcpServerFull } from '@mikka/client'
import { Button, Popover } from '@mikka/ui'
import { Blocks, Plug, Wrench } from 'lucide-react'
import { Notice } from './controls'
import { pluginsApi } from './settings/pluginsClient'
import { SettingsSkeleton, StatusPill } from './settings/shared'

function ConnectorRows({
  activeWorkspace,
  activePersonal,
  activeApps,
}: {
  activeWorkspace: WorkspaceMcpServerFull[]
  activePersonal: McpServer[]
  activeApps: ComposioAccount[]
}) {
  const { t } = useTranslation('settings')
  if (!activeWorkspace.length && !activePersonal.length && !activeApps.length) {
    return <p className="text-xs text-muted-foreground">{t('No active connectors')}</p>
  }
  return (
    <div className="flex flex-col gap-1.5">
      {activeWorkspace.map((srv) => (
        <div key={srv.id} className="flex items-center justify-between gap-2 text-xs">
          <span className="inline-flex min-w-0 items-center gap-1.5 truncate font-medium">
            <Wrench aria-hidden="true" />
            <span className="truncate">{srv.name}</span>
          </span>
          <StatusPill tone="working">{t('Workspace', { ns: 'personal' })}</StatusPill>
        </div>
      ))}
      {activePersonal.map((srv) => (
        <div key={srv.id} className="flex items-center justify-between gap-2 text-xs">
          <span className="inline-flex min-w-0 items-center gap-1.5 truncate font-medium">
            <Wrench aria-hidden="true" />
            <span className="truncate">{srv.name}</span>
          </span>
          <StatusPill tone="success">{t('Personal')}</StatusPill>
        </div>
      ))}
      {activeApps.map((app) => (
        <div key={app.id} className="flex items-center justify-between gap-2 text-xs">
          <span className="inline-flex min-w-0 items-center gap-1.5 truncate font-medium">
            <Blocks aria-hidden="true" />
            <span className="truncate">{app.alias || app.toolkit}</span>
          </span>
          <StatusPill tone="success">{t('Connected')}</StatusPill>
        </div>
      ))}
    </div>
  )
}

export function ComposerConnectorsPill({
  scope,
  workspaceId,
  environmentId,
  disabled,
  openSettings,
}: {
  scope: string
  workspaceId: string
  environmentId?: string
  disabled?: boolean
  openSettings?: (section: string) => void
}) {
  const { t } = useTranslation('settings')
  const [open, setOpen] = useState(false)

  const personalMcp = useQuery({
    queryKey: [scope, 'mcp', 'connections', workspaceId],
    queryFn: ({ signal }) => api.mcpConnections(signal),
    enabled: open,
  })
  const wsMcp = useQuery({
    queryKey: [scope, 'workspaceMcp', workspaceId],
    queryFn: ({ signal }) => pluginsApi.workspaceMcpServersFull(workspaceId, signal),
    enabled: open,
  })
  const composio = useQuery({
    queryKey: [scope, 'composio'],
    queryFn: ({ signal }) => pluginsApi.composioAccounts(signal),
    enabled: open,
  })

  const activePersonal = (personalMcp.data?.servers ?? []).filter(
    (s) =>
      s.enabled &&
      (!s.environmentIds.length || (environmentId ? s.environmentIds.includes(environmentId) : false)),
  )
  const activeWorkspace = (wsMcp.data?.servers ?? []).filter(
    (s) =>
      s.enabled &&
      s.connected &&
      !s.shadowedByPersonal &&
      (!s.environmentId || s.environmentId === environmentId),
  )
  const activeApps = (composio.data?.accounts ?? []).filter((a) => a.enabled && a.status === 'ACTIVE')
  const total = activePersonal.length + activeWorkspace.length + activeApps.length
  const loading = personalMcp.isPending || wsMcp.isPending || composio.isPending
  const hasError = Boolean(personalMcp.error || wsMcp.error || composio.error)

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      disabled={disabled}
      title={t('Active connectors')}
      closeLabel={t('Close', { ns: 'shell' })}
      triggerVariant="outline"
      triggerLabel={t('Connectors')}
      trigger={
        <>
          <Plug />
          <span>{total > 0 ? t('Connectors · {{count, number}}', { count: total }) : t('Connectors')}</span>
        </>
      }
    >
      <div data-slot="composer-connectors-popover" className="flex w-72 flex-col gap-3">
        <Notice
          error={personalMcp.error ?? wsMcp.error ?? composio.error}
          retry={() => {
            void personalMcp.refetch()
            void wsMcp.refetch()
            void composio.refetch()
          }}
        />
        {loading && total === 0 ? (
          <SettingsSkeleton label={t('Loading…', { ns: 'common' })} variant="rows" count={2} />
        ) : total > 0 || !hasError ? (
          <ConnectorRows
            activeWorkspace={activeWorkspace}
            activePersonal={activePersonal}
            activeApps={activeApps}
          />
        ) : null}
        {openSettings && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
            <Button
              variant="outline"
              onClick={() => {
                setOpen(false)
                openSettings('skills-mcp')
              }}
            >
              {t('Manage MCP')}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setOpen(false)
                openSettings('integrations')
              }}
            >
              {t('Manage apps')}
            </Button>
          </div>
        )}
      </div>
    </Popover>
  )
}
