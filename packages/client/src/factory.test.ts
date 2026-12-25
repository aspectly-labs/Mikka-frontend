import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError, describeError, isUpgradeRequired } from './index'
import { detail, threadMessages } from './thread'

const IDS = {
  workspace: '11111111-1111-4111-8111-111111111111',
  issue: '22222222-2222-4222-8222-222222222222',
  task: '33333333-3333-4333-8333-333333333333',
  attempt: '44444444-4444-4444-8444-444444444444',
  candidate: '55555555-5555-4555-8555-555555555555',
  run: '66666666-6666-4666-8666-666666666666',
  bot: '77777777-7777-4777-8777-777777777777',
  question: '88888888-8888-4888-8888-888888888888',
  event: '99999999-9999-4999-8999-999999999999',
  approval: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  publication: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  artifact: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  capture: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
}

const SHA = 'a'.repeat(40)
const DIGEST = 'b'.repeat(64)
const ISO = '2026-12-25T15:00:00.000Z'

const BINDING = {
  taskId: IDS.task,
  issueId: IDS.issue,
  attemptId: IDS.attempt,
  revision: 3,
  candidateId: IDS.candidate,
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('thread detail factory identity upgrade', () => {
  const basePosition = { id: IDS.run, runId: IDS.run, seq: 1, lane: 0 as const, at: ISO }
  const makeDetail = (extraThread: Record<string, unknown>) => ({
    thread: {
      id: IDS.run,
      threadId: IDS.run,
      latestRunId: IDS.run,
      status: 'running',
      prompt: 'implement feature',
      stopping: false,
      ownedByCurrentUser: true,
      replyAvailable: true,
      detail: { name: 'Feature', agentName: 'Codex', botId: IDS.bot },
      ...extraThread,
    },
    historyPage: { chain: IDS.run, count: 1, before: null, latest: basePosition, append: false },
    chunks: [],
    messages: [],
    chunksAppend: false,
    chunkCursor: null,
  })

  it('parses optional issueId and factoryTaskId when present, null, or omitted, and rejects invalid uuids', () => {
    const withIds = detail.parse(makeDetail({ issueId: IDS.issue, factoryTaskId: IDS.task }))
    expect(withIds.thread.issueId).toBe(IDS.issue)
    expect(withIds.thread.factoryTaskId).toBe(IDS.task)

    const withNulls = detail.parse(makeDetail({ issueId: null, factoryTaskId: null }))
    expect(withNulls.thread.issueId).toBeNull()
    expect(withNulls.thread.factoryTaskId).toBeNull()

    const omitted = detail.parse(makeDetail({}))
    expect(omitted.thread.issueId).toBeUndefined()
    expect(omitted.thread.factoryTaskId).toBeUndefined()

    expect(detail.safeParse(makeDetail({ issueId: 'not-a-uuid' })).success).toBe(false)
    expect(detail.safeParse(makeDetail({ factoryTaskId: 'not-a-uuid' })).success).toBe(false)
  })

  it('coalesces consecutive tool-input-start chunks into one coordinator trace row until text or another turn', () => {
    const view = detail.parse({
      ...makeDetail({}),
      chunks: [
        {
          at: { $mikka: 'date', value: '2026-12-25T15:00:01.000Z' },
          chunk: { type: 'tool-input-start', toolName: 'read' },
        },
        {
          at: { $mikka: 'date', value: '2026-12-25T15:00:02.000Z' },
          chunk: { type: 'tool-input-start', toolName: 'grep' },
        },
        {
          at: { $mikka: 'date', value: '2026-12-25T15:00:03.000Z' },
          chunk: { type: 'tool-input-start', toolName: 'edit' },
        },
        {
          at: { $mikka: 'date', value: '2026-12-25T15:00:04.000Z' },
          chunk: { type: 'text-delta', delta: 'Patched ' },
        },
        {
          at: { $mikka: 'date', value: '2026-12-25T15:00:05.000Z' },
          chunk: { type: 'text-delta', delta: 'files.' },
        },
        {
          at: { $mikka: 'date', value: '2026-12-25T15:00:06.000Z' },
          chunk: { type: 'tool-input-start', toolName: 'bash' },
        },
        {
          at: { $mikka: 'date', value: '2026-12-25T15:00:07.000Z' },
          chunk: { type: 'tool-input-start', toolName: 'vitest' },
        },
      ],
      messages: [
        {
          id: 'm1',
          at: { $mikka: 'date', value: '2026-12-25T15:00:08.000Z' },
          mine: true,
          text: 'check lint too',
          author: 'Alex',
        },
      ],
    })
    expect(threadMessages(view)).toEqual([
      { from: 'person', text: 'implement feature', tools: [] },
      { from: 'coordinator', text: 'Patched files.', tools: ['read', 'grep', 'edit'] },
      { from: 'coordinator', text: '', tools: ['bash', 'vitest'] },
      { from: 'person', text: 'check lint too', tools: [] },
    ])
  })
})

describe('threadIssue', () => {
  it('calls agents.findThreadIssue RPC and handles issueId, null issueId, null result, and invalid uuids', async () => {
    const calls: { url: string; headers: Record<string, string>; body?: string }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({
          url,
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: typeof init?.body === 'string' ? init.body : undefined,
        })
        if (calls.length === 1) {
          return Response.json({ version: 1, ok: true, result: { issueId: IDS.issue } })
        }
        if (calls.length === 2) {
          return Response.json({ version: 1, ok: true, result: { issueId: null } })
        }
        if (calls.length === 3) {
          return Response.json({ version: 1, ok: true, result: null })
        }
        return Response.json({ version: 1, ok: true, result: { issueId: 'not-a-uuid' } })
      }),
    )

    expect(await api.threadIssue(IDS.run)).toBe(IDS.issue)
    expect(calls[0].url).toBe('/mikka/api/rpc')
    expect(calls[0].headers['X-Mikka-Api-Version']).toBe('1')
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      version: 1,
      action: 'agents.findThreadIssue',
      args: [IDS.run],
    })

    expect(await api.threadIssue(IDS.run)).toBeNull()
    expect(await api.threadIssue(IDS.run)).toBeNull()
    await expect(api.threadIssue(IDS.run)).rejects.toThrow()
  })
})

