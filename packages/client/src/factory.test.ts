import { i18n } from '@mikka/i18n'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { api, ApiError, describeError, isSafeGitHubFileUrl, isUpgradeRequired } from './index'
import { plainTextToTaskDocument } from './plan'
import { factoryActivityArtifact, threadFilesData } from './factory-machine'
import { detail } from './thread'
import { threadMessages } from './thread-messages'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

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
  environment: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  schedule: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
  state: '12121212-1212-4121-8121-121212121212',
}

const SHA = 'a'.repeat(40)
const DIGEST = 'b'.repeat(64)
const ISO = '2026-12-25T15:00:00.000Z'

const PLAN = {
  runId: IDS.run,
  digest: DIGEST,
  title: 'Deploy search',
  summary: 'Release to one region first.',
  sections: [{ heading: 'Rollout', items: ['Enable the search flag.', 'Check latency.'] }],
  criteria: [{ heading: 'Canary', items: ['P95 stays below 100 ms.'] }],
}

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

  it('requires nullable issueId and factoryTaskId and rejects invalid uuids', () => {
    const withIds = detail.parse(makeDetail({ issueId: IDS.issue, factoryTaskId: IDS.task }))
    expect(withIds.thread.issueId).toBe(IDS.issue)
    expect(withIds.thread.factoryTaskId).toBe(IDS.task)

    const withNulls = detail.parse(makeDetail({ issueId: null, factoryTaskId: null }))
    expect(withNulls.thread.issueId).toBeNull()
    expect(withNulls.thread.factoryTaskId).toBeNull()

    expect(detail.safeParse(makeDetail({ issueId: null })).success).toBe(false)
    expect(detail.safeParse(makeDetail({ factoryTaskId: null })).success).toBe(false)

    expect(detail.safeParse(makeDetail({ issueId: 'not-a-uuid', factoryTaskId: null })).success).toBe(false)
    expect(detail.safeParse(makeDetail({ factoryTaskId: 'not-a-uuid', issueId: null })).success).toBe(false)
  })

  it('pairs streamed tools by run and call, with no success on partial output or a name alone', () => {
    const toolCallId = IDS.run + ':a'
    const chunks = [
      { type: 'tool-input-start', toolCallId: IDS.attempt + ':a', toolName: 'old' },
      { type: 'tool-input-start', toolCallId, toolName: 'read' },
      {
        type: 'tool-input-available',
        toolCallId,
        toolName: 'read',
        input: { path: 'src/app.ts' },
        unrecognizedPrivate: 'secret-dropped',
      },
      { type: 'tool-output-available', toolCallId, preliminary: true, output: 'partial output' },
      { type: 'tool-input-available', toolCallId: IDS.run + ':b', toolName: 'edit' },
      { type: 'tool-output-error', toolCallId: IDS.run + ':b', errorText: 'permission denied' },
      { type: 'tool-input-start', toolCallId: IDS.run + ':c', toolName: 'check' },
      { type: 'tool-output-available', toolCallId: IDS.run + ':c', output: { exitCode: 0 } },
      { type: 'tool-input-start', toolName: 'legacy' },
    ].map((chunk) => ({ at: { $mikka: 'date', value: ISO }, chunk }))
    const view = detail.parse({
      ...makeDetail({ issueId: null, factoryTaskId: null, status: 'running' }),
      chunks,
    })
    expect(JSON.stringify(view.chunks)).not.toContain('secret-dropped')
    const calls = () =>
      threadMessages(view).flatMap(
        (row) => row.parts?.flatMap((part) => (part.type === 'data-tools' ? part.data : [])) ?? [],
      )
    const trace = () => calls().map(({ name, status }) => [name, status])
    expect(trace()).toEqual([
      ['old', 'recorded'],
      ['read', 'running'],
      ['edit', 'error'],
      ['check', 'completed'],
      ['legacy', 'recorded'],
    ])
    expect(calls()[1]).toMatchObject({
      summary: 'src/app.ts',
      args: { path: 'src/app.ts' },
      output: 'partial output',
    })
    expect(calls()[2]?.error).toBe('permission denied')
    expect(calls()[3]?.output).toEqual({ exitCode: 0 })
    view.thread.status = 'failed'
    expect(trace()?.[1]).toEqual(['read', 'recorded'])
  })

  it('keeps all tools and commentary under one reply until a new user turn', () => {
    const view = detail.parse({
      ...makeDetail({ issueId: null, factoryTaskId: null }),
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
    expect(threadMessages(view).map(({ from, text, tools }) => ({ from, text, tools }))).toEqual([
      { from: 'person', text: 'implement feature', tools: [] },
      { from: 'coordinator', text: 'Patched files.', tools: ['read', 'grep', 'edit', 'bash', 'vitest'] },
      { from: 'person', text: 'check lint too', tools: [] },
    ])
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

  it('parses the plan only on the flow read and rejects malformed plan evidence', async () => {
    let specification: unknown = PLAN
    vi.stubGlobal('fetch', async () =>
      Response.json({
        version: 2,
        id: IDS.task,
        issueId: IDS.issue,
        revision: 2,
        stage: 'spec',
        stages: ['triage', 'spec'],
        needsYou: { kind: 'spec_review', since: ISO, runId: IDS.run },
        workStatus: 'needs_you',
        specification,
      }),
    )
    expect((await api.factoryFlow(IDS.task))?.specification).toEqual(PLAN)
    specification = { ...PLAN, previousRevision: { feedback: 'Add monitoring', plan: PLAN } }
    const revised = (await api.factoryFlow(IDS.task))?.specification
    expect(revised?.previousRevision).toMatchObject({
      feedback: 'Add monitoring',
      plan: { summary: PLAN.summary },
    })
    expect(revised?.previousRevision?.plan).not.toHaveProperty('runId')
    expect(revised?.previousRevision?.plan).not.toHaveProperty('digest')
    specification = { ...PLAN, digest: null, title: null, summary: null, criteria: [] }
    expect((await api.factoryFlow(IDS.task))?.specification).toEqual(specification)
    for (const malformed of [
      { runId: 'old' },
      { previousRevision: { feedback: 'Update', plan: { ...PLAN, sections: null } } },
      { previousRevision: { feedback: 42, plan: PLAN } },
      { digest: undefined },
      { digest: DIGEST.slice(1) },
      { digest: DIGEST + '0' },
      { digest: DIGEST.toUpperCase() },
      { digest: 'x'.repeat(64) },
      { digest: 123 },
      { title: 42 },
      { summary: undefined },
      { sections: [{ heading: 'Rollout', items: [42] }] },
      { criteria: [{ items: ['A valid item without a task heading'] }] },
    ]) {
      specification = { ...PLAN, ...malformed }
      await expect(api.factoryFlow(IDS.task)).rejects.toThrow()
    }
  })

  it('parses the spec review handoff and rejects invalid stages', async () => {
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
          review: null,
          acceptance: null,
          pullRequest: null,
        }),
      ),
    )

    const flow = await api.factoryFlow(IDS.task)
    expect(flow?.needsYou).toEqual({ kind: 'spec_review', since: ISO })
    expect(flow?.revision).toBe(2)
    expect(flow?.specification).toBeUndefined()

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

    const input = {
      binding: { taskId: IDS.task, revision: 3 },
      specificationDigest: PLAN.digest,
      eventId: IDS.event,
    }
    const result = await api.factorySubmitPlan(IDS.task, input, 'idem-spec-1')
    await api.factorySubmitPlan(IDS.task, input, 'idem-spec-1')

    expect(result).toMatchObject({ stage: 'implement', replayed: false })
    expect(calls).toHaveLength(2)
    expect(calls[0]).toMatchObject({
      url: '/mikka/api/factory/tasks/' + IDS.task + '/flow',
      method: 'POST',
    })
    expect(calls[0].headers['X-Mikka-Api-Version']).toBe('1')
    expect(calls[0].headers['Idempotency-Key']).toBe('idem-spec-1')
    expect(calls[1].headers['Idempotency-Key']).toBe('idem-spec-1')
    expect(calls[1].body).toBe(calls[0].body)
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({ operation: 'approve_spec', input })
  })

  it('binds plan feedback to the current draft, including an oversized plan with no approval digest', async () => {
    const send = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({ binding: { ...BINDING, revision: 5 }, stage: 'spec', replayed: false }),
    )
    vi.stubGlobal('fetch', send)
    const input = {
      binding: { taskId: IDS.task, revision: 3 },
      specificationDigest: null,
      runId: PLAN.runId,
      feedback: 'Keep the first step only',
      eventId: IDS.event,
    }
    expect((await api.factorySubmitPlan(IDS.task, input)).stage).toBe('spec')
    const [url, options] = send.mock.calls[0]
    expect(url).toBe('/mikka/api/factory/tasks/' + IDS.task + '/flow')
    expect(options?.headers).toMatchObject({ 'Idempotency-Key': IDS.event })
    expect(JSON.parse(String(options?.body))).toEqual({ operation: 'revise_spec', input })
  })
})

