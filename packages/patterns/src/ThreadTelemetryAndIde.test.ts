import { QueryClient } from '@tanstack/react-query'
import { i18n } from '@mikka/i18n'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Button, Input, Picker } from '@mikka/ui'
import type { Detail, DeviceRepository, ThreadCostByModel, ThreadSummary } from '@mikka/client'

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return {
    ...actual,
    useMemo: <T>(factory: () => T) => factory(),
    useRef: <T>(initial: T) => ({ current: initial }),
    useState: <T>(initial: T | (() => T)) => [
      typeof initial === 'function' ? (initial as () => T)() : initial,
      vi.fn(),
    ],
    useEffect: vi.fn(),
  }
})

vi.mock('react-i18next', () => ({
  useTranslation: (ns: Parameters<typeof i18n.getFixedT>[1]) => ({
    t: i18n.getFixedT(null, ns ?? null),
    i18n,
  }),
}))

import { refreshWorkspaceQueries } from './liveInvalidation'
import {
  buildThreadTelemetry,
  extractThreadStreamUsage,
  formatCompactTokens,
  formatMicroUsd,
  formatTelemetryDuration,
} from './threadTelemetryModel'
import { formatTelemetryPillText } from './ThreadTelemetryBadge'
import {
  extractShellCommands,
  filterShellCommands,
  formatShellOutputForCopy,
  isShellToolName,
  splitHighlightParts,
  stripAnsi,
} from './sandboxTerminalModel'
import { SandboxTerminalStream } from './SandboxTerminalStream'
import {
  buildGitCheckoutCommand,
  fileOpenTarget,
  isSafeGitBranchRef,
  resolveWorkspaceOpenTarget,
} from './openInIdeModel'
import { buildOpenInIdeMenuItems, OpenInIdeMenu } from './OpenInIdeMenu'

type ElementNode = {
  type: unknown
  props?: Record<string, unknown>
}

function walkTree(node: unknown, visit: (el: ElementNode) => void) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const child of node) walkTree(child, visit)
    return
  }
  const el = node as ElementNode
  visit(el)
  if (typeof el.type === 'function' && el.type !== Button && el.type !== Input && el.type !== Picker) {
    const rendered = (el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {})
    walkTree(rendered, visit)
    return
  }
  if (el.props?.children !== undefined) walkTree(el.props.children, visit)
}

function textOf(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (!node || typeof node !== 'object') return ''
  if (Array.isArray(node)) return node.map(textOf).join('')
  const el = node as ElementNode
  return textOf(el.props?.children)
}

const runId = '11111111-1111-4111-8111-111111111111'
const threadId = '22222222-2222-4222-8222-222222222222'
const workspaceId = '33333333-3333-4333-8333-333333333333'

