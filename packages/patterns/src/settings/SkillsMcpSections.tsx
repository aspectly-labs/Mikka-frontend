import type {
  Bot,
  Environment,
  InstalledSkill,
  McpServer,
  SkillSearchResult,
  WorkspaceMcpServer,
} from '@mikka/client'
import { Button, Input, Picker } from '@mikka/ui'
import { ChevronDown, Search, Wrench } from 'lucide-react'
import { Notice } from '../controls'
import { Block, CardList, Field, Row, type SettingsT } from './shared'

type MutationLike<T> = { isPending: boolean; mutate: (arg: T) => void }
type QueryLike<T> = {
  data: T | undefined
  error: unknown
  isPending: boolean
  isError: boolean
  refetch: () => unknown
}

export function renderInstalledSkills(
  t: SettingsT,
  skills: InstalledSkill[],
  isPending: boolean,
  toggleSkill: MutationLike<{ id: string; enabled: boolean }>,
  removeSkill: MutationLike<string>,
) {
  return (
    <Block title={t('Installed skills · {{count, number}}', { count: skills.length })}>
      {isPending && <p role="status">{t('Loading skills…')}</p>}
      <CardList>
        {!isPending && !skills.length && (
          <p className="p-4 text-xs text-muted-foreground">{t('No matching skills')}</p>
        )}
        {skills.map((skill) => (
          <Row key={skill.id} title={skill.name} meta={skill.source + ' · ' + skill.slug}>
            <Button
              variant="outline"
              aria-pressed={skill.enabled}
              disabled={toggleSkill.isPending}
              onClick={() => toggleSkill.mutate({ id: skill.id, enabled: !skill.enabled })}
            >
              {skill.enabled ? t('Enabled') : t('Disabled')}
            </Button>
            <Button disabled={removeSkill.isPending} onClick={() => removeSkill.mutate(skill.id)}>
              {t('Remove')}
            </Button>
          </Row>
        ))}
      </CardList>
    </Block>
  )
}

export function renderSkillsCatalog(
  t: SettingsT,
  catalogSearch: string,
  onCatalogSearch: (value: string) => void,
  catalog: QueryLike<{ data: SkillSearchResult[] }>,
  installedKeys: Set<string>,
  installSkill: MutationLike<{ source: string; slug: string }>,
) {
  const items = catalog.data?.data
  return (
    <Block
      title={t('Skills catalog')}
      action={
        <div className="flex items-center gap-2">
          <Search aria-hidden="true" />
          <Input
            type="search"
            aria-label={t('Search skills catalog')}
            placeholder={t('Type 2+ chars to search…')}
            maxLength={80}
            value={catalogSearch}
            onChange={(e) => onCatalogSearch(e.currentTarget.value)}
          />
        </div>
      }
    >
      <Notice error={catalog.error} retry={catalog.refetch} />
      {catalog.isPending && <p role="status">{t('Searching skills catalog…')}</p>}
      {items && (
        <CardList>
          {!items.length && (
            <p className="p-4 text-xs text-muted-foreground">{t('No matching skills in catalog')}</p>
          )}
          {items.slice(0, 6).map((item) => {
            const installed = installedKeys.has(item.source + '/' + item.slug)
            return (
              <Row
                key={item.id}
                title={item.name}
                meta={item.source + ' · ' + t('{{count, number}} installs', { count: item.installs })}
              >
                <Button
                  variant="outline"
                  disabled={installed || installSkill.isPending}
                  onClick={() => installSkill.mutate({ source: item.source, slug: item.slug })}
                >
                  {installed ? t('Installed') : t('Install')}
                </Button>
              </Row>
            )
          })}
        </CardList>
      )}
    </Block>
  )
}

export function renderMcpServers(
  t: SettingsT,
  personalPending: boolean,
  personalServers: McpServer[],
  workspaceServers: WorkspaceMcpServer[],
  toggleMcp: MutationLike<{ id: string; enabled: boolean; revision: number }>,
  toggleWsMcp: MutationLike<{ id: string; enabled: boolean; revision: number }>,
  removePending: boolean,
  onRequestRemove: (target: { id: string; name: string }) => void,
) {
  return (
    <Block
      title={t('MCP servers · {{count, number}}', {
        count: personalServers.length + workspaceServers.length,
      })}
    >
      <CardList>
        {!personalPending && !personalServers.length && !workspaceServers.length && (
          <p className="p-4 text-xs text-muted-foreground">{t('No MCP servers')}</p>
        )}
        {workspaceServers.map((srv) => (
          <Row
            key={srv.id}
            title={
              <span className="inline-flex items-center gap-2">
                <Wrench aria-hidden="true" />
                <span>{srv.name + ' · ' + t('Workspace', { ns: 'personal' })}</span>
              </span>
            }
            meta={srv.url + ' · ' + t('{{count, number}} tools', { count: srv.toolCount })}
          >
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
          </Row>
        ))}
        {personalServers.map((srv) => (
          <Row
            key={srv.id}
            title={
              <span className="inline-flex items-center gap-2">
                <Wrench aria-hidden="true" />
                <span>{srv.name}</span>
              </span>
            }
            meta={(srv.url ?? t('Local command')) + ' · ' + srv.transport.toUpperCase()}
          >
            <Button
              variant="outline"
              aria-pressed={srv.enabled}
              disabled={toggleMcp.isPending}
              onClick={() => toggleMcp.mutate({ id: srv.id, enabled: !srv.enabled, revision: srv.revision })}
            >
              {srv.enabled ? t('Enabled') : t('Disabled')}
            </Button>
            <Button disabled={removePending} onClick={() => onRequestRemove({ id: srv.id, name: srv.name })}>
              {t('Delete')}
            </Button>
          </Row>
        ))}
      </CardList>
    </Block>
  )
}