describe('Warp Factory activity timeline', () => {
  it('reads task-bound screenshots through the session and rejects a response from an old scope', async () => {
    const response = new Response('image', { headers: { 'content-type': 'image/png' } })
    const request = vi.fn<typeof fetch>().mockResolvedValue(response)
    vi.stubGlobal('fetch', request)
    const selected = vi.fn(() => false)
    vi.stubGlobal(Symbol.for('mikka.web.server-transport'), selected)
    const controller = new AbortController()
    await expect(api.factoryTaskImage(IDS.task, IDS.capture, controller.signal)).rejects.toMatchObject({
      code: 'web_connection_session_changed',
    })
    expect(selected).toHaveBeenCalledWith(response)
    expect(request).toHaveBeenCalledExactlyOnceWith(
      '/mikka/api/factory/tasks/' + IDS.task + '/media/' + IDS.capture,
      expect.objectContaining({ method: 'GET', redirect: 'error', cache: 'no-store' }),
    )
    controller.abort()
    expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true)
  })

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
            specification: PLAN,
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
    expect(activity?.task).not.toHaveProperty('specification')
    expect(activity?.timeline.attempts).toHaveLength(1)
    expect(activity?.artifacts).toHaveLength(3)
    const image = activity?.artifacts[1]
    expect(image).toMatchObject({ kind: 'image', captureId: IDS.capture })
    expect(factoryActivityArtifact.safeParse({ ...image, captureId: '..' }).success).toBe(false)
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

  it('refuses a GitHub receipt for delivery acceptance and the inverse', async () => {
    const responses = [
      {
        status: 'merging',
        mergeId: IDS.publication,
        pullRequestUrl: 'https://github.com/example/project/pull/42',
      },
      { status: 'accepted', acceptanceId: IDS.approval, binding: BINDING },
    ]
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(responses.shift())),
    )
    for (const op of ['accept', 'merge'] as const)
      await expect(
        api.factorySubmitApproval(IDS.task, op, { binding: BINDING, eventId: IDS.event }),
      ).rejects.toThrow()
  })

  it('keeps delivery acceptance and PR merge separate and propagates X-Request-Id on rejection', async () => {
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
      'merge',
      { binding: BINDING, eventId: IDS.event },
      'idem-merge',
    )
    expect(merging).toMatchObject({ status: 'merging', mergeId: IDS.publication })
    expect(calls.slice(0, 2).map((call) => JSON.parse(call.body!).operation)).toEqual(['accept', 'merge'])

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

  const pending = {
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
  }

  it('uses the pending question reference and the same answer ID on replay', async () => {
    const receipt = { questionId: IDS.question, continuationRunId: IDS.run }
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ questions: [pending] }))
      .mockResolvedValueOnce(Response.json({ ...receipt, replayed: false }))
      .mockResolvedValueOnce(Response.json({ ...receipt, replayed: true }))
    vi.stubGlobal('fetch', send)

    const list = await api.factoryPendingQuestions(IDS.task)
    expect(send.mock.calls[0]).toMatchObject([
      '/mikka/api/factory/questions?taskId=' + IDS.task,
      { method: 'GET' },
    ])
    const question = list!.questions[0]
    expect(question).toEqual(pending)
    const body = { reference: question.reference, answerId: IDS.event, text: question.options[0].label }
    for (const replayed of [false, true]) {
      const answer = await api.factoryAnswerQuestion(question.questionId, body)
      expect(answer).toMatchObject({ ...receipt, replayed })
      expect(send.mock.calls.at(-1)).toMatchObject([
        '/mikka/api/factory/questions/' + IDS.question,
        {
          method: 'POST',
          headers: { 'X-Mikka-Api-Version': '1', 'Idempotency-Key': IDS.event },
          body: JSON.stringify({ reference, answerId: IDS.event, text: 'Split' }),
        },
      ])
    }
    expect(send).toHaveBeenCalledTimes(3)
  })

  it('rejects the retired permission kind and distinguishes empty, missing and denied lists', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json({ questions: [{ ...pending, type: 'permission' }] }))
        .mockResolvedValueOnce(Response.json({ questions: [] }))
        .mockResolvedValueOnce(Response.json({ error: 'factoryNotFound' }, { status: 404 }))
        .mockResolvedValueOnce(Response.json({ error: 'authRequired' }, { status: 401 })),
    )
    await expect(api.factoryPendingQuestions(IDS.task)).rejects.toMatchObject({
      issues: [{ code: 'invalid_value', path: ['questions', 0, 'type'] }],
    })
    expect(await api.factoryPendingQuestions(IDS.task)).toEqual({ questions: [] })
    expect(await api.factoryPendingQuestions(IDS.task)).toBeNull()
    await expect(api.factoryPendingQuestions(IDS.task)).rejects.toMatchObject({ status: 401 })
  })

  it('preserves the explicit idempotency key and propagates an answer refusal', async () => {
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ error: 'originRejected' }, { status: 403 }))
    vi.stubGlobal('fetch', send)
    await expect(
      api.factoryAnswerQuestion(
        IDS.question,
        { reference, answerId: IDS.event, text: 'Split' },
        'idem-answer-1',
      ),
    ).rejects.toMatchObject({ status: 403, code: 'originRejected' })
    expect(send.mock.calls[0][1]?.headers).toMatchObject({ 'Idempotency-Key': 'idem-answer-1' })
  })

  it('parses optional recommended, pros, and cons on question options and rejects malformed types', async () => {
    const enriched = {
      ...pending,
      options: [
        {
          label: 'Kafka',
          description: 'Durable log',
          value: 'kafka',
          recommended: true,
          pros: ['Built-in replay', 'Handles bursts'],
          cons: ['One more cluster'],
        },
        { label: 'SQS', description: 'Managed queue', value: 'sqs' },
      ],
    }
    vi.stubGlobal(
      'fetch',
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json({ questions: [enriched] }))
        .mockResolvedValueOnce(
          Response.json({
            questions: [
              {
                ...pending,
                options: [{ label: 'Bad', description: '', value: 'bad', recommended: 'yes' }],
              },
            ],
          }),
        )
        .mockResolvedValueOnce(
          Response.json({
            questions: [
              {
                ...pending,
                options: [{ label: 'Bad', description: '', value: 'bad', pros: [42] }],
              },
            ],
          }),
        ),
    )
    const parsed = await api.factoryPendingQuestions(IDS.task)
    expect(parsed?.questions[0].options[0]).toEqual({
      label: 'Kafka',
      description: 'Durable log',
      value: 'kafka',
      recommended: true,
      pros: ['Built-in replay', 'Handles bursts'],
      cons: ['One more cluster'],
    })
    expect(parsed?.questions[0].options[1].recommended).toBeUndefined()
    await expect(api.factoryPendingQuestions(IDS.task)).rejects.toThrow()
    await expect(api.factoryPendingQuestions(IDS.task)).rejects.toThrow()
  })
})