describe('taskPresentationForIssue', () => {
  it('calls task-domain.getTaskPresentations with includeFactoryIdentity and parses presentation fields', async () => {
    const calls: { url: string; headers: Record<string, string>; body?: string }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({
          url,
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: typeof init?.body === 'string' ? init.body : undefined,
        })
        return Response.json({
          version: 1,
          ok: true,
          result: {
            version: 1,
            workspaceId: IDS.workspace,
            items: {
              [IDS.issue]: {
                version: 1,
                state: 'waiting',
                reason: 'approval',
                blockedBy: null,
                group: 'pending',
                primaryStatus: 'doing',
                factoryTaskId: IDS.task,
                factoryStage: 'spec',
                runStatus: 'succeeded',
                workStatus: 'needs_you',
                needsAction: 'spec_review',
                blockedReason: null,
                completion: null,
              },
            },
          },
        })
      }),
    )

    const view = await api.taskPresentationForIssue(IDS.workspace, IDS.issue)
    expect(view).toMatchObject({
      factoryTaskId: IDS.task,
      factoryStage: 'spec',
      workStatus: 'needs_you',
      needsAction: 'spec_review',
      state: 'waiting',
      reason: 'approval',
      group: 'pending',
    })
    expect(calls[0].url).toBe('/mikka/api/rpc')
    expect(calls[0].headers['X-Mikka-Api-Version']).toBe('1')
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      version: 1,
      action: 'task-domain.getTaskPresentations',
      args: [{ workspaceId: IDS.workspace, issueIds: [IDS.issue], includeFactoryIdentity: true }],
    })
  })

  it('returns null when the issue is absent and rejects workspace mismatches', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          version: 1,
          ok: true,
          result: { version: 1, workspaceId: IDS.workspace, items: {} },
        }),
      ),
    )
    expect(await api.taskPresentationForIssue(IDS.workspace, IDS.issue)).toBeNull()

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          version: 1,
          ok: true,
          result: { version: 1, workspaceId: IDS.bot, items: {} },
        }),
      ),
    )
    await expect(api.taskPresentationForIssue(IDS.workspace, IDS.issue)).rejects.toThrow()
  })
})