function renderBotEnvMcpBindings(
  t: SettingsT,
  activeBotEnv: Environment,
  environments: Environment[],
  personalServers: McpServer[],
  hydratedEnvByServer: Map<string, string[]>,
  mcpConnsPending: boolean,
  mcpConnsError: boolean,
  bindEnvMcp: MutationLike<{ serverId: string; environmentIds: string[] }>,
) {
  const wsEnvIds = new Set(environments.map((e) => e.id))
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground">
        {t('Environment: {{name}} · Select personal MCP servers', {
          name: activeBotEnv.name,
        })}
      </p>
      {mcpConnsPending ? (
        <p role="status" className="text-xs text-muted-foreground">
          {t('Loading environment bindings…')}
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {personalServers.map((srv) => {
            const rawEnvIds = hydratedEnvByServer.get(srv.id)
            const ready = rawEnvIds !== undefined && !mcpConnsError
            const wsBoundIds = (rawEnvIds ?? []).filter((id) => wsEnvIds.has(id))
            const bound = wsBoundIds.includes(activeBotEnv.id)
            const nextIds = bound
              ? wsBoundIds.filter((id) => id !== activeBotEnv.id)
              : [...wsBoundIds, activeBotEnv.id]
            return (
              <Button
                key={srv.id}
                variant="outline"
                aria-pressed={bound}
                disabled={!ready || bindEnvMcp.isPending}
                onClick={() => bindEnvMcp.mutate({ serverId: srv.id, environmentIds: nextIds })}
              >
                {srv.name + ' · ' + (bound ? t('Assigned') : t('Unassigned'))}
              </Button>
            )
          })}
          {!personalServers.length && (
            <span className="text-xs text-muted-foreground">{t('Add a personal MCP server first')}</span>
          )}
        </div>
      )}
    </div>
  )
}

export function renderBotMcpInstructions(
  t: SettingsT,
  bots: Bot[],
  activeBot: Bot,
  activeBotEnv: Environment | undefined,
  environments: Environment[],
  personalServers: McpServer[],
  hydratedEnvByServer: Map<string, string[]>,
  mcpConnsPending: boolean,
  mcpConnsError: boolean,
  bindEnvMcp: MutationLike<{ serverId: string; environmentIds: string[] }>,
  currentInstructions: string,
  saveInst: MutationLike<string>,
  onSelectBot: (id: string) => void,
  onInstructionsChange: (value: string) => void,
) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium">{t('MCP bindings and Bot instructions')}</h2>
        <Picker
          label={t('Select Bot')}
          value={activeBot.id}
          items={bots.map((b) => ({ id: b.id, label: b.name }))}
          change={onSelectBot}
        >
          <span className="truncate">{activeBot.name}</span>
          <ChevronDown />
        </Picker>
      </div>
      {activeBotEnv ? (
        renderBotEnvMcpBindings(
          t,
          activeBotEnv,
          environments,
          personalServers,
          hydratedEnvByServer,
          mcpConnsPending,
          mcpConnsError,
          bindEnvMcp,
        )
      ) : (
        <p className="text-xs text-muted-foreground">
          {t('Bind a cloud environment to assign MCP servers.')}
        </p>
      )}
      <form
        className="flex flex-col gap-2 pt-2 border-t"
        onSubmit={(event) => {
          event.preventDefault()
          if (!saveInst.isPending) saveInst.mutate(currentInstructions)
        }}
      >
        <Field label={t('Bot instructions')}>
          <Input
            name="botInstructions"
            maxLength={2000}
            placeholder={t('e.g. prioritize security audit skills and checks')}
            value={currentInstructions}
            onChange={(e) => onInstructionsChange(e.currentTarget.value)}
          />
        </Field>
        <div className="flex justify-end">
          <Button type="submit" variant="outline" disabled={saveInst.isPending}>
            {t('Save instructions')}
          </Button>
        </div>
      </form>
    </div>
  )
}
