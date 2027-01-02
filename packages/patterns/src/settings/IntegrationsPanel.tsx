import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { loadI18nNamespace } from '@mikka/i18n'
import { useSearch } from '@tanstack/react-router'
import { skipToken, useMutation, useQuery, useQueryClient, type UseQueryOptions } from '@tanstack/react-query'
import { api, isDesktop, openDesktopIntegration, type LinearStatus } from '@mikka/client'
import { Button, Input, SegmentedControl } from '@mikka/ui'
import { Search } from 'lucide-react'
import { Notice } from '../controls'
import {
  GitHubIntentCard,
  IntegrationCard,
  renderGitHubCard,
  renderIntegrationLinks,
  renderLinearCard,
  renderSlackCard,
} from './IntegrationCards'
import { EmptyStateCard, renderConfirmModal, useAction } from './shared'

const ComposioStoreSection = lazy(() =>
  Promise.all([import('./ComposioStoreSection'), loadI18nNamespace('settings-plugins')]).then(([m]) => ({
    default: m.ComposioStoreSection,
  })),
)

export type IntegrationId = 'github' | 'slack' | 'linear'
export type IntegrationCategory = 'all' | 'code_issues' | 'messaging' | 'connected'

export type IntegrationDirectoryItem = {
  id: IntegrationId
  name: string
  category: 'code_issues' | 'messaging'
  description: string
  connected: boolean
  keywords: string
}

export function filterIntegrations(
  items: readonly IntegrationDirectoryItem[],
  category: IntegrationCategory,
  query: string,
): IntegrationDirectoryItem[] {
  const needle = query.trim().toLowerCase()
  return items.filter((item) => {
    if (category === 'connected' && !item.connected) return false
    if (category !== 'all' && category !== 'connected' && item.category !== category) return false
    if (!needle) return true
    return (item.name + ' ' + item.description + ' ' + item.keywords).toLowerCase().includes(needle)
  })
}

// TanStack keeps the last successful payload on a failed refetch and on disabled
// observers. Cards, filters and actions must all use the same current read.
function useIntegrationStatus<T>(options: UseQueryOptions<T>) {
  const query = useQuery(options)
  return {
    data: query.isEnabled && query.isSuccess ? query.data : undefined,
    isPending: query.isEnabled && query.isPending,
    error: query.isEnabled ? query.error : null,
    refetch: query.refetch,
  }
}

function renderReadError(name: string, read: { error: unknown; refetch: () => unknown }) {
  return read.error ? (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="font-medium">{name}</span>
      <Notice error={read.error} retry={() => void read.refetch()} />
    </div>
  ) : null
}

type LinearHandoff = Awaited<ReturnType<typeof api.connectLinear>> & { before: LinearStatus | undefined }

export function linearHandoffEnded({ before, authAttemptId }: LinearHandoff, status?: LinearStatus) {
  if (!status?.enabled || (status.state === 'connected' && status.authAttemptId === authAttemptId))
    return true
  // Exchange removes pending grants before saving the new connection. An unchanged receipt is not completion.
  return (
    status.pendingReauth === false &&
    (status.state !== before?.state || status.authAttemptId !== before?.authAttemptId)
  )
}

function useIntegrationsController(
  scope: string,
  workspaceId: string,
  token: string | null,
  hasIntent: boolean,
  onSlackDone: (intent: string, uninstalled: boolean) => void,
) {
  const client = useQueryClient()
  const browser = useMutation({
    mutationFn: (app: 'github' | 'slack') => openDesktopIntegration(app, workspaceId, token),
  })
  const ghKey = [scope, 'github']
  const slackKey = [scope, 'slack']
  const linearKey = [scope, 'linear']

  const intent = useIntegrationStatus({
    queryKey: [scope, 'githubIntent', token],
    queryFn: token ? ({ signal }) => api.githubIntent(token, signal) : skipToken,
    gcTime: 0,
  })
  const github = useIntegrationStatus({
    queryKey: ghKey,
    queryFn: ({ signal }) => api.githubConnection(signal),
    enabled: !token && !hasIntent,
  })
  const slack = useIntegrationStatus({
    queryKey: slackKey,
    queryFn: ({ signal }) => api.slackConnection(workspaceId, signal),
  })
  const linear = useIntegrationStatus({
    queryKey: linearKey,
    queryFn: ({ signal }) => api.linearStatus(signal),
  })

  const ghConnect = useAction(
    () => 'github:connect',
    (_, key) => api.githubHandoff(key),
    undefined,
    (address) => {
      if (client.getQueryState(ghKey)?.status === 'success') location.assign(address)
    },
  )
  const disconnectGh = useAction(
    ({ accountId }: { viewerId: string; accountId: string }) => 'gh:disc:' + accountId,
    ({ viewerId, accountId }, key) => api.disconnectGithub(viewerId, accountId, key),
    [ghKey],
  )
  const slackMut = useAction(
    (op: 'connect' | 'unlink' | 'uninstall') => 'slack:' + op,
    (operation, key) => api.slackAction({ operation, workspaceId, viewerId: slack.data!.viewerId }, key),
    [slackKey],
    (data, operation) => onSlackDone(data.intent ?? '', operation === 'uninstall'),
  )
  const [linearHandoff, setLinearHandoff] = useState<LinearHandoff>()
  const linearConnect = useAction(
    () => 'linear:connect',
    async (_, key) => ({ before: linear.data, ...(await api.connectLinear(key)) }),
    undefined,
    (data) => setLinearHandoff(data),
  )
  const linearDisconnect = useAction(
    () => 'linear:disconnect',
    (_, key) => api.disconnectLinear(key),
    [linearKey],
    () => setLinearHandoff(undefined),
  )
  if (linearHandoff && linearHandoffEnded(linearHandoff, linear.data)) setLinearHandoff(undefined)
  return {
    linearUrl: linearHandoff?.url ?? '',
    browser,
    handoff: isDesktop() ? browser : undefined,
    github,
    intent,
    slack,
    linear,
    ghConnect,
    disconnectGh,
    slackMut,
    linearConnect,
    linearDisconnect,
  }
}

