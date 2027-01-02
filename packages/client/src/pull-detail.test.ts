import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError, artifactDownloadUrl, artifactFrameUrl, isUpgradeRequired } from './index'
import { artifactDetail, artifactsApi, createdArtifactShare, savedArtifactVersion } from './artifacts-api'
import {
  pullDetail,
  pullDetailApi,
  pullIssueCommentResult,
  pullLifecycleResult,
  pullMergeResult,
  pullReviewResult,
  pullThreadReplyResult,
  pullThreadResolveResult,
} from './pull-detail'

const SAMPLE_SHA = 'a'.repeat(40)
const ARTIFACT_ID = '11111111-1111-4111-8111-111111111111'
const RUN_ID = '22222222-2222-4222-8222-222222222222'
const ISSUE_ID = '33333333-3333-4333-8333-333333333333'
const WORKSPACE_ID = '44444444-4444-4444-8444-444444444444'

const sampleIssueComment = {
  id: 'IC_1',
  databaseId: '101',
  author: 'alice',
  authorAvatar: 'https://avatars.githubusercontent.com/u/1',
  authorType: 'User',
  authorAssociation: 'MEMBER',
  body: 'Looks good',
  bodyText: 'Looks good',
  createdAt: '2026-12-25T10:00:00Z',
  updatedAt: '2026-12-25T10:00:00Z',
  url: 'https://github.com/aspectly-labs/Mikka/pull/42#issuecomment-101',
  isMinimized: false,
}

const sampleThreadComment = {
  id: 'PRRC_1',
  databaseId: '201',
  author: 'bob',
  authorAvatar: null,
  authorType: 'User',
  body: 'Consider renaming this helper.',
  bodyText: 'Consider renaming this helper.',
  diffHunk: '@@ -1,3 +1,3 @@',
  createdAt: '2026-12-25T10:05:00Z',
  updatedAt: '2026-12-25T10:05:00Z',
  url: 'https://github.com/aspectly-labs/Mikka/pull/42#discussion_r201',
  outdated: false,
}

const samplePullDetail = {
  url: 'https://github.com/aspectly-labs/Mikka/pull/42',
  state: 'open' as const,
  title: 'Add PR review drawer',
  additions: 120,
  deletions: 14,
  repo: 'aspectly-labs/Mikka',
  number: 42,
  author: 'alice',
  authorAvatar: 'https://avatars.githubusercontent.com/u/1',
  updatedAt: '2026-12-25T12:00:00Z',
  createdAt: '2026-12-25T09:00:00Z',
  body: 'Summary body',
  bodyMarkdown: '## Summary',
  head: 'feat/pr-drawer',
  base: 'main',
  headSha: SAMPLE_SHA,
  checks: 'SUCCESS' as const,
  mergeState: 'CLEAN',
  reviewDecision: 'APPROVED',
  labels: ['frontend'],
  nodeId: 'PR_kwDO123',
  isDraft: false,
  changedFiles: 4,
  mergeable: 'MERGEABLE' as const,
  viewerCanUpdateBranch: true,
  isInMergeQueue: false,
  isMergeQueueEnabled: false,
  mergeSettings: {
    mergeCommitAllowed: true,
    squashMergeAllowed: true,
    rebaseMergeAllowed: false,
    autoMergeAllowed: true,
    deleteBranchOnMerge: true,
    allowedMethods: ['merge', 'squash'] as const,
    mergeQueueEnabled: false,
    mergeQueueUrl: null,
  },
  checkRuns: [
    {
      name: 'CI / test',
      state: 'success' as const,
      url: 'https://github.com/aspectly-labs/Mikka/actions/runs/99',
      kind: 'check_run' as const,
      id: '99',
      status: 'COMPLETED',
      conclusion: 'SUCCESS',
      appName: 'GitHub Actions',
    },
  ],
  moreChecks: false,
  reviews: [
    {
      id: 'PRR_1',
      author: 'bob',
      state: 'APPROVED' as const,
      submittedAt: '2026-12-25T11:00:00Z',
      body: 'LGTM',
      url: 'https://github.com/aspectly-labs/Mikka/pull/42#pullrequestreview-1',
    },
  ],
  issueComments: [sampleIssueComment],
  reviewThreads: [
    {
      id: 'PRRT_1',
      isResolved: false,
      isOutdated: false,
      isCollapsed: false,
      resolvedBy: null,
      path: 'src/app.ts',
      line: 18,
      originalLine: 18,
      startLine: null,
      originalStartLine: null,
      side: 'RIGHT' as const,
      startSide: null,
      diffHunk: '@@ -15,5 +15,6 @@',
      comments: [sampleThreadComment],
      totalComments: 1,
      hasMoreComments: false,
    },
  ],
}