describe('Warp Factory flow & spec approval', () => {
  it('parses real backend FactoryFlowData (minimal and rich) and returns null on 404', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          version: 2,
          id: IDS.task,
          issueId: IDS.issue,
          botId: IDS.bot,
          revision: 4,
          stage: 'handoff',
          stages: ['triage', 'spec', 'implement', 'review', 'handoff'],
          needsYou: { kind: 'pr_review', since: ISO },
          workStatus: 'needs_you',
          review: {
            verdict: 'passed',
            candidateId: IDS.candidate,
            currentCandidateReviewed: true,
            summary: {
              branch: 'feat/warp',
              additions: 120,
              deletions: 18,
              changedFiles: 5,
              headSha: SHA,
              checks: { passed: 4, failed: 0, pending: 0, skipped: 1 },
              checksUpdatedAt: ISO,
            },
          },
          acceptance: {
            artifactId: IDS.artifact,
            version: 1,
            runId: IDS.run,
            candidateId: IDS.candidate,
            counts: { passed: 3 },
            media: [
              {
                captureId: IDS.capture,
                kind: 'image',
                url: '/mikka/api/factory/tasks/' + IDS.task + '/media/' + IDS.capture,
                title: 'Desktop screenshot',
                criterion: 'No horizontal overflow',
                runId: IDS.run,
              },
            ],
          },
          pullRequest: { url: 'https://github.com/aspectly-labs/Mikka/pull/4521', state: 'open' },
        }),
      ),
    )

    const flow = await api.factoryFlow(IDS.task)
    expect(flow).toMatchObject({
      version: 2,
      id: IDS.task,
      stage: 'handoff',
      workStatus: 'needs_you',
      needsYou: { kind: 'pr_review', since: ISO },
      review: { verdict: 'passed', currentCandidateReviewed: true },
    })

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'factoryNotFound' }, { status: 404 })),
    )
    expect(await api.factoryFlow(IDS.task)).toBeNull()
  })

  it('parses optional spec, candidate, question, approval fields and rejects invalid stages', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          version: 2,
          id: IDS.task,
          issueId: IDS.issue,
          botId: null,
          revision: 2,
          stage: 'spec',
          stages: ['triage', 'spec'],
          needsYou: { kind: 'spec_review', since: ISO },
          workStatus: 'needs_you',
          spec: { artifactId: IDS.artifact, version: 1, title: 'Design Spec', summary: 'Split rail tabs' },
          candidate: { id: IDS.candidate, kind: 'repository', sha: SHA, repository: 'aspectly-labs/Mikka' },
          question: { questionId: IDS.question, question: 'Proceed?', options: ['Yes', 'No'] },
          approval: { binding: BINDING, candidateKind: 'repository', evidenceDigest: DIGEST },
          review: null,
          acceptance: null,
          pullRequest: null,
        }),
      ),
    )

    const flow = await api.factoryFlow(IDS.task)
    expect(flow?.spec?.title).toBe('Design Spec')
    expect(flow?.question?.questionId).toBe(IDS.question)
    expect(flow?.approval?.binding?.revision).toBe(3)

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          version: 2,
          id: IDS.task,
          issueId: IDS.issue,
          botId: null,
          revision: 1,
          stage: 'fabricated_stage',
          stages: ['triage'],
          workStatus: 'working',
        }),
      ),
    )
    await expect(api.factoryFlow(IDS.task)).rejects.toThrow()
  })

  it('sends POST approve_spec with Stripe headers and retry-stable Idempotency-Key', async () => {
    const calls: { url: string; method: string; headers: Record<string, string>; body?: string }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({
          url,
          method: init?.method ?? 'GET',
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: typeof init?.body === 'string' ? init.body : undefined,
        })
        return Response.json({ binding: { ...BINDING, revision: 4 }, stage: 'implement', replayed: false })
      }),
    )

    const input = { binding: { taskId: IDS.task, revision: 3 }, eventId: IDS.event }
    const result = await api.factoryApproveSpec(IDS.task, input, 'idem-spec-1')
    await api.factoryApproveSpec(IDS.task, input, 'idem-spec-1')

    expect(result).toMatchObject({ stage: 'implement', replayed: false })
    expect(calls).toHaveLength(2)
    expect(calls[0]).toMatchObject({
      url: '/mikka/api/factory/tasks/' + IDS.task + '/flow',
      method: 'POST',
    })
    expect(calls[0].headers['X-Mikka-Api-Version']).toBe('1')
    expect(calls[0].headers['Idempotency-Key']).toBe('idem-spec-1')
    expect(calls[1].headers['Idempotency-Key']).toBe('idem-spec-1')
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({ operation: 'approve_spec', input })
  })
})

