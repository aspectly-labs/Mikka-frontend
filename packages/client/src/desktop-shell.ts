import * as z from 'zod/mini'
import { isDesktop } from './desktop'
import { ApiError } from './error'

const DESKTOP_EDITORS = ['cursor', 'vscode', 'zed', 'windsurf'] as const
export type DesktopEditorId = (typeof DESKTOP_EDITORS)[number]

export type DesktopOpenInEditorInput = {
  path: string
  filePath?: string
  line?: number
  editor?: DesktopEditorId
}

export type DesktopOpenPathInput = {
  path: string
  filePath?: string
}

const desktopShellErrorCode = z.enum([
  'path_not_allowed',
  'path_not_found',
  'editor_not_installed',
  'terminal_not_available',
  'invalid_input',
  'launch_failed',
])
export type DesktopShellErrorCode = z.infer<typeof desktopShellErrorCode>

const desktopShellResult = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), code: desktopShellErrorCode }),
])
export type DesktopShellResult = z.infer<typeof desktopShellResult>

const desktopLocalDeviceStatus = z.object({
  status: z.enum(['online', 'connecting', 'offline']),
  deviceId: z.nullable(z.string()),
  workspaceId: z.nullable(z.string()),
  signedIn: z.boolean(),
  server: z.nullable(z.enum(['online', 'offline', 'unregistered'])),
})
export type DesktopLocalDeviceStatus = z.infer<typeof desktopLocalDeviceStatus>

type ShellPreload = {
  app?: { runtime?: string }
  shell?: {
    openInEditor(input: DesktopOpenInEditorInput): Promise<unknown>
    openInTerminal(input: DesktopOpenPathInput): Promise<unknown>
    revealPath(input: DesktopOpenPathInput): Promise<unknown>
  }
  device?: {
    status(): Promise<unknown>
  }
}

function shellBridge() {
  if (!isDesktop() || globalThis.location?.host !== 'app') return undefined
  return (globalThis.window as (Window & { mikka?: ShellPreload }) | undefined)?.mikka
}

export function hasDesktopShell(): boolean {
  const shell = shellBridge()?.shell
  return Boolean(
    shell &&
    typeof shell.openInEditor === 'function' &&
    typeof shell.openInTerminal === 'function' &&
    typeof shell.revealPath === 'function',
  )
}

export function desktopPlatform(): string | null {
  const raw = globalThis.document?.documentElement?.dataset?.desktopPlatform
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null
}

export async function localDeviceStatus(): Promise<DesktopLocalDeviceStatus | null> {
  const statusFn = shellBridge()?.device?.status
  if (typeof statusFn !== 'function') return null
  return desktopLocalDeviceStatus.parse(await statusFn())
}

function sanitizePathInput(input: DesktopOpenPathInput): DesktopOpenPathInput | null {
  const path = input.path.trim()
  if (!path) return null
  const filePath = input.filePath?.trim()
  return filePath ? { path, filePath } : { path }
}

function requireShell() {
  const shell = shellBridge()?.shell
  if (
    !shell ||
    typeof shell.openInEditor !== 'function' ||
    typeof shell.openInTerminal !== 'function' ||
    typeof shell.revealPath !== 'function'
  ) {
    throw new ApiError(503, 'desktop_shell_unavailable')
  }
  return shell
}

export async function openInDesktopEditor(input: DesktopOpenInEditorInput): Promise<DesktopShellResult> {
  const shell = requireShell()
  const base = sanitizePathInput(input)
  if (!base) return { ok: false, code: 'invalid_input' }
  const payload: DesktopOpenInEditorInput = {
    ...base,
    ...(input.editor && { editor: input.editor }),
    ...(typeof input.line === 'number' && Number.isInteger(input.line) && input.line > 0
      ? { line: input.line }
      : {}),
  }
  return desktopShellResult.parse(await shell.openInEditor(payload))
}

export async function openInDesktopTerminal(input: DesktopOpenPathInput): Promise<DesktopShellResult> {
  const shell = requireShell()
  const payload = sanitizePathInput(input)
  if (!payload) return { ok: false, code: 'invalid_input' }
  return desktopShellResult.parse(await shell.openInTerminal(payload))
}

export async function revealDesktopPath(input: DesktopOpenPathInput): Promise<DesktopShellResult> {
  const shell = requireShell()
  const payload = sanitizePathInput(input)
  if (!payload) return { ok: false, code: 'invalid_input' }
  return desktopShellResult.parse(await shell.revealPath(payload))
}