describe('Thread Files & Thread Machine', () => {
  it('keeps repository identity, real statuses, and partial unavailable repos in report payloads', () => {
    const files = [
      { repositoryKey: 'v2/github.com/org/first', path: 'README.md', status: 'added', committed: false },
      { repositoryKey: 'v2/github.com/org/second', path: 'README.md', status: 'deleted', committed: false },
      { repositoryKey: 'v2/github.com/org/first', path: 'notes.txt', status: 'untracked', committed: false },
      { repositoryKey: 'v2/github.com/org/second', path: 'moved.ts', status: 'renamed', committed: true },
    ]
    const unavailable = ['v2/github.com/org/third']
    expect(threadFilesData.parse({ source: 'report', files, unavailable })).toEqual({
      source: 'report',
      files,
      unavailable,
    })
    expect(threadFilesData.parse({ source: 'report', files }).unavailable).toBeUndefined()
  })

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
      () => api.thread(IDS.run),
      () => api.factoryFlow(IDS.task),
      () => api.factoryActivity(IDS.task),
      () => api.factoryApprovalEvidence(IDS.task),
      () => api.factoryPendingQuestions(IDS.task),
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
    expect(describeError(new ApiError(409, 'factoryRecoveryExecutorUnavailable'))).toContain(
      '检查其设备和账号',
    )
    expect(describeError(new ApiError(409, 'factoryRecoveryBudgetExceeded'))).toContain('上限')
  })
})