const sampleArtifactDetail = {
  id: ARTIFACT_ID,
  kind: 'markdown' as const,
  title: 'Wave 7 Release Plan',
  latestVersion: 2,
  engine: 'native' as const,
  externalId: null,
  artifactType: null,
  embedUrl: null,
  acceptanceTaskId: null,
  runId: RUN_ID,
  issueId: ISSUE_ID,
  botId: null,
  shared: true,
  media: [],
  issueKey: 'MIK-42',
  live: { ownerId: 'user-1', workspaceId: WORKSPACE_ID },
  versions: [
    {
      version: 1,
      authorName: 'Claude Code',
      authorColor: null,
      authorShape: null,
      authorHarness: 'claude_code',
      createdAt: '2026-12-25T10:00:00Z',
    },
    {
      version: 2,
      authorName: 'Alice',
      authorColor: null,
      authorShape: null,
      authorHarness: null,
      createdAt: '2026-12-25T11:00:00Z',
    },
  ],
}

const sampleArtifactListItem = {
  id: ARTIFACT_ID,
  kind: 'html' as const,
  title: 'Interactive Prototype',
  latestVersion: 1,
  engine: 'native' as const,
  externalId: null,
  artifactType: null,
  embedUrl: null,
  acceptanceTaskId: null,
  runId: RUN_ID,
  issueId: ISSUE_ID,
  botId: null,
  authorName: 'Codex',
  issueKey: 'MIK-42',
  updatedAt: '2026-12-25T12:00:00Z',
}

afterEach(() => {
  vi.unstubAllGlobals()
})

const JS_URL = ['javascript', 'alert(1)'].join(':')

describe('pull-detail Zod schemas', () => {
  it('parses a complete PullDetail payload and scrubs unsafe nested URLs to null', () => {
    const parsed = pullDetail.parse({
      ...samplePullDetail,
      baseSha: 'b'.repeat(40),
      authorAvatar: JS_URL,
      checkRuns: [{ ...samplePullDetail.checkRuns[0], url: JS_URL }],
      issueComments: [{ ...sampleIssueComment, url: 'data:text/html,boom' }],
    })
    expect(parsed.repo).toBe('aspectly-labs/Mikka')
    expect(parsed.baseSha).toBe('b'.repeat(40))
    expect(pullDetail.parse({ ...samplePullDetail, baseSha: null }).baseSha).toBeNull()
    expect(pullDetail.parse(samplePullDetail).baseSha).toBeUndefined()
    expect(parsed.authorAvatar).toBeNull()
    expect(parsed.checkRuns[0]?.url).toBeNull()
    expect(parsed.issueComments?.[0]?.url).toBeNull()
    expect(parsed.reviewThreads?.[0]?.comments[0]?.author).toBe('bob')
  })

  it('rejects malformed PullDetail and mutation result payloads', () => {
    expect(pullDetail.safeParse({ ...samplePullDetail, url: 'https://evil.test/pull/42' }).success).toBe(
      false,
    )
    expect(pullDetail.safeParse({ ...samplePullDetail, url: JS_URL }).success).toBe(false)
    expect(pullDetail.safeParse({ ...samplePullDetail, number: 0 }).success).toBe(false)
    expect(pullDetail.safeParse({ ...samplePullDetail, state: 'unknown' }).success).toBe(false)
    expect(pullDetail.safeParse({ ...samplePullDetail, mergeable: 'MAYBE' }).success).toBe(false)
    expect(pullDetail.safeParse({ repo: 'a/b' }).success).toBe(false)

    expect(pullMergeResult.safeParse({ kind: 'needs_confirm', failing: -1 }).success).toBe(false)
    expect(pullMergeResult.safeParse({ kind: 'refused', code: '' }).success).toBe(false)
    expect(pullReviewResult.safeParse({ kind: 'submitted', id: 'nope' }).success).toBe(false)
    expect(pullIssueCommentResult.safeParse({ kind: 'commented' }).success).toBe(false)
    expect(pullLifecycleResult.safeParse({ kind: 'updated', action: 'delete' }).success).toBe(false)
    expect(pullThreadReplyResult.safeParse({ kind: 'replied', threadId: '' }).success).toBe(false)
    expect(pullThreadResolveResult.safeParse({ kind: 'updated', threadId: 't1' }).success).toBe(false)
  })
})

