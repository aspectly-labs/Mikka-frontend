import { useEffect, useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { api, ApiError } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Notice } from '../controls'
import { renderPendingInvitations, useMemberInvitation } from './MemberInvitations'
import { Block, CardList, Row, useAction } from './shared'

const roles = { owner: '所有者', admin: '管理员', member: '成员' }
const results = { success: '成功', failure: '失败', denied: '已拒绝' }

export function OrganizationPanel({ scope }: { scope: string }) {
  const [open, setOpen] = useState(false)
  return (
    <Block
      title="我的组织"
      action={
        <Button variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? '收起组织' : '查看组织'}
        </Button>
      }
    >
      {open && <Directory scope={scope} />}
    </Block>
  )
}

function Directory({ scope }: { scope: string }) {
  const [selected, select] = useState<string | ApiError>('')
  const directory = useQuery({
    queryKey: [scope, 'organizations'],
    queryFn: ({ signal }) => api.organizations(signal),
    retry: false,
    gcTime: 0,
  })
  if (directory.error) return <Notice error={directory.error} retry={directory.refetch} />
  if (!directory.data) return <p role="status">正在加载组织…</p>
  const back = () => {
    select('')
    void directory.refetch()
  }
  if (selected instanceof ApiError) return <Notice error={selected} retry={back} />
  const { organizations } = directory.data
  if (!organizations.length) return <p role="status">当前账号尚未加入组织</p>
  const active = organizations.find((org) => org.id === selected)
  if (!active)
    return (
      <CardList>
        {organizations.map((org) => (
          <Row key={org.id} title={org.name} meta={roles[org.role]}>
            <Button aria-label={'查看组织 ' + org.name} onClick={() => select(org.id)}>
              查看
            </Button>
          </Row>
        ))}
      </CardList>
    )
  return (
    <section aria-label={active.name} className="flex flex-col gap-4">
      <Row title={active.name} meta={roles[active.role] + ' · 组织成员身份不授予工作区访问权'}>
        <Button onClick={back}>返回组织列表</Button>
      </Row>
      <OrganizationDetails
        key={active.id + active.role}
        scope={scope}
        id={active.id}
        admin={active.role !== 'member'}
        deny={select}
      />
    </section>
  )
}

function OrganizationDetails({
  scope,
  id,
  admin,
  deny,
}: {
  scope: string
  id: string
  admin: boolean
  deny: (error: ApiError) => void
}) {
  const key = [scope, 'organization', id, admin ? 'admin' : 'member']
  const details = useQuery({
    queryKey: key,
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const [list, roster] = await Promise.all([
        api.organizationInvitations(id, signal),
        admin ? api.organizationMembers(id, signal) : undefined,
      ])
      return { pending: list.invitations.filter((row) => row.status === 'pending'), members: roster?.members }
    },
  })
  const [showAudit, setShowAudit] = useState(false)
  const audit = useInfiniteQuery({
    queryKey: [...key, 'audit'],
    enabled: admin && showAudit,
    gcTime: 0,
    retry: false,
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => api.organizationAudit(id, pageParam, signal),
    getNextPageParam: (page) => page.nextCursor,
  })
  const pending = details.data?.pending ?? []
  const invite = useMemberInvitation(
    { organizationId: id, canInviteAdmin: admin, pending: details.isFetching ? undefined : pending },
    key,
  )
  const revoke = useAction(
    (invitationId: string) => invitationId,
    (invitationId, k) => api.revokeOrganizationInvitation(id, invitationId, k),
    [key],
  )
  const error = [details.error, invite.error, revoke.error, audit.error].find(
    (e): e is ApiError => e instanceof ApiError && (e.status === 403 || e.status === 401),
  )
  // Unmount the scoped queries and one-time link after a revoked session or role.
  useEffect(() => {
    if (error) deny(error)
  }, [error, deny])
  if (error) return null
  if (details.error) return <Notice error={details.error} retry={details.refetch} />
  if (!details.data) return <p role="status">正在加载组织信息…</p>
  const { members } = details.data
  const events = audit.data?.pages.flatMap((page) => page.events)
  return (
    <>
      {members && (
        <Block title={'组织成员 · ' + members.length}>
          <CardList>
            {members.map((m) => (
              <Row key={m.userId} title={m.name || m.email} meta={m.email + ' · ' + roles[m.role]} />
            ))}
          </CardList>
        </Block>
      )}
      {!admin && (
        <p className="text-xs text-muted-foreground">
          仅显示你发出的邀请。成员名单与审计记录仅限组织所有者和管理员查看。
        </p>
      )}
      <Notice error={invite.error ?? revoke.error} />
      {invite.form}
      {renderPendingInvitations(pending, true, revoke)}
      {admin && (
        <Block
          title="组织审计"
          action={
            <Button aria-expanded={showAudit} onClick={() => setShowAudit(!showAudit)}>
              {showAudit ? '收起审计记录' : '查看审计记录'}
            </Button>
          }
        >
          {showAudit && (
            <>
              <Notice error={audit.error} retry={audit.refetch} />
              {audit.isPending && <p role="status">正在加载审计记录…</p>}
              {events &&
                (events.length ? (
                  <CardList>
                    {events.map((event) => (
                      <Row
                        key={event.id}
                        title={event.action}
                        meta={
                          results[event.result] +
                          ' · ' +
                          event.actorId +
                          ' · ' +
                          new Date(event.createdAt).toLocaleString()
                        }
                      />
                    ))}
                  </CardList>
                ) : (
                  <p role="status">暂无审计记录</p>
                ))}
              {audit.hasNextPage && (
                <Button disabled={audit.isFetching} onClick={() => void audit.fetchNextPage()}>
                  加载更多审计记录
                </Button>
              )}
            </>
          )}
        </Block>
      )}
    </>
  )
}
