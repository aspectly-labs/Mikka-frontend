import * as z from 'zod/mini'
import type { ThreadRow } from './thread'
import { ApiError } from './error'
import { type ServerControls, webServers, webTransport, selectedWebServer } from './servers'

// Narrow renderer projection of Mikka's BundledBridge. Secrets, server
// selection and the remote live ticket stay in the Electron main process.
export type LivePrepareResult = { id: string; expiresAt: number } | { status: 401 | 403 } | null

export type LiveBridge = {
  prepare(workspace: string): Promise<LivePrepareResult>
  connect(id: string): Promise<void>
  send(id: string, message: 'ping'): Promise<void>
  close(id: string): Promise<void>
  onEvent(
    listener: (event: { id: string; type: 'open' | 'message' | 'close' | 'error'; data?: string }) => void,
  ): () => void
}

export type Provider = 'google' | 'github'
type BrowserSignIn = { mode: 'sign-in' | 'sign-up'; next: '/'; addAccount: boolean; provider?: Provider }
type Host = {
  server?: ServerControls
  session(): Promise<unknown>
  signIn(input: BrowserSignIn): Promise<void>
  signInEmail(input: { email: string; password: string }): Promise<unknown>
  signOut(): Promise<void>
  onSessionChanged(listener: () => void): () => void
  live: LiveBridge
}

export const isDesktop = () => globalThis.location?.protocol === 'mikka:'

const desktopMenuCommand = z.union([
  z.object({
    type: z.enum([
      'tab.new',
      'tab.close',
      'tab.closeOthers',
      'tab.reopen',
      'tab.copyUrl',
      'tab.next',
      'tab.previous',
      'history.back',
      'history.forward',
      'settings.open',
      'thread.new',
      'computer.add',
    ]),
  }),
  z.object({ type: z.literal('tab.select'), index: z.int().check(z.gte(1), z.lte(9)) }),
])
export type DesktopMenuCommand = z.infer<typeof desktopMenuCommand>

type Preload = {
  app: {
    runtime: 'electron'
    serverUrl: string
    openExternal(url: string): Promise<void>
    requireUpdate?(): Promise<void>
    onMenuCommand?(listener: (command: unknown) => void): () => void
  }
  tray?: {
    update(state: {
      signedIn: boolean
      waiting: number
      threads: { title: string; href: string }[] | null
      hasMore: boolean
    }): Promise<void>
  }
  bundled: Host
  ssh: { autoLocal(): Promise<unknown> }
  notifications: {
    onClick(listener: (href: string) => void): () => void
    consumePendingClick(): Promise<string | null>
  }
}

function nativeBridge() {
  return (globalThis.window as (Window & { mikka?: Preload }) | undefined)?.mikka
}

function preload() {
  if (isDesktop() && location.host === 'app') return nativeBridge()
}

// Both hosted and bundled Electron use the same main-process enrollment decision.
export const isElectron = () => isDesktop() || nativeBridge()?.app?.runtime === 'electron'

export function localDeviceSetup() {
  const host = nativeBridge()
  if (host?.app?.runtime === 'electron') return host.ssh.autoLocal
}

function desktopApp() {
  const app = preload()?.app
  if (!app) throw new ApiError(503, 'desktop_preload_unavailable')
  return app
}

// Links leave the renderer. A selected installation can use a different mount.
export function serverLink(path: string) {
  const selected = isDesktop() ? desktopApp().serverUrl : selectedWebServer()
  const target = new URL(selected ?? location.origin)
  const link = new URL(path, target.origin)
  if (
    !['http:', 'https:'].includes(target.protocol) ||
    target.username ||
    target.password ||
    target.search ||
    target.hash ||
    link.origin !== target.origin ||
    link.username ||
    link.password
  )
    throw new ApiError(400, 'invalid_server_address')
  if (selected) link.pathname = link.pathname.replace(/^\/mikka(?=\/|$)/, target.pathname.replace(/\/$/, ''))
  return link.href
}

