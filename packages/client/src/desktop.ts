import * as z from 'zod/mini'
import { ApiError } from './error'
import type { serverLabel } from './contracts'

// Narrow renderer projection of Mikka's BundledBridge. Secrets, server
// selection and the remote live ticket stay in the Electron main process.
export type LiveBridge = {
  prepare(workspace: string): Promise<{ id: string; expiresAt: number } | null>
  connect(id: string): Promise<void>
  send(id: string, message: 'ping'): Promise<void>
  close(id: string): Promise<void>
  onEvent(
    listener: (event: { id: string; type: 'open' | 'message' | 'close' | 'error'; data?: string }) => void,
  ): () => void
}

export type DesktopServer = z.infer<typeof serverLabel> & {
  version: string | null
  readonly?: boolean
  accounts: number
  signIn: { google: boolean; github: boolean; email: boolean } | null
}

export type ServerState = { current: DesktopServer; target: DesktopServer; servers: DesktopServer[] }
export type ServerProbe =
  | { status: 'ok'; server: DesktopServer }
  | {
      status:
        | 'invalid_address'
        | 'https_required'
        | 'unreachable'
        | 'not_mikka'
        | 'server_update_required'
        | 'app_update_required'
        | 'web_disabled'
    }

export type ServerControls = {
  state(): Promise<ServerState>
  probe(address: string): Promise<ServerProbe>
  select(url: string | null): Promise<ServerState>
  disconnect(url: string): Promise<ServerState>
}

type Host = {
  server?: ServerControls
  session(): Promise<unknown>
  signIn(input: { mode: 'sign-up'; next: '/'; addAccount: boolean }): Promise<void>
  signInEmail(input: { email: string; password: string }): Promise<unknown>
  signOut(): Promise<void>
  onSessionChanged(listener: () => void): () => void
  live: LiveBridge
}

export const isDesktop = () => globalThis.location?.protocol === 'mikka:'

type Preload = {
  app: { runtime: 'electron'; serverUrl: string; openExternal(url: string): Promise<void> }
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
export function localDeviceSetup() {
  const host = nativeBridge()
  if (host?.app?.runtime === 'electron') return host.ssh.autoLocal
}

function desktopApp() {
  const app = preload()?.app
  if (!app) throw new ApiError(503, 'desktop_preload_unavailable')
  return app
}

export function serverOrigin() {
  return isDesktop() ? new URL(desktopApp().serverUrl).origin : globalThis.location?.origin
}

export function desktopServers() {
  return preload()?.bundled?.server
}

// With an active account, authenticated REST still goes to its own server.
// For an additional account on another server, use the sign-in target in main.
export async function desktopLoginTarget() {
  const servers = desktopServers()
  if (!servers) return { origin: serverOrigin() }
  const { current, target } = await servers.state()
  const { origin } = new URL(target.url)
  if (target.url === current.url) return { origin }
  let methods = target.signIn
  if (!methods) {
    const result = await servers.probe(target.url)
    if (result.status !== 'ok' || result.server.url !== target.url || !result.server.signIn)
      throw new ApiError(503, 'desktop_server_unavailable')
    methods = result.server.signIn
  }
  return {
    origin,
    methods: { googleEnabled: methods.google, githubEnabled: methods.github, emailEnabled: methods.email },
  }
}

export function openDesktopIntegration(
  provider: 'github' | 'slack',
  workspace: string,
  intent: string | null,
) {
  const app = desktopApp()
  const path =
    provider === 'github' && intent
      ? '/mikka/?section=plugins&app=github&intent=' + encodeURIComponent(intent)
      : '/mikka/settings?section=integrations&app=' + provider + '&workspace=' + encodeURIComponent(workspace)
  return app.openExternal(new URL(path, app.serverUrl).href)
}

export function desktop() {
  if (!isDesktop()) return
  const host = preload()?.bundled
  if (!host) throw new ApiError(503, 'desktop_preload_unavailable')
  return host
}

export function onDesktopSessionChanged(listener: () => void) {
  return preload()?.bundled?.onSessionChanged(listener)
}

export function onDesktopThreadClick(open: (view: string) => void) {
  const notifications = preload()?.notifications
  if (!notifications) return
  const visit = (href: string | null) => {
    if (!href?.startsWith('/?')) return
    const view = new URLSearchParams(href.slice(2)).get('view')
    if (view?.startsWith('thread:')) open(view)
  }
  const unsubscribe = notifications.onClick(visit)
  void notifications.consumePendingClick().then(visit)
  return unsubscribe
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
const handoffQuery = z.object({
  desktop: z.literal('1'),
  desktop_state: z.string().check(z.regex(/^[A-Za-z0-9_-]{16,128}$/)),
  desktop_callback: z
    .string()
    .check(z.regex(/^http:\/\/(?:localhost|127\.0\.0\.1):[1-9]\d{0,4}\/auth\/callback$/)),
  addAccount: z.optional(z.literal('1')),
  desktop_next: z.optional(z.string()),
})

export function desktopHandoff(search: string) {
  const query = new URLSearchParams(search)
  if (!query.has('desktop')) return null
  const input = Object.fromEntries(query)
  const parsed = handoffQuery.safeParse(input)
  if (!parsed.success || query.has('oauth') || query.size !== Object.keys(input).length)
    return { kind: 'invalid' } as const
  const { desktop_callback, desktop_state, desktop_next, addAccount } = parsed.data
  const port = Number(desktop_callback.split(':')[2].split('/')[0])
  if (port > 65535 || port === 80) return { kind: 'invalid' } as const
  const params = new URLSearchParams({
    state: desktop_state,
    callback: desktop_callback.replace('localhost', '127.0.0.1'),
    next: desktop_next === '/settings' ? desktop_next : '/',
  })
  return { kind: 'confirm', addAccount: !!addAccount, path: '/mikka/api/desktop/return?' + params } as const
}

const invitation = /^\/(invite|organization-invite)\/([a-f0-9]{64})$/

export function browserLogin(pathname: string, search: string) {
  const path = pathname.replace(/^\/mikka(?=\/)/, '').replace(/^\/(?:en|zh-CN)(?=\/)/, '')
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
  const handoff = desktopHandoff(search)
  if (handoff) return handoff
  const query = new URLSearchParams(search)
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
    return { kind: 'login', path: '/api/auth/oauth2/authorize?' + query } as const
  }
  const targets = query.getAll('next')
  const next = targets.length === 1 ? targets[0] : '/'
  // The callback reads the in-progress connection from its own server-side cookie.
  return {
    kind: 'login',
    path:
      next === '/api/integrations/composio/callback' ||
      invitation.test(next) ||
      /^\/(?:settings)?(?:\?[\w&=:%.-]+)?$/.test(next)
        ? next
        : '/',
  } as const
}

export function registerFromDesktop(addAccount: boolean) {
  const host = desktop()
  if (!host) throw new ApiError(400)
  return host.signIn({ mode: 'sign-up', next: '/', addAccount })
}