function makeDetail(chunks: Detail['chunks'] = [], overrides?: Partial<Detail['thread']>): Detail {
  return {
    chunks,
    messages: [],
    chunksAppend: false,
    chunkCursor: null,
    historyPage: { chain: runId, count: chunks.length, before: null, latest: null, append: false },
    thread: {
      id: runId,
      threadId,
      issueId: null,
      factoryTaskId: null,
      latestRunId: runId,
      prompt: 'Fix telemetry',
      status: 'succeeded',
      stopping: false,
      ownedByCurrentUser: true,
      replyAvailable: true,
      detail: { harness: 'claude_code' },
      ...overrides,
    },
  }
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

afterAll(async () => {
  await i18n.changeLanguage('en')
})

describe('Per-thread telemetry model, formatting, and live invalidation', () => {
  it('returns null when no real server or stream usage facts exist (never fabricates numbers)', () => {
    const emptyDetail = makeDetail([], { detail: {} })
    expect(buildThreadTelemetry({ detail: emptyDetail, summary: null, modelCost: null })).toBeNull()
    expect(extractThreadStreamUsage([])).toBeNull()
  })

  it('aggregates Claude per-turn usage, Codex turnUsage vs legacy cumulative usage, and skips copied fork chunks', () => {
    const claudeUsage = extractThreadStreamUsage([
      {
        at: '2026-12-30T10:00:00.000Z',
        copied: true,
        chunk: { type: 'data-usage', data: { inputTokens: 99_999, outputTokens: 99_999 } },
      },
      {
        at: '2026-12-30T10:00:01.000Z',
        chunk: {
          type: 'data-usage',
          data: {
            inputTokens: 1_200,
            outputTokens: 300,
            cacheReadTokens: 800,
            cacheWriteTokens: 100,
            costUsd: 0.015,
            model: 'claude-sonnet-4-6',
            source: 'claude agent sdk result',
          },
        },
      },
      {
        at: '2026-12-30T10:00:02.000Z',
        chunk: {
          type: 'data-usage',
          data: {
            inputTokens: 800,
            outputTokens: 200,
            cacheReadTokens: 400,
            cacheWriteTokens: null,
            costUsd: 0.01,
            model: 'claude-sonnet-4-6',
            source: 'claude agent sdk result',
          },
        },
      },
    ])
    expect(claudeUsage).toEqual({
      inputTokens: 2_000,
      outputTokens: 500,
      cacheReadTokens: 1_200,
      cacheWriteTokens: 100,
      costUsd: 0.025,
      model: 'claude-sonnet-4-6',
      turns: 2,
    })

    const codexTurnUsage = extractThreadStreamUsage([
      {
        at: '2026-12-30T10:00:01.000Z',
        chunk: {
          type: 'data-usage',
          id: runId + ':#1',
          data: {
            inputTokens: 3_000,
            outputTokens: 400,
            turnUsage: { inputTokens: 3_000, outputTokens: 400 },
            model: 'gpt-5.3-codex',
            costUsd: null,
            source: 'codex app-server thread/tokenUsage',
          },
        },
      },
      {
        at: '2026-12-30T10:00:02.000Z',
        chunk: {
          type: 'data-usage',
          id: runId + ':#2',
          data: {
            inputTokens: 5_200,
            outputTokens: 900,
            turnUsage: { inputTokens: 2_200, outputTokens: 500 },
            model: 'gpt-5.3-codex',
            costUsd: null,
            source: 'codex app-server thread/tokenUsage',
          },
        },
      },
    ])
    expect(codexTurnUsage).toEqual({
      inputTokens: 5_200,
      outputTokens: 900,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      costUsd: null,
      model: 'gpt-5.3-codex',
      turns: 2,
    })

    const codexLegacy = extractThreadStreamUsage([
      {
        at: '2026-12-30T10:00:01.000Z',
        chunk: {
          type: 'data-usage',
          id: runId + ':#1',
          data: {
            inputTokens: 3_000,
            outputTokens: 400,
            costUsd: null,
            source: 'codex app-server thread/tokenUsage',
          },
        },
      },
      {
        at: '2026-12-30T10:00:02.000Z',
        chunk: {
          type: 'data-usage',
          id: runId + ':#2',
          data: {
            inputTokens: 5_500,
            outputTokens: 850,
            costUsd: null,
            source: 'codex app-server thread/tokenUsage',
          },
        },
      },
    ])
    expect(codexLegacy).toMatchObject({ inputTokens: 5_500, outputTokens: 850, turns: 2 })
  })

  it('formats compact tokens, microUsd costs, and elapsed durations accurately', () => {
    expect(formatCompactTokens(0)).toBe('0')
    expect(formatCompactTokens(840)).toBe('840')
    expect(formatCompactTokens(12_400)).toBe('12.4k')
    expect(formatCompactTokens(200_000)).toBe('200k')
    expect(formatCompactTokens(1_250_000)).toBe('1.25M')

    expect(formatMicroUsd(0)).toBe('$0')
    expect(formatMicroUsd(4_000)).toBe('<$0.01')
    expect(formatMicroUsd(84_000)).toBe('$0.08')
    expect(formatMicroUsd(1_420_000)).toBe('$1.42')

    expect(formatTelemetryDuration(0)).toBeNull()
    expect(formatTelemetryDuration(420)).toBe('420ms')
    expect(formatTelemetryDuration(14_200)).toBe('14.2s')
    expect(formatTelemetryDuration(192_000)).toBe('3m 12s')
    expect(formatTelemetryDuration(3_900_000)).toBe('1h 5m')
  })

  it('projects context meter tones, settled model tokens, stream cache tokens, and connected subscription $0 attribution', async () => {
    const summary: ThreadSummary = {
      cost: {
        credits: { microUsd: 0, unpricedReceipts: 0 },
        included: {
          microUsd: 240_000,
          unpricedReceipts: 0,
          bySource: {
            subscription: { microUsd: 240_000, unpricedReceipts: 0 },
            api_key: { microUsd: 0, unpricedReceipts: 0 },
          },
        },
        covered: { microUsd: 0, receipts: 0 },
        fundingUnknown: { microUsd: 0, receipts: 0 },
      },
      machine: { kind: 'laptop', size: null, state: 'online' },
      repository: 'aspectly-labs/Mikka',
      branch: 'feat/telemetry',
      context: {
        estimated: true,
        used: 160_000,
        segments: [
          { key: 'conversation', tokens: 150_000 },
          { key: 'rules', tokens: 10_000 },
        ],
        unmeasured: ['system', 'tools', 'skills', 'mcp', 'environment'],
        promptUsed: 10_000,
        promptBudget: 25_000,
        model: 'claude-sonnet-4-6',
        composerModel: { selected: 'claude-sonnet-4-6', served: 'claude-sonnet-4-6' },
        compactAtTokens: null,
        windowTokens: 200_000,
      },
    }
    const modelCost: ThreadCostByModel = {
      threadId,
      groupBy: 'model',
      totals: summary.cost!,
      models: [
        {
          model: 'claude-sonnet-4-6',
          calls: 3,
          inputTokens: 18_500,
          outputTokens: 4_100,
          bySource: {
            credits: { microUsd: 0, unpricedReceipts: 0 },
            subscription: { microUsd: 240_000, unpricedReceipts: 0 },
            api_key: { microUsd: 0, unpricedReceipts: 0 },
          },
          covered: { microUsd: 0, receipts: 0 },
          fundingUnknown: { microUsd: 0, receipts: 0 },
        },
      ],
    }
    const detail = makeDetail([
      {
        at: '2026-12-30T10:00:00.000Z',
        chunk: { type: 'text-delta', delta: 'Checking' },
      },
      {
        at: '2026-12-30T10:00:14.000Z',
        chunk: {
          type: 'data-usage',
          data: {
            inputTokens: 10_000,
            outputTokens: 2_000,
            cacheReadTokens: 6_400,
            cacheWriteTokens: 1_200,
            model: 'claude-sonnet-4-6',
            source: 'claude agent sdk result',
          },
        },
      },
    ])

    const model = buildThreadTelemetry({ detail, summary, modelCost })
    expect(model).not.toBeNull()
    expect(model!.context).toMatchObject({ percent: 80, tone: 'attention', estimated: true })
    // Settled modelCost input/output preferred over stream counts while preserving stream cache tokens
    expect(model!.tokens).toEqual({
      input: 18_500,
      output: 4_100,
      cacheRead: 6_400,
      cacheWrite: 1_200,
      total: 22_600,
    })
    expect(model!.pillCostText).toBe('$0')
    expect(model!.costLanes).toEqual([
      { id: 'subscription', microUsd: 240_000, unpricedReceipts: 0, zeroCharge: true },
    ])
    expect(model!.durationMs).toBe(14_000)

    const enPill = formatTelemetryPillText(model!, i18n.getFixedT('en', 'inspector'))
    expect(enPill).toEqual({ primary: '~80% ctx', secondary: '$0' })

    await i18n.changeLanguage('zh-CN')
    const zhPill = formatTelemetryPillText(model!, i18n.getFixedT('zh-CN', 'inspector'))
    expect(zhPill).toEqual({ primary: '~80% 上下文', secondary: '$0' })
  })

  it('flags destructive context tone at >=90% and never renders $0 when credits have unpriced receipts', () => {
    const summary: ThreadSummary = {
      cost: {
        credits: { microUsd: 0, unpricedReceipts: 2 },
        included: {
          microUsd: 0,
          unpricedReceipts: 0,
          bySource: {
            subscription: { microUsd: 0, unpricedReceipts: 0 },
            api_key: { microUsd: 0, unpricedReceipts: 0 },
          },
        },
        covered: { microUsd: 0, receipts: 0 },
        fundingUnknown: { microUsd: 0, receipts: 0 },
      },
      machine: null,
      repository: null,
      branch: null,
      context: {
        estimated: true,
        used: 184_000,
        segments: [{ key: 'conversation', tokens: 184_000 }],
        unmeasured: ['system', 'tools', 'rules', 'skills', 'mcp', 'environment'],
        promptUsed: 1_000,
        promptBudget: 25_000,
        model: 'gpt-5.3-codex',
        compactAtTokens: null,
        windowTokens: 200_000,
      },
    }
    const model = buildThreadTelemetry({ detail: makeDetail(), summary })
    expect(model!.context?.tone).toBe('destructive')
    expect(model!.context?.percent).toBe(92)
    expect(model!.pillCostText).toBeNull()
    expect(model!.costLanes).toEqual([{ id: 'pending', microUsd: 0, unpricedReceipts: 2, zeroCharge: false }])
  })

  it('never attributes unattributed stream costUsd to Mikka credits and suppresses $0 when fundingUnknown is non-zero', () => {
    const streamOnly = buildThreadTelemetry({
      detail: makeDetail([
        {
          at: '2026-12-30T10:00:01.000Z',
          chunk: {
            type: 'data-usage',
            data: {
              inputTokens: 4_000,
              outputTokens: 800,
              costUsd: 0.42,
              model: 'claude-sonnet-4-6',
              source: 'claude agent sdk result',
            },
          },
        },
      ]),
      summary: null,
      modelCost: null,
    })
    expect(streamOnly).not.toBeNull()
    expect(streamOnly!.tokens).toMatchObject({ input: 4_000, output: 800, total: 4_800 })
    expect(streamOnly!.costLanes).toEqual([])
    expect(streamOnly!.pillCostText).toBeNull()

    const unknownTotals = {
      credits: { microUsd: 0, unpricedReceipts: 0 },
      included: {
        microUsd: 100_000,
        unpricedReceipts: 0,
        bySource: {
          subscription: { microUsd: 100_000, unpricedReceipts: 0 },
          api_key: { microUsd: 0, unpricedReceipts: 0 },
        },
      },
      covered: { microUsd: 0, receipts: 0 },
      fundingUnknown: { microUsd: 50_000, receipts: 1 },
    }
    const modelCost: ThreadCostByModel = {
      threadId,
      groupBy: 'model',
      totals: unknownTotals,
      models: [
        {
          model: 'claude-sonnet-4-6',
          calls: 2,
          inputTokens: 5_000,
          outputTokens: 1_000,
          bySource: {
            credits: { microUsd: 0, unpricedReceipts: 0 },
            subscription: { microUsd: 100_000, unpricedReceipts: 0 },
            api_key: { microUsd: 0, unpricedReceipts: 0 },
          },
          covered: { microUsd: 0, receipts: 0 },
          fundingUnknown: { microUsd: 50_000, receipts: 1 },
        },
      ],
    }
    const withUnknown = buildThreadTelemetry({ detail: makeDetail(), summary: null, modelCost })
    expect(withUnknown!.pillCostText).toBeNull()
    expect(withUnknown!.costLanes.map((l) => l.id)).toEqual(['subscription', 'pending'])
    expect(withUnknown!.models[0].includedZeroCharge).toBe(false)
  })

  it('invalidates threadSummary and threadCost on live thread and run push events', async () => {
    const client = new QueryClient()
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    client.setQueryData(['scope', 'thread', threadId], makeDetail())
    client.setQueryData(['scope', 'threadSummary', threadId], { ok: true })
    client.setQueryData(['scope', 'threadCost', runId], { ok: true })

    await refreshWorkspaceQueries(client, 'scope', workspaceId, [{ kind: 'run', id: runId }])
    expect(invalidate).toHaveBeenCalled()
    const invalidatedKeys = client
      .getQueryCache()
      .findAll({ queryKey: ['scope'] })
      .filter((query) => query.state.isInvalidated)
      .map((query) => query.queryKey[1])
    expect(invalidatedKeys).toContain('threadSummary')
    expect(invalidatedKeys).toContain('threadCost')
  })
})

describe('Live streaming sandbox terminal output model and viewer', () => {
  it('strips ANSI CSI/OSC sequences, normalizes CRLF, resolves progress carriage returns, and keeps CJK intact', () => {
    const raw =
      '\u001b]0;build\u0007\u001b[32mPASS\u001b[0m 测试通过\r\nDownloading 10%\rDownloading 65%\rDownloading 100%\r\n'
    expect(stripAnsi(raw)).toBe('PASS 测试通过\nDownloading 100%\n')
  })

  it('extracts live preliminary shell streams, final exit codes, ignores non-shell tools, and guards settled output', () => {
    expect(isShellToolName('bash')).toBe(true)
    expect(isShellToolName('exec_command')).toBe(true)
    expect(isShellToolName('Read')).toBe(false)

    const chunks: Detail['chunks'] = [
      {
        at: '2026-12-30T10:00:00.000Z',
        chunk: {
          type: 'tool-input-available',
          toolCallId: runId + ':r1',
          toolName: 'Read',
          input: { path: 'a.ts' },
        },
      },
      {
        at: '2026-12-30T10:00:01.000Z',
        chunk: {
          type: 'tool-input-available',
          toolCallId: runId + ':sh1',
          toolName: 'exec_command',
          input: { command: 'pnpm test' },
        },
      },
      {
        at: '2026-12-30T10:00:02.000Z',
        chunk: {
          type: 'tool-output-available',
          toolCallId: runId + ':sh1',
          preliminary: true,
          outputTruncated: true,
          output: '\u001b[36mRunning tests...\u001b[0m\n1/2',
        },
      },
      {
        at: '2026-12-30T10:00:04.000Z',
        chunk: {
          type: 'tool-output-available',
          toolCallId: runId + ':sh1',
          output: { output: '\u001b[32mPASS 2/2\u001b[0m', exitCode: 0 },
          toolDurationMs: 3_000,
        },
      },
      // Late out-of-order preliminary snapshot must NEVER overwrite settled output
      {
        at: '2026-12-30T10:00:05.000Z',
        chunk: {
          type: 'tool-output-available',
          toolCallId: runId + ':sh1',
          preliminary: true,
          output: 'STALE_OVERWRITE',
        },
      },
      {
        at: '2026-12-30T10:00:06.000Z',
        chunk: {
          type: 'tool-input-available',
          toolCallId: runId + ':sh2',
          toolName: 'bash',
          input: { cmd: 'pnpm lint' },
        },
      },
      {
        at: '2026-12-30T10:00:07.000Z',
        chunk: {
          type: 'tool-output-available',
          toolCallId: runId + ':sh2',
          preliminary: true,
          output: 'Checking 300 files...',
        },
      },
      {
        at: '2026-12-30T10:00:08.000Z',
        chunk: {
          type: 'tool-input-available',
          toolCallId: runId + ':sh3',
          toolName: 'bash',
          input: { command: 'true' },
        },
      },
      {
        at: '2026-12-30T10:00:09.000Z',
        chunk: {
          type: 'tool-output-available',
          toolCallId: runId + ':sh3',
          output: { exitCode: 0 },
        },
      },
    ]

    const commands = extractShellCommands(chunks, runId)
    expect(commands).toHaveLength(3)
    expect(commands[0]).toMatchObject({
      id: runId + ':sh1',
      command: 'pnpm test',
      status: 'completed',
      preliminary: false,
      output: 'PASS 2/2',
      exitCode: 0,
      durationMs: 3_000,
    })
    expect(commands[1]).toMatchObject({
      id: runId + ':sh2',
      command: 'pnpm lint',
      status: 'running',
      preliminary: true,
      output: 'Checking 300 files...',
      exitCode: null,
    })
    // exitCode-only object output keeps output empty rather than stringifying {"exitCode": 0}
    expect(commands[2]).toMatchObject({
      id: runId + ':sh3',
      command: 'true',
      status: 'completed',
      output: '',
      exitCode: 0,
    })

    expect(filterShellCommands(commands, { selectedId: runId + ':sh1', query: '' })).toHaveLength(1)
    expect(filterShellCommands(commands, { selectedId: 'all', query: '300 files' })).toHaveLength(1)
    expect(splitHighlightParts('PASS 2/2 pass', 'pass')).toEqual([
      { text: 'PASS', match: true },
      { text: ' 2/2 ', match: false },
      { text: 'pass', match: true },
    ])
    expect(formatShellOutputForCopy([commands[0]])).toBe('$ pnpm test\nPASS 2/2')

    // Render SandboxTerminalStream element tree and verify controls + zero fake stdin prompt
    const tree = SandboxTerminalStream({ chunks, latestRunId: runId, threadRunning: true })
    const buttons: ElementNode[] = []
    const inputs: ElementNode[] = []
    const pickers: ElementNode[] = []
    const slots = new Set<string>()
    walkTree(tree, (el) => {
      if (el.type === Button) buttons.push(el)
      if (el.type === Input) inputs.push(el)
      if (el.type === Picker) pickers.push(el)
      if (typeof el.props?.['data-slot'] === 'string') slots.add(el.props['data-slot'])
    })
    expect(slots.has('sandbox-terminal')).toBe(true)
    expect(slots.has('sandbox-terminal-stream')).toBe(true)
    expect(slots.has('terminal-live-indicator')).toBe(true)
    expect(buttons.some((b) => b.props?.['aria-pressed'] === true && textOf(b).includes('Follow'))).toBe(true)
    expect(buttons.some((b) => b.props?.['aria-label'] === 'Copy output')).toBe(true)
    expect(pickers).toHaveLength(1)
    expect(Array.isArray(pickers[0].props?.items) && pickers[0].props.items).toHaveLength(4)
    // Only the search input exists — zero fake interactive shell stdin prompt
    expect(inputs).toHaveLength(1)
    expect(inputs[0].props?.type).toBe('search')
  })

  it('renders clean empty state when no shell commands ran', () => {
    const emptyTree = SandboxTerminalStream({ chunks: [], latestRunId: runId, threadRunning: false })
    const slots = new Set<string>()
    walkTree(emptyTree, (el) => {
      if (typeof el.props?.['data-slot'] === 'string') slots.add(el.props['data-slot'])
    })
    expect(slots.has('sandbox-terminal-empty')).toBe(true)
  })
})

describe('Open in Editor / Terminal / Finder resolution and Desktop vs Web menus', () => {
  const localDeviceId = '55555555-5555-4555-8555-555555555555'
  const remoteDeviceId = '66666666-6666-4666-8666-666666666666'
  const enrolledRepo: DeviceRepository = {
    id: '44444444-4444-4444-8444-444444444444',
    deviceId: localDeviceId,
    repoKey: 'v2/github.com/aspectly-labs/Mikka',
    repoPath: 'v2/github.com/aspectly-labs/Mikka',
    remoteUrl: 'https://github.com/aspectly-labs/Mikka.git',
    localPath: '/Users/dev/src/Mikka',
    baseBranch: 'main',
  }

  const serverSummary: ThreadSummary = {
    cost: null,
    machine: { kind: 'server', size: null, state: 'online' },
    repository: 'https://github.com/other/repo.git',
    branch: 'main',
    context: {
      estimated: true,
      used: 0,
      segments: [],
      unmeasured: [],
      promptUsed: 0,
      promptBudget: 25_000,
      model: null,
      compactAtTokens: null,
      windowTokens: null,
    },
  }

  it('requires a complete local repository identity and prefers the exact enrollment', () => {
    const other = {
      ...enrolledRepo,
      id: '77777777-7777-4777-8777-777777777777',
      repoKey: 'v2/https/git.example.org/443/group/aspectly-labs/Mikka.git',
      repoPath: 'v2/https/git.example.org/443/group/aspectly-labs/Mikka.git',
      remoteUrl: 'https://git.example.org/group/aspectly-labs/Mikka.git',
      localPath: '/Users/dev/src/other',
    }
    const input = {
      desktopShellAvailable: true,
      platform: 'linux',
      localDeviceId,
      deviceRepos: [other, enrolledRepo],
    }
    for (const repository of [
      'https://another.example.org/group/aspectly-labs/Mikka.git',
      'https://git.example.org/different/aspectly-labs/Mikka.git',
      'v2/https/git.example.org/443/different/aspectly-labs/Mikka.git',
    ]) {
      expect(
        resolveWorkspaceOpenTarget({ ...input, threadSummary: { ...serverSummary, repository } }).localPath,
      ).toBeNull()
    }
    for (const repository of [enrolledRepo.repoKey, enrolledRepo.remoteUrl]) {
      expect(
        resolveWorkspaceOpenTarget({ ...input, threadSummary: { ...serverSummary, repository } }).localPath,
      ).toBe(enrolledRepo.localPath)
    }
    expect(
      resolveWorkspaceOpenTarget({
        ...input,
        deviceRepos: [{ ...enrolledRepo, deviceId: remoteDeviceId }],
        threadSummary: { ...serverSummary, repository: enrolledRepo.repoKey },
      }).localPath,
    ).toBeNull()
    const machineDetail = {
      spec: { sandboxId: null, deviceId: remoteDeviceId, repoId: null },
      repo: { name: 'aspectly-labs/Mikka', baseBranch: 'main', remoteUrl: null },
      worktreePath: null,
    }
    expect(resolveWorkspaceOpenTarget({ ...input, machineDetail }).localPath).toBeNull()
    expect(
      resolveWorkspaceOpenTarget({
        ...input,
        deviceRepos: [{ ...enrolledRepo, id: other.id, localPath: other.localPath }, enrolledRepo],
        machineDetail: {
          ...machineDetail,
          spec: { ...machineDetail.spec, deviceId: localDeviceId, repoId: enrolledRepo.id },
          repo: { ...machineDetail.repo, remoteUrl: enrolledRepo.remoteUrl },
        },
      }).localPath,
    ).toBe(enrolledRepo.localPath)
  })

  it('validates git branch names safely against option and shell injection', () => {
    expect(isSafeGitBranchRef('feat/fe-telemetry-sandbox-ide')).toBe(true)
    expect(buildGitCheckoutCommand('feat/fe-telemetry-sandbox-ide')).toBe(
      'git checkout feat/fe-telemetry-sandbox-ide',
    )
    for (const bad of [
      '',
      '-b',
      '--upload-pack=evil',
      'main; rm -rf /',
      'feat..bad',
      'feat@{0}',
      'branch.lock',
      'a b',
    ]) {
      expect(buildGitCheckoutCommand(bad), bad).toBeNull()
    }
  })

  it('offers native Desktop IDE actions only on positive localDeviceId match or local enrolled repo, and Copy actions on Web', () => {
    const desktopLocal = resolveWorkspaceOpenTarget({
      desktopShellAvailable: true,
      platform: 'darwin',
      localDeviceId,
      machineDetail: {
        spec: { sandboxId: null, deviceId: localDeviceId, repoId: enrolledRepo.id },
        repo: { name: 'aspectly-labs/Mikka', baseBranch: 'main', remoteUrl: enrolledRepo.remoteUrl },
        worktreePath: '/Users/dev/.mikka/worktrees/wt-1',
      },
      threadSummary: null,
      gitStatus: {
        ok: true,
        kind: 'git_status',
        observedAt: '2026-12-30T10:00:00Z',
        availability: 'online',
        commitSha: 'a'.repeat(40),
        branch: {
          headSha: 'a'.repeat(40),
          baseSha: null,
          branch: 'feat/telemetry',
          detached: false,
          upstream: null,
        },
        entries: [],
        truncated: false,
      },
      deviceRepos: [enrolledRepo],
    })
    expect(desktopLocal.kind).toBe('worktree')
    expect(desktopLocal.localPath).toBe('/Users/dev/.mikka/worktrees/wt-1')
    expect(desktopLocal.copyPath).toBe(desktopLocal.localPath)
    expect(fileOpenTarget(desktopLocal, 'src/index.ts')).toMatchObject({
      kind: 'worktree',
      localPath: desktopLocal.localPath,
      copyPath: 'src/index.ts',
      filePath: 'src/index.ts',
    })
    expect(desktopLocal.gitCheckoutCommand).toBe('git checkout feat/telemetry')

    const onOpenEditor = vi.fn()
    const onOpenTerminal = vi.fn()
    const onReveal = vi.fn()
    const onCopyPath = vi.fn()
    const onCopyCheckout = vi.fn()
    const desktopItems = buildOpenInIdeMenuItems({
      target: desktopLocal,
      onOpenEditor,
      onOpenTerminal,
      onReveal,
      onCopyPath,
      onCopyCheckout,
      t: i18n.getFixedT('en', 'inspector'),
    })
    expect(desktopItems.map((item) => item.id)).toEqual([
      'editor:cursor',
      'editor:vscode',
      'terminal',
      'reveal',
      'sep-copy',
      'copy-path',
      'copy-checkout',
    ])
    expect(textOf(OpenInIdeMenu({ target: desktopLocal }))).toBe('Open current worktree')
    const checkout = desktopItems.find((item) => item.id === 'copy-checkout')
    expect(checkout && 'label' in checkout && textOf(checkout.label)).toContain(
      'Thread branch: feat/telemetry',
    )
    const cursorItem = desktopItems[0]
    if (!cursorItem.kind || cursorItem.kind === 'item') cursorItem.action()
    expect(onOpenEditor).toHaveBeenCalledWith('cursor')

    // Remote laptop WITHOUT locally enrolled repo never promotes remote worktreePath as local
    const remoteLaptopUnenrolled = resolveWorkspaceOpenTarget({
      desktopShellAvailable: true,
      platform: 'darwin',
      localDeviceId,
      machineDetail: {
        spec: { sandboxId: null, deviceId: remoteDeviceId, repoId: null },
        repo: { name: 'other/repo', baseBranch: 'main', remoteUrl: 'https://github.com/other/repo.git' },
        worktreePath: '/Users/other-laptop/.mikka/worktrees/wt-remote',
      },
      deviceRepos: [enrolledRepo],
    })
    expect(remoteLaptopUnenrolled.kind).toBe('copy-only')
    expect(remoteLaptopUnenrolled.localPath).toBeNull()
    expect(remoteLaptopUnenrolled.copyPath).toBeNull()
    expect(remoteLaptopUnenrolled.gitCheckoutCommand).toBeNull()
    expect(OpenInIdeMenu({ target: remoteLaptopUnenrolled })).toBeNull()

    // Remote laptop WITH matching locally enrolled repo falls back strictly to local enrolled path
    const remoteLaptopEnrolled = resolveWorkspaceOpenTarget({
      desktopShellAvailable: true,
      platform: 'darwin',
      localDeviceId,
      machineDetail: {
        spec: { sandboxId: null, deviceId: remoteDeviceId, repoId: null },
        repo: { name: 'aspectly-labs/Mikka', baseBranch: 'main', remoteUrl: enrolledRepo.remoteUrl },
        worktreePath: '/Users/other-laptop/.mikka/worktrees/wt-remote',
      },
      deviceRepos: [enrolledRepo],
    })
    expect(remoteLaptopEnrolled.kind).toBe('local-copy')
    expect(remoteLaptopEnrolled.localPath).toBe('/Users/dev/src/Mikka')

    // SSH server thread never promotes remote server worktreePath as directWorktree even if deviceId matches
    const sshServerTarget = resolveWorkspaceOpenTarget({
      desktopShellAvailable: true,
      platform: 'linux',
      localDeviceId,
      machineDetail: {
        spec: { sandboxId: null, deviceId: localDeviceId, repoId: null },
        repo: { name: 'other/repo', baseBranch: 'main', remoteUrl: 'https://github.com/other/repo.git' },
        worktreePath: '/srv/remote/worktrees/wt-srv',
      },
      threadSummary: serverSummary,
      deviceRepos: [enrolledRepo],
    })
    expect(sshServerTarget.kind).toBe('copy-only')
    expect(sshServerTarget.localPath).toBeNull()
    expect(sshServerTarget.copyPath).toBeNull()
    expect(sshServerTarget.gitCheckoutCommand).toBeNull()
    expect(OpenInIdeMenu({ target: sshServerTarget })).toBeNull()

    // Cloud sandbox WITHOUT locally enrolled repo never exposes local Electron launch items
    const desktopCloudNoLocal = resolveWorkspaceOpenTarget({
      desktopShellAvailable: true,
      platform: 'linux',
      localDeviceId,
      machineDetail: {
        spec: { sandboxId: 'sbx-123', deviceId: null, repoId: null },
        repo: { name: 'other/repo', baseBranch: 'main', remoteUrl: 'https://github.com/other/repo.git' },
        worktreePath: '/workspace/repo',
      },
      deviceRepos: [enrolledRepo],
    })
    expect(desktopCloudNoLocal.kind).toBe('copy-only')
    expect(desktopCloudNoLocal.localPath).toBeNull()
    expect(desktopCloudNoLocal.copyPath).toBe('/workspace/repo')

    // Desktop with matching enrolled repo resolves localPath cleanly
    const desktopMatchedEnrolled = resolveWorkspaceOpenTarget({
      desktopShellAvailable: true,
      platform: 'linux',
      localDeviceId,
      machineDetail: {
        spec: { sandboxId: 'sbx-123', deviceId: null, repoId: null },
        repo: { name: 'aspectly-labs/Mikka', baseBranch: 'main', remoteUrl: enrolledRepo.remoteUrl },
        worktreePath: '/workspace/repo',
      },
      deviceRepos: [enrolledRepo],
    })
    expect(desktopMatchedEnrolled.kind).toBe('local-copy')
    expect(desktopMatchedEnrolled.localPath).toBe('/Users/dev/src/Mikka')
    expect(textOf(OpenInIdeMenu({ target: desktopMatchedEnrolled }))).toBe('Open local copy')
    expect(desktopMatchedEnrolled.copyPath).toBe(enrolledRepo.localPath)
    const linuxItems = buildOpenInIdeMenuItems({
      target: desktopMatchedEnrolled,
      onOpenEditor,
      onOpenTerminal,
      onReveal,
      onCopyPath,
      onCopyCheckout,
      t: i18n.getFixedT('en', 'inspector'),
    })
    const pathItem = linuxItems.find((item) => item.id === 'copy-path')
    expect(pathItem && 'label' in pathItem && textOf(pathItem.label)).toContain('/Users/dev/src/Mikka')
    const revealItem = linuxItems.find((item) => item.id === 'reveal')
    expect(revealItem && (!revealItem.kind || revealItem.kind === 'item') && revealItem.label).toBe(
      'Reveal in folder',
    )

    // Web can copy a relative file path, even when local device metadata is cached
    const webWorkspace = resolveWorkspaceOpenTarget({
      desktopShellAvailable: false,
      platform: null,
      localDeviceId,
      machineDetail: {
        spec: { sandboxId: null, deviceId: localDeviceId, repoId: null },
        repo: { name: 'aspectly-labs/Mikka', baseBranch: 'main', remoteUrl: enrolledRepo.remoteUrl },
        worktreePath: '/Users/dev/.mikka/worktrees/wt-1',
      },
      deviceRepos: [enrolledRepo],
    })
    expect(webWorkspace.copyPath).toBeNull()
    expect(OpenInIdeMenu({ target: webWorkspace })).toBeNull()
    for (const path of ['/Users/other/file', ' /Users/other/file', 'C:\\Users\\other\\file', '../file']) {
      expect(fileOpenTarget(webWorkspace, path)).toBeNull()
    }
    const webTarget = fileOpenTarget(webWorkspace, 'src/index.ts')!
    expect(webTarget.kind).toBe('copy-only')
    const webItems = buildOpenInIdeMenuItems({
      target: webTarget,
      onOpenEditor,
      onOpenTerminal,
      onReveal,
      onCopyPath,
      onCopyCheckout,
      t: i18n.getFixedT('en', 'inspector'),
    })
    expect(webTarget.copyPath).toBe('src/index.ts')
    expect(webTarget.localPath).toBeNull()
    expect(webItems.map((item) => item.id)).toEqual(['copy-path'])
  })

  it('uses an explicit offline Git branch for checkout', () => {
    const target = resolveWorkspaceOpenTarget({
      desktopShellAvailable: false,
      platform: null,
      gitStatus: {
        ok: true,
        kind: 'git_status',
        availability: 'offline',
        observedAt: '2026-12-30T10:00:00Z',
        frozen: true,
        reason: 'machine_unavailable',
        source: 'checkpoint',
        branch: 'feat/offline',
        commitSha: 'a'.repeat(40),
        baseSha: null,
        pullRequest: null,
      },
    })
    expect(target.gitCheckoutCommand).toBe('git checkout feat/offline')
  })

  it('does not offer a checkout from a detached HEAD or the repository default', () => {
    const target = resolveWorkspaceOpenTarget({
      desktopShellAvailable: false,
      platform: null,
      machineDetail: {
        spec: { sandboxId: 'sandbox', deviceId: null, repoId: null },
        repo: { name: 'example/repo', baseBranch: 'main', remoteUrl: null },
        worktreePath: '/workspace/repo',
      },
      gitStatus: {
        ok: true,
        kind: 'git_status',
        availability: 'online',
        observedAt: '2026-12-30T10:00:00Z',
        commitSha: 'a'.repeat(40),
        entries: [],
        truncated: false,
        branch: { headSha: 'a'.repeat(40), baseSha: null, branch: 'HEAD', detached: true, upstream: null },
      },
    })
    expect(target.gitCheckoutCommand).toBeNull()
    expect(target.copyPath).toBe('/workspace/repo')
    expect(textOf(OpenInIdeMenu({ target }))).toBe('Copy')
  })

  it('aligns zh-CN telemetry, terminal, and Open-in-IDE translations without forbidden terminology', async () => {
    await i18n.changeLanguage('zh-CN')
    const keys = [
      'Thread usage',
      'Context window',
      'Mikka credits',
      'Terminal output',
      'No shell commands yet',
      'Open current worktree',
      'Open local copy',
      'Open in Cursor',
      'Open in VS Code',
      'Open in Terminal',
      'Reveal in Finder',
      'Copy relative path',
      'Copy local path',
      'Copy sandbox path',
      'Copy git checkout',
      'Messages',
      'Tools',
      'Skills',
    ] as const
    for (const key of keys) {
      const value = i18n.t(key, { ns: 'inspector' })
      expect(value).not.toBe('')
      expect(value).not.toMatch(/会话|对话|\bRuns?\b|Work item|Conversation/i)
    }
    expect(i18n.t('Tools', { ns: 'inspector' })).toBe('工具')
    expect(i18n.t('Skills', { ns: 'inspector' })).toBe('技能')
    expect(i18n.t('Connected subscription', { ns: 'settings' })).toBe('已连接订阅')
    expect(i18n.t('Copy', { ns: 'settings' })).toBe('复制')
    expect(i18n.t('{{count, number}} calls', { ns: 'inspector', count: 1, lng: 'en' })).toBe('1 call')
    expect(i18n.t('{{count, number}} commands', { ns: 'inspector', count: 1, lng: 'en' })).toBe('1 command')
  })
})
