import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Account, type MemberRole } from '@mikka/client'
import { Button, Input, Picker } from '@mikka/ui'
import { Check, ChevronDown, Copy, Plus, UserPlus } from 'lucide-react'
import { Notice } from '../controls'
import { Block, CardList, Row, useAction } from './shared'

const ROLES: { id: MemberRole; label: string }[] = [
  { id: 'member', label: '成员' },
  { id: 'admin', label: '管理员' },
]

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
          {workspaces.map(({ ownerId, email, workspace: ws, selected }) => (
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
              </span>
              {selected && <Check aria-label="当前工作区" />}
            </Button>
          ))}
        </div>
      </Block>
    </section>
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
  const client = useQueryClient()
  const workspaceId = account.workspace.id
  const key = [scope, 'workspaceDetail']
  const [email, setEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<MemberRole>('member')
  const [inviteLink, setInviteLink] = useState('')
  const [inviteFeedback, setInviteFeedback] = useState('')
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)
  const [inviteIntent, setInviteIntent] = useState(() => crypto.randomUUID())

  const detail = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.workspaceDetail(workspaceId, signal),
  })
  const invite = useMutation({
    mutationFn: (address: string) => api.inviteMembers(workspaceId, [address], inviteRole, inviteIntent),
    onSuccess: (res) => {
      setEmail('')
      setInviteIntent(crypto.randomUUID())
      const first = res.data[0]
      setInviteLink(first ? new URL(first.path, location.origin).href : '')
      const skipped = (res.outcomes ?? []).filter((o) => !o.created)
      setInviteFeedback(
        skipped
          .map((o) => o.email + (o.reason === 'alreadyMember' ? ' 已是工作区成员' : ' 已有待处理邀请'))
          .join('；'),
      )
      void client.invalidateQueries({ queryKey: key })
    },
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
        isAdmin && (
          <form
            className="flex flex-col gap-3 rounded-xl border bg-card p-4"
            onSubmit={(event) => {
              event.preventDefault()
              const addr = email.trim()
              if (addr && !invite.isPending) invite.mutate(addr)
            }}
          >
            <h2 className="text-sm font-medium">邀请成员</h2>
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1">
                <Input
                  type="email"
                  name="inviteEmail"
                  aria-label="成员邮箱"
                  placeholder="teammate@example.com"
                  required
                  maxLength={254}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.currentTarget.value)
                    setInviteIntent(crypto.randomUUID())
                  }}
                />
              </div>
              <Picker
                label="邀请角色"
                value={inviteRole}
                items={ROLES}
                change={(v) => {
                  setInviteRole(v as MemberRole)
                  setInviteIntent(crypto.randomUUID())
                }}
              >
                <span>{inviteRole === 'admin' ? '管理员' : '成员'}</span>
                <ChevronDown />
              </Picker>
              <Button type="submit" variant="primary" disabled={invite.isPending}>
                <UserPlus />
                发送邀请
              </Button>
            </div>
            {inviteFeedback && (
              <p role="status" className="text-xs text-muted-foreground">
                {inviteFeedback}
              </p>
            )}
            {inviteLink && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted p-2 text-xs"
              >
                <span className="truncate">{inviteLink}</span>
                <Button
                  variant="outline"
                  onClick={() => {
                    setCopyFailed(false)
                    navigator.clipboard.writeText(inviteLink).then(
                      () => {
                        setCopied(true)
                        setTimeout(() => setCopied(false), 1500)
                      },
                      () => setCopyFailed(true),
                    )
                  }}
                >
                  {copied ? <Check /> : <Copy />}
                  {copied ? '已复制' : '复制链接'}
                </Button>
                {copyFailed && <span className="text-destructive">复制失败</span>}
              </div>
            )}
          </form>
        )
      )}

      {data && (
        <Block title={'工作区成员 · ' + data.members.length}>
          <CardList>
            {data.members.map((m) => {
              const self = m.userId === data.currentUserId
              return (
                <Row
                  key={m.userId}
                  title={(m.name || m.email) + (self ? ' · 当前账号' : '')}
                  meta={m.email + ' · ' + (m.status === 'suspended' ? '已移除' : '活跃')}
                >
                  {isTeam && isAdmin ? (
                    <>
                      <Picker
                        label={'更改 ' + (m.name || m.email) + ' 角色'}
                        value={m.role}
                        items={ROLES}
                        disabled={updateMember.isPending || m.status === 'suspended'}
                        change={(next) =>
                          updateMember.mutate({
                            userId: m.userId,
                            role: next as MemberRole,
                            status: m.status,
                          })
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
            })}
          </CardList>
        </Block>
      )}

      {data && data.invitations.length > 0 && (
        <Block title={'待处理邀请 · ' + data.invitations.length}>
          <CardList>
            {data.invitations.map((inv) => (
              <Row
                key={inv.id}
                title={inv.email}
                meta={
                  (inv.role === 'admin' ? '管理员' : '成员') + ' · 有效期至 ' + inv.expiresAt.slice(0, 10)
                }
              >
                {isAdmin && (
                  <Button disabled={revoke.isPending} onClick={() => revoke.mutate(inv.id)}>
                    撤销邀请
                  </Button>
                )}
              </Row>
            ))}
          </CardList>
        </Block>
      )}
    </section>
  )
}
