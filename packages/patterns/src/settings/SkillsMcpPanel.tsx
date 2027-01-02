import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { skipToken, useQuery } from '@tanstack/react-query'
import { api } from '@mikka/client'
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
  renderInstalledSkills,
  renderMcpServers,
  renderSkillsCatalog,
} from './SkillsMcpSections'
import { renderConfirmModal, useAction } from './shared'

function useSkillsMcpQueries(scope: string, workspaceId: string, catalogQuery: string | null) {
  const skillsKey = [scope, 'skills'] as const
  const mcpKey = [scope, 'mcp', 'personal'] as const
  const wsMcpKey = [scope, 'workspaceMcp', workspaceId] as const

  const skills = useQuery({ queryKey: skillsKey, queryFn: ({ signal }) => api.skills(signal) })
  const catalog = useQuery({
    queryKey: [scope, 'skills', 'search', catalogQuery],
    queryFn: catalogQuery === null ? skipToken : ({ signal }) => api.searchSkills(catalogQuery, 0, signal),
  })
  const personalMcp = useQuery({ queryKey: mcpKey, queryFn: ({ signal }) => api.mcpServers(signal) })
  const wsMcp = useQuery({
    queryKey: wsMcpKey,
    queryFn: ({ signal }) => pluginsApi.workspaceMcpServersFull(workspaceId, signal),
  })
  return [[skillsKey, mcpKey, wsMcpKey] as const, skills, catalog, personalMcp, wsMcp] as const
}

function useSkillsMcpMutations(
  workspaceId: string,
  keys: ReturnType<typeof useSkillsMcpQueries>[0],
  onMcpRemoved: () => void,
) {
  const [skillsKey, mcpKey, wsMcpKey] = keys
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
    ({ id, enabled }, key) => pluginsApi.updatePersonalMcp({ id, enabled }, key),
    [mcpKey, wsMcpKey],
  )
  const toggleWsMcp = useAction(
    ({ id, enabled, revision }: { id: string; enabled: boolean; revision: number }) =>
      'wsmcp:t:' + id + ':' + String(enabled) + ':' + String(revision),
    ({ id, enabled, revision }, key) =>
      pluginsApi.updateWorkspaceMcp(workspaceId, id, { enabled, expectedRevision: revision }, key),
    [wsMcpKey],
  )
  const removeMcp = useAction(
    (id: string) => 'mcp:d:' + id,
    (id, key) => api.deleteMcpServer(id, key),
    [mcpKey, wsMcpKey],
    onMcpRemoved,
  )
  return [toggleSkill, installSkill, removeSkill, toggleMcp, toggleWsMcp, removeMcp] as const
}

function SkillsMcpOverlays(p: {
  scope: string
  workspaceId: string
  canAddWorkspace: boolean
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
          invalidateKeys={p.mcpInvalidate}
          close={p.closeDrawer}
        />
      )}
      {p.confirmRemoveMcp &&
        renderConfirmModal(
          t('Delete {{name}}', { name: p.confirmRemoveMcp.name }),
          t('This removes the server and its saved credentials.'),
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
  query: string
  catalogSearch: string
  setQuery: (q: string) => void
  setCatalogSearch: (q: string) => void
  setShowCreateSkill: (open: boolean) => void
  setDrawerSelection: (selection: McpDrawerSelection) => void
  setConfirmRemoveMcp: (target: { id: string; name: string }) => void
  queries: ReturnType<typeof useSkillsMcpQueries>
  mutations: ReturnType<typeof useSkillsMcpMutations>
  mcpInvalidate: readonly (readonly unknown[])[]
}

function buildSkillsMcpTabs(opts: SkillsMcpTabsOpts) {
  const { t, queries, mutations } = opts
  const [, skills, catalog, personalMcp, wsMcp] = queries
  const [toggleSkill, installSkill, removeSkill, toggleMcp, toggleWsMcp, removeMcp] = mutations
  const personalServers = personalMcp.data?.servers ?? []
  const workspaceServers = wsMcp.data?.servers ?? []
  const filtered = filterSkillsAndMcp(
    opts.query,
    skills.data?.skills ?? [],
    personalServers,
    workspaceServers,
  )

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
        Boolean(opts.query.trim()),
        () => opts.setQuery(''),
        toggleMcp,
        toggleWsMcp,
        removeMcp.isPending,
        opts.setConfirmRemoveMcp,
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
  ]
}

export function SkillsMcpPanel({ scope, workspaceId }: { scope: string; workspaceId: string }) {
  const { t } = useTranslation('settings')
  const [activeTab, setActiveTab] = useState('mcp')
  const [query, setQuery] = useState('')
  const [catalogSearch, setCatalogSearch] = useState('')
  const [showAddMcp, setShowAddMcp] = useState(false)
  const [showCreateSkill, setShowCreateSkill] = useState(false)
  const [drawerSelection, setDrawerSelection] = useState<McpDrawerSelection | null>(null)
  const [confirmRemoveMcp, setConfirmRemoveMcp] = useState<{ id: string; name: string } | null>(null)
  const trimmed = catalogSearch.trim()
  const queries = useSkillsMcpQueries(
    scope,
    workspaceId,
    activeTab === 'skills' && trimmed.length !== 1 ? trimmed : null,
  )
  const [keys, skills, , personalMcp, wsMcp] = queries
  const mutations = useSkillsMcpMutations(workspaceId, keys, () => setConfirmRemoveMcp(null))
  const mcpInvalidate = [keys[1], keys[2]] as const
  const drawerTarget = resolveMcpDrawerTarget(
    drawerSelection,
    personalMcp.data?.servers ?? [],
    wsMcp.data?.servers ?? [],
  )
  const panelError = [skills, personalMcp, wsMcp, ...mutations].find((item) => item.error)?.error
  const tabs = buildSkillsMcpTabs({
    t,
    scope,
    query,
    catalogSearch,
    setQuery,
    setCatalogSearch,
    setShowCreateSkill,
    setDrawerSelection,
    setConfirmRemoveMcp,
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
        {activeTab !== 'skills' && (
          <Button variant="outline" onClick={() => setShowAddMcp(true)}>
            <Plus />
            {t('Add MCP')}
          </Button>
        )}
      </div>
      <Notice
        error={panelError}
        retry={() => {
          for (const m of mutations) m.reset()
          void skills.refetch()
          void personalMcp.refetch()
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
        canAddWorkspace={wsMcp.data?.workspaceKind === 'team' && wsMcp.data.canAdd}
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
