import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { McpConnectionStatus, McpServer, McpToolView, WorkspaceMcpServerFull } from '@mikka/client'
import { Button, Input, Switch } from '@mikka/ui'
import { Plus, Trash2, Wrench } from 'lucide-react'
import { ConfirmActionModal, Notice } from '../controls'
import {
  Block,
  CardList,
  EmptyStateCard,
  Field,
  IconTile,
  SettingsSkeleton,
  StatusPill,
  type SettingsT,
  type Tone,
} from './shared'

export function mcpStatusTone(status: McpConnectionStatus): Tone {
  if (status === 'connected') return 'success'
  if (status === 'needs_connect') return 'attention'
  if (status === 'check_failed') return 'destructive'
  return 'neutral'
}

export function mcpStatusText(status: McpConnectionStatus, t: SettingsT) {
  if (status === 'connected') return t('Connected')
  if (status === 'needs_connect') return t('Needs connect')
  if (status === 'check_failed') return t('Check failed')
  return t('Disabled')
}

export function ToolsSwitchList({
  tools,
  disabled,
  onToggle,
}: {
  tools: McpToolView[]
  disabled: boolean
  onToggle: (name: string, next: boolean, prev: boolean) => void
}) {
  const { t } = useTranslation('settings')
  if (!tools.length) return <p className="text-xs text-muted-foreground">{t('No tools listed')}</p>
  return (
    <CardList>
      {tools.map((tool) => (
        <div key={tool.name} className="flex items-start justify-between gap-3 px-3 py-2.5">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-xs font-medium text-foreground wrap-anywhere">{tool.name}</span>
              {!tool.available && <StatusPill tone="attention">{t('Unavailable tool')}</StatusPill>}
            </div>
            {tool.description && (
              <span className="text-xs text-muted-foreground wrap-anywhere">{tool.description}</span>
            )}
          </div>
          <Switch
            size="sm"
            aria-label={tool.name}
            checked={tool.enabled}
            disabled={disabled}
            onCheckedChange={(next) => onToggle(tool.name, next, tool.enabled)}
          />
        </div>
      ))}
    </CardList>
  )
}

export function McpDrawerNameDeleteFooter(p: {
  slot: string
  currentName: string
  savePending: boolean
  deletePending: boolean
  deleteError: unknown
  onSaveName: (name: string) => void
  onDelete: () => void
  onResetDelete: () => void
}) {
  const { t } = useTranslation('settings')
  const [nameDraft, setNameDraft] = useState(p.currentName)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const trimmed = nameDraft.trim()
  return (
    <>
      <form
        className="flex flex-wrap items-end gap-2 border-t pt-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (trimmed && trimmed !== p.currentName && !p.savePending) p.onSaveName(trimmed)
        }}
      >
        <div className="min-w-0 flex-1">
          <Field label={t('Name', { ns: 'shell' })}>
            <Input maxLength={80} value={nameDraft} onChange={(e) => setNameDraft(e.currentTarget.value)} />
          </Field>
        </div>
        <Button
          type="submit"
          variant="outline"
          disabled={p.savePending || !trimmed || trimmed === p.currentName}
        >
          {t('Save')}
        </Button>
        <Button variant="outline" disabled={p.deletePending} onClick={() => setConfirmDelete(true)}>
          <Trash2 />
          {t('Delete')}
        </Button>
      </form>
      {confirmDelete && (
        <ConfirmActionModal
          slot={p.slot}
          title={t('Delete {{name}}', { name: p.currentName })}
          description={t('This removes the server and its saved credentials.')}
          confirmLabel={t('Confirm delete')}
          pendingLabel={t('Deleting…', { ns: 'planning' })}
          isPending={p.deletePending}
          banner={<Notice error={p.deleteError} />}
          onCancel={() => {
            p.onResetDelete()
            setConfirmDelete(false)
          }}
          onConfirm={p.onDelete}
        />
      )}
    </>
  )
}

type MutationLike<T> = { isPending: boolean; mutate: (arg: T) => void }

function WorkspaceMcpGroup({
  t,
  title,
  servers,
  toggleWsMcp,
  onInspect,
}: {
  t: SettingsT
  title: string
  servers: WorkspaceMcpServerFull[]
  toggleWsMcp: MutationLike<{ id: string; enabled: boolean; revision: number }>
  onInspect: (srv: WorkspaceMcpServerFull) => void
}) {
  if (!servers.length) return null
  return (
    <Block title={title}>
      <div className="flex flex-col gap-2">
        {servers.map((srv) => (
          <div
            key={srv.id}
            data-slot="mcp-card"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4"
          >
            <div className="flex min-w-0 items-start gap-3">
              <IconTile tone={srv.enabled ? 'working' : 'neutral'}>
                <Wrench />
              </IconTile>
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-foreground wrap-anywhere">
                    {srv.name + ' · ' + t('Workspace', { ns: 'personal' })}
                  </span>
                  <StatusPill tone="working">
                    {srv.connectionMode === 'shared' ? t('Shared in workspace') : t('Member connection')}
                  </StatusPill>
                  {srv.shadowedByPersonal && (
                    <StatusPill tone="attention">{t('Overridden by personal server')}</StatusPill>
                  )}
                </div>
                <span className="text-xs text-muted-foreground wrap-anywhere">
                  {srv.url + ' · ' + t('{{count, number}} tools', { count: srv.toolCount })}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={() => onInspect(srv)}>
                {t('Details')}
              </Button>
              <Button
                variant="outline"
                aria-pressed={srv.enabled}
                disabled={toggleWsMcp.isPending}
                onClick={() =>
                  toggleWsMcp.mutate({ id: srv.id, enabled: !srv.enabled, revision: srv.revision })
                }
              >
                {srv.enabled ? t('Enabled') : t('Disabled')}
              </Button>
            </div>
          </div>
        ))}
      </div>
    </Block>
  )
}

