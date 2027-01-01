import type { InstalledSkill, McpServer, SkillSearchResult, WorkspaceMcpServerFull } from '@mikka/client'
import { Button, Input } from '@mikka/ui'
import { Check, Compass, Plus, Search, Sparkles } from 'lucide-react'
import { Notice } from '../controls'
import { Block, EmptyStateCard, IconTile, SettingsSkeleton, StatusPill, type SettingsT } from './shared'

export { renderMcpServers } from './McpServersSection'

export function filterSkillsAndMcp(
  query: string,
  allSkills: InstalledSkill[],
  personalServers: McpServer[],
  workspaceServers: WorkspaceMcpServerFull[],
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
    installedSkillKeys: new Set(allSkills.map((s) => s.source + '/' + s.slug)),
    installedMcpUrls: new Set(personalServers.map((s) => s.url).filter((u): u is string => Boolean(u))),
  }
}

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
  hasFilter: boolean,
  onClearFilter: () => void,
  onCreateSkill: () => void,
  toggleSkill: MutationLike<{ id: string; enabled: boolean }>,
  removeSkill: MutationLike<string>,
) {
  return (
    <Block
      title={t('Installed skills · {{count, number}}', { count: skills.length })}
      action={
        <Button variant="outline" onClick={onCreateSkill}>
          <Plus />
          {t('Create skill')}
        </Button>
      }
    >
      {isPending ? (
        <SettingsSkeleton label={t('Loading skills and MCP')} variant="cards" count={2} />
      ) : !skills.length ? (
        <EmptyStateCard
          icon={<Sparkles />}
          title={t('No matching skills')}
          action={
            hasFilter ? (
              <Button variant="outline" onClick={onClearFilter}>
                {t('Clear search')}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div data-slot="installed-skills-grid" className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {skills.map((skill) => (
            <article
              key={skill.id}
              data-slot="skill-card"
              className="flex flex-col justify-between gap-3 rounded-xl border bg-card p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-3">
                  <IconTile tone={skill.enabled ? 'success' : 'neutral'}>
                    <Sparkles />
                  </IconTile>
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="font-medium text-foreground wrap-anywhere">{skill.name}</span>
                    <span className="text-xs text-muted-foreground wrap-anywhere">
                      {skill.source + ' · ' + skill.slug}
                    </span>
                  </div>
                </div>
                <StatusPill tone={skill.enabled ? 'success' : 'neutral'} dot>
                  {skill.sourceKind}
                </StatusPill>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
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
              </div>
            </article>
          ))}
        </div>
      )}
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
      {catalog.isPending && (
        <SettingsSkeleton label={t('Loading skills catalog')} variant="cards" count={2} />
      )}
      {items &&
        (!items.length ? (
          <EmptyStateCard icon={<Compass />} title={t('No matching skills in catalog')} />
        ) : (
          <div data-slot="catalog-skills-grid" className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {items.slice(0, 6).map((item) => {
              const installed = installedKeys.has(item.source + '/' + item.slug)
              return (
                <article
                  key={item.id}
                  data-slot="catalog-skill-card"
                  className="flex flex-col justify-between gap-3 rounded-xl border bg-card p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <IconTile tone={installed ? 'success' : 'working'}>
                        <Compass />
                      </IconTile>
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="font-medium text-foreground wrap-anywhere">{item.name}</span>
                        <span className="text-xs text-muted-foreground wrap-anywhere">{item.source}</span>
                      </div>
                    </div>
                    <StatusPill tone="neutral">
                      {t('{{count, number}} installs', { count: item.installs })}
                    </StatusPill>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                    <code className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                      {item.slug}
                    </code>
                    <Button
                      variant="outline"
                      disabled={installed || installSkill.isPending}
                      onClick={() => installSkill.mutate({ source: item.source, slug: item.slug })}
                    >
                      {installed && <Check />}
                      {installed ? t('Installed') : t('Install')}
                    </Button>
                  </div>
                </article>
              )
            })}
          </div>
        ))}
    </Block>
  )
}
