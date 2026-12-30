import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { api, type Account, type MemberRole, type WorkspaceDetail } from '@mikka/client'
import { Button, Picker } from '@mikka/ui'
import { Check, ChevronDown, Plus } from 'lucide-react'
import { Notice } from '../controls'
import { Block, CardList, Row, renderConfirmModal, useAction, type SettingsT } from './shared'
import { roleChoices, useMemberInvitation, renderPendingInvitations } from './MemberInvitations'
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
  const { t } = useTranslation('settings')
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
          {account.workspace.kind === 'team' ? t('Team workspace') : t('Personal workspace')} ·{' '}
          {account.workspace.id}
        </p>
      </div>
      <Block
        title={t('Switch workspace', { ns: 'shell' })}
        action={
          <Button variant="outline" onClick={createWorkspace}>
            <Plus />
            {t('Create workspace', { ns: 'shell' })}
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
              {selected && <Check aria-label={t('Current workspace', { ns: 'shell' })} />}
            </Button>
          ))}
        </div>
      </Block>
    </section>
  )
}

function renderMemberRow(
  t: SettingsT,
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
      title={(m.name || m.email) + (self ? ' · ' + t('Current account') : '')}
      meta={m.email + ' · ' + (m.status === 'suspended' ? t('Removed') : t('Active'))}
    >
      {canManage ? (
        <>
          <Picker
            label={t('Change role for {{name}}', { name: m.name || m.email })}
            value={m.role}
            items={roleChoices(t)}
            disabled={updateMember.isPending || m.status === 'suspended'}
            change={(next) =>
              updateMember.mutate({ userId: m.userId, role: next as MemberRole, status: m.status })
            }
          >
            <span>{m.role === 'admin' ? t('Admin') : t('Member')}</span>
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
              {m.status === 'suspended' ? t('Restore') : t('Remove')}
            </Button>
          )}
        </>
      ) : (
        <span className="rounded-md bg-muted px-2 py-1 text-xs">
          {m.role === 'admin' ? t('Admin') : t('Member')}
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
  const { t } = useTranslation('settings')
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
      {detail.isPending && <p role="status">{t('Loading members…')}</p>}

      {!isTeam ? (
        <CardList>
          <Row title={t('Personal workspace')} meta={t('Members and roles require a team workspace.')}>
            <Button variant="outline" onClick={createWorkspace}>
              <Plus />
              {t('Create team workspace')}
            </Button>
          </Row>
        </CardList>
      ) : (
        isAdmin && invite.form
      )}

      {data && (
        <Block title={t('Workspace members', { ns: 'shell' }) + ' · ' + data.members.length}>
          <CardList>
            {data.members.map((m) =>
              renderMemberRow(t, m, data.currentUserId, isTeam && isAdmin, updateMember),
            )}
          </CardList>
        </Block>
      )}

      {data && renderPendingInvitations(t, data.invitations, isAdmin, revoke)}
      {isTeam && isAdmin && !detail.error && <PausedBots scope={scope} workspaceId={workspaceId} />}
      <OrganizationPanel scope={scope} />
    </section>
  )
}

function PausedBots({ scope, workspaceId }: { scope: string; workspaceId: string }) {
  const { t } = useTranslation('settings')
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
  if (list.isPending) return <p role="status">{t('Loading Bots awaiting takeover…')}</p>
  const { bots } = list.data
  const bot = bots.find((item) => item.id === selected)
  return (
    <>
      {renderArchivedBots(bots, t('Bots awaiting takeover'), t('Take over'), takeOver.isPending, (id) => {
        takeOver.reset()
        select(id)
      })}
      {bot &&
        renderConfirmModal(
          t('Take over {{name}}', { name: bot.name }),
          t('You will own this Bot. Chats and threads stay under your resources.'),
          t('Confirm takeover'),
          takeOver.error,
          takeOver.isPending,
          () => select(undefined),
          () => takeOver.mutate(bot.id),
        )}
    </>
  )
}
