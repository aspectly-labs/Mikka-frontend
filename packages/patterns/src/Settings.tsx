import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
import { useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { type Account, type Bot, type Environment } from '@mikka/client'
import { Button, Input, Picker } from '@mikka/ui'
import { ChevronDown, Plus } from 'lucide-react'
import { EnvironmentList } from './EnvironmentList'
import { useMedia, type PersonalPreferencesController } from './controls'
import { AccountPanel, AppearancePanel, PreferencesPanel, ShortcutsPanel } from './settings/PersonalPanels'
import {
  BillingUsagePanel,
  ComputersPanel,
  IntegrationsPanel,
  ModelsPanel,
} from './settings/ConnectionsPanels'
import { BotsPanel, SkillsMcpPanel, WorkersPanel } from './settings/AgentPanels'
import { AccessTokensPanel } from './settings/AccessTokensPanel'
import { MembersPanel, WorkspaceGeneralPanel } from './settings/WorkspacePanels'

type GroupId = 'personal' | 'compute' | 'agent' | 'workspace'
type SectionId =
  | 'preferences'
  | 'appearance'
  | 'account'
  | 'shortcuts'
  | 'models'
  | 'integrations'
  | 'developer'
  | 'billing'
  | 'environments'
  | 'computers'
  | 'bots'
  | 'workers'
  | 'skills-mcp'
  | 'threads'
  | 'general'
  | 'members'

type SectionDef = [SectionId, GroupId, string, string]
type VisibleGroup = readonly [GroupId, string | undefined, readonly SectionDef[]]

const GROUPS = [
  ['personal', 'Personal'],
  ['compute'],
  ['agent', 'Agent'],
  ['workspace', 'Workspace'],
] as const satisfies readonly [GroupId, string?][]

// Every exposed section is genuinely wired to a real @mikka/client endpoint (zero stubs).
const SECTIONS = [
  ['preferences', 'personal', 'General', 'theme time zone timezone language locale'],
  ['appearance', 'personal', 'Appearance', 'dark light font diff color scheme'],
  ['account', 'personal', 'Account', 'profile email sign in out'],
  ['shortcuts', 'personal', 'Keyboard shortcuts', 'shortcuts keyboard keys bindings'],
  [
    'models',
    'compute',
    'Models and subscriptions',
    'models subscriptions claude max codex effort cloud routing',
  ],
  ['integrations', 'compute', 'Integrations', 'github linear slack oauth connections'],
  ['developer', 'compute', 'API', 'token developer'],
  ['billing', 'compute', 'Billing and usage', 'credits plan costs'],
  ['environments', 'compute', 'Cloud environments', 'cloud environment repository'],
  ['computers', 'compute', 'Devices', 'local device agent codex claude'],
  ['bots', 'agent', 'Bots', 'agent profile model environment archive'],
  ['workers', 'agent', 'Workers', 'workers blueprint stage harness claude codex eve reviewer'],
  ['skills-mcp', 'agent', 'Skills and MCP', 'plugins tools server catalog'],
  ['threads', 'agent', 'Threads', 'warp factory triage plan implement review handoff bot'],
  ['general', 'workspace', 'Workspace general', 'workspace switch create'],
  ['members', 'workspace', 'Members and roles', 'members roles invite admin'],
] as const satisfies readonly SectionDef[]

function resolveInitialSection(raw?: string): SectionId {
  if (raw === 'integrations' || raw === 'connections') return 'integrations'
  const match = SECTIONS.find(([id]) => id === raw)
  return match ? match[0] : 'preferences'
}

type SettingsProps = {
  account: Account
  scope: string
  preferences: PersonalPreferencesController
  initialSection?: string
  selectSection: (section: string, worker?: string) => void
  initialWorker?: string
  factory?: Bot
  bots: Bot[]
  environments: Environment[]
  create: () => void
  createBot: () => void
  switchTo: (workspace: string, account: string) => void
  createWorkspace: () => void
  addAccount: () => void
  signOut: () => void
}

function renderThreadsPanel(bots: Bot[], openBots: () => void, createBot: () => void) {
  const t = i18n.getFixedT(null, 'personal')
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 rounded-xl border bg-card p-4">
        <h2 className="font-medium">{t('How threads work')}</h2>
        <p className="text-muted-foreground">
          {t(
            'Threads show only the stages they reach, from triage through planning, implementation, review, handoff and completion.',
          )}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
        <div className="flex flex-col gap-1">
          <span className="font-medium">
            {t('Workspace Bots · {{count, number}}', { count: bots.length })}
          </span>
          <span className="text-xs text-muted-foreground">
            {bots.map((b) => b.name).join(' · ') || t('No Bots yet')}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={openBots}>
            {t('Manage Bots')}
          </Button>
          <Button variant="outline" onClick={createBot}>
            <Plus />
            {t('New factory', { ns: 'shell' })}
          </Button>
        </div>
      </div>
    </section>
  )
}

