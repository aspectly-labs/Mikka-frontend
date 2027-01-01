import * as z from 'zod/mini'
import type { ForkThreadInput, ForkThreadResult } from './thread'
import { rest } from './transport'

const forkThreadResult = z.union([
  z.object({ threadId: z.uuid(), duplicate: z.boolean() }),
  z.object({
    run: z.object({
      id: z.uuid(),
      thread_id: z.nullish(z.uuid()),
    }),
  }),
])

const uuid = z.uuid()
const str = z.string()
const nonEmpty = z.string().check(z.minLength(1))
const nonNegInt = z.int().check(z.nonnegative())
const posInt = z.int().check(z.positive())
const sha = z.string().check(z.regex(/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/))
const digest = z.string().check(z.regex(/^[a-f0-9]{64}$/))
const isoDatetime = z.iso.datetime({ offset: true })

// 1. Live working-tree diff snapshot (`GET /api/runs/:runId/workspace/diff?source=working`)
export const workingDiffFile = z.object({
  path: nonEmpty,
  previousPath: z.nullable(str),
  status: z.enum(['added', 'deleted', 'renamed', 'modified', 'unavailable']),
  additions: nonNegInt,
  deletions: nonNegInt,
  binary: z.boolean(),
  unavailableReason: z.optional(z.string()),
})
export type WorkingDiffFile = z.infer<typeof workingDiffFile>

export const workspaceWorkingDiffResult = z.object({
  ok: z.literal(true),
  snapshot: z.object({
    id: uuid,
    isStale: z.boolean(),
    availability: z.enum(['available', 'empty', 'unavailable']),
    revision: z.object({
      source: z.enum(['working', 'checkpoint', 'commit', 'pull_request']),
      baseSha: z.nullable(sha),
      headSha: z.nullable(sha),
      version: str,
    }),
    counts: z.object({
      files: nonNegInt,
      additions: nonNegInt,
      deletions: nonNegInt,
      complete: z.boolean(),
    }),
  }),
  files: z.array(workingDiffFile),
  nextCursor: z.nullable(str),
})
export type WorkspaceWorkingDiffResult = z.infer<typeof workspaceWorkingDiffResult>

// 2. Live workspace file line range (`GET /api/runs/:runId/workspace/files?kind=file`)
const workspaceFileBase = {
  ok: z.literal(true),
  kind: z.literal('file'),
  path: nonEmpty,
  startLine: posInt,
  endLine: nonNegInt,
  totalLines: z.nullable(nonNegInt),
  truncated: z.boolean(),
}

export const workspaceFileLinesResult = z.discriminatedUnion('format', [
  z.object({ ...workspaceFileBase, format: z.literal('text'), content: str }),
  z.object({
    ...workspaceFileBase,
    format: z.enum(['binary', 'too_large', 'unsupported']),
    content: z.null(),
  }),
])
export type WorkspaceFileLinesResult = z.infer<typeof workspaceFileLinesResult>

// 3. Per-file revert preview, apply, and undo (`POST /api/runs/:runId/workspace/git/revert*`)
const revertMode = z.nullable(z.enum(['100644', '100755']))
export const gitRevertPreview = z.object({
  ok: z.literal(true),
  kind: z.literal('git_revert_preview'),
  operationId: uuid,
  previewVersion: digest,
  expiresAt: isoDatetime,
  observedAt: isoDatetime,
  file: z.object({
    path: nonEmpty,
    status: z.enum(['added', 'deleted', 'modified', 'renamed', 'unavailable']),
  }),
  before: z.object({ mode: revertMode }),
  after: z.object({ exists: z.boolean(), mode: revertMode }),
  target: z.object({ kind: z.literal('file') }),
  revision: z.object({ source: z.literal('working') }),
  patch: z.nullable(nonEmpty),
  additions: nonNegInt,
  deletions: nonNegInt,
  undoAvailable: z.boolean(),
})
export type GitRevertPreview = z.infer<typeof gitRevertPreview>

