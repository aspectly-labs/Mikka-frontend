import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, loadDesktopShell, loadThreadTelemetry } from './index'
import {
  desktopPlatform,
  hasDesktopShell,
  localDeviceStatus,
  openInDesktopEditor,
  openInDesktopTerminal,
  revealDesktopPath,
} from './desktop-shell'
import { threadTelemetryApi } from './thread-telemetry'
import { detail } from './thread'

const threadId = crypto.randomUUID()
const runId = crypto.randomUUID()
const deviceId = crypto.randomUUID()
const repoId = crypto.randomUUID()

function mockFetch(handler: (url: string, init?: RequestInit) => Response) {
  return vi.stubGlobal(
    'fetch',
    vi.fn((input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      return Promise.resolve(handler(url, init))
    }),
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Thread telemetry client contracts (agents.getThreadSummary, task-runs.readThreadCost, deviceRepositories)', () => {
  const validCostTotals = {
    credits: { microUsd: 84_000, unpricedReceipts: 0 },
    included: {
      microUsd: 120_000,
      unpricedReceipts: 0,
      bySource: {
        subscription: { microUsd: 120_000, unpricedReceipts: 0 },
        api_key: { microUsd: 0, unpricedReceipts: 0 },
      },
    },
    covered: { microUsd: 0, receipts: 0 },
    fundingUnknown: { microUsd: 0, receipts: 0 },
  }

  const validSummary = {
    cost: validCostTotals,
    machine: { kind: 'cloud' as const, size: 'standard-2', state: 'running' as const },
    repository: 'https://github.com/aspectly-labs/Mikka.git',
    branch: 'feat/live-telemetry',
    context: {
      estimated: true as const,
      used: 84_000,
      segments: [
        { key: 'conversation' as const, tokens: 78_000 },
        { key: 'rules' as const, tokens: 6_000 },
      ],
      unmeasured: ['system', 'tools', 'skills', 'mcp', 'environment'] as const,
      promptUsed: 6_000,
      promptBudget: 25_000,
      model: 'claude-sonnet-4-6',
      composerModel: { selected: 'claude-sonnet-4-6', served: 'claude-sonnet-4-6-20260201' },
      compactAtTokens: null,
      windowTokens: 200_000,
    },
  }

  it('parses agents.getThreadSummary with context window, cost lanes, and non-owner null', async () => {
    const calls: string[] = []
    mockFetch((url, init) => {
      calls.push(url + ':' + String(init?.body ?? ''))
      return Response.json({ version: 1, ok: true, result: validSummary })
    })
    const loaded = await loadThreadTelemetry()
    expect(loaded.threadTelemetryApi).toBe(threadTelemetryApi)
    expect((await loadDesktopShell()).hasDesktopShell).toBe(hasDesktopShell)
    const parsed = await threadTelemetryApi.threadSummary(threadId)
    expect(parsed).toEqual(validSummary)
    expect(calls[0]).toContain('agents.getThreadSummary')

    mockFetch(() => Response.json({ version: 1, ok: true, result: null }))
    expect(await threadTelemetryApi.threadSummary(threadId)).toBeNull()
  })

  it('rejects malformed threadSummary payloads at the Zod boundary', async () => {
    mockFetch(() =>
      Response.json({
        version: 1,
        ok: true,
        result: {
          ...validSummary,
          context: { ...validSummary.context, estimated: false },
        },
      }),
    )
    await expect(threadTelemetryApi.threadSummary(threadId)).rejects.toThrow()
  })

  it('parses task-runs.readThreadCost by model and maps runNotFound to null', async () => {
    const modelPayload = {
      threadId,
      groupBy: 'model' as const,
      totals: validCostTotals,
      models: [
        {
          model: 'claude-sonnet-4-6',
          calls: 4,
          inputTokens: 12_400,
          outputTokens: 3_200,
          bySource: {
            credits: { microUsd: 84_000, unpricedReceipts: 0 },
            subscription: { microUsd: 0, unpricedReceipts: 0 },
            api_key: { microUsd: 0, unpricedReceipts: 0 },
          },
          covered: { microUsd: 0, receipts: 0 },
          fundingUnknown: { microUsd: 0, receipts: 0 },
        },
      ],
    }
    mockFetch(() => Response.json({ version: 1, ok: true, result: modelPayload }))
    expect(await threadTelemetryApi.threadCostByModel(runId)).toEqual(modelPayload)

    mockFetch(() => Response.json({ version: 1, ok: true, result: { error: 'runNotFound' } }))
    expect(await threadTelemetryApi.threadCostByModel(runId)).toBeNull()

    mockFetch(() => Response.json({ version: 1, ok: true, result: { error: 'workspaceAccessDenied' } }))
    await expect(threadTelemetryApi.threadCostByModel(runId)).rejects.toMatchObject({
      status: 403,
      code: 'workspaceAccessDenied',
    })
  })

  it('reads enrolled device repositories, maps 404 to null, and propagates 500 errors with request ID', async () => {
    const payload = {
      deviceId,
      source: 'device' as const,
      repositories: [
        {
          id: repoId,
          deviceId,
          repoKey: 'v2/github.com/aspectly-labs/Mikka',
          repoPath: 'v2/github.com/aspectly-labs/Mikka',
          remoteUrl: 'https://github.com/aspectly-labs/Mikka.git',
          localPath: '/Users/dev/src/Mikka',
          baseBranch: 'main',
        },
      ],
    }
    mockFetch(() => Response.json(payload))
    expect(await threadTelemetryApi.deviceRepositories(deviceId)).toEqual(payload)

    mockFetch(() => new Response(JSON.stringify({ error: 'deviceNotFound' }), { status: 404 }))
    expect(await threadTelemetryApi.deviceRepositories(deviceId)).toBeNull()

    mockFetch(
      () =>
        new Response(JSON.stringify({ error: 'generic' }), {
          status: 500,
          headers: { 'X-Request-Id': 'req_dev_500' },
        }),
    )
    await expect(threadTelemetryApi.deviceRepositories(deviceId)).rejects.toMatchObject({
      status: 500,
      requestId: 'req_dev_500',
    })
  })
})

