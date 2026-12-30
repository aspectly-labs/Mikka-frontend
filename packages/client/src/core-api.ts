import * as z from 'zod/mini'
import { authenticateDesktop, desktop, desktopUser, desktopLoginTarget, type Provider } from './desktop'
import { ApiError, isUpgradeRequired } from './error'
import { accountSelection, selectedWebServer, webTransport } from './servers'
import * as work from './thread'
import { olderTurns } from './thread-foreman'
import { type Account, type Chat, type ThreadStart, workspaceResult } from './contracts'
import { bot, chatPage, chatPoll, commands, environments, modelMenu, modelOrder, switcher } from './contracts'
import { mutateRpc, request, rest, rpc } from './transport'

export function reconcile(previous: Chat | undefined, next: z.infer<typeof chatPoll>): Chat {
  if ('unchanged' in next) {
    if (!previous?.continuation || previous.botId !== next.botId || previous.version !== next.version)
      throw new ApiError(409)
    const { unchanged: _, metadata, ...state } = next
    return { ...previous, ...state, factoryFlow: next.factoryFlow, deviceTurn: next.deviceTurn, ...metadata }
  }
  if (next.after === undefined) return next
  if (
    !previous?.continuation ||
    previous.botId !== next.botId ||
    previous.continuation.after !== next.after ||
    previous.continuation.cursor !== next.baseCursor
  )
    throw new ApiError(409)
  const through = next.after
  const prefix = previous.items.filter((item) => !item.pending && item.position <= through)
  return {
    ...next,
    historyBefore: previous.historyBefore,
    items: [...prefix, ...next.items],
    artifacts: next.metadataRefresh ? next.artifacts : { ...previous.artifacts, ...next.artifacts },
  }
}

const requiredText = z.string().check(z.minLength(1))
const logoutTarget = z.object({
  target: z.nullable(
    z.object({
      providerId: z.string().check(z.regex(/^[A-Za-z0-9_-]{1,200}$/)),
      protocol: z.enum(['oidc', 'saml']),
    }),
  ),
})
const signedIn = z.object({ user: z.object({ id: requiredText }) })
const passwordResponse = z.union([
  signedIn,
  z.object({ twoFactorRedirect: z.literal(true), twoFactorMethods: z.array(requiredText) }),
])

// Rejected login credentials do not expire another account already open in the app.
function loginFailure(error: unknown): never {
  if (error instanceof ApiError && error.status === 401) throw new ApiError(400, error.code, error.requestId)
  throw error
}
const browserSession = z.nullable(
  z.object({
    user: z.object({ id: requiredText, email: requiredText }),
    session: z.object({ id: requiredText }),
  }),
)

export const isValidHeadSha = (sha: string | null | undefined): sha is string =>
  typeof sha === 'string' && /^[a-f0-9]{40}$/.test(sha)