describe('pullDetailApi transport & Stripe contract', () => {
  it('fetches pullDetail over GET with encoded query params and X-Mikka-Api-Version', async () => {
    const calls: { url: string; method?: string; headers: Record<string, string> }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, method: init?.method, headers: (init?.headers ?? {}) as Record<string, string> })
        return Response.json({ ...samplePullDetail, viewerId: 'user-1' })
      }),
    )
    const detail = await api.pullDetail('aspectly-labs/Mikka', 42)
    expect(detail.number).toBe(42)
    expect(calls[0]?.url).toBe(
      '/mikka/api/integrations/github/repositories/pulls/detail?repo=aspectly-labs%2FMikka&number=42',
    )
    expect(calls[0]?.method).toBe('GET')
    expect(calls[0]?.headers['X-Mikka-Api-Version']).toBe('1')
    expect(pullDetailApi.pullDetail).toBe(api.pullDetail)
    await expect(api.pullDetail('other/repo', 42)).rejects.toThrow()
    await expect(api.pullDetail('aspectly-labs/Mikka', 43)).rejects.toThrow()
  })

  it('loads the requested PR files, including capped responses, and rejects unrelated results', async () => {
    const files = {
      repository: samplePullDetail.repo,
      number: 42,
      url: samplePullDetail.url,
      base: { ref: 'main', sha: 'b'.repeat(40) },
      head: { ref: 'topic', sha: SAMPLE_SHA },
      changes: { files: [], additions: 0, deletions: 0 },
      moreFiles: true,
      patchUnavailable: 0,
    }
    const fetchFiles = vi.fn().mockResolvedValueOnce(Response.json(files))
    vi.stubGlobal('fetch', fetchFiles)
    await expect(api.pullFiles('aspectly-labs/mikka', 42)).resolves.toMatchObject(files)
    expect(fetchFiles).toHaveBeenCalledWith(
      '/mikka/api/integrations/github/repositories/pulls/files?repo=aspectly-labs%2Fmikka&number=42',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({ 'X-Mikka-Api-Version': '1' }),
      }),
    )
    for (const mismatch of [
      { number: 43 },
      { repository: 'other/repo' },
      { url: 'https://github.com/other/repo/pull/42' },
      { head: { ref: 'topic', sha: 'bad' } },
    ]) {
      fetchFiles.mockResolvedValueOnce(Response.json({ ...files, ...mismatch }))
      await expect(api.pullFiles(files.repository, 42)).rejects.toThrow()
    }
    fetchFiles.mockResolvedValueOnce(
      Response.json(
        { error: 'githubRepositoryForbidden' },
        { status: 403, headers: { 'X-Request-Id': 'denied' } },
      ),
    )
    await expect(api.pullFiles(files.repository, 42)).rejects.toMatchObject({
      status: 403,
      requestId: 'denied',
    })
  })

  it('forwards retry-stable Idempotency-Key on all PR mutations and handles 409/403/404 typed results', async () => {
    const calls: { url: string; headers: Record<string, string>; body: unknown }[] = []
    const responses = [
      Response.json({ kind: 'commented', comment: sampleIssueComment }, { status: 200 }),
      Response.json({ kind: 'submitted', id: 77 }, { status: 200 }),
      Response.json(
        { kind: 'updated', action: 'mark_ready', state: 'open', isDraft: false, message: null },
        { status: 200 },
      ),
      Response.json({ kind: 'needs_confirm', failing: 2 }, { status: 409 }),
      Response.json({ kind: 'merged', mergeCommitSha: SAMPLE_SHA }, { status: 200 }),
      Response.json({ kind: 'replied', threadId: 'PRRT_1', comment: sampleThreadComment }, { status: 200 }),
      Response.json({ kind: 'refused', code: 'githubThreadNotFound' }, { status: 404 }),
      Response.json({ kind: 'refused', code: 'githubMergeForbidden' }, { status: 403 }),
    ]
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({
          url,
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: init?.body ? JSON.parse(String(init.body)) : undefined,
        })
        return responses.shift()!
      }),
    )

    const commentRes = await api.commentOnPull(
      { repo: 'aspectly-labs/Mikka', number: 42, body: 'Hello' },
      'idem-comment-1',
    )
    expect(commentRes).toEqual({ kind: 'commented', comment: sampleIssueComment })

    const reviewRes = await api.reviewPull(
      { repo: 'aspectly-labs/Mikka', number: 42, event: 'APPROVE', expectedHeadSha: SAMPLE_SHA },
      'idem-review-1',
    )
    expect(reviewRes).toEqual({ kind: 'submitted', id: 77 })

    const lifeRes = await api.mutatePullLifecycle(
      { repo: 'aspectly-labs/Mikka', number: 42, action: 'mark_ready' },
      'idem-life-1',
    )
    expect(lifeRes).toMatchObject({ kind: 'updated', action: 'mark_ready', isDraft: false })

    const confirmRes = await api.mergePull(
      { repo: 'aspectly-labs/Mikka', number: 42, expectedHeadSha: SAMPLE_SHA, method: 'squash' },
      'idem-merge-1',
    )
    expect(confirmRes).toEqual({ kind: 'needs_confirm', failing: 2 })

    const mergedRes = await api.mergePull(
      {
        repo: 'aspectly-labs/Mikka',
        number: 42,
        expectedHeadSha: SAMPLE_SHA,
        method: 'squash',
        confirmFailedChecks: true,
      },
      'idem-merge-2',
    )
    expect(mergedRes).toEqual({ kind: 'merged', mergeCommitSha: SAMPLE_SHA })

    const replyRes = await api.replyPullThread(
      { repo: 'aspectly-labs/Mikka', number: 42, threadId: 'PRRT_1', body: 'Done' },
      'idem-reply-1',
    )
    expect(replyRes).toEqual({ kind: 'replied', threadId: 'PRRT_1', comment: sampleThreadComment })

    const resolveRefused = await api.resolvePullThread(
      { repo: 'aspectly-labs/Mikka', number: 42, threadId: 'PRRT_9', resolved: true },
      'idem-resolve-1',
    )
    expect(resolveRefused).toEqual({ kind: 'refused', code: 'githubThreadNotFound' })

    const mergeForbidden = await api.mergePull({
      repo: 'aspectly-labs/Mikka',
      number: 42,
      expectedHeadSha: SAMPLE_SHA,
    })
    expect(mergeForbidden).toEqual({ kind: 'refused', code: 'githubMergeForbidden' })

    expect(calls.map((c) => c.url)).toEqual([
      '/mikka/api/integrations/github/repositories/pulls/comments',
      '/mikka/api/integrations/github/repositories/pulls/review',
      '/mikka/api/integrations/github/repositories/pulls/lifecycle',
      '/mikka/api/integrations/github/repositories/pulls/merge',
      '/mikka/api/integrations/github/repositories/pulls/merge',
      '/mikka/api/integrations/github/repositories/pulls/threads/reply',
      '/mikka/api/integrations/github/repositories/pulls/threads/resolve',
      '/mikka/api/integrations/github/repositories/pulls/merge',
    ])
    expect(calls[0]?.headers['Idempotency-Key']).toBe('idem-comment-1')
    expect(calls[1]?.headers['Idempotency-Key']).toBe('idem-review-1')
    expect(calls[2]?.headers['Idempotency-Key']).toBe('idem-life-1')
    expect(calls[3]?.headers['Idempotency-Key']).toBe('idem-merge-1')
    expect(calls[4]?.headers['Idempotency-Key']).toBe('idem-merge-2')
    expect(calls[5]?.headers['Idempotency-Key']).toBe('idem-reply-1')
    expect(calls[6]?.headers['Idempotency-Key']).toBe('idem-resolve-1')
    expect(calls[7]?.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/i)
    for (const call of calls) {
      expect(call.headers['X-Mikka-Api-Version']).toBe('1')
      expect(call.headers['X-Mikka-Rpc']).toBe('1')
    }
  })

  it('throws ApiError with X-Request-Id on HTTP errors, non-JSON 502, 426 upgrade, and forged 409 success', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response('Bad Gateway', { status: 502, headers: { 'X-Request-Id': 'req_pull_502' } }),
      ),
    )
    await expect(
      api.commentOnPull({ repo: 'aspectly-labs/Mikka', number: 42, body: 'hi' }),
    ).rejects.toMatchObject({ status: 502, code: '', requestId: 'req_pull_502' })

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: 'hosted_api_upgrade_required' } }), {
            status: 426,
            headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req_pull_426' },
          }),
      ),
    )
    let upgradeErr: unknown
    try {
      await api.mergePull({ repo: 'aspectly-labs/Mikka', number: 42, expectedHeadSha: SAMPLE_SHA })
    } catch (error) {
      upgradeErr = error
    }
    expect(upgradeErr).toBeInstanceOf(ApiError)
    expect(isUpgradeRequired(upgradeErr)).toBe(true)

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json(
          { kind: 'merged', mergeCommitSha: SAMPLE_SHA },
          { status: 409, headers: { 'X-Request-Id': 'req_forged_409' } },
        ),
      ),
    )
    await expect(
      api.mergePull({ repo: 'aspectly-labs/Mikka', number: 42, expectedHeadSha: SAMPLE_SHA }),
    ).rejects.toMatchObject({ status: 409, requestId: 'req_forged_409' })
  })
})