export const gitRevertApplied = z.object({
  ok: z.literal(true),
  kind: z.literal('git_revert_applied'),
  operationId: uuid,
  previewVersion: digest,
  appliedAt: isoDatetime,
  headSha: sha,
  file: z.object({ path: nonEmpty, action: z.enum(['restored', 'deleted']) }),
  index: z.literal('untouched'),
  idempotent: z.boolean(),
  undoAvailable: z.boolean(),
})
export type GitRevertApplied = z.infer<typeof gitRevertApplied>

export const gitUndone = z.object({
  ok: z.literal(true),
  kind: z.literal('git_undone'),
  operationId: uuid,
  undoOf: uuid,
  appliedAt: isoDatetime,
  headSha: sha,
  files: z.array(z.object({ path: nonEmpty, action: z.enum(['restored', 'deleted']) })),
})
export type GitUndone = z.infer<typeof gitUndone>

// 4. Checkpoint listing, dry-run restore preview, and apply (`GET/POST /api/runs/:runId/workspace/git/checkpoints*`)
export const gitCheckpointReason = z.enum([
  'missing_evidence',
  'too_large',
  'unsupported',
  'version_changed',
  'missing_payload',
])
export type GitCheckpointReason = z.infer<typeof gitCheckpointReason>

export const gitCheckpointEntry = z.object({
  checkpointId: nonEmpty,
  revision: z.object({
    source: z.literal('checkpoint'),
    baseSha: sha,
    headSha: z.nullable(sha),
    treeSha: z.nullable(sha),
    version: nonEmpty,
  }),
  takenAt: isoDatetime,
  files: nonNegInt,
  restorable: z.boolean(),
  reason: z.nullable(gitCheckpointReason),
})
export type GitCheckpointEntry = z.infer<typeof gitCheckpointEntry>

export const gitCheckpointList = z.object({
  ok: z.literal(true),
  checkpoints: z.array(gitCheckpointEntry),
})
export type GitCheckpointList = z.infer<typeof gitCheckpointList>

export const gitRestoreAction = z.object({
  path: nonEmpty,
  previousPath: z.nullable(str),
  action: z.enum(['added', 'modified', 'deleted', 'renamed']),
  conflicts: z.boolean(),
})
export type GitRestoreAction = z.infer<typeof gitRestoreAction>

export const gitRestoreConflict = z.object({
  path: nonEmpty,
  reason: z.enum(['content', 'delete_modify', 'rename', 'mode', 'submodule', 'binary', 'unavailable']),
})
export type GitRestoreConflict = z.infer<typeof gitRestoreConflict>

export const gitCheckpointRestorePreview = z
  .object({
    ok: z.literal(true),
    kind: z.literal('git_checkpoint_restore_preview'),
    operationId: uuid,
    previewVersion: digest,
    expiresAt: isoDatetime,
    checkpointId: nonEmpty,
    observedAt: isoDatetime,
    clean: z.boolean(),
    files: z.array(gitRestoreAction),
    conflicts: z.array(gitRestoreConflict),
    undoAvailable: z.boolean(),
  })
  .check(
    z.refine(
      (value) => value.clean === (value.conflicts.length === 0 && value.files.every((f) => !f.conflicts)),
    ),
  )
export type GitCheckpointRestorePreview = z.infer<typeof gitCheckpointRestorePreview>

export const gitCheckpointRestored = z.object({
  ok: z.literal(true),
  kind: z.literal('git_checkpoint_restored'),
  operationId: uuid,
  previewVersion: digest,
  appliedAt: isoDatetime,
  headSha: sha,
  workingTreeVersion: digest,
  checkpointId: nonEmpty,
  files: z.array(gitRestoreAction),
  idempotent: z.boolean(),
  undoAvailable: z.boolean(),
})
export type GitCheckpointRestored = z.infer<typeof gitCheckpointRestored>

const runWorkspaceBase = (runId: string) => 'runs/' + encodeURIComponent(runId) + '/workspace'