describe('Wave 4 — Git Checkpoint Diffs & Sandbox Controls', () => {
  it('parses ready/none/tooLarge threadChanges and rejects malformed diff payloads', async () => {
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
            version: 1,
            ok: true,
            result: {
              state: 'ready',
              changes: {
                additions: 3,
                deletions: 1,
                files: [
                  {
                    path: 'packages/client/src/workspace.ts',
                    previousPath: null,
                    status: 'added',
                    binary: false,
                    additions: 2,
                    deletions: 0,
                    url: 'https://github.com/aspectly-labs/Mikka/pull/4527/files#diff-' + DIGEST,
                    blocks: [
                      {
                        kind: 'line',
                        line: { kind: 'added', old: null, new: 1, text: 'export const x = 1' },
                      },
                      {
                        kind: 'line',
                        line: { kind: 'added', old: null, new: 2, text: 'export const y = 2' },
                      },
                    ],
                  },
                  {
                    path: 'packages/client/src/plan.ts',
                    previousPath: 'packages/client/src/old-plan.ts',
                    status: 'renamed',
                    binary: false,
                    additions: 1,
                    deletions: 1,
                    blocks: [
                      { kind: 'unchanged', count: 14 },
                      { kind: 'line', line: { kind: 'context', old: 15, new: 15, text: 'const ok = true' } },
                      { kind: 'line', line: { kind: 'removed', old: 16, new: null, text: 'old()' } },
                      { kind: 'line', line: { kind: 'added', old: null, new: 16, text: 'next()' } },
                    ],
                  },
                  {
                    path: 'assets/logo.png',
                    previousPath: null,
                    status: 'modified',
                    binary: true,
                    additions: 0,
                    deletions: 0,
                    blocks: [],
                  },
                ],
              },
            },
          })
        }
        if (calls.length === 2) return Response.json({ version: 1, ok: true, result: { state: 'none' } })
        if (calls.length === 3) return Response.json({ version: 1, ok: true, result: { state: 'tooLarge' } })
        if (calls.length === 4) {
          return Response.json({
            version: 1,
            ok: true,
            result: { state: 'ready', changes: { files: [], additions: 0, deletions: 0 } },
          })
        }
        return Response.json({
          version: 1,
          ok: true,
          result: {
            state: 'ready',
            changes: {
              additions: 0,
              deletions: 0,
              files: [
                {
                  path: 'a.ts',
                  previousPath: null,
                  status: 'renamed',
                  binary: false,
                  additions: 0,
                  deletions: 0,
                  blocks: [],
                },
              ],
            },
          },
        })
      }),
    )

    const ready = await api.threadChanges(IDS.run)
    expect(ready.state).toBe('ready')
    if (ready.state === 'ready') {
      expect(ready.changes.files).toHaveLength(3)
      expect(ready.changes.files[1]).toMatchObject({
        status: 'renamed',
        previousPath: 'packages/client/src/old-plan.ts',
      })
      expect(ready.changes.files[2]?.binary).toBe(true)
    }
    expect(calls[0].headers['X-Mikka-Api-Version']).toBe('1')
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      version: 1,
      action: 'agents.getThreadChanges',
      args: [null, IDS.run],
    })

    expect(await api.threadChanges(IDS.run)).toEqual({ state: 'none' })
    expect(await api.threadChanges(IDS.run)).toEqual({ state: 'tooLarge' })
    await expect(api.threadChanges(IDS.run)).rejects.toThrow()
    await expect(api.threadChanges(IDS.run)).rejects.toThrow()
  })

  it('calls pauseOrResumeThreadMachine (120s timeout) and setThreadMachineKeepAwake with Idempotency-Key', async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout')
    const calls: { headers: Record<string, string>; body?: string }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        calls.push({
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: typeof init?.body === 'string' ? init.body : undefined,
        })
        if (calls.length === 1) {
          return Response.json({ version: 1, ok: true, result: { runId: IDS.run, state: 'paused' } })
        }
        if (calls.length === 2) {
          return Response.json({ version: 1, ok: true, result: null })
        }
        if (calls.length === 3) {
          return Response.json({ version: 1, ok: true, result: true })
        }
        if (calls.length === 4) {
          return Response.json({ version: 1, ok: true, result: null })
        }
        return Response.json({ version: 1, ok: true, result: 'invalid' })
      }),
    )

    expect(await api.threadMachineLifecycle(IDS.run, 'pause', 'idem-life-1')).toEqual({
      runId: IDS.run,
      state: 'paused',
    })
    expect(timeoutSpy).toHaveBeenCalledWith(120_000)
    expect(calls[0].headers['X-Mikka-Api-Version']).toBe('1')
    expect(calls[0].headers['Idempotency-Key']).toBe('idem-life-1')
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      version: 1,
      action: 'agents.pauseOrResumeThreadMachine',
      args: [null, IDS.run, 'pause'],
    })

    expect(await api.threadMachineLifecycle(IDS.run, 'resume', 'idem-life-2')).toBeNull()

    expect(await api.threadMachineKeepAwake(IDS.run, true, 'idem-awake-1')).toBe(true)
    expect(calls[2].headers['Idempotency-Key']).toBe('idem-awake-1')
    expect(JSON.parse(calls[2].body ?? '{}')).toEqual({
      version: 1,
      action: 'agents.setThreadMachineKeepAwake',
      args: [null, IDS.run, true],
    })

    expect(await api.threadMachineKeepAwake(IDS.run, false, 'idem-awake-2')).toBeNull()
    await expect(api.threadMachineKeepAwake(IDS.run, true, 'idem-awake-3')).rejects.toThrow()
  })

  it('parses online, offline (frozen), and null threadGitStatus and rejects invalid SHAs', async () => {
    let step = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        step++
        if (step === 1) {
          return Response.json({
            version: 1,
            ok: true,
            result: {
              ok: true,
              kind: 'git_status',
              observedAt: ISO,
              availability: 'online',
              commitSha: SHA,
              workingTreeVersion: DIGEST,
              branch: {
                headSha: SHA,
                baseSha: SHA,
                branch: 'feat/wave4',
                detached: false,
                upstream: { remote: 'origin', branch: 'feat/wave4', ahead: 2, behind: 0 },
              },
              entries: [
                {
                  path: 'packages/client/src/index.ts',
                  previousPath: null,
                  index: 'modified',
                  worktree: null,
                  conflicted: false,
                  untracked: false,
                  binary: false,
                  lfs: false,
                },
              ],
              truncated: false,
            },
          })
        }
        if (step === 2) {
          return Response.json({
            version: 1,
            ok: true,
            result: {
              ok: true,
              kind: 'git_status',
              observedAt: ISO,
              availability: 'offline',
              frozen: true,
              reason: 'machine_unavailable',
              source: 'pull_request',
              branch: 'feat/wave4',
              commitSha: SHA,
              baseSha: SHA,
              pullRequest: {
                number: 4527,
                url: 'https://github.com/aspectly-labs/Mikka/pull/4527',
                headSha: SHA,
                state: 'open',
              },
              commits: [],
            },
          })
        }
        if (step === 3) return Response.json({ version: 1, ok: true, result: null })
        return Response.json({
          version: 1,
          ok: true,
          result: {
            ok: true,
            kind: 'git_status',
            observedAt: ISO,
            availability: 'online',
            commitSha: 'not-a-sha',
            branch: { headSha: 'not-a-sha', baseSha: null, branch: 'main', detached: false, upstream: null },
            entries: [],
            truncated: false,
          },
        })
      }),
    )

    const online = await api.threadGitStatus(IDS.run)
    expect(online?.availability).toBe('online')
    if (online?.availability === 'online') {
      expect(online.branch.branch).toBe('feat/wave4')
      expect(online.branch.upstream).toEqual({ remote: 'origin', branch: 'feat/wave4', ahead: 2, behind: 0 })
      expect(online.entries).toHaveLength(1)
    }

    const offline = await api.threadGitStatus(IDS.run)
    expect(offline?.availability).toBe('offline')
    if (offline?.availability === 'offline') {
      expect(offline.frozen).toBe(true)
      expect(offline.pullRequest?.number).toBe(4527)
    }

    expect(await api.threadGitStatus(IDS.run)).toBeNull()
    await expect(api.threadGitStatus(IDS.run)).rejects.toThrow()
  })
})