export function serverControls() {
  return isDesktop() ? preload()?.bundled?.server : webServers()
}

// With an active account, authenticated REST still goes to its own server.
// For an additional account on another server, use the sign-in target in main.
export async function desktopLoginTarget() {
  const servers = preload()?.bundled?.server
  if (!servers) return { serverUrl: isDesktop() ? desktopApp().serverUrl : location.origin + '/mikka' }
  const { current, target } = await servers.state()
  const serverUrl = target.url
  if (target.url === current.url) return { serverUrl }
  let methods = target.signIn
  if (!methods) {
    const result = await servers.probe(target.url)
    if (result.status !== 'ok' || result.server.url !== target.url || !result.server.signIn)
      throw new ApiError(503, 'desktop_server_unavailable')
    methods = result.server.signIn
  }
  return {
    serverUrl,
    methods: { googleEnabled: methods.google, githubEnabled: methods.github, emailEnabled: methods.email },
  }
}

const integrationSlug = /^[a-z][a-z0-9_]{0,63}$/

export function openDesktopIntegration(provider: string, workspace?: string, intent: string | null = null) {
  const app = desktopApp()
  const pending = provider === 'github' && intent
  const params: Record<string, string> = pending
    ? { section: 'plugins', app: provider, intent }
    : { section: 'integrations' }
  if (!pending) {
    if (integrationSlug.test(provider)) params.app = provider
    if (workspace) params.workspace = workspace
  }
  return app.openExternal(
    serverLink((pending ? '/mikka/?' : '/mikka/settings?') + new URLSearchParams(params)),
  )
}

export function desktop() {
  if (!isDesktop()) return
  const host = preload()?.bundled
  if (!host) throw new ApiError(503, 'desktop_preload_unavailable')
  return host
}

// A site cookie is shared across windows. Connected servers and Electron
// have separate sessions. Broadcast only invalidation, never account data.
const cookieSession =
  globalThis.window && !isDesktop() && typeof BroadcastChannel === 'function'
    ? new BroadcastChannel('mikka:cookie-session')
    : undefined

export function cookieSessionChanged<T>(result: T) {
  if (!selectedWebServer()) cookieSession?.postMessage(null)
  return result
}

const OAUTH_PENDING_KEY = 'mikka:oauth-pending'
const SAML_LOGOUT_PENDING_KEY = 'mikka:saml-logout-pending'
export function markOAuthPending() {
  try {
    globalThis.sessionStorage?.setItem(OAUTH_PENDING_KEY, '1')
  } catch {
    // boundary-fallback: browser sessionStorage may throw when storage is restricted
  }
}
export function consumeOAuthPending(notify: boolean) {
  try {
    if (!globalThis.sessionStorage?.getItem(OAUTH_PENDING_KEY)) return
    globalThis.sessionStorage.removeItem(OAUTH_PENDING_KEY)
    if (notify) cookieSessionChanged(undefined)
  } catch {
    // boundary-fallback: browser sessionStorage may throw when storage is restricted
  }
}
export function markSamlLogoutPending() {
  try {
    globalThis.sessionStorage?.setItem(SAML_LOGOUT_PENDING_KEY, '1')
  } catch {
    // boundary-fallback: browser sessionStorage may throw when storage is restricted
  }
}
export function consumeSamlLogoutPending(notify: boolean) {
  try {
    if (!globalThis.sessionStorage?.getItem(SAML_LOGOUT_PENDING_KEY)) return
    globalThis.sessionStorage.removeItem(SAML_LOGOUT_PENDING_KEY)
    if (notify) cookieSessionChanged(undefined)
  } catch {
    // boundary-fallback: browser sessionStorage may throw when storage is restricted
  }
}