describe('Stream data-usage extraction and thread chunk envelope preservation', () => {
  const baseDetail = {
    thread: {
      id: runId,
      threadId,
      issueId: null,
      factoryTaskId: null,
      latestRunId: runId,
      status: 'running',
      prompt: 'Check tests',
      stopping: false,
      ownedByCurrentUser: true,
      replyAvailable: true,
      detail: {},
    },
    historyPage: { chain: runId, count: 1, before: null, latest: null, append: false },
    messages: [],
    chunksAppend: false,
    chunkCursor: null,
  }

  it('preserves data-usage data and outputTruncated while stripping unknown chunk data', () => {
    const parsed = detail.parse({
      ...baseDetail,
      chunks: [
        {
          at: { $mikka: 'date', value: '2026-12-30T10:00:00Z' },
          chunk: {
            type: 'data-usage',
            id: runId + ':#1',
            data: {
              inputTokens: 4_000,
              outputTokens: 900,
              cacheReadTokens: 1_500,
              cacheWriteTokens: 250,
              costUsd: 0.042,
              model: 'claude-sonnet-4-6',
              source: 'claude agent sdk result',
            },
          },
        },
        {
          at: { $mikka: 'date', value: '2026-12-30T10:00:01Z' },
          chunk: {
            type: 'tool-output-available',
            toolCallId: runId + ':cmd-1',
            preliminary: true,
            outputTruncated: true,
            output: 'PASS 12/12',
          },
        },
        {
          at: { $mikka: 'date', value: '2026-12-30T10:00:02Z' },
          chunk: { type: 'data-unknown', data: { secret: 'strip-me' } },
        },
      ],
    })
    expect(parsed.chunks[0].chunk.data).toMatchObject({ inputTokens: 4_000, cacheReadTokens: 1_500 })
    expect(parsed.chunks[1].chunk.outputTruncated).toBe(true)
    expect(parsed.chunks[2].chunk.data).toBeUndefined()
  })
})

