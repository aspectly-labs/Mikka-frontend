import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { api, ApiError } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Notice } from '../controls'
import { renderPendingInvitations, useMemberInvitation } from './MemberInvitations'
import { Block, CardList, Row, useAction, type SettingsT } from './shared'

const roleLabel = (role: 'owner' | 'admin' | 'member', t: SettingsT) =>
  role === 'owner' ? t('Owner') : role === 'admin' ? t('Admin') : t('Member')

const resultLabel = (result: 'success' | 'failure' | 'denied', t: SettingsT) =>
  result === 'success' ? t('Success') : result === 'failure' ? t('Failed', { ns: 'shell' }) : t('Denied')

export function OrganizationPanel({ scope }: { scope: string }) {
  const { t } = useTranslation('settings')
  const [open, setOpen] = useState(false)
  return (
    <Block
      title={t('My organizations')}
      action={
        <Button variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? t('Hide organizations') : t('View organizations')}
        </Button>
      }
    >
      {open && <Directory scope={scope} />}
    </Block>
  )
}

function Directory({ scope }: { scope: string }) {
  const { t } = useTranslation('settings')
  const [selected, select] = useState<string | ApiError>('')
  const directory = useQuery({
    queryKey: [scope, 'organizations'],
    queryFn: ({ signal }) => api.organizations(signal),
    retry: false,
    gcTime: 0,
  })
  if (directory.error) return <Notice error={directory.error} retry={directory.refetch} />
  if (!directory.data) return <p role="status">{t('Loading organizations…')}</p>
  const back = () => {
    select('')
    void directory.refetch()
  }
  if (selected instanceof ApiError) return <Notice error={selected} retry={back} />
  const { organizations } = directory.data
  if (!organizations.length) return <p role="status">{t('Not in any organization')}</p>
  const active = organizations.find((org) => org.id === selected)
  if (!active)
    return (
      <CardList>
        {organizations.map((org) => (
          <Row key={org.id} title={org.name} meta={roleLabel(org.role, t)}>
            <Button
              aria-label={t('View organization {{name}}', { name: org.name })}
              onClick={() => select(org.id)}
            >
              {t('View')}
            </Button>
          </Row>
        ))}
      </CardList>
    )
  return (
    <section aria-label={active.name} className="flex flex-col gap-4">
      <Row
        title={active.name}
        meta={roleLabel(active.role, t) + ' · ' + t('Org membership does not grant workspace access')}
      >
        <Button onClick={back}>{t('Back to organizations')}</Button>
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

type AuditEvent = Awaited<ReturnType<typeof api.organizationAudit>>['events'][number]

function renderOrganizationAudit(
  t: SettingsT,
  language: string,
  showAudit: boolean,
  setShowAudit: (open: boolean) => void,
  events: AuditEvent[] | undefined,
  audit: {
    error: unknown
    isPending: boolean
    isFetching: boolean
    hasNextPage: boolean
    refetch: () => unknown
    fetchNextPage: () => unknown
  },
) {
  return (
    <Block
      title={t('Audit log')}
      action={
        <Button aria-expanded={showAudit} onClick={() => setShowAudit(!showAudit)}>
          {showAudit ? t('Hide audit log') : t('View audit log')}
        </Button>
      }
    >
      {showAudit && (
        <>
          <Notice error={audit.error} retry={audit.refetch} />
          {audit.isPending && <p role="status">{t('Loading audit log…')}</p>}
          {events &&
            (events.length ? (
              <CardList>
                {events.map((event) => (
                  <Row
                    key={event.id}
                    title={event.action}
                    meta={
                      resultLabel(event.result, t) +
                      ' · ' +
                      event.actorId +
                      ' · ' +
                      new Date(event.createdAt).toLocaleString(language)
                    }
                  />
                ))}
              </CardList>
            ) : (
              <p role="status">{t('No audit events')}</p>
            ))}
          {audit.hasNextPage && (
            <Button disabled={audit.isFetching} onClick={() => void audit.fetchNextPage()}>
              {t('Load more audit events')}
            </Button>
          )}
        </>
      )}
    </Block>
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
  const { t, i18n } = useTranslation('settings')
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
  if (!details.data) return <p role="status">{t('Loading organization…')}</p>
  const { members } = details.data
  const events = audit.data?.pages.flatMap((page) => page.events)
  return (
    <>
      {members && (
        <Block title={t('Organization members · {{count, number}}', { count: members.length })}>
          <CardList>
            {members.map((m) => (
              <Row key={m.userId} title={m.name || m.email} meta={m.email + ' · ' + roleLabel(m.role, t)} />
            ))}
          </CardList>
        </Block>
      )}
      {!admin && (
        <p className="text-xs text-muted-foreground">
          {t('Showing your invitations. Members and audit logs require admin access.')}
        </p>
      )}
      <Notice error={invite.error ?? revoke.error} />
      {invite.form}
      {renderPendingInvitations(t, pending, true, revoke)}
      {admin && renderOrganizationAudit(t, i18n.language, showAudit, setShowAudit, events, audit)}
    </>
  )
}