export function onSessionChanged(listener: () => void) {
  if (isDesktop()) return preload()?.bundled?.onSessionChanged(listener)
  const unsubscribe = webTransport()?.subscribe(listener)
  const changed = () => {
    if (!selectedWebServer()) listener()
  }
  cookieSession?.addEventListener('message', changed)
  return () => {
    cookieSession?.removeEventListener('message', changed)
    unsubscribe?.()
  }
}

export function updateDesktopTray(state?: { waiting: number; rows: ThreadRow[] | null; hasMore: boolean }) {
  const tray = preload()?.tray
  if (!tray) return
  const rows = state?.rows
  const threads =
    rows
      ?.slice(0, 5)
      .map(({ threadId, title }) => ({ title: title.slice(0, 300), href: '/?view=thread%3A' + threadId })) ??
    null
  return tray.update({
    signedIn: !!state,
    waiting: Math.min(state?.waiting ?? 0, 9999),
    threads,
    hasMore: !!state?.hasMore || (rows?.length ?? 0) > (threads?.length ?? 0),
  })
}

export function requireDesktopUpdate() {
  return preload()?.app?.requireUpdate?.()
}

export function onDesktopThreadClick(
  open: (view: string) => void,
  onCommand?: (command: DesktopMenuCommand) => void,
) {
  const host = preload()
  if (!host?.notifications) return
  let active = true
  let stopMenu: (() => void) | undefined
  const visit = (href: string | null) => {
    if (!active || !href?.startsWith('/?')) return
    const view = new URLSearchParams(href.slice(2)).get('view')
    if (view === 'inbox' || view === 'threads' || view?.startsWith('thread:')) open(view)
  }
  const unsubscribe = host.notifications.onClick(visit)
  // A StrictMode probe may detach before consuming a cold-start click or pending menu command.
  queueMicrotask(() => {
    if (!active) return
    void host.notifications.consumePendingClick().then(visit)
    if (onCommand) {
      stopMenu = host.app?.onMenuCommand?.((raw) => {
        if (!active) return
        const parsed = desktopMenuCommand.safeParse(raw)
        if (parsed.success) onCommand(parsed.data)
      })
    }
  })
  return () => {
    active = false
    unsubscribe()
    stopMenu?.()
  }
}

const identity = z.nullable(z.object({ user: z.object({ id: z.string().check(z.minLength(1)) }) }))
const rejection = z.nullable(z.object({ code: z.optional(z.string()), status: z.optional(z.number()) }))

export async function desktopUser(host: Host) {
  return identity.parse(await host.session())?.user.id
}

export async function authenticateDesktop(host: Host, email: string, password: string) {
  const failure = rejection.parse(await host.signInEmail({ email, password }))
  if (failure) throw new ApiError(failure.status === 401 ? 400 : (failure.status ?? 400), failure.code)
  const user = await desktopUser(host)
  if (!user) throw new ApiError(401, 'desktop_session_expired')
  return user
}

// Browser only. The server binds the request to the selected account and
// registered callback. The browser never navigates to a supplied URL directly.
const state = z.string().check(z.regex(/^[A-Za-z0-9_-]{16,128}$/))
const desktopQuery = z.object({
  desktop: z.literal('1'),
  desktop_state: state,
  desktop_callback: z
    .string()
    .check(z.regex(/^http:\/\/(?:localhost|127\.0\.0\.1):[1-9]\d{0,4}\/auth\/callback$/)),
  addAccount: z.optional(z.literal('1')),
  continue: z.optional(z.enum(['google', 'github'])),
  desktop_next: z.optional(z.string()),
})
const webQuery = z.object({
  web: z.literal('1'),
  web_state: state,
  web_callback: z.string().check(z.maxLength(2048)),
})

