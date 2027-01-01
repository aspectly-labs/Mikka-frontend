import { lazy, Suspense, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import type { Account, Bot, Environment } from '@mikka/client'
import { Button, Picker } from '@mikka/ui'
import { ChevronDown, GitPullRequest } from 'lucide-react'
import { formatRepositoryLabel } from './EnvironmentDetailDrawer'
import type { Draft } from './Composer'
import type { OpenView } from './controls'
import { ForemanModelPicker, useForemanMenu } from './ModelPicker'

const ComposerConnectorsPill = lazy(() =>
  import('./ComposerConnectorsPill').then((m) => ({ default: m.ComposerConnectorsPill })),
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
  const repoMissing = !!draft.repositoryKey && !env?.repositoryKeys.includes(draft.repositoryKey)
  const repositories = env?.repositoryKeys ?? []
  const repositoryKey = draft.repositoryKey
  const requiresRepository = !!(draft.delivery || draft.needsSpec)
  const needsRepo = requiresRepository && !repositoryKey
  const noRepositories = requiresRepository && repositories.length === 0
  return {
    foremanModel: menu.picked,
    repositoryKey,
    ready: menu.ready && (!draft.environmentId || !!env) && !repoMissing && !needsRepo,
    context: (
      <>
        <Suspense fallback={null}>
          <ComposerConnectorsPill
            scope={props.scope}
            workspaceId={props.account.workspace.id}
            environmentId={draft.environmentId ?? activeFactory?.environmentId ?? undefined}
            disabled={locked}
            openSettings={props.openSettings}
          />
        </Suspense>
        {(repositories.length > 0 || requiresRepository || repoMissing) && (
          <>
            <DeliveryPicker draft={draft} locked={locked} change={change} repositories={repositories} />
            {draft.delivery !== 'report' && (
              <Button
                aria-pressed={!!draft.needsSpec}
                disabled={locked}
                onClick={() =>
                  change({
                    needsSpec: draft.needsSpec ? undefined : true,
                    repositoryKey: repositoryKey ?? (repositories.length === 1 ? repositories[0] : undefined),
                  })
                }
              >
                {draft.needsSpec ? '✓ ' : ''}
                {t('Approve plan first')}
              </Button>
            )}
            <div className="ml-auto max-w-full">
              <Picker
                label={t('Repository')}
                value={repositoryKey ?? 'default'}
                disabled={locked || noRepositories}
                items={[
                  ...(!requiresRepository ? [{ id: 'default', label: t('Default repository') }] : []),
                  ...repositories.map((id) => ({ id, label: formatRepositoryLabel(id) })),
                ]}
                change={(id) => change({ repositoryKey: id === 'default' ? undefined : id })}
              >
                <span className="truncate">
                  {repoMissing
                    ? t('Repository unavailable')
                    : repositoryKey
                      ? formatRepositoryLabel(repositoryKey)
                      : needsRepo
                        ? t('Repository')
                        : t('Default repository')}
                </span>
                <ChevronDown />
              </Picker>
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
        ) : needsRepo ? (
          <p role="status">{t('Choose a repository for this task.')}</p>
        ) : (
          repoMissing && <p role="status">{t('Choose another repository before sending.')}</p>
        )}
      </>
    ),
  }
}
