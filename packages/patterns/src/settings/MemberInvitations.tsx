import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, browserLogin, serverLink, type MemberRole, type WorkspaceDetail } from '@mikka/client'
import { Button, Input, Picker } from '@mikka/ui'
import { ChevronDown, UserPlus } from 'lucide-react'
import { Block, CardList, CopyButton, Row } from './shared'

export const ROLES: { id: MemberRole; label: string }[] = [
  { id: 'member', label: '成员' },
  { id: 'admin', label: '管理员' },
]

type Issuance = { id: string; expiresAt: string }
type Target =
  | { workspaceId: string }
  | { organizationId: string; canInviteAdmin: boolean; pending: Issuance[] | undefined }

export function useMemberInvitation(target: Target, queryKey: string[]) {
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
            address + (outcome.reason === 'alreadyMember' ? ' 已是组织成员' : ' 已有待处理邀请'),
          )
      } else {
        const result = await api.inviteMembers(target.workspaceId, [address], inviteRole, intent)
        const first = result.data[0]
        const path = first && browserLogin(first.path, '')
        if (path?.kind === 'invite' && !path.organization) setLink({ url: serverLink('/mikka' + path.path) })
        setInviteFeedback(
          (result.outcomes ?? [])
            .filter((o) => !o.created)
            .map((o) => o.email + (o.reason === 'alreadyMember' ? ' 已是工作区成员' : ' 已有待处理邀请'))
            .join('；'),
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
  const form = (
    <form
      className="flex flex-col gap-3 rounded-xl border bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault()
        const addr = email.trim()
        if (addr && !invite.isPending) invite.mutate(addr)
      }}
    >
      <h2 className="text-sm font-medium">{organization ? '邀请组织成员' : '邀请成员'}</h2>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <Input
            type="email"
            name="inviteEmail"
            aria-label={organization ? '组织成员邮箱' : '成员邮箱'}
            disabled={invite.isPending}
            placeholder="teammate@example.com"
            required
            maxLength={254}
            value={email}
            onChange={(e) => {
              setEmail(e.currentTarget.value)
              rotateIntent()
            }}
          />
        </div>
        {(!organization || target.canInviteAdmin) && (
          <Picker
            disabled={invite.isPending}
            label={organization ? '组织邀请角色' : '邀请角色'}
            value={inviteRole}
            items={ROLES}
            change={(v) => {
              setInviteRole(v as MemberRole)
              rotateIntent()
            }}
          >
            <span>{inviteRole === 'admin' ? '管理员' : '成员'}</span>
            <ChevronDown />
          </Picker>
        )}
        <Button type="submit" variant="primary" disabled={invite.isPending}>
          <UserPlus />
          {organization ? '发送组织邀请' : '发送邀请'}
        </Button>
      </div>
      {inviteFeedback && (
        <p role="status" className="text-xs text-muted-foreground">
          {inviteFeedback}
        </p>
      )}
      {valid && link && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted p-2 text-xs"
        >
          <span className="truncate">{link.url}</span>
          <CopyButton text={link.url} label="复制链接" />
        </div>
      )}
    </form>
  )
  return { form, error: invite.error }
}

export function renderPendingInvitations(
  invitations: Pick<WorkspaceDetail['invitations'][number], 'id' | 'email' | 'role' | 'expiresAt'>[],
  isAdmin: boolean,
  revoke: { isPending: boolean; mutate: (id: string) => void },
) {
  if (!invitations.length) return null
  return (
    <Block title={'待处理邀请 · ' + invitations.length}>
      <CardList>
        {invitations.map((inv) => (
          <Row
            key={inv.id}
            title={inv.email}
            meta={(inv.role === 'admin' ? '管理员' : '成员') + ' · 有效期至 ' + inv.expiresAt.slice(0, 10)}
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
  )
}
