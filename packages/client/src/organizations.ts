import * as z from 'zod/mini'
import { browserLogin } from './desktop'
import { memberRole, type MemberRole } from './settings'
import { rest } from './transport'

const role = z.enum(['owner', 'admin', 'member'])
const directory = z.object({
  organizations: z.array(z.object({ id: z.uuid(), name: z.string(), role })),
})
const roster = z.object({
  members: z.array(z.object({ userId: z.string(), name: z.string(), email: z.string(), role })),
})
const expiresAt = z.iso.datetime({ offset: true })
const invitations = z.object({
  invitations: z.array(
    z.object({
      id: z.uuid(),
      email: z.string(),
      role: memberRole,
      status: z.enum(['pending', 'accepted', 'revoked']),
      expiresAt,
    }),
  ),
})
const issued = z.object({
  outcomes: z.tuple([
    z.discriminatedUnion('created', [
      z.object({
        created: z.literal(true),
        expiresAt,
        id: z.uuid(),
        path: z.string().check(
          z.refine((path) => {
            const invite = browserLogin(path, '')
            return invite?.kind === 'invite' && invite.organization && invite.path === path
          }),
        ),
      }),
      z.object({ created: z.literal(false), reason: z.enum(['duplicate', 'alreadyMember', 'pending']) }),
    ]),
  ]),
})
const audit = z.object({
  events: z.array(
    z.object({
      id: z.uuid(),
      actorId: z.string(),
      action: z.string(),
      result: z.enum(['success', 'denied', 'failure']),
      createdAt: z.iso.datetime({ offset: true }),
    }),
  ),
  nextCursor: z.nullable(z.string()),
})

export const organizationApi = {
  organizations: (signal: AbortSignal) => rest(directory, 'organizations', { signal }),
  organizationMembers: (id: string, signal: AbortSignal) =>
    rest(roster, 'organizations/' + encodeURIComponent(id) + '/members', { signal }),
  organizationInvitations: (id: string, signal: AbortSignal) =>
    rest(invitations, 'organizations/' + encodeURIComponent(id) + '/invitations', { signal }),
  inviteOrganizationMember: (id: string, email: string, role: MemberRole, idempotencyKey: string) =>
    rest(issued, 'organizations/' + encodeURIComponent(id) + '/invitations', {
      body: { emails: [email], role },
      idempotencyKey,
    }),
  revokeOrganizationInvitation: (id: string, invitationId: string, idempotencyKey: string) =>
    rest(z.object({ revoked: z.literal(true) }), 'organizations/' + encodeURIComponent(id) + '/invitations', {
      method: 'DELETE',
      body: { invitationId },
      idempotencyKey,
    }),
  organizationAudit: (id: string, cursor: string, signal: AbortSignal) =>
    rest(
      audit,
      'organizations/' +
        encodeURIComponent(id) +
        '/audit-log?view=events' +
        (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
      { signal },
    ),
}
