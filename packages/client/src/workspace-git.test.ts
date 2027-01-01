import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, describeError, isContractMismatch, isUpgradeRequired, loadWorkspaceGit } from './index'
import { threadGitStatus } from './workspace'
import { gitCheckpointRestorePreview, workspaceFileLinesResult } from './workspace-git'

const RUN_ID = '11111111-1111-4111-8111-111111111111'
const REPO_ID = '22222222-2222-4222-8222-222222222222'
const WORKSPACE_ID = '33333333-3333-4333-8333-333333333333'
const SNAPSHOT_ID = '44444444-4444-4444-8444-444444444444'
const OP_ID = '55555555-5555-4555-8555-555555555555'
const UNDO_ID = '66666666-6666-4666-8666-666666666666'
const MSG_ID = '77777777-7777-4777-8777-777777777777'
const CHILD_THREAD_ID = '88888888-8888-4888-8888-888888888888'
const SHA = 'a'.repeat(40)
const DIGEST = 'b'.repeat(64)
const ISO = '2026-12-30T12:00:00Z'

function jsonResponse(body: unknown, status = 200, requestId = 'req-test-1') {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'x-request-id': requestId },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('workspace-git and thread fork client boundary', () => {
  it('calls POST /threads/:runId/side-threads with Stripe version + Idempotency-Key and parses both { threadId } and { run } shapes', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ threadId: CHILD_THREAD_ID, duplicate: false }, 201))
      .mockResolvedValueOnce(jsonResponse({ run: { id: RUN_ID, thread_id: CHILD_THREAD_ID } }, 201))
      .mockResolvedValueOnce(jsonResponse({ run: { id: RUN_ID, thread_id: null } }, 201))
    vi.stubGlobal('fetch', fetchMock)
    const { workspaceGitApi } = await loadWorkspaceGit()

    const result = await workspaceGitApi.forkThread(
      RUN_ID,
      { question: 'Try an alternative approach', messageId: MSG_ID },
      'idem-fork-1',
    )
    expect(result).toEqual({ threadId: CHILD_THREAD_ID, duplicate: false })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/mikka/api/threads/' + RUN_ID + '/side-threads')
    expect(init.method).toBe('POST')
    expect((init.headers as Record<string, string>)['X-Mikka-Api-Version']).toBe('1')
    expect((init.headers as Record<string, string>)['Idempotency-Key']).toBe('idem-fork-1')
    expect(JSON.parse(String(init.body))).toEqual({
      question: 'Try an alternative approach',
      messageId: MSG_ID,
      idempotencyKey: 'idem-fork-1',
    })

    expect(
      await workspaceGitApi.forkThread(
        RUN_ID,
        { question: 'Origin main shape', messageId: MSG_ID },
        'idem-fork-2',
      ),
    ).toEqual({
      threadId: CHILD_THREAD_ID,
      duplicate: false,
    })
    expect(
      await workspaceGitApi.forkThread(
        RUN_ID,
        { question: 'Legacy run-only shape', messageId: MSG_ID },
        'idem-fork-3',
      ),
    ).toEqual({
      runId: RUN_ID,
      duplicate: false,
    })
  })

  it('never submits a quote without a valid message ID', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { workspaceGitApi } = await loadWorkspaceGit()
    await expect(
      workspaceGitApi.forkThread(RUN_ID, { question: 'Why?', messageId: '' }, 'idem-empty'),
    ).rejects.toThrow()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('propagates X-Request-Id and fails closed on HTTP 426 for fork and git mutations', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: { code: 'update_required' } }, 426, 'req-upgrade-426')),
    )
    const { workspaceGitApi } = await loadWorkspaceGit()
    let caught: unknown
    try {
      await workspaceGitApi.forkThread(RUN_ID, { question: 'Test', messageId: MSG_ID }, 'idem-426')
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(ApiError)
    expect(isUpgradeRequired(caught)).toBe(true)
    expect((caught as ApiError).requestId).toBe('req-upgrade-426')
  })

  it('fetches live working diff snapshot and file line ranges with Zod discriminated union parsing', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          ok: true,
          snapshot: {
            id: SNAPSHOT_ID,
            isStale: false,
            availability: 'available',
            revision: { source: 'working', baseSha: SHA, headSha: SHA, version: DIGEST },
            counts: { files: 1, additions: 3, deletions: 1, complete: true },
          },
          files: [
            {
              path: 'src/app.ts',
              previousPath: null,
              status: 'modified',
              additions: 3,
              deletions: 1,
              binary: false,
            },
          ],
          nextCursor: null,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          ok: true,
          kind: 'file',
          path: 'src/app.ts',
          format: 'text',
          content: 'const a = 1\nconst b = 2',
          startLine: 5,
          endLine: 6,
          totalLines: 40,
          truncated: false,
        }),
      )
    vi.stubGlobal('fetch', fetchMock)
    const { workspaceGitApi } = await loadWorkspaceGit()

    const diff = await workspaceGitApi.workspaceWorkingDiff(RUN_ID, REPO_ID, WORKSPACE_ID)
    expect(diff.snapshot.id).toBe(SNAPSHOT_ID)
    expect(diff.files[0].path).toBe('src/app.ts')

    const lines = await workspaceGitApi.readWorkspaceFileLines(
      RUN_ID,
      REPO_ID,
      WORKSPACE_ID,
      'src/app.ts',
      5,
      6,
    )
    expect(lines.format).toBe('text')
    if (lines.format === 'text') expect(lines.content).toBe('const a = 1\nconst b = 2')

    expect(() =>
      workspaceFileLinesResult.parse({
        ok: true,
        kind: 'file',
        path: 'src/app.ts',
        format: 'text',
        content: null,
        startLine: 1,
        endLine: 2,
        totalLines: 10,
        truncated: false,
      }),
    ).toThrow()
  })

  it('executes file revert preview, apply, and undo with Idempotency-Key and translates workspace git errors', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          ok: true,
          kind: 'git_revert_preview',
          operationId: OP_ID,
          previewVersion: DIGEST,
          expiresAt: ISO,
          observedAt: ISO,
          file: { path: 'src/app.ts', status: 'modified' },
          before: { mode: '100755' },
          after: { exists: true, mode: '100644' },
          target: { kind: 'file' },
          revision: { source: 'working' },
          patch: '@@ -1 +1 @@\n-new\n+old',
          additions: 1,
          deletions: 1,
          undoAvailable: true,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          ok: true,
          kind: 'git_revert_applied',
          operationId: OP_ID,
          previewVersion: DIGEST,
          appliedAt: ISO,
          headSha: SHA,
          file: { path: 'src/app.ts', action: 'restored' },
          index: 'untouched',
          idempotent: false,
          undoAvailable: true,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          ok: true,
          kind: 'git_undone',
          operationId: UNDO_ID,
          undoOf: OP_ID,
          appliedAt: ISO,
          headSha: SHA,
          files: [{ path: 'src/app.ts', action: 'restored' }],
        }),
      )
    vi.stubGlobal('fetch', fetchMock)
    const { workspaceGitApi } = await loadWorkspaceGit()

    const preview = await workspaceGitApi.previewFileRevert(RUN_ID, REPO_ID, WORKSPACE_ID, {
      operationId: OP_ID,
      snapshotId: SNAPSHOT_ID,
      path: 'src/app.ts',
    })
    expect(preview.undoAvailable).toBe(true)

    const applied = await workspaceGitApi.applyFileRevert(RUN_ID, REPO_ID, WORKSPACE_ID, OP_ID)
    expect(applied.file).toEqual({ path: 'src/app.ts', action: 'restored' })

    const undone = await workspaceGitApi.undoWorkspaceGitOperation(RUN_ID, REPO_ID, WORKSPACE_ID, {
      operationId: UNDO_ID,
      undoOf: OP_ID,
    })
    expect(undone.undoOf).toBe(OP_ID)

    for (const mismatch of [{ operationId: UNDO_ID }, { path: 'other.ts' }]) {
      fetchMock.mockResolvedValueOnce(jsonResponse(preview))
      await expect(
        workspaceGitApi.previewFileRevert(RUN_ID, REPO_ID, WORKSPACE_ID, {
          operationId: OP_ID,
          snapshotId: SNAPSHOT_ID,
          path: 'src/app.ts',
          ...mismatch,
        }),
      ).rejects.toThrow()
    }

    expect(describeError(new ApiError(409, 'workspace_git_revert_conflict', 'req-1'))).toContain(
      'File changed since preview',
    )
    expect(describeError(new ApiError(409, 'workspace_git_restore_conflict', 'req-2'))).toContain(
      'Checkpoint conflicts',
    )
    expect(describeError(new ApiError(409, 'workspace_git_operation_expired', 'req-3'))).toContain(
      'Preview expired',
    )
  })

  it('parses checkpoints, restore preview/apply, and rejects inconsistent clean-with-conflicts payload', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          ok: true,
          checkpoints: [
            {
              checkpointId: 'latest',
              revision: { source: 'checkpoint', baseSha: SHA, headSha: SHA, treeSha: null, version: DIGEST },
              takenAt: ISO,
              files: 2,
              restorable: true,
              reason: null,
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          ok: true,
          kind: 'git_checkpoint_restore_preview',
          operationId: OP_ID,
          previewVersion: DIGEST,
          expiresAt: ISO,
          checkpointId: 'latest',
          observedAt: ISO,
          clean: true,
          files: [{ path: 'src/app.ts', previousPath: null, action: 'modified', conflicts: false }],
          conflicts: [],
          undoAvailable: true,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          ok: true,
          kind: 'git_checkpoint_restored',
          operationId: OP_ID,
          previewVersion: DIGEST,
          appliedAt: ISO,
          headSha: SHA,
          workingTreeVersion: DIGEST,
          checkpointId: 'latest',
          files: [{ path: 'src/app.ts', previousPath: null, action: 'modified', conflicts: false }],
          idempotent: false,
          undoAvailable: true,
        }),
      )
    vi.stubGlobal('fetch', fetchMock)
    const { workspaceGitApi } = await loadWorkspaceGit()

    const list = await workspaceGitApi.listRunCheckpoints(RUN_ID, REPO_ID, WORKSPACE_ID)
    expect(list.checkpoints[0].restorable).toBe(true)

    const preview = await workspaceGitApi.previewCheckpointRestore(RUN_ID, REPO_ID, WORKSPACE_ID, {
      operationId: OP_ID,
      checkpointId: 'latest',
    })
    expect(preview.clean).toBe(true)

    const restored = await workspaceGitApi.applyCheckpointRestore(RUN_ID, REPO_ID, WORKSPACE_ID, OP_ID)
    expect(restored.checkpointId).toBe('latest')

    let malformed: unknown
    try {
      gitCheckpointRestorePreview.parse({
        ...preview,
        clean: true,
        conflicts: [{ path: 'src/app.ts', reason: 'content' }],
      })
    } catch (error) {
      malformed = error
    }
    expect(isContractMismatch(malformed)).toBe(true)
  })

  it('parses optional identity on both online and offline threadGitStatus payloads', () => {
    const parsedOnline = threadGitStatus.parse({
      ok: true,
      identity: { runId: RUN_ID, repoId: REPO_ID, workspaceId: WORKSPACE_ID },
      kind: 'git_status',
      observedAt: ISO,
      availability: 'online',
      commitSha: SHA,
      branch: { headSha: SHA, baseSha: null, branch: 'main', detached: false, upstream: null },
      entries: [],
      truncated: false,
    })
    expect(parsedOnline?.identity?.repoId).toBe(REPO_ID)

    const parsedOffline = threadGitStatus.parse({
      ok: true,
      identity: { runId: RUN_ID, repoId: REPO_ID, workspaceId: WORKSPACE_ID },
      kind: 'git_status',
      observedAt: ISO,
      availability: 'offline',
      frozen: true,
      reason: 'machine_unavailable',
      source: 'checkpoint',
      branch: 'main',
      commitSha: SHA,
      baseSha: null,
      pullRequest: null,
    })
    expect(parsedOffline?.identity?.repoId).toBe(REPO_ID)
  })
})
