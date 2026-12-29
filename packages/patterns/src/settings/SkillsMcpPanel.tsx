import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  api,
  type Bot,
  type Environment,
  type InstalledSkill,
  type McpServer,
  type WorkspaceMcpServer,
} from '@mikka/client'
import { Button, Input } from '@mikka/ui'
import { Plus } from 'lucide-react'
import { Notice } from '../controls'
import { AddMcpModal } from './McpModals'
import {
  renderBotMcpInstructions,
  renderInstalledSkills,
  renderMcpServers,
  renderSkillsCatalog,
} from './SkillsMcpSections'
import { renderConfirmModal, useAction, type SettingsT } from './shared'

function useSkillsMcpQueries(
  scope: string,
  workspaceId: string,
  trimmedCatalog: string,
  activeBotId: string | undefined,
) {
  const skillsKey = [scope, 'skills']
  const mcpKey = [scope, 'mcp', 'personal']
  const mcpConnKey = [scope, 'mcp', 'connections', workspaceId]
  const wsMcpKey = [scope, 'mcp', 'workspace']
  const botInstKey = [scope, 'botInstructions', activeBotId]

  const skills = useQuery({ queryKey: skillsKey, queryFn: ({ signal }) => api.skills(signal) })
  const catalog = useQuery({
    queryKey: [scope, 'skills', 'search', trimmedCatalog],
    queryFn: ({ signal }) => api.searchSkills(trimmedCatalog, 0, signal),
    enabled: trimmedCatalog.length === 0 || trimmedCatalog.length >= 2,
  })
  const personalMcp = useQuery({ queryKey: mcpKey, queryFn: ({ signal }) => api.mcpServers(signal) })
  const mcpConns = useQuery({
    queryKey: mcpConnKey,
    queryFn: ({ signal }) => api.mcpConnections(signal),
  })
  const wsMcp = useQuery({
    queryKey: wsMcpKey,
    queryFn: ({ signal }) => api.workspaceMcpServers(workspaceId, signal),
  })
  const botInst = useQuery({
    queryKey: botInstKey,
    queryFn: ({ signal }) => api.botInstructions(activeBotId!, workspaceId, signal),
    enabled: Boolean(activeBotId),
  })

  return [
    [skillsKey, mcpKey, mcpConnKey, wsMcpKey, botInstKey] as const,
    skills,
    catalog,
    personalMcp,
    mcpConns,
    wsMcp,
    botInst,
  ] as const
}

function useSkillsMcpMutations(
  workspaceId: string,
  activeBotId: string | undefined,
  keys: readonly [
    readonly unknown[],
    readonly unknown[],
    readonly unknown[],
    readonly unknown[],
    readonly unknown[],
  ],
  onMcpRemoved: () => void,
  onInstructionsSaved: () => void,
) {
  const [skillsKey, mcpKey, mcpConnKey, wsMcpKey, botInstKey] = keys
  const client = useQueryClient()
  const toggleSkill = useAction(
    ({ id, enabled }: { id: string; enabled: boolean }) => 'sk:t:' + id + ':' + String(enabled),
    ({ id, enabled }, key) => api.toggleSkill(id, enabled, key),
    [skillsKey],
  )
  const installSkill = useAction(
    ({ source, slug }: { source: string; slug: string }) => 'sk:i:' + source + ':' + slug,
    (input, key) => api.installSkill(input, key),
    [skillsKey],
  )
  const removeSkill = useAction(
    (id: string) => 'sk:d:' + id,
    (id, key) => api.deleteSkill(id, key),
    [skillsKey],
  )
  const toggleMcp = useAction(
    ({ id, enabled, revision }: { id: string; enabled: boolean; revision: number }) =>
      'mcp:t:' + id + ':' + String(enabled) + ':' + String(revision),
    ({ id, enabled }, key) => api.toggleMcpServer(id, enabled, key),
    [mcpKey, mcpConnKey],
  )
  const toggleWsMcp = useAction(
    ({ id, enabled, revision }: { id: string; enabled: boolean; revision: number }) =>
      'wsmcp:t:' + id + ':' + String(enabled) + ':' + String(revision),
    ({ id, enabled, revision }, key) => api.toggleWorkspaceMcpServer(workspaceId, id, enabled, revision, key),
    [wsMcpKey],
  )
  const removeMcp = useAction(
    (id: string) => 'mcp:d:' + id,
    (id, key) => api.deleteMcpServer(id, key),
    [mcpKey, mcpConnKey],
    onMcpRemoved,
  )
  const bindEnvMcp = useAction(
    ({ serverId, environmentIds }: { serverId: string; environmentIds: string[] }) =>
      'mcp:e:' + serverId + ':' + [...environmentIds].sort().join(','),
    ({ serverId, environmentIds }, key) => api.setMcpEnvironments(serverId, workspaceId, environmentIds, key),
    [mcpConnKey],
  )
  const saveInst = useAction(
    (text: string) => 'bot:inst:' + activeBotId! + ':' + text,
    (text: string, key) => api.updateBotInstructions(activeBotId!, workspaceId, text, key),
    undefined,
    (data) => {
      client.setQueryData(botInstKey, data)
      onInstructionsSaved()
    },
  )

  return [
    toggleSkill,
    installSkill,
    removeSkill,
    toggleMcp,
    toggleWsMcp,
    removeMcp,
    bindEnvMcp,
    saveInst,
  ] as const
}