describe('Warp Factory activity timeline', () => {
  it('parses full real FactoryActivityData and returns null on 404', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          version: 1,
          observedAt: ISO,
          liveWorkspaceId: IDS.workspace,
          task: {
            version: 2,
            id: IDS.task,
            issueId: IDS.issue,
            botId: IDS.bot,
            revision: 3,
            stage: 'implement',
            stages: ['triage', 'implement'],
            workStatus: 'working',
            review: null,
            acceptance: null,
            pullRequest: null,
            status: 'running',
            createdAt: ISO,
            startedAt: ISO,
            endedAt: null,
            endedAtSource: null,
          },
          timeline: {
            attempts: [
              {
                id: IDS.attempt,
                runId: IDS.run,
                candidateId: IDS.candidate,
                position: 1,
                stage: 'implement',
                role: 'implement',
                title: 'Implement client schemas',
                revisionOf: null,
                status: 'running',
                artifactIds: ['artifact:' + IDS.artifact + ':v1:' + IDS.attempt],
                plan: { artifactId: IDS.artifact, version: 1, url: '/?artifact=' + IDS.artifact },
                createdAt: ISO,
                startedAt: ISO,
                endedAt: null,
              },
            ],
            computers: [
              {
                id: IDS.event,
                runId: IDS.run,
                startedAt: ISO,
                endedAt: null,
                reason: null,
                source: 'running_since',
              },
            ],
            waits: [
              {
                id: 'event:' + IDS.event,
                kind: 'spec_review',
                attemptId: IDS.attempt,
                runId: IDS.run,
                startedAt: ISO,
                endedAt: ISO,
                durationMs: 12000,
              },
            ],
          },
          agents: [
            {
              attemptId: IDS.attempt,
              runId: IDS.run,
              candidateId: IDS.candidate,
              stage: 'implement',
              role: 'implement',
              title: 'Implement client schemas',
              revisionOf: null,
              status: 'running',
              createdAt: ISO,
              startedAt: ISO,
              endedAt: null,
              agentId: IDS.bot,
              name: 'Codex',
              harness: 'codex',
              model: 'gpt-5',
              machine: { id: 'dev-1', name: 'Cloud', kind: 'cloud' },
              artifactIds: [],
              plan: null,
            },
          ],
          artifacts: [
            {
              id: 'artifact:' + IDS.artifact + ':v1:' + IDS.attempt,
              artifactId: IDS.artifact,
              kind: 'plan',
              format: 'markdown',
              title: 'Spec',
              runId: IDS.run,
              attemptId: IDS.attempt,
              candidateId: IDS.candidate,
              version: 1,
              size: 1024,
              createdAt: ISO,
              url: '/?artifact=' + IDS.artifact,
              downloadUrl: '/mikka/api/artifacts/' + IDS.artifact + '/versions/1/download',
            },
            {
              id: IDS.capture,
              captureId: IDS.capture,
              runId: IDS.run,
              attemptId: IDS.attempt,
              kind: 'image',
              contentType: 'image/png',
              source: 'browser',
              title: 'Shot',
              size: 2048,
              durationMs: null,
              createdAt: ISO,
              url: '/mikka/api/factory/tasks/' + IDS.task + '/media/' + IDS.capture,
              posterUrl: null,
            },
            {
              id: 'pr:' + IDS.run,
              kind: 'pull_request',
              title: 'Wave 3',
              url: 'https://github.com/aspectly-labs/Mikka/pull/4521',
              state: 'open',
              runId: IDS.run,
              attemptId: IDS.attempt,
              candidateId: IDS.candidate,
              createdAt: ISO,
            },
          ],
          events: [
            {
              kind: 'factory_gate',
              id: 'gate:' + IDS.task + ':' + IDS.event,
              at: ISO,
              factoryTaskId: IDS.task,
              sourceId: IDS.event,
              revision: 2,
              stage: 'execute',
              status: 'running',
              attemptId: IDS.attempt,
              runId: IDS.run,
              candidateId: IDS.candidate,
            },
            {
              kind: 'evidence',
              id: 'evidence:' + IDS.task + ':pr:' + IDS.run,
              at: ISO,
              factoryTaskId: IDS.task,
              sourceId: 'pr:' + IDS.run,
              evidenceKind: 'pull_request',
              title: 'Wave 3',
              attemptId: IDS.attempt,
              runId: IDS.run,
              candidateId: IDS.candidate,
              artifactId: null,
              version: null,
            },
          ],
        }),
      ),
    )

    const activity = await api.factoryActivity(IDS.task)
    expect(activity?.timeline.attempts).toHaveLength(1)
    expect(activity?.artifacts).toHaveLength(3)
    expect(activity?.events).toHaveLength(2)

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'factoryNotFound' }, { status: 404 })),
    )
    expect(await api.factoryActivity(IDS.task)).toBeNull()
  })
})