describe('Wave 4 — Tasks L2/L3 & Automations L2/L3 RPCs', () => {
  it('converts plain text to ProseMirror doc on saveTask, validates priority changes, and reads issueThreads', async () => {
    expect(plainTextToTaskDocument('Line 1\n\nLine 2')).toEqual({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Line 1' }] },
        { type: 'paragraph' },
        { type: 'paragraph', content: [{ type: 'text', text: 'Line 2' }] },
      ],
    })

    const calls: { headers: Record<string, string>; body?: string }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        calls.push({
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: typeof init?.body === 'string' ? init.body : undefined,
        })
        const payload = JSON.parse(String(init?.body ?? '{}')) as { action: string }
        if (payload.action === 'issues.listWorkspaceTaskPage') {
          return Response.json({
            version: 1,
            ok: true,
            result: {
              workspaceId: IDS.workspace,
              reset: false,
              next: null,
              items: [
                {
                  id: IDS.issue,
                  title: 'Checkpoint diff',
                  status: 'doing',
                  stateId: IDS.state,
                  issuedIdentifier: 'MIK-42',
                  priority: 'high',
                  revision: 2,
                  canSteer: true,
                },
              ],
            },
          })
        }
        if (payload.action === 'issues.getIssue') {
          return Response.json({
            version: 1,
            ok: true,
            result: {
              issue: {
                id: IDS.issue,
                title: 'Checkpoint diff',
                issuedIdentifier: 'MIK-42',
                status: 'doing',
                stateId: IDS.state,
                priority: 'high',
                revision: 2,
                canSteer: true,
                botIds: [IDS.bot],
                content: plainTextToTaskDocument('Wire real git diff'),
                metadata: { assignee: { name: 'Alex' }, delegate: null },
              },
            },
          })
        }
        if (payload.action === 'issues.saveIssue') {
          return Response.json({
            version: 1,
            ok: true,
            result: {
              issue: {
                id: IDS.issue,
                title: 'Checkpoint diff v2',
                issuedIdentifier: 'MIK-42',
                status: 'review',
                stateId: IDS.state,
                priority: 'urgent',
                revision: 3,
                content: plainTextToTaskDocument('Updated body'),
                metadata: { assignee: { name: 'Alex' }, delegate: null },
              },
            },
          })
        }
        if (payload.action === 'issues.changeIssuePriority') {
          return Response.json({
            version: 1,
            ok: true,
            result: { issue: { id: IDS.issue, priority: 'low', revision: 4 } },
          })
        }
        return Response.json({
          version: 1,
          ok: true,
          result: {
            threads: [
              {
                id: IDS.run,
                threadId: IDS.run,
                latestRunId: IDS.run,
                status: 'running',
                outcome: null,
                stopping: false,
                createdAt: { $mikka: 'date', value: ISO },
                finishedAt: null,
                ownedByCurrentUser: true,
                ownerName: 'Alex',
                detail: { name: 'Diff worker', agentName: 'Codex', harness: 'codex', summary: 'Working' },
                question: null,
                continuation: null,
              },
              {
                id: IDS.attempt,
                latestRunId: IDS.attempt,
                status: 'succeeded',
                stopping: false,
                createdAt: ISO,
                finishedAt: ISO,
                ownedByCurrentUser: false,
                ownerName: 'Teammate',
                detail: null,
                question: null,
                continuation: null,
              },
            ],
            live: { workspaceId: IDS.workspace },
            work: null,
          },
        })
      }),
    )

    const page = await api.tasks(IDS.workspace, null)
    expect(page.items[0]?.priority).toBe('high')

    const detailView = await api.taskDetail(IDS.issue)
    expect(detailView.issue).toMatchObject({
      botIds: [IDS.bot],
      priority: 'high',
      revision: 2,
      stateId: IDS.state,
      canSteer: true,
      content: 'Wire real git diff',
    })

    const saved = await api.saveTask(
      {
        id: IDS.issue,
        revision: 2,
        workspaceId: IDS.workspace,
        title: 'Checkpoint diff v2',
        content: 'Updated body',
        status: 'review',
        stateId: IDS.state,
        priority: 'urgent',
      },
      'idem-save-1',
    )
    expect(saved.issue).toMatchObject({
      id: IDS.issue,
      title: 'Checkpoint diff v2',
      priority: 'urgent',
      revision: 3,
      content: 'Updated body',
    })
    expect(calls[2].headers['Idempotency-Key']).toBe('idem-save-1')
    expect(JSON.parse(calls[2].body ?? '{}')).toEqual({
      version: 1,
      action: 'issues.saveIssue',
      args: [
        {
          id: IDS.issue,
          revision: 2,
          workspaceId: IDS.workspace,
          title: 'Checkpoint diff v2',
          content: plainTextToTaskDocument('Updated body'),
          status: 'review',
          stateId: IDS.state,
          priority: 'urgent',
        },
      ],
    })

    const prio = await api.changeTaskPriority(IDS.issue, 'low', 3, 'idem-prio-1')
    expect(prio.issue).toEqual({ id: IDS.issue, priority: 'low', revision: 4 })
    expect(calls[3].headers['Idempotency-Key']).toBe('idem-prio-1')

    const threads = await api.issueThreads(IDS.issue)
    expect(threads.threads).toHaveLength(2)
    expect(threads.threads[0]?.createdAt).toBe(ISO)
    expect(threads.threads[1]?.detail).toBeNull()
  })

  it('calls automations detail, history, update, delete, and pin RPCs with strict Zod parsing', async () => {
    const calls: { headers: Record<string, string>; body?: string }[] = []
    const receipt = {
      threadId: crypto.randomUUID(),
      requestedBy: 'user-2',
      title: 'Daily triage',
      continued: true,
    }
    const baseSchedule = {
      id: IDS.schedule,
      version: 2,
      owner_id: 'user-1',
      owner_name: 'Alex',
      run_as_user_id: 'user-2',
      run_as_name: 'Rui',
      status: 'active',
      pinned: true,
      next_at: { $mikka: 'date', value: ISO },
      last_run_at: { $mikka: 'date', value: ISO },
      definition: {
        title: 'Daily triage',
        timezone: 'UTC',
        timing: { kind: 'daily', time: '09:00', fold: 'earlier', gap: 'skip' },
        task: { kind: 'dispatch_task', botId: IDS.bot, prompt: 'Check open PRs' },
        eachRun: 'new_task',
        misfire: 'skip',
        maxLatenessMinutes: 60,
      },
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        calls.push({
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: typeof init?.body === 'string' ? init.body : undefined,
        })
        const { action } = JSON.parse(String(init?.body ?? '{}')) as { action: string }
        if (action === 'automations.getAutomation') {
          return Response.json({ version: 1, ok: true, result: { automation: baseSchedule } })
        }
        if (action === 'automations.automationHistory') {
          return Response.json({
            version: 1,
            ok: true,
            result: {
              occurrences: [
                {
                  id: IDS.event,
                  due_at: { $mikka: 'date', value: ISO },
                  started_at: ISO,
                  finished_at: ISO,
                  status: 'succeeded',
                  attempts: 1,
                  error: null,
                  result: { ...receipt, turnRequestId: crypto.randomUUID() },
                },
              ],
            },
          })
        }
        if (action === 'automations.updateAutomation') {
          return Response.json({
            version: 1,
            ok: true,
            result: { schedule: { ...baseSchedule, version: 3 } },
          })
        }
        if (action === 'automations.deleteAutomation') {
          return Response.json({
            version: 1,
            ok: true,
            result: { schedule: { ...baseSchedule, version: 4, deleted: true, status: 'cancelled' } },
          })
        }
        return Response.json({ version: 1, ok: true, result: { pinned: false } })
      }),
    )

    const detailRes = await api.automationDetail(IDS.schedule, IDS.workspace)
    expect(detailRes.automation?.pinned).toBe(true)
    expect(detailRes.automation).toMatchObject({ run_as_user_id: 'user-2', run_as_name: 'Rui' })
    expect(detailRes.automation?.next_at).toBe(ISO)
    expect(detailRes.automation?.definition.task?.prompt).toBe('Check open PRs')
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      version: 1,
      action: 'automations.getAutomation',
      args: [IDS.schedule, IDS.workspace],
    })

    const histRes = await api.automationHistory(IDS.schedule, IDS.workspace)
    expect(histRes.occurrences).toHaveLength(1)
    expect(histRes.occurrences[0]?.due_at).toBe(ISO)
    expect(histRes.occurrences[0]?.status).toBe('succeeded')
    expect(histRes.occurrences[0]?.result).toEqual(receipt)

    const updated = await api.updateAutomation(
      IDS.workspace,
      {
        scheduleId: IDS.schedule,
        version: 2,
        definition: {
          title: 'Daily triage v2',
          timezone: 'UTC',
          timing: { kind: 'daily', time: '09:30', fold: 'earlier', gap: 'skip' },
          task: { kind: 'dispatch_task', botId: IDS.bot, prompt: 'Check open PRs + CI' },
          eachRun: 'new_task',
          misfire: 'skip',
          maxLatenessMinutes: 60,
        },
      },
      'idem-auto-upd-1',
    )
    expect(updated.schedule.version).toBe(3)
    expect(calls[2].headers['Idempotency-Key']).toBe('idem-auto-upd-1')

    const deleted = await api.deleteAutomation(IDS.workspace, IDS.schedule, 3, 'idem-auto-del-1')
    expect(deleted.schedule.deleted).toBe(true)
    expect(calls[3].headers['Idempotency-Key']).toBe('idem-auto-del-1')
    expect(JSON.parse(calls[3].body ?? '{}')).toEqual({
      version: 1,
      action: 'automations.deleteAutomation',
      args: [{ scheduleId: IDS.schedule, version: 3 }, IDS.workspace],
    })

    const pinned = await api.pinAutomation(IDS.workspace, IDS.schedule, false, 'idem-auto-pin-1')
    expect(pinned).toEqual({ pinned: false })
    expect(calls[4].headers['Idempotency-Key']).toBe('idem-auto-pin-1')
  })
})