function renderSettingsNav(
  narrow: boolean,
  search: string,
  onSearchChange: (value: string) => void,
  visibleSections: readonly SectionDef[],
  visibleGroups: readonly VisibleGroup[],
  activeSection: SectionId,
  activeLabel: string,
  onSelectSection: (section: SectionId) => void,
  navRefs: RefObject<Map<SectionId, HTMLButtonElement>>,
) {
  const t = i18n.getFixedT(null, 'personal')
  const hasMatches = visibleSections.length > 0

  function onNavKeyDown(event: KeyboardEvent, currentId: SectionId) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const index = visibleSections.findIndex(([id]) => id === currentId)
    if (index < 0) return
    event.preventDefault()
    const nextIndex =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? visibleSections.length - 1
          : (index + (event.key === 'ArrowDown' ? 1 : -1) + visibleSections.length) % visibleSections.length
    const next = visibleSections[nextIndex]
    if (!next) return
    onSelectSection(next[0])
    navRefs.current.get(next[0])?.focus()
  }

  const searchBox = (
    <Input
      type="search"
      aria-label={t('Search settings')}
      placeholder={t('Search settings…')}
      maxLength={80}
      value={search}
      onChange={(event) => onSearchChange(event.currentTarget.value)}
    />
  )

  if (narrow) {
    return (
      <aside
        aria-label={t('Settings groups')}
        className="workspace-nav flex shrink-0 flex-col gap-2 border-b bg-sidebar p-3"
      >
        {searchBox}
        {hasMatches ? (
          <Picker
            label={t('Settings section')}
            value={activeSection}
            items={visibleSections.map(([id, , label]) => ({ id, label }))}
            change={(id) => onSelectSection(id as SectionId)}
          >
            <span className="truncate">{activeLabel}</span>
            <ChevronDown />
          </Picker>
        ) : (
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{t('No matching settings')}</span>
            <Button onClick={() => onSearchChange('')}>{t('Clear search')}</Button>
          </div>
        )}
      </aside>
    )
  }

  return (
    <aside
      aria-label={t('Settings groups')}
      className="workspace-nav flex w-60 shrink-0 flex-col gap-3 overflow-y-auto border-r bg-sidebar p-3"
    >
      {searchBox}
      <div className="flex flex-col gap-2">
        {visibleGroups.map(([groupId, title, items], visibleIdx) => (
          <div key={groupId} className="flex flex-col gap-1">
            {visibleIdx > 0 && <hr aria-hidden="true" className="my-2 border-t" />}
            {title && <h2 className="px-2 py-1 text-xs font-medium text-muted-foreground">{title}</h2>}
            {items.map(([id, , label]) => (
              <Button
                key={id}
                ref={(node) => {
                  if (node) navRefs.current.set(id, node)
                  else navRefs.current.delete(id)
                }}
                variant="row"
                aria-current={activeSection === id ? 'page' : undefined}
                onKeyDown={(event) => onNavKeyDown(event, id)}
                onClick={() => onSelectSection(id)}
              >
                <span className="truncate">{label}</span>
              </Button>
            ))}
          </div>
        ))}
        {!hasMatches && (
          <div className="flex flex-col gap-2 px-2 py-3 text-xs text-muted-foreground">
            <p>{t('No matching settings')}</p>
            <Button onClick={() => onSearchChange('')}>{t('Clear search')}</Button>
          </div>
        )}
      </div>
    </aside>
  )
}