function IntegrationsFilterBar({
  t,
  query,
  category,
  onQueryChange,
  onCategoryChange,
}: {
  t: ReturnType<typeof useTranslation<'settings'>>['t']
  query: string
  category: IntegrationCategory
  onQueryChange: (value: string) => void
  onCategoryChange: (value: IntegrationCategory) => void
}) {
  return (
    <div className="settings-sticky">
      <div className="settings-sticky-bar flex flex-col gap-2.5 bg-background/95 py-2 backdrop-blur-sm">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="max-w-full overflow-x-auto">
            <SegmentedControl
              label={t('Integration category')}
              value={category}
              onValueChange={(next) => onCategoryChange(next as IntegrationCategory)}
              options={[
                { value: 'all', label: t('All') },
                { value: 'code_issues', label: t('Code & Issues') },
                { value: 'messaging', label: t('Messaging') },
                { value: 'connected', label: t('Connected') },
              ]}
            />
          </div>
          <div className="w-full sm:w-64">
            <Input
              type="search"
              aria-label={t('Filter integrations')}
              placeholder={t('Search integrations…')}
              maxLength={80}
              value={query}
              onChange={(event) => onQueryChange(event.currentTarget.value)}
            />
          </div>
        </div>
      </div>
    </div>
  )
}

function buildDirectoryItems(
  t: ReturnType<typeof useTranslation<'settings'>>['t'],
  ctrl: ReturnType<typeof useIntegrationsController>,
): IntegrationDirectoryItem[] {
  return [
    {
      id: 'github',
      name: 'GitHub',
      category: 'code_issues',
      description: t('Sync repositories, branches, and pull requests'),
      connected: Boolean(ctrl.github.data?.connected),
      keywords: 'git repo pull request code ' + (ctrl.github.data?.login ?? ''),
    },
    {
      id: 'linear',
      name: 'Linear',
      category: 'code_issues',
      description: t('Sync issues and status updates via OAuth'),
      connected: Boolean(ctrl.linear.data?.enabled && ctrl.linear.data.state === 'connected'),
      keywords: 'issues tasks oauth tracker',
    },
    {
      id: 'slack',
      name: 'Slack',
      category: 'messaging',
      description: t('Receive alerts and start threads from channels'),
      connected: Boolean(ctrl.slack.data?.installation?.connected),
      keywords: 'chat channels notifications ' + (ctrl.slack.data?.installation?.teamName ?? ''),
    },
  ]
}

const SECTION_ORDER: readonly { id: 'code_issues' | 'messaging'; labelKey: 'Code & Issues' | 'Messaging' }[] =
  [
    { id: 'code_issues', labelKey: 'Code & Issues' },
    { id: 'messaging', labelKey: 'Messaging' },
  ]

