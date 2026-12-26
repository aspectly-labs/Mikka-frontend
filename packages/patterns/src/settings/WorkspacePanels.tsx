import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, type Account, type MemberRole, type WorkspaceDetail } from '@mikka/client'
import { Button, Picker } from '@mikka/ui'
import { Check, ChevronDown, Plus } from 'lucide-react'
import { Notice } from '../controls'
import { Block, CardList, Row, renderConfirmModal, useAction } from './shared'
import { ROLES, useMemberInvitation, renderPendingInvitations } from './MemberInvitations'
import { renderArchivedBots } from './BotsPanel'
import { OrganizationPanel } from './OrganizationPanel'

export function WorkspaceGeneralPanel({
  account,
  switchTo,
  createWorkspace,
}: {
  account: Account
  switchTo: (workspace: string, account: string) => void
  createWorkspace: () => void
}) {
  const workspaces = account.accounts.flatMap((owner) =>
    owner.choices.map((w) => ({
      ownerId: owner.id,
      email: owner.email,
      server: owner.server,
      workspace: w,
      selected: owner.id === account.currentAccountId && w.id === account.workspace.id,
    })),
  )
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-1 rounded-xl border bg-card p-4">
        <p className="font-medium">{account.workspace.name}</p>
        <p className="text-xs text-muted-foreground">
          {account.workspace.kind === 'team' ? '团队工作区' : '个人工作区'} · {account.workspace.id}
        </p>
      </div>
      <Block
        title="切换工作区"
        action={
          <Button variant="outline" onClick={createWorkspace}>
            <Plus />
            创建工作区
          </Button>
        }
      >
        <div className="flex flex-col gap-1 rounded-xl border bg-card p-2">
          {workspaces.map(({ ownerId, email, server, workspace: ws, selected }) => (
            <Button
              key={ownerId + ':' + ws.id}
              variant="row"
              aria-current={selected ? 'page' : undefined}
              onClick={() => {
                if (!selected) switchTo(ws.id, ownerId)
              }}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{ws.name}</span>
                {selected ? (
                  <span className="block truncate text-xs text-foreground">{email}</span>
                ) : (
                  <span className="block truncate text-xs text-muted-foreground">{email}</span>
                )}
                {server && (
                  <span className="block truncate text-xs" title={server.url}>
                    {server.url}
                  </span>
                )}
              </span>
              {selected && <Check aria-label="当前工作区" />}
            </Button>
          ))}
        </div>
      </Block>
    </section>
  )
}

function renderMemberRow(
  m: WorkspaceDetail['members'][number],
  currentUserId: string,
  canManage: boolean,
  updateMember: {
    isPending: boolean
    mutate: (arg: { userId: string; role: MemberRole; status: 'active' | 'suspended' }) => void
  },
) {
  const self = m.userId === currentUserId
  return (
    <Row
      key={m.userId}
      title={(m.name || m.email) + (self ? ' · 当前账号' : '')}
      meta={m.email + ' · ' + (m.status === 'suspended' ? '已移除' : '活跃')}
    >
      {canManage ? (
        <>
          <Picker
            label={'更改 ' + (m.name || m.email) + ' 角色'}
            value={m.role}
            items={ROLES}
            disabled={updateMember.isPending || m.status === 'suspended'}
            change={(next) =>
              updateMember.mutate({ userId: m.userId, role: next as MemberRole, status: m.status })
            }
          >
            <span>{m.role === 'admin' ? '管理员' : '成员'}</span>
            <ChevronDown />
          </Picker>
          {!self && (
            <Button
              variant="outline"
              disabled={updateMember.isPending}
              onClick={() =>
                updateMember.mutate({
                  userId: m.userId,
                  role: m.role,
                  status: m.status === 'suspended' ? 'active' : 'suspended',
                })
              }
            >
              {m.status === 'suspended' ? '恢复' : '移除'}
            </Button>
          )}
        </>
      ) : (
        <span className="rounded-md bg-muted px-2 py-1 text-xs">
          {m.role === 'admin' ? '管理员' : '成员'}
        </span>
      )}
    </Row>
  )
}

export function MembersPanel({
  scope,
  account,
  createWorkspace,
}: {
  scope: string
  account: Account
  createWorkspace: () => void
}) {
  const workspaceId = account.workspace.id
  const key = [scope, 'workspaceDetail']
  const invite = useMemberInvitation({ workspaceId }, key)
  const detail = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.workspaceDetail(workspaceId, signal),
  })
  const updateMember = useAction(
    ({ userId, role, status }: { userId: string; role: MemberRole; status: 'active' | 'suspended' }) =>
      'm:' + userId + ':' + role + ':' + status,
    ({ userId, role, status }, k) => api.updateMember(workspaceId, userId, role, status, k),
    [key],
  )
  const revoke = useAction(
    (id: string) => 'inv:r:' + id,
    (id, k) => api.revokeInvitation(workspaceId, id, k),
    [key],
  )

  const data = detail.data
  const isTeam = (data?.workspace.kind ?? account.workspace.kind) === 'team'
  const isAdmin = data?.role === 'admin'

  return (
    <section className="flex flex-col gap-6">
      <Notice
        error={detail.error ?? invite.error ?? updateMember.error ?? revoke.error}
        retry={detail.refetch}
      />
      {detail.isPending && <p role="status">正在加载成员列表…</p>}

      {!isTeam ? (
        <CardList>
          <Row title="个人工作区" meta="邀请协作成员与分配角色需要在团队工作区中进行">
            <Button variant="outline" onClick={createWorkspace}>
              <Plus />
              创建团队工作区
            </Button>
          </Row>
        </CardList>
      ) : (
        isAdmin && invite.form
      )}

      {data && (
        <Block title={'工作区成员 · ' + data.members.length}>
          <CardList>
            {data.members.map((m) => renderMemberRow(m, data.currentUserId, isTeam && isAdmin, updateMember))}
          </CardList>
        </Block>
      )}

      {data && renderPendingInvitations(data.invitations, isAdmin, revoke)}
      {isTeam && isAdmin && !detail.error && (
        <PausedBots key={scope} scope={scope} workspaceId={workspaceId} />
      )}
      <OrganizationPanel key={scope} scope={scope} />
    </section>
  )
}

function PausedBots({ scope, workspaceId }: { scope: string; workspaceId: string }) {
  const [selected, select] = useState<string>()
  const queryKey = [scope, 'archivedBots', 'team']
  const list = useQuery({
    queryKey,
    queryFn: ({ signal }) => api.pausedBots(workspaceId, signal),
  })
  const takeOver = useAction(
    (id: string) => 'bot:takeover:' + id,
    (id, key) => api.takeOverArchivedBot(workspaceId, id, key),
    [queryKey, [scope, 'bots']],
    () => select(undefined),
  )
  if (list.error) return <Notice error={list.error} retry={list.refetch} />
  if (list.isPending) return <p role="status">正在加载待接管 Bot…</p>
  const { bots } = list.data
  const bot = bots.find((item) => item.id === selected)
  return (
    <>
      {renderArchivedBots(bots, '待接管 Bot', '接管', takeOver.isPending, (id) => {
        takeOver.reset()
        select(id)
      })}
      {bot &&
        renderConfirmModal(
          '接管 ' + bot.name,
          '接管后，你将成为此 Bot 的所有者。聊天和线程会保留，Bot 将使用你的资源和内置配置运行。',
          '确认接管',
          takeOver.error,
          takeOver.isPending,
          () => select(undefined),
          () => takeOver.mutate(bot.id),
        )}
    </>
  )
}