describe('Warp Factory approval evidence & submission', () => {
  it('parses FactoryApprovalEvidence and returns null on 404', async () => {
    const ref = {
      artifact: 'run-report:' + IDS.run,
      kind: 'report',
      runId: IDS.run,
      sessionId: 'sess-1',
      candidateId: IDS.candidate,
      sha: SHA,
      environment: 'cloud',
      recordedAt: ISO,
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          binding: BINDING,
          evidenceDigest: DIGEST,
          manifest: {
            candidateId: IDS.candidate,
            candidate: {
              sha: SHA,
              repository: 'aspectly-labs/Mikka',
              environment: 'cloud',
              scope: 'workspace',
              kind: 'repository',
            },
            artifacts: [
              {
                ...ref,
                stage: 'execute',
                attemptId: IDS.attempt,
                sourceTime: ISO,
                startedAt: ISO,
                finishedAt: ISO,
                sha256: DIGEST,
              },
            ],
            reviewHistory: [],
          },
          evidence: [ref],
        }),
      ),
    )

    const evidence = await api.factoryApprovalEvidence(IDS.task)
    expect(evidence?.binding).toEqual(BINDING)
    expect(evidence?.manifest.artifacts).toHaveLength(1)

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'factoryNotFound' }, { status: 404 })),
    )
    expect(await api.factoryApprovalEvidence(IDS.task)).toBeNull()
  })

  it('submits accept (200 accepted & 202 merging), reject, and propagates X-Request-Id on 409', async () => {
    const calls: { url: string; headers: Record<string, string>; body?: string }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({
          url,
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: typeof init?.body === 'string' ? init.body : undefined,
        })
        if (calls.length === 1) {
          return Response.json({
            status: 'accepted',
            acceptanceId: IDS.approval,
            binding: { ...BINDING, revision: 4 },
          })
        }
        if (calls.length === 2) {
          return Response.json(
            {
              status: 'merging',
              mergeId: IDS.publication,
              pullRequestUrl: 'https://github.com/aspectly-labs/Mikka/pull/4521',
            },
            { status: 202 },
          )
        }
        return new Response(JSON.stringify({ error: 'factoryStale' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req_stale_409' },
        })
      }),
    )

    const accepted = await api.factorySubmitApproval(
      IDS.task,
      'accept',
      { binding: BINDING, eventId: IDS.event },
      'idem-accept-1',
    )
    expect(accepted).toMatchObject({ status: 'accepted', acceptanceId: IDS.approval })
    expect(calls[0].headers['X-Mikka-Api-Version']).toBe('1')
    expect(calls[0].headers['Idempotency-Key']).toBe('idem-accept-1')

    const merging = await api.factorySubmitApproval(
      IDS.task,
      'accept',
      { binding: BINDING, eventId: IDS.event },
      'idem-accept-2',
    )
    expect(merging).toMatchObject({ status: 'merging', mergeId: IDS.publication })

    let caught: unknown
    try {
      await api.factorySubmitApproval(
        IDS.task,
        'reject',
        { binding: { taskId: IDS.task, revision: 3 }, eventId: IDS.event, candidateId: IDS.candidate },
        'idem-reject-1',
      )
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(ApiError)
    expect(caught).toMatchObject({ status: 409, code: 'factoryStale', requestId: 'req_stale_409' })
    expect(describeError(caught)).toContain('刷新')
  })
})

