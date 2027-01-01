import type {
  DesktopEditorId,
  DesktopShellErrorCode,
  DeviceRepository,
  ThreadGitStatus,
  ThreadSummary,
} from '@mikka/client'

export type OpenInIdeMachineDetail = {
  spec: { sandboxId: string | null; deviceId: string | null; repoId: string | null }
  repo: { name: string; baseBranch: string | null; remoteUrl: string | null } | null
  worktreePath: string | null
} | null

export type WorkspaceOpenTarget = {
  localPath: string | null
  filePath: string | null
  copyPath: string | null
  branch: string | null
  gitCheckoutCommand: string | null
  kind: 'worktree' | 'local-copy' | 'copy-only'
  isMacPlatform: boolean
}

export const DESKTOP_EDITOR_CHOICES: readonly {
  id: 'editor:cursor' | 'editor:vscode'
  editor: DesktopEditorId
  labelKey: 'Open in Cursor' | 'Open in VS Code'
}[] = [
  { id: 'editor:cursor', editor: 'cursor', labelKey: 'Open in Cursor' },
  { id: 'editor:vscode', editor: 'vscode', labelKey: 'Open in VS Code' },
]

export const SHELL_ERROR_LABEL_KEYS = {
  editor_not_installed: 'Editor is not installed',
  terminal_not_available: 'Terminal is unavailable',
  path_not_allowed: 'Path is outside allowed repositories',
  path_not_found: 'Path not found on this computer',
  invalid_input: 'Unable to open path',
  launch_failed: 'Unable to open path',
} as const satisfies Record<DesktopShellErrorCode, string>

export function normalizeRepoSlug(raw: string | null | undefined): string | null {
  if (!raw) return null
  const cleaned = raw
    .trim()
    .replace(/\.git$/i, '')
    .replace(/^v2\/[^/]+\//i, '')
  if (!cleaned) return null
  const parts = cleaned.split(/[/:]/).filter(Boolean)
  if (parts.length < 2) return null
  return parts.slice(-2).join('/').toLowerCase()
}

export function isSafeGitBranchRef(branch: string | null | undefined): branch is string {
  if (!branch) return false
  const trimmed = branch.trim()
  if (!trimmed || trimmed.length > 255) return false
  if (trimmed.startsWith('-') || trimmed.startsWith('/') || trimmed.endsWith('/') || trimmed.endsWith('.'))
    return false
  if (trimmed.includes('..') || trimmed.includes('@{') || trimmed.endsWith('.lock')) return false
  return /^[A-Za-z0-9._/-]+$/.test(trimmed)
}

export function buildGitCheckoutCommand(branch: string | null | undefined): string | null {
  if (!isSafeGitBranchRef(branch)) return null
  return `git checkout ${branch.trim()}`
}

function matchEnrolledLocalPath(
  repositories: readonly DeviceRepository[] | undefined,
  localDeviceId: string | null | undefined,
  repoId: string | null | undefined,
  candidates: readonly (string | null | undefined)[],
): string | null {
  if (!repositories?.length || !localDeviceId) return null
  const localRepos = repositories.filter((repo) => repo.deviceId === localDeviceId && repo.localPath?.trim())
  if (!localRepos.length) return null
  if (repoId) {
    const byId = localRepos.find((repo) => repo.id === repoId)
    if (byId?.localPath?.trim()) return byId.localPath.trim()
  }
  const exact = new Set(candidates.map((c) => c?.trim()).filter((c): c is string => Boolean(c)))
  const slugs = new Set(candidates.map((c) => normalizeRepoSlug(c)).filter((c): c is string => Boolean(c)))
  for (const repo of localRepos) {
    const local = repo.localPath!.trim()
    if (
      exact.has(repo.repoKey) ||
      exact.has(repo.repoPath) ||
      (repo.remoteUrl && exact.has(repo.remoteUrl))
    ) {
      return local
    }
    const repoSlug = normalizeRepoSlug(repo.remoteUrl) ?? normalizeRepoSlug(repo.repoKey)
    if (repoSlug && slugs.has(repoSlug)) return local
  }
  return null
}

function resolveBranch(
  gitStatus: ThreadGitStatus | null | undefined,
  threadSummary: ThreadSummary | null | undefined,
): string | null {
  if (gitStatus?.availability === 'online') {
    return gitStatus.branch.detached ? null : gitStatus.branch.branch?.trim() || null
  }
  if (gitStatus?.availability === 'offline' && gitStatus.branch?.trim()) {
    return gitStatus.branch.trim()
  }
  if (threadSummary?.branch?.trim()) return threadSummary.branch.trim()
  return null
}

export function resolveWorkspaceOpenTarget({
  desktopShellAvailable,
  platform,
  localDeviceId,
  machineDetail,
  threadSummary,
  gitStatus,
  deviceRepos,
}: {
  desktopShellAvailable: boolean
  platform: string | null
  localDeviceId?: string | null
  machineDetail?: OpenInIdeMachineDetail
  threadSummary?: ThreadSummary | null
  gitStatus?: ThreadGitStatus | null
  deviceRepos?: readonly DeviceRepository[]
}): WorkspaceOpenTarget {
  const deviceId = desktopShellAvailable ? localDeviceId : null
  const isCloud = Boolean(machineDetail?.spec.sandboxId) || threadSummary?.machine?.kind === 'cloud'
  const directWorktree =
    !isCloud &&
    threadSummary?.machine?.kind !== 'server' &&
    deviceId &&
    machineDetail?.spec.deviceId === deviceId
      ? machineDetail.worktreePath?.trim() || null
      : null
  const localPath =
    directWorktree ??
    matchEnrolledLocalPath(deviceRepos, deviceId, machineDetail?.spec.repoId, [
      threadSummary?.repository,
      machineDetail?.repo?.remoteUrl,
      machineDetail?.repo?.name,
    ])
  const sandboxPath = machineDetail?.spec.sandboxId ? machineDetail.worktreePath?.trim() || null : null
  const branch = resolveBranch(gitStatus, threadSummary)
  const gitCheckoutCommand = buildGitCheckoutCommand(branch)
  return {
    localPath,
    filePath: null,
    copyPath: localPath ?? sandboxPath,
    branch,
    gitCheckoutCommand,
    kind: directWorktree ? 'worktree' : localPath ? 'local-copy' : 'copy-only',
    isMacPlatform: platform === 'darwin',
  }
}

export function fileOpenTarget(workspace: WorkspaceOpenTarget, filePath: string): WorkspaceOpenTarget | null {
  if (
    !filePath ||
    filePath !== filePath.trim() ||
    /^[a-z]:|^[/\\]/i.test(filePath) ||
    filePath.split(/[/\\]/).includes('..')
  )
    return null
  return { ...workspace, filePath, copyPath: filePath }
}
