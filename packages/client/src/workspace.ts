import {
  array as a,
  boolean,
  enum as en,
  extend,
  int,
  iso,
  literal as lit,
  minLength,
  nonnegative,
  null as zNull,
  nullable as nul,
  nullish as nsh,
  object as o,
  optional as opt,
  pipe,
  positive,
  refine,
  regex,
  string,
  transform,
  union,
  uuid as zuuid,
  type infer as Infer,
} from 'zod/mini'

const str = string()
const nonEmpty = string().check(minLength(1))
const bool = boolean()
const uuid = zuuid()
const intPos = int().check(positive())
const nonNegInt = int().check(nonnegative())
const sha = string().check(regex(/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/))
const isoDatetime = iso.datetime({ offset: true })

export function isSafeGitHubFileUrl(url: string | null | undefined): url is string {
  if (!url) return false
  const trimmed = url.trim()
  if (!trimmed || /[\s\\]/.test(trimmed)) return false
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:') return false
    if (parsed.hostname !== 'github.com') return false
    if (parsed.port || parsed.username || parsed.password) return false
    const segments = parsed.pathname.split('/').filter(Boolean)
    return segments.length >= 2
  } catch {
    // boundary-fallback: URL constructor throws TypeError on malformed external file URLs
    return false
  }
}

const safeGitHubFileUrl = opt(
  pipe(
    str,
    transform((value) => (isSafeGitHubFileUrl(value) ? value.trim() : undefined)),
  ),
)

// 1. Real Git Checkpoint Diffs (`agents.getThreadChanges`, aligned 1:1 with Mikka lib/thread-changes.ts)
export const threadDiffLine = union([
  o({ kind: lit('context'), old: nonNegInt, new: nonNegInt, text: str }),
  o({ kind: lit('added'), old: zNull(), new: nonNegInt, text: str }),
  o({ kind: lit('removed'), old: nonNegInt, new: zNull(), text: str }),
])
export type ThreadDiffLine = Infer<typeof threadDiffLine>

export const threadDiffBlock = union([
  o({ kind: lit('line'), line: threadDiffLine }),
  o({ kind: lit('unchanged'), count: intPos }),
])
export type ThreadDiffBlock = Infer<typeof threadDiffBlock>

const changedFileBase = o({
  path: nonEmpty,
  binary: bool,
  additions: nonNegInt,
  deletions: nonNegInt,
  blocks: a(threadDiffBlock),
  url: safeGitHubFileUrl,
})

export const changedFile = union([
  extend(changedFileBase, { status: lit('renamed'), previousPath: nonEmpty }),
  extend(changedFileBase, { status: en(['added', 'deleted', 'modified']), previousPath: zNull() }),
])
export type ChangedFile = Infer<typeof changedFile>

export const threadChanges = o({
  files: a(changedFile).check(minLength(1)),
  additions: nonNegInt,
  deletions: nonNegInt,
})
export type ThreadChanges = Infer<typeof threadChanges>

export const threadChangesResult = union([
  o({ state: lit('none') }),
  o({ state: lit('tooLarge') }),
  o({ state: lit('ready'), changes: threadChanges }),
])
export type ThreadChangesResult = Infer<typeof threadChangesResult>

// 2. Sandbox Detail, Lifecycle & Keep-Awake RPCs (`agents.getThreadMachineDetail`, `agents.pauseOrResumeThreadMachine`, `agents.setThreadMachineKeepAwake`)
export const threadMachineDetail = nul(
  o({
    state: en(['starting', 'running', 'paused', 'restore', 'ended', 'error']),
    spec: o({
      sandboxId: nul(str),
      snapshotId: str,
      filesystemSnapshotId: nul(str),
      deviceId: nul(str),
      repoId: nul(str),
      targetId: nul(str),
    }),
    metrics: o({
      epoch: nonNegInt,
      lastActiveAt: isoDatetime,
      createdAt: isoDatetime,
      endedAt: nul(isoDatetime),
      workerLeaseUntil: nul(isoDatetime),
    }),
    keepAwake: bool,
    repo: nul(
      o({
        name: str,
        baseBranch: nul(str),
        remoteUrl: nul(str),
      }),
    ),
    worktreePath: nul(str),
  }),
)
export type ThreadMachineDetail = Infer<typeof threadMachineDetail>

export type ThreadMachineLifecycleAction = 'pause' | 'resume'

export const threadMachineLifecycleResult = nul(
  o({
    runId: uuid,
    state: str,
  }),
)
export type ThreadMachineLifecycleResult = Infer<typeof threadMachineLifecycleResult>

export const threadMachineKeepAwakeResult = nul(bool)
export type ThreadMachineKeepAwakeResult = Infer<typeof threadMachineKeepAwakeResult>