describe('Warp Factory questions', () => {
  const reference = {
    questionId: IDS.question,
    questionRevision: 1,
    binding: BINDING,
    originRunId: IDS.run,
    originSessionId: 'sess-q1',
  }

  it('fetches pending questions and question detail (404 -> null) and answers with Idempotency-Key', async () => {
    const calls: { url: string; method: string; headers: Record<string, string>; body?: string }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({
          url,
          method: init?.method ?? 'GET',
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: typeof init?.body === 'string' ? init.body : undefined,
        })
        if (url.includes('?taskId=')) {
          return Response.json({
            questions: [
              {
                questionId: IDS.question,
                taskId: IDS.task,
                runId: IDS.run,
                status: 'waiting_user',
                type: 'decision',
                originalText: 'Use split diff by default?',
                question: 'Use split diff by default?',
                header: 'Decision',
                options: [
                  { label: 'Split', description: '', value: 'Split' },
                  { label: 'Unified', description: '', value: 'Unified' },
                ],
                multiSelect: false,
                reference,
                createdAt: ISO,
              },
            ],
          })
        }
        if ((init?.method ?? 'GET') === 'GET') {
          return Response.json({
            id: IDS.question,
            issueId: IDS.issue,
            taskId: IDS.task,
            attemptId: IDS.attempt,
            candidateId: IDS.candidate,
            stage: 'spec',
            originRunId: IDS.run,
            originSessionId: 'sess-q1',
            originRevision: 3,
            waitingBinding: BINDING,
            kind: 'decision',
            question: 'Use split diff by default?',
            context: 'Comparing Capy right rail modes',
            options: ['Split', 'Unified'],
            status: 'waiting_user',
            revision: 1,
            reason: 'Need user preference',
            expiresAt: null,
            answerId: null,
            answerSource: null,
            continuationRunId: null,
            createdAt: ISO,
            reference,
            thread: { taskId: IDS.task, originRunId: IDS.run },
            recoverReference: null,
          })
        }
        return Response.json({
          questionId: IDS.question,
          continuationRunId: IDS.run,
          replayed: false,
          task: { id: IDS.task, issueId: IDS.issue, stage: 'execute', status: 'running', revision: 4 },
        })
      }),
    )

    const list = await api.factoryPendingQuestions(IDS.task)
    expect(list?.questions[0]?.questionId).toBe(IDS.question)

    const q = await api.factoryQuestion(IDS.question)
    expect(q?.options).toEqual(['Split', 'Unified'])
    expect(q?.reference).toEqual(reference)

    const answer = await api.factoryAnswerQuestion(
      IDS.question,
      { reference, answerId: IDS.event, text: 'Split', value: 'Split' },
      'idem-answer-1',
    )
    expect(answer).toMatchObject({ questionId: IDS.question, continuationRunId: IDS.run, replayed: false })
    expect(calls[2]).toMatchObject({
      url: '/mikka/api/factory/questions/' + IDS.question,
      method: 'POST',
    })
    expect(calls[2].headers['X-Mikka-Api-Version']).toBe('1')
    expect(calls[2].headers['Idempotency-Key']).toBe('idem-answer-1')

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'factoryNotFound' }, { status: 404 })),
    )
    expect(await api.factoryQuestion(IDS.question)).toBeNull()
    expect(await api.factoryPendingQuestions(IDS.task)).toBeNull()
  })

  it('normalizes legacy permission question kind to decision', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          id: IDS.question,
          issueId: IDS.issue,
          taskId: IDS.task,
          kind: 'permission',
          question: 'Allow running migrations?',
          options: ['Allow', 'Deny'],
          status: 'waiting_user',
          revision: 1,
          reference,
        }),
      ),
    )
    const q = await api.factoryQuestion(IDS.question)
    expect(q?.kind).toBe('decision')
  })
})