describe('Desktop Electron shell IPC contract (window.mikka.shell)', () => {
  it('fails closed on ordinary web origins (even with spoofed electron runtime) and non-app mikka hosts', async () => {
    const spoofedWindow = {
      mikka: {
        app: { runtime: 'electron' },
        shell: {
          openInEditor: vi.fn(),
          openInTerminal: vi.fn(),
          revealPath: vi.fn(),
        },
        device: { status: vi.fn() },
      },
    }
    for (const loc of [
      { protocol: 'https:', host: 'app.mikka.dev' },
      { protocol: 'mikka:', host: 'evil' },
    ]) {
      vi.stubGlobal('location', loc)
      vi.stubGlobal('window', spoofedWindow)
      expect(hasDesktopShell(), `${loc.protocol}//${loc.host}`).toBe(false)
      await expect(openInDesktopEditor({ path: '/Users/dev/repo', editor: 'cursor' })).rejects.toMatchObject({
        status: 503,
      })
      await expect(openInDesktopEditor({ path: '/Users/dev/repo', editor: 'cursor' })).rejects.toBeInstanceOf(
        ApiError,
      )
      expect(await localDeviceStatus()).toBeNull()
    }
    expect(spoofedWindow.mikka.shell.openInEditor).not.toHaveBeenCalled()
    expect(spoofedWindow.mikka.device.status).not.toHaveBeenCalled()
  })

  it('invokes openInEditor, openInTerminal, revealPath, and localDeviceStatus with Zod validation on Electron', async () => {
    const openInEditor = vi.fn().mockResolvedValue({ ok: true })
    const openInTerminal = vi.fn().mockResolvedValue({ ok: false, code: 'terminal_not_available' })
    const revealPath = vi.fn().mockResolvedValue({ ok: true })
    const status = vi.fn().mockResolvedValue({
      status: 'online',
      deviceId,
      workspaceId: crypto.randomUUID(),
      signedIn: true,
      server: 'online',
    })
    vi.stubGlobal('location', { protocol: 'mikka:', host: 'app' })
    vi.stubGlobal('document', { documentElement: { dataset: { desktopPlatform: 'darwin' } } })
    vi.stubGlobal('window', {
      mikka: {
        app: { runtime: 'electron' },
        shell: { openInEditor, openInTerminal, revealPath },
        device: { status },
      },
    })

    expect(hasDesktopShell()).toBe(true)
    expect(desktopPlatform()).toBe('darwin')

    expect(
      await openInDesktopEditor({
        path: ' /Users/dev/repo ',
        filePath: 'src/index.ts',
        line: 24,
        editor: 'cursor',
      }),
    ).toEqual({ ok: true })
    expect(openInEditor).toHaveBeenCalledWith({
      path: '/Users/dev/repo',
      filePath: 'src/index.ts',
      line: 24,
      editor: 'cursor',
    })

    expect(await openInDesktopEditor({ path: '   ', editor: 'vscode' })).toEqual({
      ok: false,
      code: 'invalid_input',
    })
    expect(openInEditor).toHaveBeenCalledTimes(1)

    expect(await openInDesktopTerminal({ path: '/Users/dev/repo', filePath: 'src/index.ts' })).toEqual({
      ok: false,
      code: 'terminal_not_available',
    })
    expect(openInTerminal).toHaveBeenCalledWith({ path: '/Users/dev/repo', filePath: 'src/index.ts' })

    expect(await revealDesktopPath({ path: '/Users/dev/repo' })).toEqual({ ok: true })
    expect(revealPath).toHaveBeenCalledWith({ path: '/Users/dev/repo' })

    expect(await localDeviceStatus()).toMatchObject({ status: 'online', deviceId, signedIn: true })

    // Malformed IPC error code is rejected at the Zod boundary
    openInEditor.mockResolvedValueOnce({ ok: false, code: 'unexpected_code' })
    await expect(openInDesktopEditor({ path: '/Users/dev/repo', editor: 'vscode' })).rejects.toThrow()
  })
})
