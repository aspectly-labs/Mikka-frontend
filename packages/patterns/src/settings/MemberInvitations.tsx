import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, browserLogin, serverLink, type MemberRole, type WorkspaceDetail } from '@mikka/client'
import { Button, Input, Picker } from '@mikka/ui'
import { ChevronDown, UserPlus } from 'lucide-react'
import { Block, CardList, CopyButton, Row, type SettingsT } from './shared'

export const roleChoices = (t: SettingsT): { id: MemberRole; label: string }[] => [
  { id: 'member', label: t('Member') },
  { id: 'admin', label: t('Admin') },
]

type Issuance = { id: string; expiresAt: string }
type Target =
  | { workspaceId: string }
  | { organizationId: string; canInviteAdmin: boolean; pending: Issuance[] | undefined }

function renderInviteForm(
  t: SettingsT,
  organization: boolean,
  canPickRole: boolean,
  email: string,
  inviteRole: MemberRole,
  isPending: boolean,
  inviteFeedback: string,
  linkUrl: string | undefined,
  onSubmit: () => void,
  onEmailChange: (value: string) => void,
  onRoleChange: (value: MemberRole) => void,
) {
  return (
    <form
      className="flex flex-col gap-3 rounded-xl border bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit()
      }}
    >
      <h2 className="text-sm font-medium">
        {organization ? t('Invite organization member') : t('Invite member')}
      </h2>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <Input
            type="email"
            name="inviteEmail"
            aria-label={organization ? t('Organization member email') : t('Member email')}
            disabled={isPending}
            placeholder="teammate@example.com"
            required
            maxLength={254}
            value={email}
            onChange={(e) => onEmailChange(e.currentTarget.value)}
          />
        </div>
        {canPickRole && (
          <Picker
            disabled={isPending}
            label={organization ? t('Organization invite role') : t('Invite role')}
            value={inviteRole}
            items={roleChoices(t)}
            change={(v) => onRoleChange(v as MemberRole)}
          >
            <span>{inviteRole === 'admin' ? t('Admin') : t('Member')}</span>
            <ChevronDown />
          </Picker>
        )}
        <Button type="submit" variant="primary" disabled={isPending}>
          <UserPlus />
          {organization ? t('Send organization invite') : t('Send invite')}
        </Button>
      </div>
      {inviteFeedback && (
        <p role="status" className="text-xs text-muted-foreground">
          {inviteFeedback}
        </p>
      )}
      {linkUrl && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted p-2 text-xs"
        >
          <span className="truncate">{linkUrl}</span>
          <CopyButton text={linkUrl} label={t('Copy link', { ns: 'shell' })} />
        </div>
      )}
    </form>
  )
}

export function useMemberInvitation(target: Target, queryKey: string[]) {
  const { t } = useTranslation('settings')
  const client = useQueryClient()
  const organization = 'organizationId' in target
  const [email, setEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<MemberRole>('member')
  const [link, setLink] = useState<{ url: string; issuance?: Issuance }>()
  const [inviteFeedback, setInviteFeedback] = useState('')
  const [intent, setIntent] = useState(() => crypto.randomUUID())
  const rotateIntent = () => {
    setIntent(crypto.randomUUID())
    setLink(undefined)
    setInviteFeedback('')
  }
  const invite = useMutation({
    // Keep one-time links in this form only, never in the mutation result cache.
    mutationFn: async (address: string) => {
      if (organization) {
        const result = await api.inviteOrganizationMember(target.organizationId, address, inviteRole, intent)
        const outcome = result.outcomes[0]
        if (outcome.created) setLink({ url: serverLink('/mikka' + outcome.path), issuance: outcome })
        else
          setInviteFeedback(
            t(
              outcome.reason === 'alreadyMember'
                ? '{{email}} is already an organization member'
                : '{{email}} already has a pending invitation',
              { email: address },
            ),
          )
      } else {
        const result = await api.inviteMembers(target.workspaceId, [address], inviteRole, intent)
        const first = result.data[0]
        const path = first && browserLogin(first.path, '')
        if (path?.kind === 'invite' && !path.organization) setLink({ url: serverLink('/mikka' + path.path) })
        setInviteFeedback(
          (result.outcomes ?? [])
            .filter((o) => !o.created)
            .map((o) =>
              t(
                o.reason === 'alreadyMember'
                  ? '{{email}} is already a workspace member'
                  : '{{email}} already has a pending invitation',
                { email: o.email },
              ),
            )
            .join(t('; ')),
        )
      }
    },
    onSuccess: () => {
      setEmail('')
      setIntent(crypto.randomUUID())
      void client.invalidateQueries({ queryKey })
    },
  })
  // A new token can reuse the same invitation ID. Only a settled read confirms this issuance.
  const issued = link?.issuance
  const valid =
    !organization ||
    target.pending?.some(
      (row) =>
        row.id === issued?.id && row.expiresAt === issued.expiresAt && Date.parse(row.expiresAt) > Date.now(),
    )
  useEffect(() => {
    if (valid === false && !invite.isPending) setLink(undefined)
  }, [valid, invite.isPending])
  const form = renderInviteForm(
    t,
    organization,
    !organization || target.canInviteAdmin,
    email,
    inviteRole,
    invite.isPending,
    inviteFeedback,
    valid && link ? link.url : undefined,
    () => {
      const addr = email.trim()
      if (addr && !invite.isPending) invite.mutate(addr)
    },
    (value) => {
      setEmail(value)
      rotateIntent()
    },
    (value) => {
      setInviteRole(value)
      rotateIntent()
    },
  )
  return { form, error: invite.error }
}

export function renderPendingInvitations(
  t: SettingsT,
  invitations: Pick<WorkspaceDetail['invitations'][number], 'id' | 'email' | 'role' | 'expiresAt'>[],
  isAdmin: boolean,
  revoke: { isPending: boolean; mutate: (id: string) => void },
) {
  if (!invitations.length) return null
  return (
    <Block title={t('Pending invitations · {{count, number}}', { count: invitations.length })}>
      <CardList>
        {invitations.map((inv) => (
          <Row
            key={inv.id}
            title={inv.email}
            meta={
              (inv.role === 'admin' ? t('Admin') : t('Member')) +
              ' · ' +
              t('Valid until {{date}}', { date: inv.expiresAt.slice(0, 10) })
            }
          >
            {isAdmin && (
              <Button disabled={revoke.isPending} onClick={() => revoke.mutate(inv.id)}>
                {t('Revoke invitation')}
              </Button>
            )}
          </Row>
        ))}
      </CardList>
    </Block>
  )
}
