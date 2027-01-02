import { lazy, Suspense, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import type { Account, Bot, Environment } from '@mikka/client'
import { Button, DropdownMenu, Picker } from '@mikka/ui'
import { ChevronDown, GitPullRequest } from 'lucide-react'
import { formatRepositoryLabel } from './EnvironmentDetailDrawer'
import type { Draft } from './Composer'
import type { OpenView } from './controls'
import { loadI18nNamespace } from '@mikka/i18n'
import { ForemanModelPicker, useForemanMenu } from './ModelPicker'

const ComposerConnectorsPill = lazy(() =>
  Promise.all([import('./ComposerConnectorsPill'), loadI18nNamespace('settings-plugins')]).then(([m]) => ({
    default: m.ComposerConnectorsPill,
  })),
)

export type StartProps = {
  scope: string
  account: Account
  environments: Environment[]
  activeFactory?: Bot
  openSettings?: (section: string) => void
  editor: {
    draft: Draft
    update: (patch: Partial<Draft>, completedId?: string) => void
    open: OpenView
  }
}

type Selection = { locked: boolean; change: (patch: Partial<Draft>) => void; draft: Draft }

function DeliveryPicker({ draft, change, locked, repositories }: Selection & { repositories: string[] }) {
  const { t } = useTranslation('threads')
  const options = [
    { id: 'direct', label: t('Automatic') },
    { id: 'pull_request', label: t('Create a pull request') },
    { id: 'report', label: t('Report only') },
  ]
  return (
    <Picker
      label={t('Delivery')}
      value={draft.delivery ?? 'direct'}
      disabled={locked}
      items={options}
      change={(id) => {
        const delivery = id === 'pull_request' || id === 'report' ? id : undefined
        change({
          delivery,
          needsSpec: delivery === 'report' ? undefined : draft.needsSpec,
          repositoryKey:
            draft.repositoryKey ?? (delivery && repositories.length === 1 ? repositories[0] : undefined),
        })
      }}
    >
      {draft.delivery === 'pull_request' && <GitPullRequest />}
      <span className="truncate">{options.find((o) => o.id === (draft.delivery ?? 'direct'))?.label}</span>
      <ChevronDown />
    </Picker>
  )
}

export function threadRepositories(draft: Draft, env?: Environment) {
  const defaults = [...new Set(env?.repositoryKeys.map((key) => key.toLowerCase()))]
  const configurable = env?.configuredRepositoryKeys !== undefined
  const repositories = configurable
    ? [...new Set(env.configuredRepositoryKeys!.map((key) => key.toLowerCase()))]
    : defaults
  const selected = configurable ? (draft.repositoryKeys ?? defaults) : defaults
  const canClear = configurable && defaults.length === 0
  const repositoryKey = draft.repositoryKey
  const repoMissing =
    (configurable && !canClear && !selected.length) ||
    selected.some((key) => !repositories.includes(key)) ||
    (!!repositoryKey && !selected.includes(repositoryKey))
  return { repositories, selected, repositoryKey, repoMissing, canClear, configurable }
}

export function toggleNeedsSpecPatch(
  draft: Pick<Draft, 'needsSpec' | 'repositoryKey'>,
  selected: readonly string[],
) {
  const needsSpec = draft.needsSpec ? undefined : true
  return {
    needsSpec,
    repositoryKey: draft.repositoryKey ?? (needsSpec && selected.length === 1 ? selected[0] : undefined),
  }
}

function RepositoryPicker({
  draft,
  change,
  locked,
  selection,
}: Selection & { selection: ReturnType<typeof threadRepositories> }) {
  const { t } = useTranslation('threads')
  const { repositories, selected, repositoryKey, repoMissing, configurable } = selection
  const required = draft.delivery || draft.needsSpec
  if (repoMissing)
    return (
      <Button
        disabled={locked}
        onClick={() => change({ repositoryKeys: undefined, repositoryKey: undefined })}
      >
        {t('Reset repositories')}
      </Button>
    )
  const primaryOptions = [
    ...(!required ? [{ id: 'default', label: t('Default repository') }] : []),
    ...selected.map((id) => ({ id, label: formatRepositoryLabel(id) })),
  ]
  function choosePrimary(id: string) {
    change({ repositoryKey: id === 'default' ? undefined : id })
  }
  const primary = repositoryKey ?? (required ? '' : 'default')
  const label =
    selected.length === 1
      ? formatRepositoryLabel(selected[0])
      : t('{{count, number}} repositories', { count: selected.length })
  if (!configurable || !repositories.length || (repositories.length === 1 && !selection.canClear))
    return (
      <Picker
        label={t('Repository')}
        value={primary}
        disabled={locked || !repositories.length}
        items={primaryOptions}
        change={choosePrimary}
      >
        <span className="truncate">
          {!repositories.length
            ? t('Repository unavailable')
            : required && !repositoryKey
              ? t('Repository')
              : repositoryKey
                ? formatRepositoryLabel(repositoryKey)
                : configurable
                  ? label
                  : t('Default repository')}
        </span>
        <ChevronDown />
      </Picker>
    )
  return (
    <DropdownMenu
      label={t('Repository') + ' · ' + label}
      align="end"
      variant="outline"
      disabled={locked}
      items={[
        {
          kind: 'submenu',
          id: 'primary',
          disabled: !selected.length,
          label: repositoryKey
            ? t('Primary repository') + ' · ' + formatRepositoryLabel(repositoryKey)
            : t('Primary repository'),
          items: [
            {
              kind: 'radio-group',
              id: 'target',
              value: primary,
              items: primaryOptions,
              onValueChange: choosePrimary,
            },
          ],
        },
        { kind: 'separator', id: 'separator' },
        ...repositories.map((id) => ({
          kind: 'checkbox' as const,
          id,
          checked: selected.includes(id),
          disabled: !selection.canClear && selected.length === 1 && selected.includes(id),
          label: <span title={id}>{formatRepositoryLabel(id)}</span>,
          onCheckedChange: (checked: boolean) => {
            const next = repositories.filter((key) => (key === id ? checked : selected.includes(key)))
            change({
              repositoryKeys: next,
              repositoryKey: repositoryKey === id ? undefined : repositoryKey,
            })
          },
        })),
      ]}
    >
      <span className="truncate">{label}</span>
      <ChevronDown />
    </DropdownMenu>
  )
}

// Freeze only the selected Foreman model once the owner starts writing.
// The Blueprint supplies each execution role and its machine after triage.
export function useDraftDefaults(
  { draft, update }: Pick<StartProps['editor'], 'draft' | 'update'>,
  model?: Draft['foremanModel'],
) {
  useEffect(() => {
    if (
      !draft.submissionId &&
      !draft.pendingStart &&
      (draft.text || draft.image) &&
      !draft.foremanModel &&
      model
    )
      update({ foremanModel: model })
  }, [draft, update, model])
}

export function useThreadPickers(
  props: StartProps,
  locked: boolean,
  change: Selection['change'],
  error: unknown,
) {
  const { t } = useTranslation('threads')
  const {
    activeFactory,
    environments,
    editor: { draft },
  } = props
  const menu = useForemanMenu(props.scope, props.account.workspace.id, activeFactory?.id, {
    choice: draft.foremanModel,
    expectedUnavailableDeviceId: draft.expectedUnavailableDeviceId,
    error,
  })
  useDraftDefaults(props.editor, menu.picked)
  const env = environments.find((e) => e.id === draft.environmentId)
  const selection = threadRepositories(draft, env)
  const { repositories, selected, repositoryKey, repoMissing, configurable } = selection
  const requiresRepository = !!(draft.delivery || draft.needsSpec)
  const needsRepo = requiresRepository && !repositoryKey
  const noRepositories = requiresRepository && repositories.length === 0
  return {
    foremanModel: menu.picked,
    repositoryKey,
    repositoryKeys: env ? (configurable ? selected : undefined) : draft.repositoryKeys,
    supportsRepositorySelection: configurable,
    ready: menu.ready && (!draft.environmentId || !!env) && !repoMissing && !needsRepo,
    context: (
      <>
        <Suspense fallback={null}>
          <ComposerConnectorsPill
            scope={props.scope}
            workspaceId={props.account.workspace.id}
            disabled={locked}
            openSettings={props.openSettings}
          />
        </Suspense>
        {(repositories.length > 0 || requiresRepository || repoMissing) && (
          <>
            <DeliveryPicker draft={draft} locked={locked} change={change} repositories={selected} />
            {draft.delivery !== 'report' && (
              <Button
                aria-pressed={!!draft.needsSpec}
                disabled={locked}
                onClick={() => change(toggleNeedsSpecPatch(draft, selected))}
              >
                {draft.needsSpec ? '✓ ' : ''}
                {t('Approve plan first')}
              </Button>
            )}
            <div className="ml-auto max-w-full">
              <RepositoryPicker draft={draft} change={change} locked={locked} selection={selection} />
            </div>
          </>
        )}
      </>
    ),
    model: activeFactory && (
      <ForemanModelPicker
        botId={activeFactory.id}
        scope={props.scope}
        menu={menu}
        disabled={locked}
        choice={draft.foremanModel}
        change={(foremanModel, field) =>
          change({
            foremanModel,
            ...(field === 'model' && { expectedUnavailableDeviceId: menu.unavailableDeviceId }),
          })
        }
      />
    ),
    notices: (
      <>
        {menu.notice}
        {draft.environmentId && !env ? (
          <p role="status">{t('Environment unavailable')}</p>
        ) : noRepositories ? (
          <p role="status">{t('Choose a factory with a repository.')}</p>
        ) : repoMissing ? (
          <p role="status">{t('Choose another repository before sending.')}</p>
        ) : (
          needsRepo && (
            <p role="status">
              {configurable && selected.length > 0 && (repositories.length > 1 || selection.canClear)
                ? t('Choose a primary repository.')
                : t('Choose a repository for this task.')}
            </p>
          )
        )}
      </>
    ),
  }
}
