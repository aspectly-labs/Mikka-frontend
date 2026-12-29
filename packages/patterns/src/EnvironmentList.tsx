import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import type { Environment } from '@mikka/client'
import { Button, Input } from '@mikka/ui'
import { Folder, Plus, SlidersHorizontal } from 'lucide-react'
import {
  canSaveInstructions,
  countInstructionChars,
  DEFAULT_INSTRUCTIONS_MAX_CHARS,
  EnvironmentDetailDrawer,
  formatRepositoryLabel,
  formatSnapshotTimestamp,
  isInstructionsDirty,
  SNAPSHOT_TEMPLATE_OPTIONS,
  snapshotStateLabel,
  StatusPill,
} from './EnvironmentDetailDrawer'

export {
  canSaveInstructions,
  countInstructionChars,
  DEFAULT_INSTRUCTIONS_MAX_CHARS,
  formatRepositoryLabel,
  formatSnapshotTimestamp,
  isInstructionsDirty,
  SNAPSHOT_TEMPLATE_OPTIONS,
  snapshotStateLabel,
}

export function filterEnvironments(environments: Environment[], query: string) {
  const normalized = query.trim().toLowerCase()
  if (!normalized) return environments
  return environments.filter(
    (env) =>
      env.name.toLowerCase().includes(normalized) ||
      env.repositoryKeys.some(
        (repo) =>
          repo.toLowerCase().includes(normalized) ||
          formatRepositoryLabel(repo).toLowerCase().includes(normalized),
      ),
  )
}

function EnvironmentCard({
  env,
  onStartThread,
  onConfigure,
}: {
  env: Environment
  onStartThread?: (environmentId: string) => void
  onConfigure: () => void
}) {
  const { t } = useTranslation('planning')
  return (
    <article
      data-slot="environment-card"
      className="flex flex-col gap-3 rounded-xl border bg-card p-4 text-card-foreground"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span
            aria-hidden="true"
            className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-background text-muted-foreground"
          >
            <Folder aria-hidden="true" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <h3 className="text-sm font-semibold text-foreground wrap-anywhere">{env.name}</h3>
            <p className="text-xs text-muted-foreground">
              {env.repositoryKeys.length
                ? t('{{count, number}} linked repos', { count: env.repositoryKeys.length })
                : t('No linked repositories')}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {onStartThread && (
            <Button
              variant="outline"
              title={t('New thread in {{name}}', { name: env.name })}
              onClick={() => onStartThread(env.id)}
            >
              <Plus aria-hidden="true" />
              {t('New thread', { ns: 'shell' })}
            </Button>
          )}
          <Button variant="outline" title={t('Configure {{name}}', { name: env.name })} onClick={onConfigure}>
            <SlidersHorizontal aria-hidden="true" />
            {t('Configure')}
          </Button>
        </div>
      </div>
      {env.repositoryKeys.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {env.repositoryKeys.map((repoKey) => (
            <span
              key={repoKey}
              data-slot="environment-repo-badge"
              className="inline-flex max-w-full items-center rounded-md border bg-background px-2 py-0.5 font-mono text-xs text-foreground"
            >
              <span className="truncate">{formatRepositoryLabel(repoKey)}</span>
            </span>
          ))}
        </div>
      )}
    </article>
  )
}

export function EnvironmentList({
  environments,
  create,
  scope,
  workspaceId,
  onStartThread,
}: {
  environments: Environment[]
  create: () => void
  scope: string
  workspaceId: string
  onStartThread?: (environmentId: string) => void
}) {
  const { t } = useTranslation('planning')
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const visible = filterEnvironments(environments, search)
  const hasFilter = Boolean(search.trim())
  const selectedEnv = selectedId ? (environments.find((env) => env.id === selectedId) ?? null) : null

  return (
    <section data-slot="environment-list" className="flex flex-col gap-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="text-xl font-semibold text-foreground">{t('Workspace environments')}</h2>
          <StatusPill slot="environment-count" tone="muted" label={String(environments.length)} />
        </div>
        <Button variant="outline" onClick={create}>
          <Plus aria-hidden="true" />
          {t('New environment', { ns: 'threads' })}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 basis-48">
          <Input
            type="search"
            aria-label={t('Search environments')}
            placeholder={t('Search environments or repos…')}
            maxLength={120}
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
          />
        </div>
        {hasFilter && (
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {t('Showing {{shown, number}} / {{total, number}}', {
              shown: visible.length,
              total: environments.length,
            })}
          </span>
        )}
      </div>
      {!environments.length ? (
        <div data-slot="environment-empty" className="flex flex-col gap-1 rounded-xl border bg-card p-4">
          <p className="text-sm font-medium text-foreground">{t('No environments')}</p>
          <p className="text-xs text-muted-foreground">
            {t('Create an environment for repos, instructions, and snapshots.')}
          </p>
        </div>
      ) : !visible.length ? (
        <div
          data-slot="environment-empty"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4"
        >
          <p className="text-sm text-muted-foreground">{t('No matching environments')}</p>
          <Button variant="outline" onClick={() => setSearch('')}>
            {t('Clear filters')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {visible.map((env) => (
            <EnvironmentCard
              key={env.id}
              env={env}
              onStartThread={onStartThread}
              onConfigure={() => setSelectedId(env.id)}
            />
          ))}
        </div>
      )}
      {selectedEnv && (
        <EnvironmentDetailDrawer
          key={selectedEnv.id}
          environment={selectedEnv}
          scope={scope}
          workspaceId={workspaceId}
          close={() => setSelectedId(null)}
        />
      )}
    </section>
  )
}
