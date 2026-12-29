import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError } from './index'
import { factoryBlueprintsData, factoryWorkersData } from './factory-blueprint'

const WORKSPACE_ID = '11111111-1111-4111-8111-111111111111'
const WORKER_ID = '22222222-2222-4222-8222-222222222222'
const TASK_ID = '33333333-3333-4333-8333-333333333333'
const ISSUE_ID = '44444444-4444-4444-8444-444444444444'
const THREAD_ID = '55555555-5555-4555-8555-555555555555'
const ISO = '2026-12-28T22:30:00.000Z'

const SAMPLE_BLUEPRINTS_RESPONSE = {
  blueprint: {
    specVersion: '0.2.0',
    id: 'core',
    name: 'Core Factory',
    description: 'Unified Warp Factory lifecycle with visited-only stage skipping and human gates.',
    entry: 'research',
    stages: [
      {
        id: 'research',
        name: 'Research',
        workerId: 'researcher',
        skippable: true,
        to: [{ to: 'work', when: 'Context gathered and task is ready to enter work scope' }],
      },
      {
        id: 'triage',
        name: 'Triage',
        internalStage: 'clarify',
        workerId: 'triager',
        scopeId: 'work',
        skippable: true,
        to: [
          {
            to: 'completed',
            when: 'Question answered directly without code changes',
            rule: { outcomeIn: ['answer'], directAnswer: true },
          },
          { to: 'implement', when: 'Answer outcome skips specification', rule: { outcomeIn: ['answer'] } },
          { to: 'implement', when: 'Direct request needs no specification', rule: { needsSpec: false } },
          { to: 'spec', when: 'Engineering work requires a specification' },
        ],
      },
      {
        id: 'spec',
        name: 'Spec',
        internalStage: 'spec',
        workerId: 'planner',
        gate: 'spec_approval',
        scopeId: 'work',
        skippable: true,
        to: [
          {
            to: 'implement',
            when: 'Answer outcome skips specification approval',
            rule: { outcomeIn: ['answer'] },
          },
          { to: 'implement', when: 'Specification approved and ready to implement' },
        ],
      },
      {
        id: 'implement',
        name: 'Implement',
        internalStage: 'execute',
        workerId: 'implementer',
        scopeId: 'work',
        to: [
          { to: 'completed', when: 'Answer outcome completes directly', rule: { outcomeIn: ['answer'] } },
          {
            to: 'handoff',
            when: 'Repair after an earlier independent review goes straight to handoff',
            rule: { outcomeNotIn: ['answer'], reviewed: true },
          },
          {
            to: 'review',
            when: 'Candidate ready for independent review',
            rule: { outcomeNotIn: ['answer'], reviewed: false },
          },
        ],
      },
      {
        id: 'review',
        name: 'Review',
        internalStage: 'review',
        workerId: 'reviewer',
        scopeId: 'work',
        skippable: true,
        to: [
          { to: 'completed', when: 'Answer outcome terminates', rule: { outcomeIn: ['answer'] } },
          {
            to: 'implement',
            when: 'Independent review requested changes',
            rule: { repair: true },
          },
          { to: 'handoff', when: 'Independent review completed and ready for human handoff' },
        ],
      },
      {
        id: 'handoff',
        name: 'Handoff',
        internalStage: 'approval',
        internalStages: ['approval', 'publish', 'monitor'],
        gate: 'human_review',
        skippable: true,
        to: [
          { to: 'completed', when: 'Answer outcome skips human handoff', rule: { outcomeIn: ['answer'] } },
          { to: 'completed', when: 'Human approved and changes published or accepted' },
        ],
      },
    ],
    scopes: [
      {
        id: 'work',
        name: 'Work',
        entry: 'triage',
        stageIds: ['triage', 'spec', 'implement', 'review'],
        to: [{ to: 'handoff', when: 'Work scope completed' }],
      },
    ],
    gates: [
      { id: 'spec_approval', kind: 'spec_approval', name: 'Spec approval', stageId: 'spec' },
      { id: 'human_review', kind: 'human_review', name: 'Human review', stageId: 'handoff' },
    ],
    digest: 'a'.repeat(64),
    yaml: 'specVersion: 0.2.0\nid: core\nentry: research\n',
  },
  stageCounts: {
    research: { active: 1, waiting: 0, failed: 0, total: 1 },
    triage: { active: 0, waiting: 0, failed: 0, total: 0 },
    spec: { active: 0, waiting: 1, failed: 0, total: 1 },
    implement: { active: 2, waiting: 0, failed: 1, total: 3 },
    review: { active: 1, waiting: 0, failed: 0, total: 1 },
    handoff: { active: 0, waiting: 2, failed: 0, total: 2 },
  },
  recentRuns: [
    {
      id: TASK_ID,
      issueId: ISSUE_ID,
      threadId: THREAD_ID,
      title: 'Add blueprint visualizer',
      stage: 'implement',
      internalStage: 'execute',
      transitionIds: ['start', 'start:work', 'triage:2'],
      status: 'running',
      workStatus: 'working',
      workerId: 'implementer',
      updatedAt: ISO,
    },
  ],
  needsYouCount: 2,
}