describe('artifacts-api URL helpers, schemas, and RPC methods', () => {
  it('builds safe frame and download URLs and rejects unsafe artifact IDs or versions', () => {
    expect(artifactFrameUrl(ARTIFACT_ID, 2)).toBe(`/mikka/api/artifacts/${ARTIFACT_ID}/versions/2/frame`)
    expect(artifactDownloadUrl(ARTIFACT_ID, 1)).toBe(
      `/mikka/api/artifacts/${ARTIFACT_ID}/versions/1/download`,
    )
    expect(artifactFrameUrl('art_1.test-2', 3)).toBe('/mikka/api/artifacts/art_1.test-2/versions/3/frame')

    for (const badId of ['', '   ', '../secret', '..', 'a..b', 'a/b', 'a\\b', 'id?x=1', 'id#hash']) {
      expect(() => artifactFrameUrl(badId, 1)).toThrow(RangeError)
      expect(() => artifactDownloadUrl(badId, 1)).toThrow(RangeError)
    }
    for (const badVersion of [
      0,
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 1,
    ]) {
      expect(() => artifactFrameUrl(ARTIFACT_ID, badVersion)).toThrow(RangeError)
      expect(() => artifactDownloadUrl(ARTIFACT_ID, badVersion)).toThrow(RangeError)
    }
  })

  it('rejects malformed artifact schemas', () => {
    expect(artifactDetail.safeParse({ ...sampleArtifactDetail, kind: 'pdf' }).success).toBe(false)
    expect(artifactDetail.safeParse({ ...sampleArtifactDetail, latestVersion: 0 }).success).toBe(false)
    expect(
      createdArtifactShare.safeParse({
        token: 'mks_abc',
        scope: { visibility: 'anyone', workspaceId: WORKSPACE_ID },
        source: 'explicit',
      }).success,
    ).toBe(false)
    expect(
      savedArtifactVersion.safeParse({
        artifactId: ARTIFACT_ID,
        version: 3,
        title: 'Updated',
        kind: 'markdown',
        authorName: 'Alice',
        authorHarness: 'claude_code',
        createdAt: '2026-12-25T12:00:00Z',
        artifact: null,
      }).success,
    ).toBe(false)
  })

  it('invokes all artifact RPC actions with exact args, Stripe Idempotency-Key, and conflict errors', async () => {
    const calls: { headers: Record<string, string>; body: { action: string; args: unknown[] } }[] = []
    const saved = {
      artifactId: ARTIFACT_ID,
      version: 3,
      title: 'Wave 7 Release Plan',
      kind: 'markdown',
      authorName: 'Alice',
      authorHarness: null,
      createdAt: '2026-12-25T13:00:00Z',
      artifact: { ...sampleArtifactDetail, latestVersion: 3 },
    }
    const share = {
      token: 'mks_live_token_123',
      scope: { visibility: 'workspace', workspaceId: WORKSPACE_ID },
      source: 'explicit',
    }
    const rpcResults: unknown[] = [
      [sampleArtifactListItem],
      [sampleArtifactListItem],
      sampleArtifactDetail,
      null,
      '# Hello Markdown',
      saved,
      share,
      { ...share, source: 'default' },
      { revoked: 2 },
      { error: 'artifactVersionConflict', params: { currentVersion: 4 } },
    ]
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        calls.push({
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: JSON.parse(String(init?.body)) as { action: string; args: unknown[] },
        })
        return new Response(JSON.stringify({ version: 1, ok: true, result: rpcResults.shift() }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req_art_1' },
        })
      }),
    )

    expect(artifactsApi.getArtifact).toBe(api.getArtifact)
    expect(await api.listRunArtifacts(RUN_ID)).toEqual([sampleArtifactListItem])
    expect(await api.listTaskArtifacts(ISSUE_ID)).toEqual([sampleArtifactListItem])
    expect(await api.getArtifact(ARTIFACT_ID)).toEqual(sampleArtifactDetail)
    expect(await api.getArtifact(ARTIFACT_ID)).toBeNull()
    expect(await api.getArtifactText(ARTIFACT_ID, 2)).toBe('# Hello Markdown')
    expect(
      await api.saveArtifactVersion(
        ARTIFACT_ID,
        { title: 'Wave 7 Release Plan', content: '# Updated', expectedVersion: 2 },
        'idem-save-1',
      ),
    ).toEqual(saved)
    expect(await api.shareArtifact(ARTIFACT_ID, 'workspace', 'idem-share-1')).toEqual(share)
    expect(await api.shareArtifact(ARTIFACT_ID, undefined, 'idem-share-2')).toEqual({
      ...share,
      source: 'default',
    })
    expect(await api.stopSharingArtifact(ARTIFACT_ID, 'idem-stop-1')).toEqual({ revoked: 2 })

    await expect(
      api.saveArtifactVersion(ARTIFACT_ID, { content: '# Stale', expectedVersion: 2 }, 'idem-save-2'),
    ).rejects.toMatchObject({ status: 400, code: 'artifactVersionConflict', requestId: 'req_art_1' })

    expect(calls.map((c) => [c.body.action, c.body.args])).toEqual([
      ['artifacts.listRunArtifacts', [RUN_ID]],
      ['artifacts.listTaskArtifacts', [ISSUE_ID]],
      ['artifacts.getArtifact', [ARTIFACT_ID]],
      ['artifacts.getArtifact', [ARTIFACT_ID]],
      ['artifacts.getArtifactText', [ARTIFACT_ID, 2]],
      [
        'artifacts.saveArtifactVersion',
        [ARTIFACT_ID, { title: 'Wave 7 Release Plan', content: '# Updated', expectedVersion: 2 }],
      ],
      ['artifacts.shareArtifact', [ARTIFACT_ID, 'workspace']],
      ['artifacts.shareArtifact', [ARTIFACT_ID]],
      ['artifacts.stopSharingArtifact', [ARTIFACT_ID]],
      ['artifacts.saveArtifactVersion', [ARTIFACT_ID, { content: '# Stale', expectedVersion: 2 }]],
    ])
    expect(calls[5]?.headers['Idempotency-Key']).toBe('idem-save-1')
    expect(calls[6]?.headers['Idempotency-Key']).toBe('idem-share-1')
    expect(calls[7]?.headers['Idempotency-Key']).toBe('idem-share-2')
    expect(calls[8]?.headers['Idempotency-Key']).toBe('idem-stop-1')
    expect(calls[9]?.headers['Idempotency-Key']).toBe('idem-save-2')
  })
})
