import { describe, expect, it } from 'vitest'
import type { Detail, Pull } from '@mikka/client'
import { projectWarpFactory } from './FactoryFlow'

function makeDetail(status: string, tools: string[] = []): Detail {
  const id = crypto.randomUUID()
  return {
    thread: {
      id,
      threadId: id,
      latestRunId: id,
      prompt: '帮我确认一下实现方案',
      status,
      stopping: false,
      ownedByCurrentUser: true,
      replyAvailable: true,
      detail: { name: '测试线程' },
    },
    chunks: tools.map((toolName, i) => ({
      at: `2026-12-25T00:00:0${i}Z`,
      chunk: { type: 'tool-input-start', toolName },
    })),
    chunksAppend: false,
    chunkCursor: null,
    messages: [],
    historyPage: { chain: id, before: null, count: tools.length, latest: null, append: false },
  }
}

function makePull(state: Pull['state']): Pull {
  return {
    repo: 'aspectly-labs/Mikka-frontend',
    number: 15,
    runId: crypto.randomUUID(),
    url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/15',
    title: 'Capy L2/L3 menus',
    state,
    headSha: 'a'.repeat(40),
    autoMerge: false,
    mergeIntentState: null,
  }
}

describe('projectWarpFactory', () => {
  it('converges simple Q&A directly from triage to completed, skipping spec/implement/review', () => {
    const flow = projectWarpFactory(makeDetail('succeeded'), [])
    expect(flow.outcome).toBe('answer')
    expect(flow.stage).toBe('completed')
    expect(flow.stages).toEqual(['triage', 'completed'])
    expect(flow.stages).not.toContain('spec')
    expect(flow.stages).not.toContain('implement')
    expect(flow.needsYou).toBeUndefined()
  })

  it('surfaces handoff and PR review CTA when code delivery has an open PR', () => {
    const flow = projectWarpFactory(makeDetail('succeeded', ['edit_file']), [makePull('open')])
    expect(flow.outcome).toBe('delivery')
    expect(flow.stage).toBe('handoff')
    expect(flow.stages).toEqual(['triage', 'implement', 'review', 'handoff'])
    expect(flow.needsYou).toBe('PR 待审')
    expect(flow.pullUrl).toBe('https://github.com/aspectly-labs/Mikka-frontend/pull/15')
  })

  it('marks code delivery completed only once all PRs are merged', () => {
    const flow = projectWarpFactory(makeDetail('succeeded', ['run_tests']), [makePull('merged')])
    expect(flow.outcome).toBe('delivery')
    expect(flow.stage).toBe('completed')
    expect(flow.stages).toEqual(['triage', 'implement', 'review', 'handoff', 'completed'])
    expect(flow.needsYou).toBeUndefined()
  })

  it('flags failed execution under needsYou', () => {
    const flow = projectWarpFactory(makeDetail('failed', ['bash']), [])
    expect(flow.outcome).toBe('delivery')
    expect(flow.stage).toBe('implement')
    expect(flow.needsYou).toBe('执行失败')
  })
})