describe('Wave 4 — Environments L2/L3 Snapshots & Instructions', () => {
  it('calls environments.getSnapshot & buildSnapshot (180s timeout) with strict templateKind and invariant checks', async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout')
    const calls: { headers: Record<string, string>; body?: string }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        calls.push({
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: typeof init?.body === 'string' ? init.body : undefined,
        })
        if (calls.length === 1) {
          return Response.json({
            version: 1,
            ok: true,
            result: {
              enabled: true,
              snapshot: {
                id: IDS.artifact,
                revision: 3,
                templateKind: 'claude',
                state: 'ready',
                logTail: 'built ok',
                expiresAt: ISO,
              },
            },
          })
        }
        if (calls.length === 2) {
          return Response.json({
            version: 1,
            ok: true,
            result: { id: IDS.capture, revision: 3 },
          })
        }
        // Invalid invariant: enabled: false with non-null snapshot
        return Response.json({
          version: 1,
          ok: true,
          result: {
            enabled: false,
            snapshot: {
              id: IDS.artifact,
              revision: 3,
              templateKind: 'claude',
              state: 'ready',
              logTail: '',
              expiresAt: ISO,
            },
          },
        })
      }),
    )

    const snap = await api.environmentSnapshot(IDS.workspace, IDS.environment)
    expect(snap).toMatchObject({ enabled: true, snapshot: { id: IDS.artifact, state: 'ready', revision: 3 } })
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      version: 1,
      action: 'environments.getSnapshot',
      args: [{ workspaceId: IDS.workspace, environmentId: IDS.environment, templateKind: 'claude' }],
    })

    const built = await api.buildEnvironmentSnapshot(IDS.workspace, IDS.environment, 'idem-snap-1', 'codex')
    expect(built).toEqual({ id: IDS.capture, revision: 3 })
    expect(timeoutSpy).toHaveBeenCalledWith(180_000)
    expect(calls[1].headers['X-Mikka-Api-Version']).toBe('1')
    expect(calls[1].headers['Idempotency-Key']).toBe('idem-snap-1')
    expect(JSON.parse(calls[1].body ?? '{}')).toEqual({
      version: 1,
      action: 'environments.buildSnapshot',
      args: [{ workspaceId: IDS.workspace, environmentId: IDS.environment, templateKind: 'codex' }],
    })

    await expect(api.environmentSnapshot(IDS.workspace, IDS.environment)).rejects.toThrow()
  })

  it('reads and saves environment instructions via GET/PATCH with Stripe headers and tenant verification', async () => {
    const calls: { url: string; method: string; headers: Record<string, string>; body?: string }[] = []
    const baseView = {
      workspaceId: IDS.workspace,
      environmentId: IDS.environment,
      name: 'Cloud Default',
      instructions: 'Run pnpm verify before finishing',
      charCount: 32,
      maxChars: 2000,
      revision: 4,
      archived: false,
      canEdit: true,
      source: 'environment',
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({
          url,
          method: init?.method ?? 'GET',
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: typeof init?.body === 'string' ? init.body : undefined,
        })
        if (calls.length === 1) return Response.json(baseView)
        if (calls.length === 2) {
          return Response.json({
            ...baseView,
            instructions: 'Use Node 24',
            charCount: 11,
            revision: 5,
          })
        }
        if (calls.length === 3) {
          return Response.json({ ...baseView, workspaceId: IDS.bot })
        }
        return new Response(JSON.stringify({ error: 'projectResourceConflict' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req_env_409' },
        })
      }),
    )

    const loaded = await api.environmentInstructions(IDS.workspace, IDS.environment)
    expect(loaded).toEqual(baseView)
    expect(calls[0]).toMatchObject({
      url: '/mikka/api/workspaces/' + IDS.workspace + '/environments/' + IDS.environment + '/instructions',
      method: 'GET',
    })
    expect(calls[0].headers['X-Mikka-Api-Version']).toBe('1')

    const saved = await api.saveEnvironmentInstructions(
      IDS.workspace,
      IDS.environment,
      'Use Node 24',
      'idem-inst-1',
      4,
    )
    expect(saved.revision).toBe(5)
    expect(saved.instructions).toBe('Use Node 24')
    expect(calls[1]).toMatchObject({
      url: '/mikka/api/workspaces/' + IDS.workspace + '/environments/' + IDS.environment + '/instructions',
      method: 'PATCH',
    })
    expect(calls[1].headers['X-Mikka-Api-Version']).toBe('1')
    expect(calls[1].headers['Idempotency-Key']).toBe('idem-inst-1')
    expect(JSON.parse(calls[1].body ?? '{}')).toEqual({ instructions: 'Use Node 24', revision: 4 })

    // Tenant mismatch must fail closed
    await expect(api.environmentInstructions(IDS.workspace, IDS.environment)).rejects.toThrow()

    // 409 conflict with X-Request-Id
    let caught: unknown
    try {
      await api.saveEnvironmentInstructions(IDS.workspace, IDS.environment, 'Retry', 'idem-inst-2', 4)
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(ApiError)
    expect(caught).toMatchObject({ status: 409, code: 'projectResourceConflict', requestId: 'req_env_409' })
    expect(describeError(caught)).toContain('刷新')
  })

  it('fails closed on HTTP 426 across all Wave 4 RPC and REST endpoints with X-Request-Id', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: 'hosted_api_upgrade_required' } }), {
            status: 426,
            headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req_426_w4' },
          }),
      ),
    )

    for (const call of [
      () => api.threadChanges(IDS.run),
      () => api.threadMachineDetail(IDS.run),
      () => api.threadMachineLifecycle(IDS.run, 'pause', 'idem-426-1'),
      () => api.threadMachineKeepAwake(IDS.run, true, 'idem-426-2'),
      () => api.threadGitStatus(IDS.run),
      () => api.changeTaskPriority(IDS.issue, 'high', 1, 'idem-426-3'),
      () => api.issueThreads(IDS.issue),
      () => api.automationDetail(IDS.schedule, IDS.workspace),
      () => api.automationHistory(IDS.schedule, IDS.workspace),
      () => api.pinAutomation(IDS.workspace, IDS.schedule, true, 'idem-426-4'),
      () => api.environmentSnapshot(IDS.workspace, IDS.environment),
      () => api.buildEnvironmentSnapshot(IDS.workspace, IDS.environment, 'idem-426-5'),
      () => api.environmentInstructions(IDS.workspace, IDS.environment),
      () => api.saveEnvironmentInstructions(IDS.workspace, IDS.environment, 'hi', 'idem-426-6'),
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
        requestId: 'req_426_w4',
      })
      expect(describeError(caught)).toBe('请刷新页面以更新客户端')
    }

    expect(describeError(new ApiError(400, 'issueStale'))).toContain('刷新')
    expect(describeError(new ApiError(400, 'personalInstructionsTooLong'))).toContain('2000')
    expect(describeError(new ApiError(409, 'projectArchived'))).toContain('归档')
    expect(describeError(new ApiError(401, 'SESSION_NOT_FRESH'))).toContain('重新验证')
  })
})