function PersonalMcpGroup({
  t,
  servers,
  toggleMcp,
  removePending,
  onRequestRemove,
  onAddMcp,
  onInspect,
}: {
  t: SettingsT
  servers: McpServer[]
  toggleMcp: MutationLike<{ id: string; enabled: boolean; revision: number }>
  removePending: boolean
  onRequestRemove: (target: { id: string; name: string }) => void
  onAddMcp: () => void
  onInspect: (srv: McpServer) => void
}) {
  return (
    <Block title={t('Personal only')}>
      <p className="text-xs text-muted-foreground">{t('Personal MCP serves only threads you start')}</p>
      {!servers.length ? (
        <EmptyStateCard
          icon={<Wrench />}
          title={t('No MCP servers')}
          action={
            <Button variant="outline" onClick={onAddMcp}>
              <Plus />
              {t('Add MCP')}
            </Button>
          }
        />
      ) : (
        <div className="flex flex-col gap-2">
          {servers.map((srv) => (
            <div
              key={srv.id}
              data-slot="mcp-card"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4"
            >
              <div className="flex min-w-0 items-start gap-3">
                <IconTile tone={srv.enabled ? 'success' : 'neutral'}>
                  <Wrench />
                </IconTile>
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-foreground wrap-anywhere">{srv.name}</span>
                    <StatusPill tone="neutral">{t('Personal only')}</StatusPill>
                  </div>
                  <span className="text-xs text-muted-foreground wrap-anywhere">
                    {(srv.transport === 'stdio' ? t('Local command') : srv.url) +
                      ' · ' +
                      srv.transport.toUpperCase()}
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" onClick={() => onInspect(srv)}>
                  {t('Details')}
                </Button>
                <Button
                  variant="outline"
                  aria-pressed={srv.enabled}
                  disabled={toggleMcp.isPending}
                  onClick={() =>
                    toggleMcp.mutate({ id: srv.id, enabled: !srv.enabled, revision: srv.revision })
                  }
                >
                  {srv.enabled ? t('Enabled') : t('Disabled')}
                </Button>
                <Button
                  disabled={removePending}
                  onClick={() => onRequestRemove({ id: srv.id, name: srv.name })}
                >
                  {t('Delete')}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Block>
  )
}

export function renderMcpServers(
  t: SettingsT,
  personalPending: boolean,
  personalServers: McpServer[],
  workspaceServers: WorkspaceMcpServerFull[],
  toggleMcp: MutationLike<{ id: string; enabled: boolean; revision: number }>,
  toggleWsMcp: MutationLike<{ id: string; enabled: boolean; revision: number }>,
  removePending: boolean,
  onRequestRemove: (target: { id: string; name: string }) => void,
  onAddMcp: () => void,
  onInspectPersonal: (srv: McpServer) => void,
  onInspectWorkspace: (srv: WorkspaceMcpServerFull) => void,
) {
  const sharedGroup = workspaceServers.filter((s) => s.group === 'organization')
  const memberGroup = workspaceServers.filter((s) => s.group === 'member')
  if (personalPending)
    return <SettingsSkeleton label={t('Loading skills and MCP')} variant="rows" count={2} />
  if (personalServers.length + workspaceServers.length === 0) {
    return (
      <EmptyStateCard
        icon={<Wrench />}
        title={t('No MCP servers')}
        action={
          <Button variant="outline" onClick={onAddMcp}>
            <Plus />
            {t('Add MCP')}
          </Button>
        }
      />
    )
  }
  return (
    <div data-slot="mcp-servers-list" className="flex flex-col gap-5">
      <WorkspaceMcpGroup
        t={t}
        title={t('Shared by workspace')}
        servers={sharedGroup}
        toggleWsMcp={toggleWsMcp}
        onInspect={onInspectWorkspace}
      />
      <WorkspaceMcpGroup
        t={t}
        title={t('Connect your own account')}
        servers={memberGroup}
        toggleWsMcp={toggleWsMcp}
        onInspect={onInspectWorkspace}
      />
      <PersonalMcpGroup
        t={t}
        servers={personalServers}
        toggleMcp={toggleMcp}
        removePending={removePending}
        onRequestRemove={onRequestRemove}
        onAddMcp={onAddMcp}
        onInspect={onInspectPersonal}
      />
    </div>
  )
}