export const coreApi = {
  // Confirm the browser cookie used by this server's authorization endpoints.
  // Workspace RPC can be routed to a different, selected self-hosted account.
  handoffSession: (signal?: AbortSignal) =>
    rest(browserSession, 'auth/get-session?disableCookieCache=true', { signal }),
  async signInConfig(signal: AbortSignal) {
    const { serverUrl, methods } = await desktopLoginTarget()
    const enabled =
      methods ??
      (await rest(
        z.object({ emailEnabled: z.boolean(), githubEnabled: z.boolean(), googleEnabled: z.boolean() }),
        'desktop/config',
        { signal },
      ))
    return { serverUrl, ...enabled }
  },
  async remoteLogin() {
    const directory = webTransport()
    const target = selectedWebServer()
    if (!directory || !target) throw new ApiError(409, 'web_connection_session_changed')
    return directory.signInToServer(target, true)
  },
  async providerLogin(input: { provider: Provider } | { email: string }, idempotencyKey: string) {
    const resume = new URL(location.href)
    resume.hash = ''
    for (const name of ['continue', 'addAccount', 'error', 'error_description'])
      resume.searchParams.delete(name)
    const callbackURL = resume.href
    resume.searchParams.set('error', 'sign-in')
    const callbacks = { callbackURL, errorCallbackURL: resume.href }
    const social = 'provider' in input
    const { url } = await rest(
      z.object({ url: requiredText }),
      social ? 'auth/sign-in/social' : 'auth/sign-in/sso',
      {
        body: social ? { ...input, ...callbacks, disableRedirect: true } : { ...input, ...callbacks },
        idempotencyKey,
      },
    ).catch(loginFailure)
    const destination = URL.parse(url)
    if (destination?.protocol !== 'https:' || destination.username || destination.password)
      throw new ApiError(502, 'invalid_provider_url')
    location.assign(destination.href)
  },
  modelOrder: (workspace: string, signal: AbortSignal) =>
    rpc(modelOrder, 'model-order.getModelOrder', [workspace], signal),
  devices: (signal: AbortSignal) =>
    rpc(
      z.array(
        z.object({
          id: z.uuid(),
          name: z.string(),
          enabled: z.boolean(),
          harnesses: z.array(z.object({ harness: z.string(), installed: z.boolean() })),
        }),
      ),
      'agents.listDevices',
      [],
      signal,
    ),
  deviceAgents: (signal: AbortSignal) =>
    rpc(
      z.array(
        z.object({ id: z.uuid(), name: z.string(), deviceId: z.nullable(z.uuid()), harness: z.string() }),
      ),
      'agents.listAgents',
      [],
      signal,
    ),
  startThread: (input: ThreadStart) =>
    mutateRpc(
      z.object({ threadId: z.uuid(), duplicate: z.boolean() }),
      'agents.startThread',
      [input],
      input.requestId,
    ),
  timeZone: (signal?: AbortSignal) => rpc(work.zone, 'preferences.getTimeZoneSetting', [], signal),
  reportZone: (zone: string, signal?: AbortSignal) =>
    mutateRpc(work.zone, 'preferences.reportTimeZone', [zone], undefined, signal),
  setZone: (zone: string, idempotencyKey?: string) =>
    mutateRpc(work.zone, 'preferences.setTimeZone', [zone], idempotencyKey),
  suggestions: (signal?: AbortSignal) => rest(work.suggestions, 'suggestions', { signal }),
  async refreshSuggestions(tz: string, locale: string, idempotencyKey?: string) {
    await request('suggestions?' + new URLSearchParams({ tz, locale }), {
      body: {},
      noContent: true,
      idempotencyKey,
    })
    return coreApi.suggestions()
  },
  async directory(cursor: work.Cursor, signal?: AbortSignal, filters?: work.DirectoryFilters) {
    const input = work.directoryQuery(cursor, filters)
    const page = await rpc(work.directory, 'task-runs.listConversations', [input], signal)
    return work.applyDirectoryScope(page, input.archived === true)
  },
  setConversationOrganization: (
    directoryId: string,
    field: 'archived' | 'pinned',
    value: boolean,
    idempotencyKey?: string,
  ) =>
    mutateRpc(
      z.nullable(z.object({ archived: z.boolean(), pinned: z.boolean() })),
      'task-runs.setConversationOrganization',
      [
        { kind: 'run', id: directoryId },
        { field, value },
      ],
      idempotencyKey,
    ),
  async resolveThreadId(reference: string, signal?: AbortSignal) {
    const thread = await rpc(
      z.nullable(z.object({ threadId: z.uuid() })),
      'agents.findThreadIssue',
      [reference],
      signal,
    )
    if (!thread) throw new ApiError(400, 'runNotFound')
    return thread.threadId
  },
  readThread(receipt: work.ReadReceipt, signal: AbortSignal) {
    const { id: runId, through, revision } = receipt
    const body = { action: 'read', runId, through, revision }
    return rest(z.object({ ok: z.literal(true) }), 'conversations/read-state', { body, signal })
  },
  async thread(threadId: string, previous?: work.DetailSource, signal?: AbortSignal) {
    // An earlier page may finish between issuing the request and receiving the updated window.
    const current = typeof previous === 'function' ? previous : () => previous
    const page = current()?.historyPage
    const after = page?.latest ? { chain: page.chain, count: page.count, position: page.latest } : undefined
    const read = async (cursor?: typeof after) => {
      const args = [null, threadId, { kind: 'history', after: cursor }]
      const page = await rpc(work.detail, 'agents.getIssueThread', args, signal)
      if (page.thread.threadId !== threadId) throw new ApiError(409, 'threadMismatch')
      return page
    }
    const next = await read(after)
    try {
      return work.mergeHistory(current(), next)
    } catch (error) {
      if (!after || !(error instanceof ApiError) || error.status !== 409) throw error
      const reset = await read()
      if (reset.historyPage.append) throw error
      return work.mergeHistory(current(), reset)
    }
  },
  async olderThread(threadId: string, before: work.Position | string, signal?: AbortSignal) {
    const action = 'agents.getOlderIssueThread'
    return typeof before === 'string'
      ? rpc(olderTurns, action, [null, threadId, { turnId: before }], signal)
      : rpc(work.older, action, [null, threadId, before], signal)
  },
  threadModelMenu: (threadId: string, expectedLatestRunId: string, signal?: AbortSignal) =>
    rpc(work.threadModelMenu, 'agents.getThreadModelMenu', [{ threadId, expectedLatestRunId }], signal),
  async replyToThread(
    threadId: string,
    account: Account,
    text: string,
    requestId: string,
    expectedLatestRunId?: string,
    target?: work.ReplyTarget,
  ) {
    const input = {
      threadId,
      ...(expectedLatestRunId ? { expectedLatestRunId } : {}),
      ...target,
      ...work.replyScope(account),
      text,
      requestId,
    }
    const data = await mutateRpc(work.threadReplyResult, 'agents.replyToThread', [input], requestId)
    if ('blocked' in data && data.blocked) throw new ApiError(400, data.blocked.reason)
    return data
  },
  changeQueuedThreadReply(account: Account, change: work.QueueChange, key: string) {
    const input = { ...change, ...work.replyScope(account) }
    return mutateRpc(work.queueChangeResult, 'agents.changeQueuedThreadReply', [input], key)
  },
  resumeThread(runId: string, keyId: string | null, key: string) {
    return keyId === null
      ? mutateRpc(work.recoveryResult, 'agents.retryQuotaPausedRun', [runId], key)
      : mutateRpc(work.recoveryResult, 'agents.resumeQuotaPausedRunOnApiKey', [runId, keyId], key)
  },
  async stopDeviceTurn(turn: NonNullable<Chat['deviceTurn']>, key: string) {
    const result = await mutateRpc(
      z.object({ stoppedTurnId: z.uuid() }),
      'agents.stopThread',
      [{ threadId: turn.threadId, expectedTurnId: turn.attemptId }],
      key,
    )
    return { stopped: result.stoppedTurnId === turn.attemptId }
  },
  stopThread: (
    threadId: string,
    target: { expectedTurnId: string } | { expectedLatestRunId: string },
    idempotencyKey?: string,
  ) =>
    mutateRpc(
      z.object({ stoppedRunIds: z.array(z.string()) }),
      'agents.stopThread',
      [{ threadId, ...target }],
      idempotencyKey,
    ),
  pulls: (threadId: string, signal?: AbortSignal) =>
    rpc(work.pulls, 'agents.listThreadPulls', [null, threadId], signal),
  async setMerge(threadId: string, pull: work.Pull, idempotencyKey?: string) {
    const { repo, number, headSha, autoMerge } = pull
    if (!autoMerge && !isValidHeadSha(headSha)) throw new ApiError(400)
    return mutateRpc(
      work.intent,
      'agents.setThreadPullMergeWhenReady',
      [
        null,
        threadId,
        autoMerge ? { repo, number, enabled: false } : { repo, number, enabled: true, headSha },
      ],
      idempotencyKey,
    )
  },
  syncMerges: (threadId: string, idempotencyKey?: string) =>
    mutateRpc(
      z.nullable(z.array(work.outcome)),
      'agents.syncThreadPullMerges',
      [null, threadId],
      idempotencyKey,
    ),
  image: (message: string, index: number) =>
    '/mikka/api/mobile/chat/image?' + new URLSearchParams({ message, index: String(index) }),
  async account(signal?: AbortSignal) {
    const host = desktop()
    const selection = accountSelection(host ? undefined : webTransport(), signal)
    if (selection.expired) return null
    try {
      const user = host ? await desktopUser(host) : selection.userId
      if (host && !user) return null
      signal?.throwIfAborted()
      const account = await rest(switcher, 'workspace/switcher', { signal }).finally(selection.verify)
      if (user && account.currentAccountId !== user)
        throw new ApiError(409, host ? 'desktop_session_changed' : 'web_connection_session_changed')
      return account
    } catch (error) {
      if (ApiError.isSessionExpired(error)) return null
      throw error
    }
  },
  async authenticate(
    email: string,
    password: string,
    name?: string,
    idempotencyKey?: string,
    turnstileToken?: string,
  ) {
    const host = desktop()
    if (host) {
      if (name !== undefined) throw new ApiError(400, 'desktop_signup_unsupported')
      return authenticateDesktop(host, email, password)
    }
    const signup = name !== undefined
    if (signup && !name.trim()) throw new ApiError(400)
    const result = await rest(passwordResponse, signup ? 'auth/sign-up/email' : 'auth/sign-in/email', {
      body: { email, password, name },
      idempotencyKey,
      turnstileToken: signup ? turnstileToken : undefined,
    }).catch(loginFailure)
    return 'user' in result ? result.user.id : result
  },
  async verifyTwoFactor(method: 'totp' | 'backup-code', code: string) {
    const { user } = await rest(signedIn, 'auth/two-factor/verify-' + method, { body: { code } }).catch(
      loginFailure,
    )
    return user.id
  },
  async signOut(idempotencyKey?: string) {
    const host = desktop()
    if (host) return host.signOut()
    const directory = webTransport()
    if (directory && selectedWebServer()) return directory.signOut()
    const session = directory?.getSnapshot()
    const descriptor = await rest(logoutTarget, 'enterprise/logout-target', { redirect: 'error' }).catch(
      (error) => {
        if (
          isUpgradeRequired(error) ||
          (error instanceof ApiError && error.code === 'web_connection_session_changed')
        )
          throw error
        return null // The optional routing endpoint may be unavailable. Local logout must still work.
      },
    )
    if (directory?.getSnapshot() !== session) throw new ApiError(409, 'web_connection_session_changed')
    const target = descriptor?.target
    if (target?.protocol === 'saml')
      return { action: '/mikka/api/auth/sso/saml2/logout/' + target.providerId }
    let destination: URL | null = null
    if (target?.protocol === 'oidc') {
      const { url, upstream } = await rest(
        z.object({
          localSessionRevoked: z.literal(true),
          upstream: z.enum(['requested', 'not_supported', 'unavailable']),
          url: requiredText,
        }),
        'auth/sso/oidc/logout/' + target.providerId,
        { body: {}, idempotencyKey, redirect: 'error' },
      )
      destination = URL.parse(url)
      if (
        !destination ||
        destination.username ||
        destination.password ||
        destination.hash ||
        (upstream === 'requested'
          ? destination.protocol !== 'https:'
          : destination.href !== location.origin + '/mikka/sign-in')
      )
        throw new ApiError(502, 'invalid_provider_url')
    } else await request('auth/sign-out', { body: {}, idempotencyKey })
    if (directory?.getSnapshot() !== session) return
    await directory?.switchServer(null)
    if (destination && !selectedWebServer()) return { url: destination.href }
  },
  createWorkspace: (name: string, idempotencyKey?: string) =>
    mutateRpc(workspaceResult, 'workspace.createWorkspace', [name], idempotencyKey),
  workspaceLink: (slug: string, signal: AbortSignal) =>
    rpc(z.nullable(z.object({ workspaceId: z.uuid() })), 'desktop.workspaceLink', [slug], signal),
  switchWorkspace: (id: string, accountId?: string, idempotencyKey?: string) =>
    mutateRpc(
      z.object({ ok: z.literal(true), data: z.object({ workspaceId: z.literal(id) }) }),
      'workspace.switchWorkspace',
      [accountId ? { workspaceId: id, accountId } : id],
      idempotencyKey,
    ),
  bots: (workspaceId: string, signal?: AbortSignal) =>
    rpc(z.array(bot), 'bots.listBotsForWorkspace', [workspaceId], signal),
  environments: (workspaceId: string, signal?: AbortSignal) =>
    rpc(environments, 'bots.listBotEnvironments', [workspaceId], signal),
  createBot: (workspaceId: string, name: string, environmentId?: string, idempotencyKey?: string) =>
    mutateRpc(
      bot,
      'bots.createBot',
      [{ name, environmentId, shape: 'droid', visibility: 'private' }, workspaceId],
      idempotencyKey,
    ),
  createEnvironment: (workspaceId: string, name: string, idempotencyKey?: string) =>
    mutateRpc(
      z.object({ id: z.uuid() }),
      'project-resources.saveEnvironment',
      [{ workspaceId, name, scope: 'workspace', configuration: { repositoryKeys: [] } }],
      idempotencyKey,
    ),
  async history(id: string, signal?: AbortSignal, previous?: Chat) {
    const artifactIds = Object.keys(previous?.artifacts ?? {})
    const sourceIds = Object.keys(previous?.sources ?? {})
    const held =
      previous?.botId === id && previous.continuation && Math.max(sourceIds.length, artifactIds.length) <= 400
        ? previous
        : undefined
    const args = held
      ? [id, held.version ?? { $mikka: 'undefined' }, { ...held.continuation, artifactIds, sourceIds }]
      : [id]
    const result = await rpc(
      z.object({ chat: chatPoll.check(z.refine((view) => view.botId === id)) }),
      'coordinator.syncCoordinatorChat',
      args,
      signal,
    )
    const chat = reconcile(held, result.chat)
    // A missing grant clears the label. Keep only known IDs for the next access check.
    if (held) for (const key of sourceIds) chat.sources[key] ??= null
    return chat
  },
  older: (id: string, before: number, signal?: AbortSignal) =>
    rpc(chatPage, 'coordinator.coordinatorHistory', [id, before - 1, 100], signal),
  stop: (id: string, idempotencyKey?: string) =>
    mutateRpc(z.object({ stopped: z.boolean() }), 'coordinator.stopCoordinatorTurn', [id], idempotencyKey),
  retry: (id: string, idempotencyKey?: string) =>
    mutateRpc(z.object({ queued: z.boolean() }), 'coordinator.retryCoordinatorTurn', [id], idempotencyKey),
  commands: (id: string, signal?: AbortSignal) => rpc(commands, 'coordinator.getBotCommands', [id], signal),
  models: (id: string, workspaceId: string, signal?: AbortSignal) =>
    rpc(modelMenu, 'execution-settings.getBotModelMenu', [id, workspaceId], signal),
  chooseEffort: (id: string, effort: string | null, idempotencyKey?: string) =>
    mutateRpc(modelMenu, 'execution-settings.setChatModelOptions', [id, { effort }], idempotencyKey),
  chooseModel: (id: string, option: string, idempotencyKey?: string) =>
    mutateRpc(modelMenu, 'execution-settings.chooseBotModel', [id, option], idempotencyKey),
}
