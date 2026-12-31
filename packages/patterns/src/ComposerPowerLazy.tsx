import { useEffect, useMemo } from 'react'
import { useTranslation, type UseTranslationResponse } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { DropdownMenu, KbdGroup } from '@mikka/ui'
import { ChevronDown } from 'lucide-react'
import { api, loadComposerApi, type Command, type InstalledSkill, type Schedule } from '@mikka/client'
import {
  buildSlashCommandChoices,
  type ComposerSlashCapabilities,
  type ComposerTriggerChoice,
} from './composerTriggers'

type Translate = UseTranslationResponse<'threads', undefined>['t']

export function ComposerDeliverySplit({
  activeReply,
  ready,
  alternateLabels,
  onPrimary,
  onAlternate,
}: {
  activeReply?: 'send' | 'steer' | 'queue'
  ready: boolean
  alternateLabels: readonly string[]
  onPrimary: () => void
  onAlternate: () => void
}) {
  const { t } = useTranslation('threads')
  const queueAction = activeReply === 'queue' ? onPrimary : onAlternate
  const steerAction = activeReply === 'steer' ? onPrimary : onAlternate
  return (
    <DropdownMenu
      label={t('Delivery options')}
      variant="outline"
      side="top"
      align="end"
      disabled={!ready}
      items={[
        {
          id: 'queue',
          label: (
            <span className="flex flex-1 items-center justify-between gap-3">
              <span>{t('Queue for next step')}</span>
              {activeReply !== 'queue' && <KbdGroup keys={alternateLabels} />}
            </span>
          ),
          action: queueAction,
        },
        {
          id: 'steer',
          label: (
            <span className="flex flex-1 items-center justify-between gap-3">
              <span>{t('Steer immediately')}</span>
              {activeReply !== 'steer' && <KbdGroup keys={alternateLabels} />}
            </span>
          ),
          action: steerAction,
        },
      ]}
    >
      <ChevronDown aria-hidden="true" />
    </DropdownMenu>
  )
}

export function ComposerSlashSources({
  scope,
  workspaceId,
  botId,
  threadCommandTarget,
  commands,
  skillsProp,
  automationsProp,
  capabilities,
  onReady,
}: {
  scope?: string
  workspaceId?: string
  botId?: string
  threadCommandTarget?: { issueId: string | null; runId: string }
  commands?: readonly Command[]
  skillsProp?: readonly InstalledSkill[]
  automationsProp?: readonly Schedule[]
  capabilities: ComposerSlashCapabilities
  onReady: (data: { choices: ComposerTriggerChoice[]; automations?: readonly Schedule[] }) => void
}) {
  const { t } = useTranslation('threads')
  const skillsQ = useQuery({
    queryKey: [scope, 'composer-skills'],
    queryFn: ({ signal }) => api.skills(signal),
    enabled: Boolean(scope && !skillsProp),
    staleTime: 60_000,
  })
  const schedulesQ = useQuery({
    queryKey: [scope, 'schedules', 'composer', workspaceId, botId ?? 'all'],
    queryFn: ({ signal }) => api.schedules(workspaceId!, null, signal, botId),
    enabled: Boolean(scope && workspaceId && !automationsProp),
    staleTime: 60_000,
  })
  const threadCmdsQ = useQuery({
    queryKey: [scope, 'composer-thread-commands', threadCommandTarget?.runId],
    queryFn: async ({ signal }) =>
      (await loadComposerApi()).composerApi.threadCommands(
        threadCommandTarget!.issueId,
        threadCommandTarget!.runId,
        signal,
      ),
    enabled: Boolean(scope && threadCommandTarget?.runId),
    staleTime: 30_000,
  })
  const skills = skillsProp ?? skillsQ.data?.skills
  const automations = automationsProp ?? schedulesQ.data?.schedules
  const merged = useMemo(
    () => [...(commands ?? []), ...(threadCmdsQ.data?.commands ?? [])],
    [commands, threadCmdsQ.data?.commands],
  )
  const choices = useMemo(
    () =>
      buildSlashCommandChoices(t as Translate, {
        commands: merged,
        skills,
        automations,
        capabilities,
      }),
    [t, merged, skills, automations, capabilities],
  )
  useEffect(() => {
    onReady({ choices, automations })
  }, [choices, automations, onReady])
  return null
}