function IntegrationsGrid({
  t,
  visible,
  token,
  hasIntent,
  email,
  workspaceId,
  outcome,
  ctrl,
  onConfirmSlackUninstall,
}: {
  t: ReturnType<typeof useTranslation<'settings'>>['t']
  visible: IntegrationDirectoryItem[]
  token: string | null
  hasIntent: boolean
  email: string
  workspaceId: string
  outcome: string | undefined
  ctrl: ReturnType<typeof useIntegrationsController>
  onConfirmSlackUninstall: (open: boolean) => void
}) {
  const sections = SECTION_ORDER.map((sec) => ({
    id: sec.id,
    title: t(sec.labelKey),
    items: visible.filter((item) => item.category === sec.id),
  })).filter((sec) => sec.items.length > 0)

  return (
    <div data-slot="integrations-directory" className="flex flex-col gap-7 pt-1">
      {sections.map((section) => (
        <section key={section.id} data-slot="integrations-section" className="flex flex-col gap-3">
          <h2 className="text-sm font-medium text-balance text-foreground">{section.title}</h2>
          <div data-slot="integrations-grid" className="grid grid-cols-1 gap-x-8 gap-y-1 md:grid-cols-2">
            {section.items.map((item) =>
              item.id === 'github' ? (
                <div key="github" className="flex flex-col">
                  {token ? (
                    <GitHubIntentCard
                      token={token}
                      email={email}
                      handoff={ctrl.handoff}
                      intent={ctrl.intent.data}
                      pending={ctrl.intent.isPending}
                    />
                  ) : !hasIntent ? (
                    renderGitHubCard(
                      t,
                      workspaceId,
                      ctrl.github,
                      ctrl.ghConnect,
                      ctrl.disconnectGh,
                      ctrl.handoff,
                    )
                  ) : (
                    <IntegrationCard
                      brand="github"
                      tileTone="neutral"
                      statusTone="attention"
                      statusLabel={t('Unavailable')}
                      description={t('Sync repositories, branches, and pull requests')}
                      meta={null}
                    />
                  )}
                </div>
              ) : item.id === 'slack' ? (
                <div key="slack" className="flex flex-col">
                  {renderSlackCard(
                    t,
                    ctrl.slack,
                    ctrl.slackMut,
                    onConfirmSlackUninstall,
                    ctrl.handoff,
                    outcome,
                  )}
                </div>
              ) : (
                <div key="linear" className="flex flex-col">
                  {renderLinearCard(t, ctrl.linear, ctrl.linearConnect, ctrl.linearDisconnect)}
                </div>
              ),
            )}
          </div>
        </section>
      ))}
    </div>
  )
}

export function IntegrationsPanel({
  scope,
  workspaceId,
  email,
}: {
  scope: string
  workspaceId: string
  email: string
}) {
  const { t } = useTranslation('settings')
  const search = useSearch({ strict: false }) as { app?: string; installation?: string }
  const outcome = search.app === 'slack' ? search.installation : undefined
  const { token, failed, hasIntent } = api.githubReturn(location.search)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<IntegrationCategory>('all')
  const [slackIntent, setSlackIntent] = useState('')
  const [confirmSlackUninstall, setConfirmSlackUninstall] = useState(false)

  const ctrl = useIntegrationsController(scope, workspaceId, token, hasIntent, (intent, uninstalled) => {
    setSlackIntent(intent)
    if (uninstalled) setConfirmSlackUninstall(false)
  })
  const installation = ctrl.slack.data?.installation
  if (confirmSlackUninstall && (!installation?.connected || !installation.canUninstall))
    setConfirmSlackUninstall(false)
  if (slackIntent && (!ctrl.slack.data?.configured || installation?.connected)) setSlackIntent('')

  const visible = filterIntegrations(buildDirectoryItems(t, ctrl), category, query)

  return (
    <section className="settings-sticky-scope flex flex-col gap-4">
      <IntegrationsFilterBar
        t={t}
        query={query}
        category={category}
        onQueryChange={setQuery}
        onCategoryChange={setCategory}
      />
      {renderReadError('GitHub', hasIntent ? ctrl.intent : ctrl.github)}
      {renderReadError('Slack', ctrl.slack)}
      {renderReadError('Linear', ctrl.linear)}
      <Notice
        error={
          ctrl.browser.error ?? ctrl.slackMut.error ?? ctrl.linearConnect.error ?? ctrl.linearDisconnect.error
        }
        retry={() => {
          ctrl.browser.reset()
          void ctrl.slack.refetch()
          void ctrl.linear.refetch()
        }}
      />
      {failed && (
        <p role="alert" className="text-xs text-destructive">
          {t('GitHub connection failed. Check account and retry.')}
        </p>
      )}
      {!token && hasIntent && (
        <p role="alert" className="text-xs text-destructive">
          {t('Link expired')}
        </p>
      )}
      {visible.length === 0 ? (
        <EmptyStateCard
          icon={<Search />}
          title={t('No integrations match this filter')}
          action={
            <Button
              variant="outline"
              onClick={() => {
                setQuery('')
                setCategory('all')
              }}
            >
              {t('Clear filters')}
            </Button>
          }
        />
      ) : (
        <IntegrationsGrid
          t={t}
          visible={visible}
          token={token}
          hasIntent={hasIntent}
          email={email}
          workspaceId={workspaceId}
          outcome={outcome}
          ctrl={ctrl}
          onConfirmSlackUninstall={setConfirmSlackUninstall}
        />
      )}
      {renderIntegrationLinks(t, slackIntent, ctrl.linearUrl)}
      {!hasIntent && (
        <Suspense fallback={null}>
          <ComposioStoreSection scope={scope} parentCategory={category} parentQuery={query} />
        </Suspense>
      )}
      {confirmSlackUninstall &&
        renderConfirmModal(
          t('Uninstall workspace Slack'),
          t('Uninstalling stops workspace Slack messages and alerts.'),
          t('Confirm uninstall'),
          ctrl.slackMut.error,
          ctrl.slackMut.isPending,
          () => setConfirmSlackUninstall(false),
          () => ctrl.slackMut.mutate('uninstall'),
        )}
    </section>
  )
}