function handoff(query: URLSearchParams, apiBase: string) {
  const input = Object.fromEntries(query)
  const invalid = { kind: 'invalid' } as const
  if (query.size !== Object.keys(input).length || query.has('oauth') || query.has('error')) return invalid
  if (query.has('web')) {
    const parsed = webQuery.safeParse(input)
    if (!parsed.success || query.has('desktop')) return invalid
    const { web_callback: callback, web_state: state } = parsed.data
    const url = URL.parse(callback)
    if (
      !url ||
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !url.pathname.endsWith('/api/web/complete')
    )
      return invalid
    return {
      kind: 'confirm',
      target: 'web',
      path: apiBase + '/api/web/return?' + new URLSearchParams({ state, callback }),
    } as const
  }
  const parsed = desktopQuery.safeParse(input)
  if (!parsed.success) return invalid
  const { desktop_callback, desktop_state, desktop_next, addAccount } = parsed.data
  const callback = URL.parse(desktop_callback)
  if (!callback?.port) return invalid
  callback.hostname = '127.0.0.1'
  const params = new URLSearchParams({
    state: desktop_state,
    callback: callback.href,
    next: desktop_next === '/settings' ? desktop_next : '/',
  })
  return {
    kind: 'confirm',
    target: 'desktop',
    provider: parsed.data.continue,
    addAccount: !!addAccount,
    path: apiBase + '/api/desktop/return?' + params,
  } as const
}

const slackReturn =
  /^\/api\/integrations\/slack\/connect\?intent=[A-Za-z0-9_-]{43}(?:&settings=(?:connections|integrations))?$/
const invitation = /^\/(invite|organization-invite)\/([a-f0-9]{64})$/

export function browserLogin(pathname: string, search: string, base = '') {
  const normBase = base.replace(/\/$/, '')
  const apiBase = normBase || '/mikka'
  const stripped =
    normBase && pathname.startsWith(normBase + '/') ? pathname.slice(normBase.length) : pathname
  const path = stripped.replace(/^\/mikka(?=\/)/, '').replace(/^\/(?:en|zh-CN)(?=\/)/, '')
  if (path === '/device' || path === '/oauth/consent')
    return { kind: path === '/device' ? 'device' : 'consent', path: path + search, search } as const
  const invite = invitation.exec(path)
  if (invite)
    return {
      kind: 'invite',
      path,
      token: invite[2],
      organization: invite[1] === 'organization-invite',
    } as const
  if (/^\/(?:invite|organization-invite)(?:\/|$)/.test(path)) return { kind: 'invalid' } as const
  if (path !== '/sign-in' && path !== '/sign-up') return null
  const query = new URLSearchParams(search)
  if (query.has('desktop') || query.has('web')) return handoff(query, apiBase)
  if (path === '/sign-in' && query.has('sig') && query.has('client_id')) {
    if (query.getAll('sig').length !== 1 || query.getAll('client_id').length !== 1)
      return { kind: 'invalid' } as const
    // Better Auth signs a fresh consent request when the authenticated user resumes.
    for (const name of new Set(query.keys()))
      if (
        ['sig', 'exp', 'prompt', 'oauth', 'continue', 'next', 'error'].includes(name) ||
        name.startsWith('ba_')
      )
        query.delete(name)
    return { kind: 'login', path: apiBase + '/api/auth/oauth2/authorize?' + query } as const
  }
  const targets = query.getAll('next')
  const next = targets.length === 1 ? targets[0] : '/'
  // API destinations stay under the backend mount even when the UI is served at /.
  if (next === '/api/integrations/composio/callback' || (path === '/sign-in' && slackReturn.test(next)))
    return { kind: 'login', path: apiBase + next } as const
  const allowed = invitation.test(next) || /^\/(?:settings)?(?:\?[\w&=:%.-]+)?$/.test(next)
  return { kind: 'login', path: normBase + (allowed ? next : '/') } as const
}

export function browserSignIn(mode: BrowserSignIn['mode'], addAccount: boolean, provider?: Provider) {
  const host = desktop()
  if (!host) throw new ApiError(400)
  return host.signIn({ mode, next: '/', addAccount, ...(provider && { provider }) })
}