export const workspaceGitApi = {
  async forkThread(runId: string, input: ForkThreadInput, idempotencyKey: string): Promise<ForkThreadResult> {
    const body = {
      question: input.question,
      ...(input.messageId ? { messageId: input.messageId } : {}),
      idempotencyKey,
    }
    const data = await rest(forkThreadResult, 'threads/' + encodeURIComponent(runId) + '/side-threads', {
      body,
      idempotencyKey,
    })
    if ('threadId' in data) return data
    return data.run.thread_id
      ? { threadId: data.run.thread_id, duplicate: false }
      : { runId: data.run.id, duplicate: false }
  },
  workspaceWorkingDiff(runId: string, repoId: string, workspaceId: string, signal?: AbortSignal) {
    const params = new URLSearchParams({ workspaceId, repoId, source: 'working' })
    return rest(workspaceWorkingDiffResult, runWorkspaceBase(runId) + '/diff?' + params, { signal })
  },
  readWorkspaceFileLines(
    runId: string,
    repoId: string,
    workspaceId: string,
    path: string,
    startLine: number,
    endLine: number,
    signal?: AbortSignal,
  ) {
    const params = new URLSearchParams({
      workspaceId,
      repoId,
      kind: 'file',
      path,
      startLine: String(startLine),
      endLine: String(endLine),
    })
    return rest(workspaceFileLinesResult, runWorkspaceBase(runId) + '/files?' + params, { signal })
  },
  previewFileRevert(
    runId: string,
    repoId: string,
    workspaceId: string,
    input: { operationId: string; snapshotId: string; path: string },
    idempotencyKey?: string,
  ) {
    const preview = gitRevertPreview.check(
      z.refine((value) => value.operationId === input.operationId && value.file.path === input.path),
    )
    return rest(preview, runWorkspaceBase(runId) + '/git/revert/preview', {
      body: {
        workspaceId,
        repoId,
        operationId: input.operationId,
        snapshotId: input.snapshotId,
        path: input.path,
        target: { kind: 'file' },
      },
      idempotencyKey: idempotencyKey ?? input.operationId,
    })
  },
  applyFileRevert(
    runId: string,
    repoId: string,
    workspaceId: string,
    operationId: string,
    idempotencyKey?: string,
  ) {
    return rest(gitRevertApplied, runWorkspaceBase(runId) + '/git/revert', {
      body: { workspaceId, repoId, operationId },
      idempotencyKey: idempotencyKey ?? operationId,
      timeoutMs: 60_000,
    })
  },
  listRunCheckpoints(runId: string, repoId: string, workspaceId: string, signal?: AbortSignal) {
    const params = new URLSearchParams({ workspaceId, repoId })
    return rest(gitCheckpointList, runWorkspaceBase(runId) + '/git/checkpoints?' + params, { signal })
  },
  previewCheckpointRestore(
    runId: string,
    repoId: string,
    workspaceId: string,
    input: { operationId: string; checkpointId: string },
    idempotencyKey?: string,
  ) {
    return rest(gitCheckpointRestorePreview, runWorkspaceBase(runId) + '/git/checkpoints/restore/preview', {
      body: { workspaceId, repoId, operationId: input.operationId, checkpointId: input.checkpointId },
      idempotencyKey: idempotencyKey ?? input.operationId,
      timeoutMs: 60_000,
    })
  },
  applyCheckpointRestore(
    runId: string,
    repoId: string,
    workspaceId: string,
    operationId: string,
    idempotencyKey?: string,
  ) {
    return rest(gitCheckpointRestored, runWorkspaceBase(runId) + '/git/checkpoints/restore', {
      body: { workspaceId, repoId, operationId },
      idempotencyKey: idempotencyKey ?? operationId,
      timeoutMs: 60_000,
    })
  },
  undoWorkspaceGitOperation(
    runId: string,
    repoId: string,
    workspaceId: string,
    input: { operationId: string; undoOf: string },
    idempotencyKey?: string,
  ) {
    return rest(gitUndone, runWorkspaceBase(runId) + '/git/undo', {
      body: { workspaceId, repoId, operationId: input.operationId, undoOf: input.undoOf },
      idempotencyKey: idempotencyKey ?? input.operationId,
      timeoutMs: 60_000,
    })
  },
}
