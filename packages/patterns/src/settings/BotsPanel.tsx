import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, type ArchivedBot, type Bot, type Environment } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Bot as BotIcon, Plus } from 'lucide-react'
import { Notice } from '../controls'
import { BotEditor } from './BotEditorPanel'
import { Block, CardList, Row, useAction } from './shared'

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

export function BotsPanel({
  scope,
  workspaceId,
  workspaceKind,
  bots,
  environments,
  createBot,
}: {
  scope: string
  workspaceId: string
  workspaceKind: 'personal' | 'team'
  bots: Bot[]
  environments: Environment[]
  createBot: () => void
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selectedBot = bots.find((b) => b.id === selectedId) ?? null
  const detail = useQuery({
    queryKey: [scope, 'botDetail', selectedId],
    queryFn: ({ signal }) => api.botDetail(selectedId!, workspaceId, signal),
    enabled: Boolean(selectedId),
  })
  const profiles = useQuery({
    queryKey: [scope, 'agentProfiles'],
    queryFn: ({ signal }) => api.agentProfiles(workspaceId, signal),
    enabled: Boolean(selectedId),
  })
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
        <p className="text-xs text-muted-foreground">管理工作区 Bot 的模型配置、环境绑定与生命周期</p>
        <Button variant="primary" onClick={createBot}>
          <Plus />
          新建 Bot
        </Button>
      </div>

      <CardList>
        {!bots.length && <p className="p-4 text-sm text-muted-foreground">暂无 Bot</p>}
        {bots.map((b) => {
          const env = environments.find((e) => e.id === b.environmentId)
          return (
            <Row
              key={b.id}
              title={
                <span className="inline-flex items-center gap-2">
                  <BotIcon aria-hidden="true" />
                  <span>{b.name + (b.coordinator ? ' · 默认' : '')}</span>
                </span>
              }
              meta={
                (env ? env.name : '未绑定环境') +
                ' · ' +
                (b.visibility === 'shared' ? '团队共享' : '仅自己可见')
              }
            >
              <Button
                variant="outline"
                aria-label={'配置 ' + b.name}
                onClick={() => setSelectedId(selectedId === b.id ? null : b.id)}
              >
                {selectedId === b.id ? '收起' : '配置'}
              </Button>
            </Row>
          )
        })}
      </CardList>

      {selectedBot && detail.isPending && <p role="status">正在加载 Bot 配置…</p>}
      {selectedBot && <Notice error={detail.error} retry={detail.refetch} />}
      {selectedBot && detail.data && (
        <BotEditor
          key={detail.data.id}
          scope={scope}
          workspaceId={workspaceId}
          workspaceKind={workspaceKind}
          bot={selectedBot}
          detail={detail.data}
          environments={environments}
          profiles={profiles.data?.profiles ?? []}
          onSaved={() => setSelectedId(null)}
        />
      )}

      <Notice error={archived.error ?? restore.error} retry={archived.refetch} />
      {renderArchivedBots(archivedBots, '已归档 Bot', '取消归档', restore.isPending, restore.mutate)}
    </section>
  )
}
