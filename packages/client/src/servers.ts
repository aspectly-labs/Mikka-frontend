import type * as z from 'zod/mini'
import type { serverLabel } from './contracts'
import { ApiError } from './error'

export type ServerInfo = z.infer<typeof serverLabel> & {
  version: string | null
  readonly?: boolean
  accounts: number
  users?: { id: string; email: string }[]
  signIn: { google: boolean; github: boolean; email: boolean } | null
}

export type ServerState = { current: ServerInfo; target: ServerInfo; servers: ServerInfo[] }
export type ServerProbe =
  | { status: 'ok'; server: ServerInfo }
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
  select(url: string | null, userId?: string): Promise<ServerState>
  disconnect(url: string): Promise<ServerState>
}

type Remote = Pick<ServerInfo, 'url' | 'name' | 'version' | 'signIn'>
type Directory = {
  siteLinkKind(url: URL): 'authentication' | 'github' | 'workspace' | null
  readConnectedFrame(path: string, signal: AbortSignal): Promise<string>
  openConnectedAsset(path: string, kind: 'frame' | 'download'): Promise<void>
  liveAllowed(url: string): boolean
  getSnapshot(): {
    version: number
    account: { server: string; user: { id: string } } | null
    expiredServer: string | null
  }
  subscribe(listener: () => void): () => void
  getServers(): (Remote & { accounts: { user: { id: string; email: string } }[] })[]
  addServer(
    address: string,
  ): Promise<Exclude<ServerProbe, { status: 'ok' }> | { status: 'ok'; server: Remote }>
  switchServer(server: string | null, userId?: string): Promise<void>
  signInToServer(server: string, probe: boolean): Promise<void>
  disconnectServer(server: string): Promise<void>
  signOut(): Promise<void>
}

// Installed by the web entry. The transport owns the account and never exposes its bearer.
const installed = Symbol.for('mikka.web.server-transport')
type Browser = typeof globalThis & { [installed]?: ((response: Response) => boolean) & Directory }
export const webTransport = () => (globalThis as Browser)[installed]
export const isSiteLink = (href: string = location.href) =>
  Boolean(webTransport()?.siteLinkKind(new URL(href, location.href)))

export function selectedWebServer() {
  const snapshot = webTransport()?.getSnapshot()
  return snapshot?.account?.server ?? snapshot?.expiredServer
}

// Check failures as well as successes. A late 401 from another installation
// must never end the newly selected session, even for an identical user ID.
export function accountSelection(directory: Directory | undefined, signal?: AbortSignal) {
  const selected = directory?.getSnapshot()
  const userId = selected?.account?.user.id
  const server = selected?.account?.server
  const version = selected?.version
  const expired = selected?.expiredServer
  return {
    userId,
    expired: Boolean(expired && !selected?.account),
    verify() {
      signal?.throwIfAborted()
      const current = directory?.getSnapshot()
      if (
        current?.version !== version ||
        current?.account?.server !== server ||
        current?.account?.user.id !== userId ||
        current?.expiredServer !== expired
      )
        throw new ApiError(409, 'web_connection_session_changed')
    },
  }
}

export function connectedAssets() {
  const directory = webTransport()
  if (!directory || !selectedWebServer()) return
  return {
    version: directory.getSnapshot().version,
    read: directory.readConnectedFrame,
    open: directory.openConnectedAsset,
  }
}

function remoteServer(server: Remote, users: NonNullable<ServerInfo['users']> = []): ServerInfo {
  const { url, name, version, signIn } = server
  return { url, name, version, signIn, accounts: users.length, users, cloud: false }
}

export function webServers(): ServerControls | undefined {
  const directory = webTransport()
  if (!directory) return
  const state = async () => {
    const site: ServerInfo = {
      url: location.origin + '/mikka',
      name: location.hostname,
      cloud: true,
      version: null,
      signIn: null,
      readonly: true,
      accounts: 0,
    }
    const servers = [
      site,
      ...directory.getServers().map((s) =>
        remoteServer(
          s,
          s.accounts.map(({ user: { id, email } }) => ({ id, email })),
        ),
      ),
    ]
    const active = selectedWebServer()
    // Disconnect can remove the directory entry while the sign-in target
    // intentionally remains pinned to that installation.
    const current = active
      ? (servers.find((s) => s.url === active) ??
        remoteServer({ url: active, name: new URL(active).host, version: null, signIn: null }))
      : site
    if (!servers.includes(current)) servers.push(current)
    return { current, target: current, servers }
  }
  return {
    state,
    async probe(address) {
      const result = await directory.addServer(address)
      return result.status === 'ok' ? { status: 'ok', server: remoteServer(result.server) } : result
    },
    async select(url, userId) {
      if (url && !userId) await directory.signInToServer(url, true)
      else await directory.switchServer(url, userId)
      return state()
    },
    async disconnect(url) {
      await directory.disconnectServer(url)
      return state()
    },
  }
}
