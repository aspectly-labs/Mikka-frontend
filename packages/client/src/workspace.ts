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
  const parsed = URL.parse(trimmed)
  if (!parsed || parsed.protocol !== 'https:' || parsed.hostname !== 'github.com') return false
  if (parsed.port || parsed.username || parsed.password) return false
  return parsed.pathname.split('/').filter(Boolean).length >= 2
}

const safeGitHubFileUrl = opt(
  pipe(
    str,
    transform((value) => (isSafeGitHubFileUrl(value) ? value.trim() : undefined)),
  ),
)

// 1. Real Git Checkpoint Diffs (`agents.getThreadChanges`, aligned 1:1 with Mikka lib/thread-changes.ts)
const threadDiffLine = union([
  o({ kind: lit('context'), old: nonNegInt, new: nonNegInt, text: str }),
  o({ kind: lit('added'), old: zNull(), new: nonNegInt, text: str }),
  o({ kind: lit('removed'), old: nonNegInt, new: zNull(), text: str }),
])

const threadDiffBlock = union([
  o({ kind: lit('line'), line: threadDiffLine }),
  o({ kind: lit('unchanged'), count: intPos }),
])

const changedFileBase = o({
  path: nonEmpty,
  binary: bool,
  additions: nonNegInt,
  deletions: nonNegInt,
  blocks: a(threadDiffBlock),
  url: safeGitHubFileUrl,
})

const changedFile = union([
  extend(changedFileBase, { status: lit('renamed'), previousPath: nonEmpty }),
  extend(changedFileBase, { status: en(['added', 'deleted', 'modified']), previousPath: zNull() }),
])
export type ChangedFile = Infer<typeof changedFile>

export const fileChanges = o({
  files: a(changedFile),
  additions: nonNegInt,
  deletions: nonNegInt,
})

export const threadChangesResult = union([
  o({ state: lit('none') }),
  o({ state: lit('tooLarge') }),
  o({ state: lit('ready'), changes: extend(fileChanges, { files: a(changedFile).check(minLength(1)) }) }),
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

export type ThreadMachineLifecycleAction = 'pause' | 'resume'

export const threadMachineLifecycleResult = nul(
  o({
    runId: uuid,
    state: str,
  }),
)

export const threadMachineKeepAwakeResult = nul(bool)

// 3. Thread Git Status (`agents.getThreadGitStatus`, aligned with @mikka/protocol/coding-workspace-git)
const gitChangeState = en([
  'added',
  'modified',
  'deleted',
  'renamed',
  'copied',
  'type_changed',
  'untracked',
  'conflicted',
])

const threadGitStatusEntry = o({
  path: nonEmpty,
  previousPath: nul(str),
  index: nul(gitChangeState),
  worktree: nul(gitChangeState),
  conflicted: bool,
  untracked: bool,
  binary: nsh(bool),
  lfs: opt(bool),
})

const threadGitUpstream = o({
  remote: nonEmpty,
  branch: nonEmpty,
  ahead: nonNegInt,
  behind: nonNegInt,
})

const threadGitBranchState = o({
  headSha: sha,
  baseSha: nul(sha),
  branch: nul(str),
  detached: bool,
  upstream: nul(threadGitUpstream),
})

const threadGitIdentity = o({
  runId: uuid,
  repoId: uuid,
  workspaceId: uuid,
})

const threadGitStatusOnline = o({
  ok: lit(true),
  identity: opt(threadGitIdentity),
  kind: lit('git_status'),
  observedAt: str,
  availability: lit('online'),
  commitSha: sha,
  branch: threadGitBranchState,
  entries: a(threadGitStatusEntry),
  truncated: bool,
})

const threadGitStatusOffline = o({
  ok: lit(true),
  identity: opt(threadGitIdentity),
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

export const threadGitStatus = nul(union([threadGitStatusOnline, threadGitStatusOffline]))
export type ThreadGitStatus = Infer<typeof threadGitStatus>

// 4. Environment Snapshots (`environments.getSnapshot`, `environments.buildSnapshot`)
const environmentSnapshotTemplateKind = en(['claude', 'codex'])
export type EnvironmentSnapshotTemplateKind = Infer<typeof environmentSnapshotTemplateKind>

export type EnvironmentSnapshotProvider = 'e2b' | 'cloudflare'

const environmentSnapshotState = en(['building', 'failed', 'ready', 'outdated'])
export type EnvironmentSnapshotState = Infer<typeof environmentSnapshotState>

const environmentSnapshotView = o({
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

export const environmentSnapshotBuildResult = o({
  id: uuid,
  revision: intPos,
})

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