function renderSkillsMcpToolbar(
  t: SettingsT,
  query: string,
  onQueryChange: (value: string) => void,
  onAddMcp: () => void,
) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="min-w-0 flex-1">
        <Input
          type="search"
          aria-label={t('Search skills and MCP')}
          placeholder={t('Search skills or MCP…')}
          maxLength={80}
          value={query}
          onChange={(e) => onQueryChange(e.currentTarget.value)}
        />
      </div>
      <Button variant="outline" onClick={onAddMcp}>
        <Plus />
        {t('Add MCP')}
      </Button>
    </div>
  )
}

function filterSkillsAndMcp(
  query: string,
  allSkills: InstalledSkill[],
  personalServers: McpServer[],
  workspaceServers: WorkspaceMcpServer[],
) {
  const filter = query.trim().toLowerCase()
  return {
    filteredSkills: allSkills.filter(
      (s) => !filter || (s.name + ' ' + s.source + ' ' + s.slug).toLowerCase().includes(filter),
    ),
    filteredMcp: personalServers.filter(
      (s) => !filter || (s.name + ' ' + (s.url ?? '')).toLowerCase().includes(filter),
    ),
    filteredWsMcp: workspaceServers.filter(
      (s) => !filter || (s.name + ' ' + s.url).toLowerCase().includes(filter),
    ),
    installedKeys: new Set(allSkills.map((s) => s.source + '/' + s.slug)),
  }
}

export function SkillsMcpPanel({
  scope,
  workspaceId,
  bots,
  environments,
}: {
  scope: string
  workspaceId: string
  bots: Bot[]
  environments: Environment[]
}) {
  const { t } = useTranslation('settings')
  const [query, setQuery] = useState('')
  const [catalogSearch, setCatalogSearch] = useState('')
  const [showAddMcp, setShowAddMcp] = useState(false)
  const [confirmRemoveMcp, setConfirmRemoveMcp] = useState<{ id: string; name: string } | null>(null)
  const [selectedBotId, setSelectedBotId] = useState(bots[0]?.id ?? '')
  const [instructionsDraft, setInstructionsDraft] = useState<string | null>(null)

  const activeBot = bots.find((b) => b.id === selectedBotId) ?? bots[0]
  const [keys, skills, catalog, personalMcp, mcpConns, wsMcp, botInst] = useSkillsMcpQueries(
    scope,
    workspaceId,
    catalogSearch.trim(),
    activeBot?.id,
  )
  const [toggleSkill, installSkill, removeSkill, toggleMcp, toggleWsMcp, removeMcp, bindEnvMcp, saveInst] =
    useSkillsMcpMutations(
      workspaceId,
      activeBot?.id,
      keys,
      () => setConfirmRemoveMcp(null),
      () => setInstructionsDraft(null),
    )

  const personalServers = personalMcp.data?.servers ?? []
  const { filteredSkills, filteredMcp, filteredWsMcp, installedKeys } = filterSkillsAndMcp(
    query,
    skills.data?.skills ?? [],
    personalServers,
    wsMcp.data?.servers ?? [],
  )
  const hydratedEnvByServer = new Map((mcpConns.data?.servers ?? []).map((s) => [s.id, s.environmentIds]))
  const activeBotEnv = environments.find((e) => e.id === activeBot?.environmentId)
  const currentInstructions = instructionsDraft ?? botInst.data?.instructions ?? ''

  return (
    <section className="flex flex-col gap-6">
      {renderSkillsMcpToolbar(t, query, setQuery, () => setShowAddMcp(true))}
      <Notice
        error={
          skills.error ??
          personalMcp.error ??
          mcpConns.error ??
          wsMcp.error ??
          toggleSkill.error ??
          installSkill.error ??
          removeSkill.error ??
          toggleMcp.error ??
          toggleWsMcp.error ??
          removeMcp.error ??
          bindEnvMcp.error ??
          saveInst.error
        }
        retry={() => {
          void skills.refetch()
          void personalMcp.refetch()
          void mcpConns.refetch()
        }}
      />
      {renderInstalledSkills(t, filteredSkills, skills.isPending, toggleSkill, removeSkill)}
      {renderSkillsCatalog(t, catalogSearch, setCatalogSearch, catalog, installedKeys, installSkill)}
      {renderMcpServers(
        t,
        personalMcp.isPending,
        filteredMcp,
        filteredWsMcp,
        toggleMcp,
        toggleWsMcp,
        removeMcp.isPending,
        setConfirmRemoveMcp,
      )}
      {activeBot &&
        renderBotMcpInstructions(
          t,
          bots,
          activeBot,
          activeBotEnv,
          environments,
          personalServers,
          hydratedEnvByServer,
          mcpConns.isPending,
          mcpConns.isError,
          bindEnvMcp,
          currentInstructions,
          saveInst,
          (id) => {
            setSelectedBotId(id)
            setInstructionsDraft(null)
          },
          setInstructionsDraft,
        )}
      {showAddMcp && <AddMcpModal keys={[keys[1], keys[2]]} close={() => setShowAddMcp(false)} />}
      {confirmRemoveMcp &&
        renderConfirmModal(
          t('Delete {{name}}', { name: confirmRemoveMcp.name }),
          t('Deleting unbinds this MCP from all environments.'),
          t('Confirm delete'),
          removeMcp.error,
          removeMcp.isPending,
          () => setConfirmRemoveMcp(null),
          () => removeMcp.mutate(confirmRemoveMcp.id),
        )}
    </section>
  )
}
