import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Bot, type Environment } from '@mikka/client'
import { Button, Input, SectionTabs } from '@mikka/ui'
import { Plus } from 'lucide-react'
import { Notice } from '../controls'
import { McpAddModal } from './McpAddModal'
import { McpRegistrySection } from './McpRegistrySection'
import {
  McpServerDrawer,
  resolveMcpDrawerTarget,
  type McpDrawerSelection,
  type McpDrawerTarget,
} from './McpServerDrawer'
import { pluginsApi } from './pluginsClient'
import { SkillsManualModal } from './SkillsManualModal'
import {
  filterSkillsAndMcp,
  renderBotMcpInstructions,
  renderInstalledSkills,
  renderMcpServers,
  renderSkillsCatalog,
} from './SkillsMcpSections'
import { renderConfirmModal, useAction } from './shared'

function useSkillsMcpQueries(
  scope: string,
  workspaceId: string,
  trimmedCatalog: string,
  activeBotId: string | undefined,
) {
  const skillsKey = [scope, 'skills'] as const
  const mcpKey = [scope, 'mcp', 'personal'] as const
  const mcpConnKey = [scope, 'mcp', 'connections', workspaceId] as const
  const wsMcpKey = [scope, 'workspaceMcp', workspaceId] as const
  const botInstKey = [scope, 'botInstructions', activeBotId] as const

  const skills = useQuery({ queryKey: skillsKey, queryFn: ({ signal }) => api.skills(signal) })
  const catalog = useQuery({
    queryKey: [scope, 'skills', 'search', trimmedCatalog],
    queryFn: ({ signal }) => api.searchSkills(trimmedCatalog, 0, signal),
    enabled: trimmedCatalog.length === 0 || trimmedCatalog.length >= 2,
  })
  const personalMcp = useQuery({ queryKey: mcpKey, queryFn: ({ signal }) => api.mcpServers(signal) })
  const mcpConns = useQuery({ queryKey: mcpConnKey, queryFn: ({ signal }) => api.mcpConnections(signal) })
  const wsMcp = useQuery({
    queryKey: wsMcpKey,
    queryFn: ({ signal }) => pluginsApi.workspaceMcpServersFull(workspaceId, signal),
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

function SkillsMcpOverlays(p: {
  scope: string
  workspaceId: string
  canAddWorkspace: boolean
  environments: Environment[]
  skillsKey: readonly unknown[]
  mcpInvalidate: readonly (readonly unknown[])[]
  showAddMcp: boolean
  showCreateSkill: boolean
  drawerTarget: McpDrawerTarget | null
  confirmRemoveMcp: { id: string; name: string } | null
  removeMcp: { error: unknown; isPending: boolean; mutate: (id: string) => void }
  closeAddMcp: () => void
  closeCreateSkill: () => void
  closeDrawer: () => void
  closeRemoveMcp: () => void
}) {
  const { t } = useTranslation('settings')
  return (
    <>
      {p.showAddMcp && (
        <McpAddModal
          workspaceId={p.workspaceId}
          canAddWorkspace={p.canAddWorkspace}
          environments={p.environments}
          invalidateKeys={p.mcpInvalidate}
          close={p.closeAddMcp}
        />
      )}
      {p.showCreateSkill && <SkillsManualModal skillsKey={p.skillsKey} close={p.closeCreateSkill} />}
      {p.drawerTarget && (
        <McpServerDrawer
          scope={p.scope}
          workspaceId={p.workspaceId}
          target={p.drawerTarget}
          environments={p.environments}
          invalidateKeys={p.mcpInvalidate}
          close={p.closeDrawer}
        />
      )}
      {p.confirmRemoveMcp &&
        renderConfirmModal(
          t('Delete {{name}}', { name: p.confirmRemoveMcp.name }),
          t('Deleting unbinds this MCP from all environments.'),
          t('Confirm delete'),
          p.removeMcp.error,
          p.removeMcp.isPending,
          p.closeRemoveMcp,
          () => p.removeMcp.mutate(p.confirmRemoveMcp!.id),
        )}
    </>
  )
}

type SkillsMcpTabsOpts = {
  t: ReturnType<typeof useTranslation<'settings'>>['t']
  scope: string
  bots: Bot[]
  activeBot: Bot | undefined
  activeBotEnv: Environment | undefined
  environments: Environment[]
  query: string
  catalogSearch: string
  setQuery: (q: string) => void
  setCatalogSearch: (q: string) => void
  setShowAddMcp: (open: boolean) => void
  setShowCreateSkill: (open: boolean) => void
  setDrawerSelection: (selection: McpDrawerSelection) => void
  setConfirmRemoveMcp: (target: { id: string; name: string }) => void
  setSelectedBotId: (id: string) => void
  setInstructionsDraft: (text: string | null) => void
  instructionsDraft: string | null
  queries: ReturnType<typeof useSkillsMcpQueries>
  mutations: ReturnType<typeof useSkillsMcpMutations>
  mcpInvalidate: readonly (readonly unknown[])[]
}

function buildSkillsMcpTabs(opts: SkillsMcpTabsOpts) {
  const { t, queries, mutations } = opts
  const [, skills, catalog, personalMcp, mcpConns, wsMcp, botInst] = queries
  const [toggleSkill, installSkill, removeSkill, toggleMcp, toggleWsMcp, removeMcp, bindEnvMcp, saveInst] =
    mutations
  const personalServers = personalMcp.data?.servers ?? []
  const workspaceServers = wsMcp.data?.servers ?? []
  const filtered = filterSkillsAndMcp(
    opts.query,
    skills.data?.skills ?? [],
    personalServers,
    workspaceServers,
  )
  const hydratedEnvByServer = new Map((mcpConns.data?.servers ?? []).map((s) => [s.id, s.environmentIds]))

  return [
    {
      value: 'mcp',
      label: t('MCP servers'),
      badge: personalServers.length + workspaceServers.length,
      content: renderMcpServers(
        t,
        personalMcp.isPending,
        filtered.filteredMcp,
        filtered.filteredWsMcp,
        toggleMcp,
        toggleWsMcp,
        removeMcp.isPending,
        opts.setConfirmRemoveMcp,
        () => opts.setShowAddMcp(true),
        (server) => opts.setDrawerSelection({ kind: 'personal', id: server.id }),
        (server) => opts.setDrawerSelection({ kind: 'workspace', id: server.id }),
      ),
    },
    {
      value: 'registry',
      label: t('MCP Registry'),
      content: (
        <McpRegistrySection
          scope={opts.scope}
          installedUrls={filtered.installedMcpUrls}
          invalidateKeys={opts.mcpInvalidate}
        />
      ),
    },
    {
      value: 'skills',
      label: t('Skills'),
      badge: (skills.data?.skills ?? []).length,
      content: (
        <div className="flex flex-col gap-5">
          {renderInstalledSkills(
            t,
            filtered.filteredSkills,
            skills.isPending,
            Boolean(opts.query.trim()),
            () => opts.setQuery(''),
            () => opts.setShowCreateSkill(true),
            toggleSkill,
            removeSkill,
          )}
          {renderSkillsCatalog(
            t,
            opts.catalogSearch,
            opts.setCatalogSearch,
            catalog,
            filtered.installedSkillKeys,
            installSkill,
          )}
        </div>
      ),
    },
    {
      value: 'bindings',
      label: t('Bot bindings'),
      content: opts.activeBot ? (
        renderBotMcpInstructions(
          t,
          opts.bots,
          opts.activeBot,
          opts.activeBotEnv,
          opts.environments,
          personalServers,
          hydratedEnvByServer,
          mcpConns.isPending,
          mcpConns.isError,
          bindEnvMcp,
          opts.instructionsDraft ?? botInst.data?.instructions ?? '',
          saveInst,
          (id) => {
            opts.setSelectedBotId(id)
            opts.setInstructionsDraft(null)
          },
          opts.setInstructionsDraft,
        )
      ) : (
        <p className="text-xs text-muted-foreground">{t('No Bots yet', { ns: 'personal' })}</p>
      ),
    },
  ]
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
  const [activeTab, setActiveTab] = useState('mcp')
  const [query, setQuery] = useState('')
  const [catalogSearch, setCatalogSearch] = useState('')
  const [showAddMcp, setShowAddMcp] = useState(false)
  const [showCreateSkill, setShowCreateSkill] = useState(false)
  const [drawerSelection, setDrawerSelection] = useState<McpDrawerSelection | null>(null)
  const [confirmRemoveMcp, setConfirmRemoveMcp] = useState<{ id: string; name: string } | null>(null)
  const [selectedBotId, setSelectedBotId] = useState(bots[0]?.id ?? '')
  const [instructionsDraft, setInstructionsDraft] = useState<string | null>(null)

  const activeBot = bots.find((b) => b.id === selectedBotId) ?? bots[0]
  const queries = useSkillsMcpQueries(scope, workspaceId, catalogSearch.trim(), activeBot?.id)
  const [keys, skills, , personalMcp, mcpConns, wsMcp] = queries
  const mutations = useSkillsMcpMutations(
    workspaceId,
    activeBot?.id,
    keys,
    () => setConfirmRemoveMcp(null),
    () => setInstructionsDraft(null),
  )
  const mcpInvalidate = [keys[1], keys[2], keys[3]] as const
  const drawerTarget = resolveMcpDrawerTarget(
    drawerSelection,
    personalMcp.data?.servers ?? [],
    wsMcp.data?.servers ?? [],
  )
  const panelError = [skills, personalMcp, mcpConns, wsMcp, ...mutations].find((item) => item.error)?.error
  const tabs = buildSkillsMcpTabs({
    t,
    scope,
    bots,
    activeBot,
    activeBotEnv: environments.find((e) => e.id === activeBot?.environmentId),
    environments,
    query,
    catalogSearch,
    setQuery,
    setCatalogSearch,
    setShowAddMcp,
    setShowCreateSkill,
    setDrawerSelection,
    setConfirmRemoveMcp,
    setSelectedBotId,
    setInstructionsDraft,
    instructionsDraft,
    queries,
    mutations,
    mcpInvalidate,
  })

  return (
    <section className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <Input
            type="search"
            aria-label={t('Search skills and MCP')}
            placeholder={t('Search skills or MCP…')}
            maxLength={80}
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
          />
        </div>
        <Button variant="outline" onClick={() => setShowAddMcp(true)}>
          <Plus />
          {t('Add MCP')}
        </Button>
      </div>
      <Notice
        error={panelError}
        retry={() => {
          for (const m of mutations) m.reset()
          void skills.refetch()
          void personalMcp.refetch()
          void mcpConns.refetch()
          void wsMcp.refetch()
        }}
      />
      <SectionTabs
        label={t('Skills and MCP', { ns: 'personal' })}
        value={activeTab}
        onValueChange={setActiveTab}
        items={tabs}
      />
      <SkillsMcpOverlays
        scope={scope}
        workspaceId={workspaceId}
        canAddWorkspace={Boolean(wsMcp.data?.canAdd)}
        environments={environments}
        skillsKey={keys[0]}
        mcpInvalidate={mcpInvalidate}
        showAddMcp={showAddMcp}
        showCreateSkill={showCreateSkill}
        drawerTarget={drawerTarget}
        confirmRemoveMcp={confirmRemoveMcp}
        removeMcp={mutations[5]}
        closeAddMcp={() => setShowAddMcp(false)}
        closeCreateSkill={() => setShowCreateSkill(false)}
        closeDrawer={() => setDrawerSelection(null)}
        closeRemoveMcp={() => {
          mutations[5].reset()
          setConfirmRemoveMcp(null)
        }}
      />
    </section>
  )
}