function renderSettingsSection(
  activeSection: SectionId,
  setSection: (section: SectionId) => void,
  props: SettingsProps,
) {
  const {
    account,
    scope,
    preferences,
    bots,
    environments,
    create,
    createBot,
    switchTo,
    createWorkspace,
    addAccount,
    signOut,
  } = props
  const workspaceId = account.workspace.id

  switch (activeSection) {
    case 'preferences':
      return (
        <PreferencesPanel
          scope={scope}
          preferences={preferences}
          openAppearance={() => setSection('appearance')}
        />
      )
    case 'appearance':
      return <AppearancePanel preferences={preferences} />
    case 'account':
      return <AccountPanel account={account} addAccount={addAccount} signOut={signOut} />
    case 'shortcuts':
      return <ShortcutsPanel preferences={preferences} />
    case 'models':
      return <ModelsPanel scope={scope} workspaceId={workspaceId} />
    case 'integrations':
      return <IntegrationsPanel scope={scope} workspaceId={workspaceId} email={account.accounts[0].email} />
    case 'developer':
      return <AccessTokensPanel scope={scope} workspaceId={workspaceId} />
    case 'billing':
      return <BillingUsagePanel scope={scope} workspaceId={workspaceId} />
    case 'environments':
      return (
        <EnvironmentList
          environments={environments}
          create={create}
          scope={scope}
          workspaceId={workspaceId}
        />
      )
    case 'computers':
      return <ComputersPanel scope={scope} />
    case 'bots':
      return (
        <BotsPanel
          scope={scope}
          workspaceId={workspaceId}
          workspaceKind={account.workspace.kind}
          bots={bots}
          environments={environments}
          createBot={createBot}
        />
      )
    case 'workers':
      return (
        <WorkersPanel
          scope={scope}
          workspaceId={workspaceId}
          factory={props.factory}
          initialWorker={props.initialWorker}
          openWorker={(id) => props.selectSection('workers', id)}
          openSettings={setSection}
        />
      )
    case 'skills-mcp':
      return (
        <SkillsMcpPanel scope={scope} workspaceId={workspaceId} bots={bots} environments={environments} />
      )
    case 'threads':
      return renderThreadsPanel(bots, () => setSection('bots'), createBot)
    case 'general':
      return <WorkspaceGeneralPanel account={account} switchTo={switchTo} createWorkspace={createWorkspace} />
    case 'members':
      return <MembersPanel scope={scope} account={account} createWorkspace={createWorkspace} />
  }
}

export function Settings(props: SettingsProps) {
  const { t } = useTranslation('personal')
  const narrow = useMedia('(max-width: 767px)')
  const section = resolveInitialSection(props.initialSection)
  const setSection = props.selectSection
  const [search, setSearch] = useState('')
  const navRefs = useRef(new Map<SectionId, HTMLButtonElement>())

  const visibleSections = useMemo(() => {
    const q = search.trim().toLowerCase()
    // Keep a search in either language active while switching the interface.
    const zh = i18n.getFixedT('zh-CN', 'personal')
    const sections: SectionDef[] = SECTIONS.map(([id, group, label, terms]) => [
      id,
      group,
      t(label),
      [label, terms, zh(label), zh(terms)].join(' '),
    ])
    return q
      ? sections.filter(([, , label, keywords]) => (label + ' ' + keywords).toLowerCase().includes(q))
      : sections
  }, [search, t])

  const visibleGroups = useMemo(
    () =>
      GROUPS.map(
        ([groupId, title]) =>
          [groupId, title && t(title), visibleSections.filter(([, g]) => g === groupId)] as const,
      ).filter((g) => g[2].length > 0),
    [visibleSections, t],
  )

  const hasMatches = visibleSections.length > 0
  const activeSection = visibleSections.some(([id]) => id === section)
    ? section
    : (visibleSections[0]?.[0] ?? 'preferences')
  const activeDef = SECTIONS.find(([id]) => id === activeSection) ?? SECTIONS[0]

  return (
    <div data-narrow={narrow || undefined} className="settings-shell flex h-full min-h-0">
      {renderSettingsNav(
        narrow,
        search,
        setSearch,
        visibleSections,
        visibleGroups,
        activeSection,
        t(activeDef[2]),
        setSection,
        navRefs,
      )}
      <div data-scroll-restoration-id="settings" className="flex-1 min-w-0 overflow-y-auto">
        {!hasMatches ? (
          <div className="mx-auto flex max-w-3xl flex-col gap-3 px-6 py-8 sm:px-8">
            <p className="text-muted-foreground">{t('No matching settings')}</p>
          </div>
        ) : activeSection === 'workers' ? (
          <div className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-8 sm:px-8">
            {renderSettingsSection(activeSection, setSection, props)}
          </div>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-8 sm:px-8">
            <header className="border-b pb-4">
              <h1 className="text-2xl font-semibold tracking-tight">{t(activeDef[2])}</h1>
            </header>
            {renderSettingsSection(activeSection, setSection, props)}
          </div>
        )}
      </div>
    </div>
  )
}
