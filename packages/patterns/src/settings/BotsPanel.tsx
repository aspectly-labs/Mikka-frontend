import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type ArchivedBot, type Bot, type Environment } from '@mikka/client'
import { Button, Textarea } from '@mikka/ui'
import { Bot as BotIcon, Plus } from 'lucide-react'
import { Notice } from '../controls'
import { useBotDetail, useWorkspaceWorkers } from '../WorkerSetup'
import { BotEditor } from './BotEditorPanel'
import { Block, CardList, Field, Row, useAction } from './shared'

export function renderArchivedBots(
  bots: ArchivedBot[],
  title: string,
  action: string,
  isPending: boolean,
  onSelect: (botId: string) => void,
) {
  if (!bots.length) return null
  return (
    <Block title={title + ' · ' + bots.length}>
      <CardList>
        {bots.map((item) => (
          <Row key={item.id} title={item.name}>
            <Button variant="outline" disabled={isPending} onClick={() => onSelect(item.id)}>
              {action}
            </Button>
          </Row>
        ))}
      </CardList>
    </Block>
  )
}

function BotInstructions({
  scope,
  workspaceId,
  botId,
  draft,
  setDraft,
}: {
  scope: string
  workspaceId: string
  botId: string
  draft: string | null
  setDraft: (text: string | null) => void
}) {
  const { t } = useTranslation('settings')
  const client = useQueryClient()
  const queryKey = [scope, 'botInstructions', botId]
  const instructions = useQuery({
    queryKey,
    queryFn: ({ signal }) => api.botInstructions(botId, workspaceId, signal),
  })
  const save = useAction(
    (text: string) => 'bot:inst:' + botId + ':' + text,
    (text, key) => api.updateBotInstructions(botId, workspaceId, text, key),
    undefined,
    (data) => client.setQueryData(queryKey, data),
  )
  return (
    <div className="flex flex-col gap-2">
      <Notice error={instructions.error} retry={instructions.refetch} />
      {instructions.data && (
        <>
          <Field label={t('Bot instructions')}>
            <Textarea
              name="botInstructions"
              maxLength={2000}
              disabled={save.isPending}
              value={draft ?? instructions.data.instructions}
              onChange={(e) =>
                setDraft(
                  e.currentTarget.value === instructions.data.instructions ? null : e.currentTarget.value,
                )
              }
            />
          </Field>
          <Notice error={save.error} />
          <div className="flex justify-end">
            <Button
              variant="outline"
              disabled={save.isPending || draft === null || draft === instructions.data.instructions}
              onClick={() => draft !== null && save.mutate(draft, { onSuccess: () => setDraft(null) })}
            >
              {t('Save instructions')}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}

type BotsPanelProps = {
  scope: string
  workspaceId: string
  workspaceKind: 'personal' | 'team'
  bots: Bot[]
  environments: Environment[]
  createBot: () => void
}

export function BotsPanel(props: BotsPanelProps) {
  const { scope, workspaceId, workspaceKind, bots, environments, createBot } = props
  const { t } = useTranslation('settings')
  const [selection, setSelection] = useState<{ id: string; draft: string | null } | null>(null)
  const selectedId = selection?.id
  const selectedBot = bots.find((b) => b.id === selectedId) ?? null
  const detail = useBotDetail(scope, workspaceId, selectedBot?.id)
  const workers = useWorkspaceWorkers(scope, workspaceId, !!selectedBot)
  const archived = useQuery({
    queryKey: [scope, 'archivedBots'],
    queryFn: ({ signal }) => api.archivedBots(workspaceId, signal),
  })
  // The active and archived reads can finish in either order after a restore.
  const active = new Set(bots.map((b) => b.id))
  const archivedBots = archived.data?.bots.filter((b) => !active.has(b.id)) ?? []
  const restore = useAction(
    (botId: string) => 'bot:restore:' + botId,
    (botId, key) => api.archiveBot(workspaceId, botId, false, key),
    [
      [scope, 'bots'],
      [scope, 'archivedBots'],
    ],
  )

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{t('Manage Bot models, environments, and lifecycle')}</p>
        <Button variant="primary" onClick={createBot}>
          <Plus />
          {t('New factory', { ns: 'shell' })}
        </Button>
      </div>

      <CardList>
        {!bots.length && (
          <p className="p-4 text-sm text-muted-foreground">{t('No Bots yet', { ns: 'personal' })}</p>
        )}
        {bots.map((b) => {
          const env = environments.find((e) => e.id === b.environmentId)
          return (
            <Row
              key={b.id}
              title={
                <span className="inline-flex items-center gap-2">
                  <BotIcon aria-hidden="true" />
                  <span>{b.name + (b.coordinator ? ' · ' + t('Default', { ns: 'personal' }) : '')}</span>
                </span>
              }
              meta={
                (env ? env.name : t('No environment')) +
                ' · ' +
                (b.visibility === 'shared' ? t('Shared with team') : t('Private'))
              }
            >
              <Button
                variant="outline"
                aria-expanded={selectedId === b.id}
                aria-label={t(selectedId === b.id ? 'Collapse {{name}}' : 'Configure {{name}}', {
                  name: b.name,
                })}
                onClick={() => setSelection(selectedId === b.id ? null : { id: b.id, draft: null })}
              >
                {selectedId === b.id ? t('Collapse') : t('Configure')}
              </Button>
            </Row>
          )
        })}
      </CardList>

      {selectedBot && detail.isPending && <p role="status">{t('Loading Bot settings…')}</p>}
      {selectedBot && <Notice error={detail.error} retry={detail.refetch} />}
      {selectedBot && <Notice error={workers.error} retry={workers.refetch} />}
      {selectedBot && detail.data && (
        <div key={detail.data.id} className="flex flex-col gap-4">
          <BotEditor
            scope={scope}
            workspaceId={workspaceId}
            workspaceKind={workspaceKind}
            bot={selectedBot}
            detail={detail.data}
            environments={environments}
            workers={workers.isSuccess ? workers.data.workers : undefined}
            onClose={() => setSelection(null)}
            onSaved={() =>
              setSelection((current) =>
                current?.id === selectedBot.id && current.draft === null ? null : current,
              )
            }
          />
          <BotInstructions
            scope={scope}
            workspaceId={workspaceId}
            botId={detail.data.id}
            draft={selection?.draft ?? null}
            setDraft={(draft) =>
              setSelection((current) => (current?.id === selectedBot.id ? { ...current, draft } : current))
            }
          />
        </div>
      )}

      <Notice error={archived.error ?? restore.error} retry={archived.refetch} />
      {renderArchivedBots(
        archivedBots,
        t('Archived Bots'),
        t('Unarchive'),
        restore.isPending,
        restore.mutate,
      )}
    </section>
  )
}