describe('Thread Files & Thread Machine', () => {
  it('parses ThreadFilesData, returns null on 404, and surfaces 503 with X-Request-Id', async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          files: [
            { path: 'packages/client/src/factory.ts', status: 'added', committed: false },
            { path: 'packages/client/src/index.ts', status: 'modified' },
          ],
          source: 'live',
        }),
      ),
    )

    const files = await api.threadFiles(IDS.run)
    expect(timeoutSpy).toHaveBeenCalledWith(60_000)
    expect(files).toEqual({
      files: [
        { path: 'packages/client/src/factory.ts', status: 'added', committed: false },
        { path: 'packages/client/src/index.ts', status: 'modified' },
      ],
      source: 'live',
    })

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'Thread unavailable' }, { status: 404 })),
    )
    expect(await api.threadFiles(IDS.run)).toBeNull()

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: 'Thread unavailable' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req_files_503' },
          }),
      ),
    )
    let caught: unknown
    try {
      await api.threadFiles(IDS.run)
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(ApiError)
    expect(caught).toMatchObject({ status: 503, requestId: 'req_files_503' })
  })

  it('parses ThreadMachineData, returns null only on 404, surfaces 503, and uses 300s timeout on machine actions', async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout')
    const calls: { url: string; method: string; headers: Record<string, string>; body?: string }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({
          url,
          method: init?.method ?? 'GET',
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: typeof init?.body === 'string' ? init.body : undefined,
        })
        if ((init?.method ?? 'GET') === 'GET') {
          return Response.json({
            runId: IDS.run,
            kind: 'cloud',
            state: 'running',
            sandboxId: 'sbx123',
            templateKind: 'node',
            createdAt: ISO,
            lastActiveAt: ISO,
            sandbox: {
              state: 'running',
              startedAt: ISO,
              endAt: null,
              cpuCount: 4,
              memoryMB: 8192,
              templateId: 'tpl-1',
            },
            metrics: {
              timestamp: ISO,
              cpuUsedPct: 12.5,
              cpuCount: 4,
              memUsed: 1024,
              memTotal: 8192,
              diskUsed: 500,
              diskTotal: 20480,
            },
            uptimeSeconds: 320,
            runningSince: ISO,
            snapshot: { filesystemSnapshotId: 'snap-1', snapshotTakenAt: ISO, state: 'ready' },
            setup: { command: 'pnpm install', copyFiles: ['.env.local'], approved: true },
            environment: { id: IDS.workspace, name: 'Default Cloud' },
          })
        }
        const parsed = JSON.parse(String(init?.body ?? '{}')) as { action?: string }
        if (parsed.action === 'setup_rerun') {
          return Response.json({ exitCode: 0, stdout: 'installed', stderr: '' })
        }
        return Response.json({ runId: IDS.run, state: 'paused' })
      }),
    )

    const machine = await api.threadMachine(IDS.run)
    expect(machine).toMatchObject({
      runId: IDS.run,
      kind: 'cloud',
      state: 'running',
      sandboxId: 'sbx123',
      uptimeSeconds: 320,
    })

    const rerun = await api.threadMachineAction(IDS.run, { action: 'setup_rerun' }, 'idem-setup-1')
    expect(rerun).toEqual({ exitCode: 0, stdout: 'installed', stderr: '' })
    expect(calls[1].headers['X-Mikka-Api-Version']).toBe('1')
    expect(calls[1].headers['Idempotency-Key']).toBe('idem-setup-1')
    expect(timeoutSpy).toHaveBeenCalledWith(300_000)

    const paused = await api.threadMachineAction(IDS.run, { action: 'pause' }, 'idem-pause-1')
    expect(paused).toEqual({ runId: IDS.run, state: 'paused' })

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'Thread machine unavailable' }, { status: 404 })),
    )
    expect(await api.threadMachine(IDS.run)).toBeNull()

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: 'Thread machine unavailable' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req_machine_503' },
          }),
      ),
    )
    let caught: unknown
    try {
      await api.threadMachine(IDS.run)
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(ApiError)
    expect(caught).toMatchObject({ status: 503, requestId: 'req_machine_503' })
  })

  it('fails closed on HTTP 426 across Factory, Thread Issue, Thread Files, and Thread Machine reads with X-Request-Id', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: 'hosted_api_upgrade_required' } }), {
            status: 426,
            headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req_426_factory' },
          }),
      ),
    )

    for (const call of [
      () => api.threadIssue(IDS.run),
      () => api.factoryFlow(IDS.task),
      () => api.factoryActivity(IDS.task),
      () => api.factoryApprovalEvidence(IDS.task),
      () => api.factoryQuestion(IDS.question),
      () => api.threadFiles(IDS.run),
      () => api.threadMachine(IDS.run),
    ]) {
      let caught: unknown
      try {
        await call()
      } catch (error) {
        caught = error
      }
      expect(isUpgradeRequired(caught)).toBe(true)
      expect(caught).toMatchObject({
        status: 426,
        code: 'hosted_api_upgrade_required',
        requestId: 'req_426_factory',
      })
      expect(describeError(caught)).toBe('请刷新页面以更新客户端')
    }

    expect(describeError(new ApiError(409, 'githubMergeForbidden'))).toContain('GitHub')
    expect(describeError(new ApiError(409, 'githubUnavailable'))).toContain('GitHub')
    expect(describeError(new ApiError(409, 'factoryStopped'))).toContain('已停止')
    expect(describeError(new ApiError(409, 'factoryReplayMismatch'))).toContain('不一致')
    expect(describeError(new ApiError(409, 'factoryRecoveryBudgetExceeded'))).toContain('上限')
  })
})
