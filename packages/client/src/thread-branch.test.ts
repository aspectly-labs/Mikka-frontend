import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, isUpgradeRequired, loadThreadBranch } from './index'

const THREAD_ID = '00000000-0000-4000-8000-000000000010'
const BRANCH_THREAD_ID = '00000000-0000-4000-8000-000000000021'
const FOREMAN_ATTEMPT_ID = '00000000-0000-4000-8000-000000000031'
const WORKER_RUN_ID = '00000000-0000-4000-8000-000000000032'

function jsonResponse(body: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(body), {
    status: init?.status ?? 200,
    headers: { 'content-type': 'application/json', ...init?.headers },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('thread-branch client boundary', () => {
  it('posts POST /mikka/api/threads/:id/branch with Stripe headers, Idempotency-Key, and anchor validation', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            threadId: BRANCH_THREAD_ID,
            duplicate: false,
            sourceThreadId: THREAD_ID,
            inheritedEntries: 4,
            truncated: false,
          },
          { status: 201, headers: { 'x-request-id': 'req-branch-1' } },
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { code: 'update_required', message: 'Upgrade client' } },
          { status: 426, headers: { 'x-request-id': 'req-branch-426' } },
        ),
      )
    vi.stubGlobal('fetch', fetchMock)
    const { branchThread } = await loadThreadBranch()

    const result = await branchThread(
      THREAD_ID,
      {
        anchor: { kind: 'foreman_turn', attemptId: FOREMAN_ATTEMPT_ID },
        message: 'Try the streaming approach',
        foremanModel: { id: 'openai/gpt-5', effort: 'high' },
      },
      'idem-branch-1',
    )
    expect(result).toEqual({
      threadId: BRANCH_THREAD_ID,
      duplicate: false,
      sourceThreadId: THREAD_ID,
      inheritedEntries: 4,
      truncated: false,
    })

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(`/mikka/api/threads/${THREAD_ID}/branch`)
    const headers = new Headers((init as RequestInit).headers)
    expect(headers.get('x-mikka-api-version')).toBe('1')
    expect(headers.get('idempotency-key')).toBe('idem-branch-1')
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({
      anchor: { kind: 'foreman_turn', attemptId: FOREMAN_ATTEMPT_ID },
      message: 'Try the streaming approach',
      foremanModel: { id: 'openai/gpt-5', effort: 'high' },
    })

    await expect(
      branchThread(
        THREAD_ID,
        { anchor: { kind: 'worker_run', runId: 'not-a-uuid' }, message: 'Bad anchor' },
        'idem-branch-bad',
      ),
    ).rejects.toThrow()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    let caught: unknown
    try {
      await branchThread(
        THREAD_ID,
        { anchor: { kind: 'worker_run', runId: WORKER_RUN_ID }, message: 'Retry on 426' },
        'idem-branch-426',
      )
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(ApiError)
    expect((caught as ApiError).status).toBe(426)
    expect((caught as ApiError).requestId).toBe('req-branch-426')
    expect(isUpgradeRequired(caught)).toBe(true)
  })
})