const SAMPLE_WORKER = {
  id: WORKER_ID,
  name: 'Security Reviewer',
  description: 'Independent security review pass',
  kind: 'custom' as const,
  capabilityRole: 'implementer' as const,
  stageIds: ['implement'],
  conversationMode: 'isolated' as const,
  routing: {
    harness: 'inherit' as const,
    place: 'inherit' as const,
    provider: null,
    model: null,
    effort: null,
  },
  instructions: 'Focus on auth boundaries',
  skills: ['builtin:security-audit'],
  enabled: true,
  version: 3,
  archivedAt: null,
}

function jsonResponse(body: unknown, status = 200, requestId = 'req-bp-1') {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'X-Request-Id': requestId },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('factory blueprint & workers client contract', () => {
  it('parses GET factory/blueprints strictly with Stripe headers', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(SAMPLE_BLUEPRINTS_RESPONSE))
    vi.stubGlobal('fetch', fetchMock)

    const result = await api.factoryBlueprints(WORKSPACE_ID)
    expect(result.blueprint.id).toBe('core')
    expect(result.blueprint.specVersion).toBe('0.2.0')
    expect(result.blueprint.scopes[0].stageIds).toEqual(['triage', 'spec', 'implement', 'review'])
    expect(result.blueprint.stages[1].to[0].rule).toEqual({
      outcomeIn: ['answer'],
      directAnswer: true,
    })
    expect(result.blueprint.stages[4].to[1].rule).toEqual({ repair: true })
    expect(result.recentRuns[0].transitionIds).toEqual(['start', 'start:work', 'triage:2'])
    expect(result.needsYouCount).toBe(2)

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/mikka/api/factory/blueprints?workspaceId=' + WORKSPACE_ID)
    expect((init.headers as Record<string, string>)['X-Mikka-Api-Version']).toBe('1')
  })

  it('rejects malformed blueprint, stageRun, and worker payloads at the Zod boundary', () => {
    expect(
      factoryBlueprintsData.safeParse({
        ...SAMPLE_BLUEPRINTS_RESPONSE,
        blueprint: { ...SAMPLE_BLUEPRINTS_RESPONSE.blueprint, specVersion: '0.1.0' },
      }).success,
    ).toBe(false)

    expect(
      factoryBlueprintsData.safeParse({
        ...SAMPLE_BLUEPRINTS_RESPONSE,
        recentRuns: [{ ...SAMPLE_BLUEPRINTS_RESPONSE.recentRuns[0], status: 'unknown_status' }],
      }).success,
    ).toBe(false)

    expect(
      factoryBlueprintsData.safeParse({
        ...SAMPLE_BLUEPRINTS_RESPONSE,
        recentRuns: [{ ...SAMPLE_BLUEPRINTS_RESPONSE.recentRuns[0], transitionIds: [1] }],
      }).success,
    ).toBe(false)
    expect(
      factoryWorkersData.safeParse({
        workers: [{ ...SAMPLE_WORKER, capabilityRole: 'superadmin' }],
      }).success,
    ).toBe(false)

    expect(
      factoryWorkersData.safeParse({
        workers: [{ ...SAMPLE_WORKER, conversationMode: 'shared' }],
      }).success,
    ).toBe(false)
  })

  it('propagates 500, 401, 403, and 426 errors with X-Request-Id without swallowing', async () => {
    for (const [status, code] of [
      [500, 'internal_error'],
      [401, 'authRequired'],
      [403, 'workspaceAccessDenied'],
      [426, 'update_required'],
    ] as const) {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => jsonResponse({ error: { code } }, status, 'req-' + status)),
      )
      await expect(api.factoryBlueprints(WORKSPACE_ID)).rejects.toSatisfy(
        (err: unknown) =>
          err instanceof ApiError &&
          err.status === status &&
          err.code === code &&
          err.requestId === 'req-' + status,
      )
      await expect(api.factoryWorkers(WORKSPACE_ID)).rejects.toSatisfy(
        (err: unknown) => err instanceof ApiError && err.status === status,
      )
    }
  })

  it('sends content-only POST/PATCH payloads and supports both versioned and bodyless DELETE with Idempotency-Key', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ workers: [SAMPLE_WORKER] }))
      .mockResolvedValueOnce(jsonResponse({ worker: SAMPLE_WORKER }, 201))
      .mockResolvedValueOnce(jsonResponse({ worker: { ...SAMPLE_WORKER, version: 4 } }))
      .mockResolvedValueOnce(jsonResponse({ archived: true, workerId: WORKER_ID, worker: SAMPLE_WORKER }))
      .mockResolvedValueOnce(jsonResponse({ archived: true, workerId: WORKER_ID }))
    vi.stubGlobal('fetch', fetchMock)

    const listed = await api.factoryWorkers(WORKSPACE_ID)
    expect(listed.workers).toHaveLength(1)

    await api.createFactoryWorker(
      WORKSPACE_ID,
      {
        name: 'Security Reviewer',
        description: 'Independent security review pass',
        instructions: 'Focus on auth boundaries',
        skills: ['builtin:security-audit'],
        enabled: true,
      },
      'idem-create-1',
    )
    const [postUrl, postInit] = fetchMock.mock.calls[1] as [string, RequestInit]
    expect(postUrl).toBe('/mikka/api/factory/workers?workspaceId=' + WORKSPACE_ID)
    expect(postInit.method).toBe('POST')
    expect((postInit.headers as Record<string, string>)['Idempotency-Key']).toBe('idem-create-1')

    await api.updateFactoryWorker(
      WORKSPACE_ID,
      WORKER_ID,
      { name: 'Sec Rev', skills: ['builtin:security-audit'], version: 3 },
      'idem-patch-1',
    )
    const [patchUrl, patchInit] = fetchMock.mock.calls[2] as [string, RequestInit]
    expect(patchUrl).toBe('/mikka/api/factory/workers/' + WORKER_ID + '?workspaceId=' + WORKSPACE_ID)
    expect(patchInit.method).toBe('PATCH')
    expect((patchInit.headers as Record<string, string>)['Idempotency-Key']).toBe('idem-patch-1')
    expect(JSON.parse(String(patchInit.body))).toEqual({
      name: 'Sec Rev',
      skills: ['builtin:security-audit'],
      version: 3,
    })

    const archived = await api.archiveFactoryWorker(WORKSPACE_ID, WORKER_ID, 'idem-del-1', 4)
    expect(archived.archived).toBe(true)
    const [delUrl, delInit] = fetchMock.mock.calls[3] as [string, RequestInit]
    expect(delUrl).toBe('/mikka/api/factory/workers/' + WORKER_ID + '?workspaceId=' + WORKSPACE_ID)
    expect(delInit.method).toBe('DELETE')
    expect((delInit.headers as Record<string, string>)['Idempotency-Key']).toBe('idem-del-1')
    expect(JSON.parse(String(delInit.body))).toEqual({ version: 4 })

    await api.archiveFactoryWorker(WORKSPACE_ID, WORKER_ID, 'idem-del-2')
    const [, delNoBodyInit] = fetchMock.mock.calls[4] as [string, RequestInit]
    expect(delNoBodyInit.method).toBe('DELETE')
    expect(delNoBodyInit.body).toBeUndefined()
    expect((delNoBodyInit.headers as Record<string, string>)['Idempotency-Key']).toBe('idem-del-2')
  })
})