// 3. Thread Git Status (`agents.getThreadGitStatus`, aligned with @mikka/protocol/coding-workspace-git)
export const gitChangeState = en([
  'added',
  'modified',
  'deleted',
  'renamed',
  'copied',
  'type_changed',
  'untracked',
  'conflicted',
])
export type GitChangeState = Infer<typeof gitChangeState>

export const threadGitStatusEntry = o({
  path: nonEmpty,
  previousPath: nul(str),
  index: nul(gitChangeState),
  worktree: nul(gitChangeState),
  conflicted: bool,
  untracked: bool,
  binary: nsh(bool),
  lfs: opt(bool),
})
export type ThreadGitStatusEntry = Infer<typeof threadGitStatusEntry>

export const threadGitUpstream = o({
  remote: nonEmpty,
  branch: nonEmpty,
  ahead: nonNegInt,
  behind: nonNegInt,
})
export type ThreadGitUpstream = Infer<typeof threadGitUpstream>

export const threadGitBranchState = o({
  headSha: sha,
  baseSha: nul(sha),
  branch: nul(str),
  detached: bool,
  upstream: nul(threadGitUpstream),
})
export type ThreadGitBranchState = Infer<typeof threadGitBranchState>

export const threadGitStatusOnline = o({
  ok: lit(true),
  kind: lit('git_status'),
  observedAt: str,
  availability: lit('online'),
  commitSha: sha,
  branch: threadGitBranchState,
  entries: a(threadGitStatusEntry),
  truncated: bool,
})
export type ThreadGitStatusOnline = Infer<typeof threadGitStatusOnline>

export const threadGitStatusOffline = o({
  ok: lit(true),
  kind: lit('git_status'),
  observedAt: str,
  availability: lit('offline'),
  frozen: lit(true),
  reason: en(['machine_unavailable', 'checkout_unavailable', 'no_live_checkout']),
  source: en(['checkpoint', 'commit', 'pull_request']),
  branch: nul(str),
  commitSha: nul(sha),
  baseSha: nul(sha),
  pullRequest: nul(
    o({
      number: intPos,
      url: str,
      headSha: sha,
      baseSha: opt(sha),
      state: en(['open', 'closed', 'merged']),
    }),
  ),
})
export type ThreadGitStatusOffline = Infer<typeof threadGitStatusOffline>

export const threadGitStatus = nul(union([threadGitStatusOnline, threadGitStatusOffline]))
export type ThreadGitStatus = Infer<typeof threadGitStatus>

// 4. Environment Snapshots (`environments.getSnapshot`, `environments.buildSnapshot`)
export const environmentSnapshotTemplateKind = en(['claude', 'codex'])
export type EnvironmentSnapshotTemplateKind = Infer<typeof environmentSnapshotTemplateKind>

export const environmentSnapshotProvider = en(['e2b', 'cloudflare'])
export type EnvironmentSnapshotProvider = Infer<typeof environmentSnapshotProvider>

export const environmentSnapshotState = en(['building', 'failed', 'ready', 'outdated'])
export type EnvironmentSnapshotState = Infer<typeof environmentSnapshotState>

export const environmentSnapshotView = o({
  id: uuid,
  revision: intPos,
  templateKind: environmentSnapshotTemplateKind,
  state: environmentSnapshotState,
  logTail: str,
  expiresAt: isoDatetime,
})
export type EnvironmentSnapshotView = Infer<typeof environmentSnapshotView>

export const environmentSnapshotResult = o({
  enabled: bool,
  snapshot: nul(environmentSnapshotView),
}).check(refine((value) => value.enabled || value.snapshot === null))
export type EnvironmentSnapshotResult = Infer<typeof environmentSnapshotResult>

export const environmentSnapshotBuildResult = o({
  id: uuid,
  revision: intPos,
})
export type EnvironmentSnapshotBuildResult = Infer<typeof environmentSnapshotBuildResult>

// 5. Environment Instructions (`GET`/`PATCH /api/workspaces/:workspaceId/environments/:environmentId/instructions`)
export const environmentInstructions = (workspaceId: string, environmentId: string) =>
  o({
    workspaceId: lit(workspaceId),
    environmentId: lit(environmentId),
    name: str,
    instructions: str,
    charCount: nonNegInt,
    maxChars: intPos,
    revision: intPos,
    archived: bool,
    canEdit: bool,
    source: en(['environment', 'default']),
  })

export type EnvironmentInstructions = {
  workspaceId: string
  environmentId: string
  name: string
  instructions: string
  charCount: number
  maxChars: number
  revision: number
  archived: boolean
  canEdit: boolean
  source: 'environment' | 'default'
}