describe('Wave 4 Round 2 — Boundary Parsing, Persisted Keep-Awake & Full Schedule Preservation', () => {
  it('sanitizes ChangedFile.url once at the Zod boundary and exports isSafeGitHubFileUrl', async () => {
    const unsafeScheme = 'java' + 'script:alert(1)'
    expect(isSafeGitHubFileUrl('https://github.com/aspectly-labs/Mikka/pull/4527/files#diff-' + DIGEST)).toBe(
      true,
    )
    expect(isSafeGitHubFileUrl('  https://github.com/aspectly-labs/Mikka/blob/main/README.md  ')).toBe(true)
    expect(isSafeGitHubFileUrl(unsafeScheme)).toBe(false)
    expect(isSafeGitHubFileUrl('http://github.com/aspectly-labs/Mikka/pull/1/files')).toBe(false)
    expect(isSafeGitHubFileUrl('https://github.com.evil.com/aspectly-labs/Mikka')).toBe(false)
    expect(isSafeGitHubFileUrl('https://user:pass@github.com/aspectly-labs/Mikka')).toBe(false)
    expect(isSafeGitHubFileUrl('https://github.com:8443/aspectly-labs/Mikka')).toBe(false)
    expect(isSafeGitHubFileUrl('https://github.com/only-owner')).toBe(false)
    expect(isSafeGitHubFileUrl(null)).toBe(false)

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          version: 1,
          ok: true,
          result: {
            state: 'ready',
            changes: {
              additions: 1,
              deletions: 0,
              files: [
                {
                  path: 'safe.ts',
                  previousPath: null,
                  status: 'modified',
                  binary: false,
                  additions: 1,
                  deletions: 0,
                  blocks: [],
                  url: '  https://github.com/aspectly-labs/Mikka/pull/4527/files#diff-' + DIGEST + '  ',
                },
                {
                  path: 'unsafe.ts',
                  previousPath: null,
                  status: 'modified',
                  binary: false,
                  additions: 0,
                  deletions: 0,
                  blocks: [],
                  url: unsafeScheme,
                },
              ],
            },
          },
        }),
      ),
    )

    const result = await api.threadChanges(IDS.run)
    expect(result.state).toBe('ready')
    if (result.state === 'ready') {
      expect(result.changes.files[0]?.url).toBe(
        'https://github.com/aspectly-labs/Mikka/pull/4527/files#diff-' + DIGEST,
      )
      expect(result.changes.files[1]?.url).toBeUndefined()
    }
  })

  it('fetches persisted keepAwake via agents.getThreadMachineDetail and rejects invalid timestamps', async () => {
    const calls: { body?: string; headers: Record<string, string> }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        calls.push({
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: typeof init?.body === 'string' ? init.body : undefined,
        })
        if (calls.length === 1) {
          return Response.json({
            version: 1,
            ok: true,
            result: {
              state: 'running',
              spec: {
                sandboxId: 'sbx-live-1',
                snapshotId: 'snap-base',
                filesystemSnapshotId: 'fs-1',
                deviceId: null,
                repoId: IDS.artifact,
                targetId: null,
              },
              metrics: {
                epoch: 2,
                lastActiveAt: ISO,
                createdAt: ISO,
                endedAt: null,
                workerLeaseUntil: ISO,
              },
              keepAwake: true,
              repo: {
                name: 'aspectly-labs/Mikka',
                baseBranch: 'main',
                remoteUrl: 'https://github.com/aspectly-labs/Mikka.git',
              },
              worktreePath: '/workspace/Mikka',
            },
          })
        }
        if (calls.length === 2) return Response.json({ version: 1, ok: true, result: null })
        return Response.json({
          version: 1,
          ok: true,
          result: {
            state: 'running',
            spec: {
              sandboxId: null,
              snapshotId: 'snap-base',
              filesystemSnapshotId: null,
              deviceId: null,
              repoId: null,
              targetId: null,
            },
            metrics: {
              epoch: 1,
              lastActiveAt: 'not-a-timestamp',
              createdAt: ISO,
              endedAt: null,
              workerLeaseUntil: null,
            },
            keepAwake: false,
            repo: null,
            worktreePath: null,
          },
        })
      }),
    )

    const live = await api.threadMachineDetail(IDS.run)
    expect(live).toMatchObject({ state: 'running', keepAwake: true, worktreePath: '/workspace/Mikka' })
    expect(calls[0].headers['X-Mikka-Api-Version']).toBe('1')
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      version: 1,
      action: 'agents.getThreadMachineDetail',
      args: [null, IDS.run],
    })

    expect(await api.threadMachineDetail(IDS.run)).toBeNull()
    await expect(api.threadMachineDetail(IDS.run)).rejects.toThrow()
  })

  it('preserves full backend automation definition fields through schedule parse and updateAutomation', async () => {
    const richDefinition = {
      title: 'PR Review Bot',
      timezone: 'Asia/Shanghai',
      description: 'Reviews PRs on push',
      timing: { kind: 'manual' as const },
      task: {
        kind: 'dispatch_task' as const,
        botId: IDS.bot,
        prompt: 'Review PR carefully',
        agent: 'codex' as const,
        title: 'PR review',
        destination: { kind: 'cloud' },
        profileId: IDS.artifact,
        outcome: 'pull_request',
        futureTaskField: 'kept',
      },
      environmentId: IDS.environment,
      model: { id: 'gpt-5', effort: 'high' },
      machineSize: 'standard-2',
      runs: { pin: true as const },
      eachRun: 'new_task' as const,
      misfire: 'skip' as const,
      maxLatenessMinutes: 60,
      maxConcurrent: 2,
      maxRunsPerDay: 20,
      events: [{ source: 'github', event: 'pull_request_opened', repositories: ['v2/github.com/a/b'] }],
      webhook: { batchMinutes: 5 },
      notify: { slack: { channel: 'C123456', locale: 'zh-CN' as const, quiet: true } },
      futureDefField: { nested: true },
    }
    const calls: { body?: string }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        calls.push({ body: typeof init?.body === 'string' ? init.body : undefined })
        const { action } = JSON.parse(String(init?.body ?? '{}')) as { action: string }
        if (action === 'automations.getAutomation') {
          return Response.json({
            version: 1,
            ok: true,
            result: {
              automation: {
                id: IDS.schedule,
                version: 5,
                owner_id: 'user-1',
                status: 'active',
                next_at: null,
                definition: richDefinition,
              },
            },
          })
        }
        return Response.json({
          version: 1,
          ok: true,
          result: {
            schedule: {
              id: IDS.schedule,
              version: 6,
              owner_id: 'user-1',
              status: 'active',
              next_at: null,
              definition: { ...richDefinition, title: 'PR Review Bot v2' },
            },
          },
        })
      }),
    )

    const loaded = await api.automationDetail(IDS.schedule, IDS.workspace)
    expect(loaded.automation?.definition).toEqual(richDefinition)

    const patchedDef = {
      ...loaded.automation!.definition,
      title: 'PR Review Bot v2',
      task: { ...loaded.automation!.definition.task!, prompt: 'Review PR + tests' },
    }
    await api.updateAutomation(
      IDS.workspace,
      { scheduleId: IDS.schedule, version: 5, definition: patchedDef },
      'idem-preserve-1',
    )
    const sent = JSON.parse(calls[1].body ?? '{}') as {
      args: [{ definition: Record<string, unknown> }, string]
    }
    expect(sent.args[0].definition).toMatchObject({
      title: 'PR Review Bot v2',
      eachRun: 'new_task',
      model: { id: 'gpt-5', effort: 'high' },
      machineSize: 'standard-2',
      runs: { pin: true },
      maxConcurrent: 2,
      maxRunsPerDay: 20,
      events: richDefinition.events,
      webhook: { batchMinutes: 5 },
      notify: richDefinition.notify,
      futureDefField: { nested: true },
    })
    expect(sent.args[0].definition.task).toMatchObject({
      prompt: 'Review PR + tests',
      destination: richDefinition.task.destination,
      profileId: IDS.artifact,
      outcome: 'pull_request',
      futureTaskField: 'kept',
    })
  })

  it('allows title-only saveTask without content, requires revision on taskDetail, and validates snapshot expiresAt ISO', async () => {
    const calls: { body?: string }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        calls.push({ body: typeof init?.body === 'string' ? init.body : undefined })
        const { action } = JSON.parse(String(init?.body ?? '{}')) as { action: string }
        if (action === 'issues.saveIssue') {
          return Response.json({
            version: 1,
            ok: true,
            result: {
              issue: {
                id: IDS.issue,
                title: 'Renamed title',
                status: 'doing',
                priority: 'high',
                revision: 3,
              },
            },
          })
        }
        if (action === 'issues.getIssue') {
          return Response.json({
            version: 1,
            ok: true,
            result: {
              issue: {
                id: IDS.issue,
                title: 'Missing rev',
                issuedIdentifier: 'MIK-1',
                status: 'todo',
                content: { type: 'doc', content: [{ type: 'paragraph' }] },
                metadata: { assignee: null, delegate: null },
              },
            },
          })
        }
        return Response.json({
          version: 1,
          ok: true,
          result: {
            enabled: true,
            snapshot: {
              id: IDS.artifact,
              revision: 1,
              templateKind: 'claude',
              state: 'ready',
              logTail: '',
              expiresAt: 'not-an-iso-date',
            },
          },
        })
      }),
    )

    const saved = await api.saveTask(
      {
        id: IDS.issue,
        revision: 2,
        workspaceId: IDS.workspace,
        title: 'Renamed title',
        status: 'doing',
        priority: 'high',
      },
      'idem-title-only-1',
    )
    expect(saved.issue).toMatchObject({ id: IDS.issue, title: 'Renamed title', revision: 3 })
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      version: 1,
      action: 'issues.saveIssue',
      args: [
        {
          id: IDS.issue,
          revision: 2,
          workspaceId: IDS.workspace,
          title: 'Renamed title',
          content: { type: 'doc', content: [{ type: 'paragraph' }] },
          status: 'doing',
          priority: 'high',
        },
      ],
    })

    await expect(api.taskDetail(IDS.issue)).rejects.toThrow()
    await expect(api.environmentSnapshot(IDS.workspace, IDS.environment)).rejects.toThrow()
  })
})

it('preserves the identity of Thread-first deliverables completed without an acceptance', async () => {
  const flow = {
    version: 2,
    id: IDS.task,
    issueId: null,
    threadId: crypto.randomUUID(),
    botId: IDS.bot,
    revision: 4,
    stage: 'completed',
    stages: ['triage', 'implement', 'completed'],
    workStatus: 'done',
    review: null,
    acceptance: null,
    pullRequest: null,
  }
  vi.stubGlobal('fetch', async () => Response.json(flow))
  await expect(api.factoryFlow(IDS.task)).resolves.toEqual(flow)
  vi.stubGlobal('fetch', async () => Response.json({ ...flow, threadId: 'invalid' }))
  await expect(api.factoryFlow(IDS.task)).rejects.toThrow()
})
