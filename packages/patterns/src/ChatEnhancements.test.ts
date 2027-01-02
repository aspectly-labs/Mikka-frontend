import { i18n } from '@mikka/i18n'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FactoryPendingQuestion } from '@mikka/client'

type StateEntry = { value: unknown }
type EffectEntry = { deps: unknown[] | undefined; cleanup?: (() => void) | void }

const hookState = {
  cursor: 0,
  states: [] as StateEntry[],
  refs: [] as { current: unknown }[],
  effects: [] as EffectEntry[],
  pendingEffects: [] as { index: number; fn: () => (() => void) | void; deps: unknown[] | undefined }[],
}

function resetHooks() {
  for (const effect of hookState.effects) effect?.cleanup?.()
  hookState.cursor = 0
  hookState.states = []
  hookState.refs = []
  hookState.effects = []
  hookState.pendingEffects = []
}

function depsChanged(prev: unknown[] | undefined, next: unknown[] | undefined): boolean {
  if (!prev || !next || prev.length !== next.length) return true
  return prev.some((item, idx) => !Object.is(item, next[idx]))
}

let stateDirty = false

function flushEffects() {
  const queue = hookState.pendingEffects.splice(0)
  for (const item of queue) {
    const existing = hookState.effects[item.index]
    if (!existing || depsChanged(existing.deps, item.deps)) {
      existing?.cleanup?.()
      hookState.effects[item.index] = { deps: item.deps, cleanup: item.fn() }
    }
  }
}

vi.mock('react-i18next', () => ({
  useTranslation: (ns: Parameters<typeof i18n.getFixedT>[1]) => ({
    t: i18n.getFixedT(null, ns ?? null),
    i18n,
  }),
}))

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return {
    ...actual,
    useState: <T>(initial: T | (() => T)) => {
      const idx = hookState.cursor++
      if (!(idx in hookState.states)) {
        const value = typeof initial === 'function' ? (initial as () => T)() : initial
        hookState.states[idx] = { value }
      }
      const entry = hookState.states[idx]
      const setState = (next: T | ((prev: T) => T)) => {
        const resolved = typeof next === 'function' ? (next as (prev: T) => T)(entry.value as T) : next
        if (!Object.is(entry.value, resolved)) {
          entry.value = resolved
          stateDirty = true
        }
      }
      return [entry.value as T, setState] as const
    },
    useRef: <T>(initial: T) => {
      const idx = hookState.cursor++
      if (!(idx in hookState.refs)) hookState.refs[idx] = { current: initial }
      return hookState.refs[idx] as { current: T }
    },
    useMemo: <T>(factory: () => T) => factory(),
    useEffect: (fn: () => (() => void) | void, deps?: unknown[]) => {
      const idx = hookState.cursor++
      hookState.pendingEffects.push({ index: idx, fn, deps })
    },
  }
})

vi.mock('@mikka/ui', () => ({
  Button: (props: Record<string, unknown>) => ({ type: 'mock-button', props }),
  Disclosure: (props: Record<string, unknown>) => ({ type: 'mock-disclosure', props }),
  DropdownMenu: (props: Record<string, unknown>) => ({ type: 'mock-dropdown', props }),
  Input: (props: Record<string, unknown>) => ({ type: 'mock-input', props }),
  Kbd: (props: Record<string, unknown>) => ({ type: 'mock-kbd', props }),
  KbdGroup: (props: Record<string, unknown>) => ({ type: 'mock-kbd-group', props }),
}))

import { AgentSteeringBar } from './AgentSteeringBar'
import {
  clampDecisionIndex,
  DecisionCard,
  resolveDecisionShortcut,
  toDecisionPrompt,
  type DecisionPrompt,
} from './DecisionCard'
import { MessageActions } from './MessageActions'
import { MessageRenderer, ReasoningBlock } from './MessageRenderer'
import { AgentBrandMark, harnessBrand, modelBrand } from './ProviderMark'
import {
  computeGroupDurationMs,
  computeToolDurationMs,
  formatToolDuration,
  formatToolPayload,
  tokenizeJsonLine,
  ToolCallCard,
  ToolCallGroup,
  type ToolCallItem,
} from './ToolCallCard'

type El = { type: unknown; props?: Record<string, unknown> }

function renderNode(node: unknown): unknown {
  if (node == null || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(renderNode)
  const el = node as El
  if (typeof el.type === 'function') {
    const name = (el.type as { name?: string }).name
    if (name === 'Logo') return { type: 'span', props: { 'data-slot': 'logo' } }
    if (name === 'Link') return { type: 'a', props: el.props ?? {} }
    return renderNode((el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {}))
  }
  if (el.type === 'mock-disclosure') {
    const props = el.props ?? {}
    const isOpen = props.open !== undefined ? Boolean(props.open) : Boolean(props.defaultOpen)
    return {
      type: 'mock-disclosure',
      props: {
        ...props,
        __open: isOpen,
        trigger: renderNode(props.trigger),
        children: isOpen ? renderNode(props.children) : null,
      },
    }
  }
  const props = el.props ? { ...el.props } : undefined
  if (props && 'children' in props) props.children = renderNode(props.children)
  return { type: el.type, props }
}

function renderRoot(renderFn: () => unknown) {
  let tree: unknown
  for (let pass = 0; pass < 3; pass++) {
    stateDirty = false
    hookState.cursor = 0
    tree = renderNode(renderFn())
    flushEffects()
    if (!stateDirty) break
  }
  return tree
}

function findAll(node: unknown, predicate: (el: El) => boolean, out: El[] = []): El[] {
  if (!node || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const child of node) findAll(child, predicate, out)
    return out
  }
  const el = node as El
  if (predicate(el)) out.push(el)
  if (el.props?.trigger !== undefined) findAll(el.props.trigger, predicate, out)
  if (el.props?.children !== undefined) findAll(el.props.children, predicate, out)
  return out
}

function collectText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (!node || typeof node !== 'object') return ''
  if (Array.isArray(node)) return node.map(collectText).join('')
  const el = node as El
  return collectText(el.props?.trigger) + collectText(el.props?.children)
}

function callHandler(el: El | undefined, prop: string, ...args: unknown[]): unknown {
  const fn = el?.props?.[prop]
  expect(typeof fn, `expected ${prop} handler`).toBe('function')
  return (fn as (...params: unknown[]) => unknown)(...args)
}

function mockClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { clipboard: { writeText } },
  })
  Object.defineProperty(globalThis, 'requestAnimationFrame', {
    configurable: true,
    value: (cb: () => void) => {
      cb()
      return 1
    },
  })
  Object.defineProperty(globalThis, 'cancelAnimationFrame', {
    configurable: true,
    value: () => {},
  })
}

beforeEach(async () => {
  resetHooks()
  await i18n.changeLanguage('en')
  mockClipboard(async () => {})
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: new EventTarget(),
  })
})

afterAll(async () => {
  resetHooks()
  await i18n.changeLanguage('en')
})

describe('ToolCallCard & ToolCallGroup', () => {
  it('formats durations, group spans, JSON tokens, and circular payloads safely', () => {
    const batched = {
      id: 'a',
      name: 'read_file',
      status: 'completed' as const,
      startedAt: 1000,
      completedAt: 1000,
    }
    expect(computeToolDurationMs(batched)).toBeUndefined()
    expect(computeGroupDurationMs([batched])).toBeUndefined()
    expect(computeToolDurationMs({ ...batched, durationMs: 92 })).toBe(92)
    expect(formatToolDuration(420)).toBe('420ms')
    expect(formatToolDuration(4200)).toBe('4.2s')
    expect(formatToolDuration(59949)).toBe('59.9s')
    expect(formatToolDuration(59950)).toBe('1m')
    expect(formatToolDuration(65000)).toBe('1m 5s')
    expect(formatToolDuration(119600)).toBe('2m')
    expect(computeToolDurationMs({ status: 'completed', durationMs: 3100 })).toBe(3100)
    expect(computeToolDurationMs({ status: 'running', startedAt: 1000 }, 2500)).toBe(1500)
    expect(
      computeGroupDurationMs(
        [
          { id: '1', name: 'a', status: 'completed', startedAt: 1000, completedAt: 3000 },
          { id: '2', name: 'b', status: 'completed', startedAt: 2000, completedAt: 5200 },
        ],
        6000,
      ),
    ).toBe(4200)

    const tokens = tokenizeJsonLine('  "count": 3, "ok": true, "msg": "hi"')
    expect(tokens.some((t) => t.kind === 'key' && t.text === '"count"')).toBe(true)
    expect(tokens.some((t) => t.kind === 'number' && t.text === '3')).toBe(true)
    expect(tokens.some((t) => t.kind === 'keyword' && t.text === 'true')).toBe(true)
    expect(tokens.some((t) => t.kind === 'string' && t.text === '"hi"')).toBe(true)

    const circular: Record<string, unknown> = {}
    circular.self = circular
    expect(formatToolPayload(circular)).toBe('[object Object]')
  })

  it('keeps escapes, whitespace and punctuation intact when highlighting a tool payload', () => {
    const key = String.raw`"文件\"名"`
    const value = String.raw`"true: 3 \\路径\\"`
    const line = `  {${key}\t : [${value} , -1.25e+3, 4E-2, false, null]}`
    expect(tokenizeJsonLine(line)).toEqual([
      { kind: 'plain', text: '  {' },
      { kind: 'key', text: key },
      { kind: 'plain', text: '\t :' },
      { kind: 'plain', text: ' [' },
      { kind: 'string', text: value },
      { kind: 'plain', text: ' , ' },
      { kind: 'number', text: '-1.25e+3' },
      { kind: 'plain', text: ', ' },
      { kind: 'number', text: '4E-2' },
      { kind: 'plain', text: ', ' },
      { kind: 'keyword', text: 'false' },
      { kind: 'plain', text: ', ' },
      { kind: 'keyword', text: 'null' },
      { kind: 'plain', text: ']}' },
    ])
  })

  it('leaves unfinished strings plain and preserves every character as a line arrives', () => {
    const partial = String.raw`"step \"1\" true` + '\\'
    const line = `["", null, ${partial}`
    expect(tokenizeJsonLine(line).at(-1)).toEqual({ kind: 'plain', text: partial })
    for (let i = 0; i <= line.length; i++) {
      const prefix = line.slice(0, i)
      expect(
        tokenizeJsonLine(prefix)
          .map((token) => token.text)
          .join(''),
      ).toBe(prefix)
    }
  })

  it('shows Running N tools with gated live timer then folds into Ran N tools · 4.2s once completed', () => {
    const intervalSpy = vi.spyOn(globalThis, 'setInterval')
    const runningItems: ToolCallItem[] = [
      { id: 't1', name: 'read_file', summary: 'src/index.ts', status: 'completed', durationMs: 1200 },
      { id: 't2', name: 'grep_search', summary: 'DecisionCard', status: 'running', durationMs: 800 },
    ]
    const tree1 = renderRoot(() => ToolCallGroup({ items: runningItems, durationMs: 2000 }))
    expect(intervalSpy).not.toHaveBeenCalled()
    const trace1 = findAll(tree1, (el) => el.props?.['data-slot'] === 'tool-trace')[0]
    expect(trace1.props?.['data-state']).toBe('running')
    expect(collectText(tree1)).toContain('Tools running · 1 · 2.0s')
    const disc1 = findAll(tree1, (el) => el.type === 'mock-disclosure')[0]
    expect(disc1.props?.__open).toBe(true)

    const completedItems: ToolCallItem[] = [
      { id: 't1', name: 'read_file', summary: 'src/index.ts', status: 'completed', durationMs: 1200 },
      { id: 't2', name: 'grep_search', summary: 'DecisionCard', status: 'completed', durationMs: 3000 },
    ]
    renderRoot(() => ToolCallGroup({ items: completedItems, durationMs: 4200 }))
    const tree2 = renderRoot(() => ToolCallGroup({ items: completedItems, durationMs: 4200 }))
    const trace2 = findAll(tree2, (el) => el.props?.['data-slot'] === 'tool-trace')[0]
    expect(trace2.props?.['data-state']).toBe('completed')
    expect(collectText(tree2)).toContain('Tools run · 2 · 4.2s')
    const disc2 = findAll(tree2, (el) => el.type === 'mock-disclosure')[0]
    expect(disc2.props?.__open).toBe(false)

    resetHooks()
    renderRoot(() =>
      ToolCallGroup({
        items: [{ id: 'live-1', name: 'run_tests', status: 'running', startedAt: Date.now() - 500 }],
      }),
    )
    expect(intervalSpy).toHaveBeenCalledTimes(1)
    intervalSpy.mockRestore()
  })

  it('renders localized zh-CN summary for completed tool groups', async () => {
    await i18n.changeLanguage('zh-CN')
    const items: ToolCallItem[] = [
      { id: 't1', name: 'read_file', status: 'completed', durationMs: 2000 },
      { id: 't2', name: 'run_tests', status: 'completed', durationMs: 2200 },
    ]
    const tree = renderRoot(() => ToolCallGroup({ items }))
    expect(collectText(tree)).toContain('执行了 2 个步骤 · 4.2s')
  })

  it('expands JSON args/output on a single focusable <pre> with copy button and invokes Retry on error', async () => {
    const copied: string[] = []
    mockClipboard(async (text) => {
      copied.push(text)
    })
    const onRetry = vi.fn()
    const failedTool: ToolCallItem = {
      id: 'err-1',
      name: 'shell_exec',
      summary: 'pnpm test',
      status: 'error',
      durationMs: 1400,
      args: { cmd: 'pnpm test', retry: false },
      output: { exitCode: 1 },
      error: 'Test suite failed',
    }
    const tree = renderRoot(() => ToolCallCard({ item: failedTool, onRetry }))
    expect(findAll(tree, (el) => el.props?.['data-token'] === 'key').length).toBeGreaterThan(0)
    expect(collectText(tree)).toContain('Test suite failed')
    const scrollContainers = findAll(tree, (el) => el.props?.['data-slot'] === 'code-block-scroll')
    expect(scrollContainers).toHaveLength(3)
    for (const scroller of scrollContainers) {
      expect(scroller.type).toBe('pre')
      expect(scroller.props?.tabIndex).toBe(0)
    }

    const copyArgsBtn = findAll(
      tree,
      (el) => el.type === 'mock-button' && el.props?.['aria-label'] === 'Copy arguments',
    )[0]
    await callHandler(copyArgsBtn, 'onClick')
    expect(copied[0]).toContain('"cmd": "pnpm test"')

    const retryBtn = findAll(
      tree,
      (el) => el.type === 'mock-button' && el.props?.['aria-label'] === 'Retry tool',
    )[0]
    callHandler(retryBtn, 'onClick')
    expect(onRetry).toHaveBeenCalledWith(failedTool)
  })
})

describe('ReasoningBlock', () => {
  it('returns null when reasoning text is empty or whitespace-only', () => {
    expect(renderRoot(() => ReasoningBlock({ text: '' }))).toBeNull()
    expect(renderRoot(() => ReasoningBlock({ text: '   \n\t  ', streaming: true }))).toBeNull()
  })

  it('opens with shimmer while streaming, auto-folds on completion, and localizes headings', async () => {
    const streamingTree = renderRoot(() =>
      ReasoningBlock({ text: 'Checking boundary schema.', streaming: true }),
    )
    const root = findAll(streamingTree, (el) => el.props?.['data-slot'] === 'reasoning-block')[0]
    const heading = findAll(streamingTree, (el) => el.props?.['data-slot'] === 'reasoning-heading')[0]
    const disc = findAll(streamingTree, (el) => el.type === 'mock-disclosure')[0]
    expect(root.props?.['data-state']).toBe('streaming')
    expect(heading.props?.['data-shimmer']).toBe('')
    expect(heading.props?.['data-text']).toBe('Thinking…')
    expect(disc.props?.__open).toBe(true)
    expect(collectText(streamingTree)).toContain('Checking boundary schema.')

    renderRoot(() => ReasoningBlock({ text: 'Checking boundary schema.', streaming: false }))
    const foldedTree = renderRoot(() =>
      ReasoningBlock({ text: 'Checking boundary schema.', streaming: false }),
    )
    const doneRoot = findAll(foldedTree, (el) => el.props?.['data-slot'] === 'reasoning-block')[0]
    const doneHeading = findAll(foldedTree, (el) => el.props?.['data-slot'] === 'reasoning-heading')[0]
    const doneDisc = findAll(foldedTree, (el) => el.type === 'mock-disclosure')[0]
    expect(doneRoot.props?.['data-state']).toBe('done')
    expect(doneHeading.props?.['data-shimmer']).toBeUndefined()
    expect(doneDisc.props?.__open).toBe(false)
    expect(collectText(foldedTree)).toContain('Finished thinking')

    await i18n.changeLanguage('zh-CN')
    resetHooks()
    const zhStreaming = renderRoot(() => ReasoningBlock({ text: '正在检查差异。', streaming: true }))
    expect(collectText(zhStreaming)).toContain('思考中…')
    resetHooks()
    const zhDone = renderRoot(() => ReasoningBlock({ text: '正在检查差异。', streaming: false }))
    expect(collectText(zhDone)).toContain('思考完成')
  })

  it('preserves user toggle state when streaming completes', () => {
    const initial = renderRoot(() => ReasoningBlock({ text: 'Step 1', streaming: true }))
    const disc = findAll(initial, (el) => el.type === 'mock-disclosure')[0]
    callHandler(disc, 'onOpenChange', true)
    renderRoot(() => ReasoningBlock({ text: 'Step 1', streaming: false }))
    const settled = renderRoot(() => ReasoningBlock({ text: 'Step 1', streaming: false }))
    const settledDisc = findAll(settled, (el) => el.type === 'mock-disclosure')[0]
    expect(settledDisc.props?.__open).toBe(true)
  })
})

describe('MessageActions', () => {
  it('surfaces clipboard failure cleanly on MessageActions and wires Retry and Copy link', async () => {
    mockClipboard(async () => {
      throw new Error('denied')
    })
    const onRetry = vi.fn()
    const tree1 = renderRoot(() =>
      MessageActions({ text: 'Hello reply', onRetry, linkUrl: 'https://mikka.test/thread/1' }),
    )
    const copyBtn = findAll(
      tree1,
      (el) => el.type === 'mock-button' && el.props?.['aria-label'] === 'Copy reply',
    )[0]
    const retryBtn = findAll(
      tree1,
      (el) => el.type === 'mock-button' && el.props?.['aria-label'] === 'Retry',
    )[0]
    const linkBtn = findAll(
      tree1,
      (el) => el.type === 'mock-button' && el.props?.['aria-label'] === 'Copy link',
    )[0]
    expect(copyBtn).toBeDefined()
    expect(linkBtn).toBeDefined()
    callHandler(retryBtn, 'onClick')
    expect(onRetry).toHaveBeenCalledTimes(1)

    await callHandler(copyBtn, 'onClick')
    const tree2 = renderRoot(() =>
      MessageActions({ text: 'Hello reply', onRetry, linkUrl: 'https://mikka.test/thread/1' }),
    )
    const root = findAll(tree2, (el) => el.props?.['data-slot'] === 'message-actions')[0]
    expect(root.props?.['data-failed']).toBe('')
    expect(collectText(findAll(tree2, (el) => el.props?.role === 'status')[0])).toBe('Copy failed')
  })

  it('downloads person attachments through the selected server and keeps site downloads native', ({
    onTestFinished,
  }) => {
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    const id = '44444444-4444-4444-8444-444444444444'
    const text = `[mikka-file:${id}:Q1%20report.csv]\n\nReview`
    const render = (allowInteractive = true) =>
      renderRoot(() =>
        MessageRenderer({ name: 'You', item: { from: 'person', text, tools: [] }, allowInteractive }),
      )
    const local = findAll(render(), (el) => el.type === 'a')
    expect(local).toHaveLength(1)
    expect(local[0].props).toMatchObject({ download: true, children: 'Q1 report.csv' })
    expect(local[0].props?.href).toContain(`/chat/attachments/${id}?download`)

    const openConnectedAsset = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal(Symbol.for('mikka.web.server-transport'), {
      getSnapshot: () => ({ account: { server: 'https://other.example/mikka' }, version: 1 }),
      openConnectedAsset,
    })
    const remote = render()
    expect(findAll(remote, (el) => el.type === 'a')).toHaveLength(0)
    const [button] = findAll(remote, (el) => el.type === 'mock-button')
    expect(collectText(button)).toBe('Q1 report.csv')
    callHandler(button, 'onClick')
    expect(openConnectedAsset).toHaveBeenCalledWith(local[0].props?.href, 'download')

    const shared = render(false)
    expect(collectText(shared)).toContain('Q1 report.csv')
    expect(findAll(shared, (el) => el.type === 'a' || el.type === 'mock-button')).toHaveLength(0)
  })

  it('integrates ReasoningBlock, ToolCallGroup, and MessageActions inside MessageRenderer', () => {
    const onRetry = vi.fn()
    const tree = renderRoot(() =>
      MessageRenderer({
        name: 'Mikka',
        onRetry,
        item: {
          from: 'coordinator',
          text: 'All checks passed.',
          modelLabel: 'gpt-5',
          tools: [],
          parts: [
            { type: 'reasoning', text: 'Checked diffs.', state: 'done' },
            {
              type: 'data-tools',
              data: [{ id: 't1', name: 'pnpm_test', status: 'completed', startedAt: '2026-12-28T11:22:33Z' }],
            },
            { type: 'text', text: 'All checks passed.', state: 'done' },
          ],
        },
      }),
    )
    const footer = findAll(tree, (el) => el.props?.['data-slot'] === 'message-footer')[0]
    expect(collectText(footer)).toContain('gpt-5')
    expect(findAll(tree, (el) => el.props?.['data-slot'] === 'message-turn')).toHaveLength(1)
    expect(findAll(tree, (el) => el.props?.['data-slot'] === 'reasoning-block')).toHaveLength(1)
    expect(findAll(tree, (el) => el.props?.['data-slot'] === 'tool-trace')).toHaveLength(1)
    expect(findAll(tree, (el) => el.props?.['data-slot'] === 'message-actions')).toHaveLength(1)
    expect(findAll(tree, (el) => el.props?.['data-slot'] === 'provider-mark')).toHaveLength(0)
    expect(findAll(tree, (el) => el.props?.['data-slot'] === 'message-header')).toHaveLength(0)
  })

  it('takes the speaker mark only from the explicit harness, even if the display name disagrees', () => {
    const item = { from: 'coordinator' as const, text: 'Done.', tools: [] }
    for (const [harness, name, expected] of [
      ['codex', 'Claude Code', 'codex'],
      ['claude_code', 'GPT-5', 'claude_code'],
      ['cursor', 'Codex PRs', 'cursor'],
      ['custom-codex', 'Gemini 2.5 Pro', 'neutral'],
      ['__proto__', 'Cursor', 'neutral'],
    ] as const) {
      const rendered = renderRoot(() =>
        MessageRenderer({ name, brand: harnessBrand(harness), showIdentity: true, item }),
      )
      const marks = findAll(rendered, (el) => el.props?.['data-slot'] === 'provider-mark')
      if (expected === 'neutral') {
        expect(marks).toHaveLength(0)
        continue
      }
      expect(marks).toHaveLength(1)
      expect(marks[0].props?.['data-provider']).toBe(expected)
      expect(marks[0].props?.['aria-hidden']).toBe('true')
      expect(findAll(rendered, (el) => el.props?.['data-slot'] === 'logo')).toHaveLength(0)
    }
    for (const name of ['Foreman', 'Claude Code', 'Codex', 'Anthropic', 'OpenAI GPT-5', 'Google', 'Gemini']) {
      const bot = renderRoot(() => MessageRenderer({ name, item }))
      expect(findAll(bot, (el) => el.props?.['data-slot'] === 'message-header')).toHaveLength(0)
      expect(findAll(bot, (el) => el.props?.['aria-label'] === name)).toHaveLength(1)
      expect(findAll(bot, (el) => el.props?.['data-slot'] === 'provider-mark')).toHaveLength(0)
    }
  })

  it('distinguishes the model vendor, service and harness without matching names or custom IDs', () => {
    const modelId = 'google/gemini-2.5-pro'
    expect(modelBrand({ provider: 'mikka', modelId })).toBe('gemini')
    expect(modelBrand({ provider: 'mikka', modelId: 'moonshotai/kimi-k2' })).toBe('kimi')
    expect(modelBrand({ provider: 'mikka', modelId: 'openai/gpt-5' })).toBe('openai')
    expect(modelBrand({ provider: 'mikka', modelId: 'my-openai/gpt-5' })).toBe('neutral')
    expect(modelBrand({ provider: 'custom', modelId })).toBe('neutral')
    expect(modelBrand({ provider: 'custom', modelId: 'claude_code' })).toBe('neutral')
    expect(modelBrand({ provider: 'custom-codex', modelId: 'openai/gpt-5' })).toBe('neutral')
    expect(modelBrand({ provider: 'constructor', modelId })).toBe('neutral')
    expect(modelBrand({ provider: 'anthropic', modelId: 'claude-opus-4' })).toBe('anthropic')
    expect(
      modelBrand({
        provider: 'claude',
        modelId: 'claude-opus-4',
        route: { source: 'subscription', service: 'claude' },
      }),
    ).toBe('claude')
    expect(
      modelBrand({
        provider: 'codex',
        modelId: 'gpt-5',
        route: { source: 'subscription', service: 'codex' },
      }),
    ).toBe('codex')
    expect(modelBrand({ provider: 'deepseek', modelId })).toBe('deepseek')
  })

  it('uses distinct, local, decorative SVG artwork for every supported brand', () => {
    const files = new Set<string>()
    for (const brand of [
      'codex',
      'claude_code',
      'claude',
      'anthropic',
      'cursor',
      'openai',
      'gemini',
      'google',
      'deepseek',
      'kimi',
      'github',
      'slack',
      'linear',
      'notion',
      'gmail',
    ] as const) {
      const tree = renderRoot(() => AgentBrandMark({ brand }))
      const images = findAll(tree, (el) => el.type === 'img')
      expect(images).toHaveLength(1)
      const props = images[0].props
      expect(props?.alt).toBe('')
      expect(props?.src).toMatch(/\/marks\/[a-z_-]+\.svg/)
      files.add(String(props?.src))
    }
    expect(files.size).toBe(15)
  })
})

describe('DecisionCard', () => {
  const questions: DecisionPrompt[] = [
    {
      id: 'q1',
      title: 'Choose API response shape',
      prompt: 'Pick the pagination style for the new Threads endpoint.',
      kind: 'option',
      options: [
        {
          id: 'cursor',
          label: 'Cursor pagination',
          description: 'Stable under concurrent inserts',
          recommended: true,
          pros: ['No skipped rows'],
          cons: ['No direct jump to page N'],
        },
        { id: 'offset', label: 'Offset pagination', description: 'Simple page numbers' },
      ],
    },
    {
      id: 'q2',
      title: 'Confirm PR handoff target',
      prompt: 'Ready to open PR against main?',
      kind: 'handoff',
      options: [{ id: 'open-pr', label: 'Open draft PR', recommended: true }],
    },
  ]

  it('renders 1 of N pager, numbered Kbd options, Recommended pill, pros/cons, Later collapse, and custom reply', () => {
    const onSelectOption = vi.fn()
    const onSubmitCustomReply = vi.fn()
    const onDefer = vi.fn()
    const props = { questions, onSelectOption, onSubmitCustomReply, onDefer }

    const tree1 = renderRoot(() => DecisionCard(props))
    expect(collectText(findAll(tree1, (el) => el.props?.['data-slot'] === 'decision-pager-count')[0])).toBe(
      '1 of 2',
    )
    expect(collectText(findAll(tree1, (el) => el.props?.['data-slot'] === 'decision-recommended')[0])).toBe(
      'Recommended',
    )
    expect(findAll(tree1, (el) => el.props?.['data-slot'] === 'decision-pros-cons')).toHaveLength(1)
    expect(findAll(tree1, (el) => el.type === 'mock-kbd').length).toBeGreaterThanOrEqual(4)
    expect(collectText(tree1)).not.toMatch(/Allow tool|Deny tool|permission/i)

    const optButtons = findAll(
      tree1,
      (el) => el.type === 'mock-button' && el.props?.['aria-keyshortcuts'] === '1',
    )
    callHandler(optButtons[0], 'onClick')
    expect(onSelectOption).toHaveBeenCalledWith(questions[0], questions[0].options[0])

    const input = findAll(tree1, (el) => el.type === 'mock-input')[0]
    callHandler(input, 'onChange', { currentTarget: { value: '  Use keyset cursor  ' } })
    const treeWithDraft = renderRoot(() => DecisionCard(props))
    const form = findAll(treeWithDraft, (el) => el.props?.['data-slot'] === 'decision-custom-form')[0]
    callHandler(form, 'onSubmit', { preventDefault: () => {} })
    expect(onSubmitCustomReply).toHaveBeenCalledWith(questions[0], 'Use keyset cursor')

    const nextBtn = findAll(
      treeWithDraft,
      (el) => el.type === 'mock-button' && el.props?.['aria-label'] === 'Next question',
    )[0]
    callHandler(nextBtn, 'onClick')
    const treePage2 = renderRoot(() => DecisionCard(props))
    expect(
      collectText(findAll(treePage2, (el) => el.props?.['data-slot'] === 'decision-pager-count')[0]),
    ).toBe('2 of 2')
    expect(collectText(treePage2)).toContain('Confirm PR handoff target')

    const laterBtn = findAll(
      treePage2,
      (el) => el.type === 'mock-button' && collectText(el).includes('Later'),
    )[0]
    callHandler(laterBtn, 'onClick')
    expect(onDefer).toHaveBeenCalledWith(questions[1])

    const collapsedTree = renderRoot(() => DecisionCard(props))
    const collapsedRoot = findAll(collapsedTree, (el) => el.props?.['data-slot'] === 'decision-card')[0]
    expect(collapsedRoot.props?.['data-collapsed']).toBe('')
    expect(collectText(collapsedTree)).toContain('2 decisions waiting')
    const resumeBtn = findAll(
      collapsedTree,
      (el) => el.type === 'mock-button' && collectText(el).includes('Resume'),
    )[0]
    callHandler(resumeBtn, 'onClick')
    const resumedTree = renderRoot(() => DecisionCard(props))
    expect(findAll(resumedTree, (el) => el.props?.['data-slot'] === 'decision-options')).toHaveLength(1)
  })

  it('resets customDraft on question change and resets internalCollapsed when new questions arrive after empty', () => {
    const onSelectOption = vi.fn()
    const onSubmitCustomReply = vi.fn()
    const tree1 = renderRoot(() =>
      DecisionCard({ questions: [questions[0]], onSelectOption, onSubmitCustomReply }),
    )
    const input1 = findAll(tree1, (el) => el.type === 'mock-input')[0]
    callHandler(input1, 'onChange', { currentTarget: { value: 'Unfinished draft' } })
    const withDraft = renderRoot(() =>
      DecisionCard({ questions: [questions[0]], onSelectOption, onSubmitCustomReply }),
    )
    expect(findAll(withDraft, (el) => el.type === 'mock-input')[0].props?.value).toBe('Unfinished draft')

    const switched = renderRoot(() =>
      DecisionCard({ questions: [questions[1]], onSelectOption, onSubmitCustomReply }),
    )
    expect(findAll(switched, (el) => el.type === 'mock-input')[0].props?.value).toBe('')

    const laterBtn = findAll(
      switched,
      (el) => el.type === 'mock-button' && collectText(el).includes('Later'),
    )[0]
    callHandler(laterBtn, 'onClick')
    const collapsed = renderRoot(() =>
      DecisionCard({ questions: [questions[1]], onSelectOption, onSubmitCustomReply }),
    )
    expect(
      findAll(collapsed, (el) => el.props?.['data-slot'] === 'decision-card')[0].props?.['data-collapsed'],
    ).toBe('')
    expect(renderRoot(() => DecisionCard({ questions: [], onSelectOption, onSubmitCustomReply }))).toBeNull()

    const reappeared = renderRoot(() =>
      DecisionCard({ questions: [questions[0]], onSelectOption, onSubmitCustomReply }),
    )
    const root = findAll(reappeared, (el) => el.props?.['data-slot'] === 'decision-card')[0]
    expect(root.props?.['data-collapsed']).toBeUndefined()
    expect(findAll(reappeared, (el) => el.props?.['data-slot'] === 'decision-options')).toHaveLength(1)
  })

  it('guards global keydown against open dialogs, shortcut recording, outside-input Escape, and non-Element targets', () => {
    class MockElement {
      editable: boolean
      isContentEditable = false
      constructor(editable = false) {
        this.editable = editable
      }
      closest() {
        return this.editable ? this : null
      }
    }
    const prevElement = globalThis.Element
    const prevDocument = globalThis.document
    let openOverlay = false
    let recordingShortcut = false
    const insideInput = new MockElement(true)
    const outsideInput = new MockElement(true)
    Object.defineProperty(globalThis, 'Element', { configurable: true, value: MockElement })
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: {
        documentElement: {
          get dataset() {
            return { recordingShortcut: recordingShortcut ? 'true' : undefined }
          },
        },
        querySelector: () => (openOverlay ? {} : null),
      },
    })

    try {
      const onSelectOption = vi.fn()
      const onDefer = vi.fn()
      const tree = renderRoot(() => DecisionCard({ questions, onSelectOption, onDefer }))
      const cardRoot = findAll(tree, (el) => el.props?.['data-slot'] === 'decision-card')[0]
      const containerRef = cardRoot.props?.ref as { current: unknown }
      containerRef.current = { contains: (node: unknown) => node === insideInput }

      const fire = (key: string, target: unknown) => {
        const event = new Event('keydown', { cancelable: true })
        Object.defineProperty(event, 'key', { value: key })
        Object.defineProperty(event, 'target', { value: target })
        window.dispatchEvent(event)
      }

      openOverlay = true
      fire('1', null)
      fire('Escape', insideInput)
      expect(onSelectOption).not.toHaveBeenCalled()
      expect(onDefer).not.toHaveBeenCalled()
      openOverlay = false

      recordingShortcut = true
      fire('1', null)
      expect(onSelectOption).not.toHaveBeenCalled()
      recordingShortcut = false

      fire('Escape', outsideInput)
      expect(onDefer).not.toHaveBeenCalled()

      fire('1', window)
      expect(onSelectOption).not.toHaveBeenCalled()

      fire('Escape', insideInput)
      expect(onDefer).toHaveBeenCalledWith(questions[0])
    } finally {
      Object.defineProperty(globalThis, 'Element', { configurable: true, value: prevElement })
      Object.defineProperty(globalThis, 'document', { configurable: true, value: prevDocument })
    }
  })

  it('resolves keyboard shortcuts safely and adapts FactoryPendingQuestion via toDecisionPrompt', () => {
    expect(clampDecisionIndex(-2, 3)).toBe(0)
    expect(clampDecisionIndex(9, 3)).toBe(2)
    for (const key of ['2', '[', ']', 'Escape']) {
      expect(resolveDecisionShortcut({ key }, false, 3, 2, false)).toBeNull()
    }
    expect(resolveDecisionShortcut({ key: '2' }, false, 3, 2, true)).toEqual({
      type: 'select',
      optionIndex: 1,
    })
    expect(resolveDecisionShortcut({ key: '5' }, false, 2, 2, true)).toBeNull()
    expect(resolveDecisionShortcut({ key: '1' }, true, 3, 2, true)).toBeNull()
    expect(resolveDecisionShortcut({ key: 'Escape' }, true, 3, 2, false)).toBeNull()
    expect(resolveDecisionShortcut({ key: 'Escape' }, true, 3, 2, true)).toEqual({ type: 'defer' })
    expect(resolveDecisionShortcut({ key: '[' }, false, 3, 2, true)).toEqual({ type: 'prev' })
    expect(resolveDecisionShortcut({ key: ']' }, false, 3, 2, true)).toEqual({ type: 'next' })
    expect(resolveDecisionShortcut({ key: '1', metaKey: true }, false, 3, 2, true)).toBeNull()
    expect(resolveDecisionShortcut({ key: '1', isComposing: true }, false, 3, 2, true)).toBeNull()
    expect(resolveDecisionShortcut({ key: '1', repeat: true }, false, 3, 2, true)).toBeNull()

    const factoryQuestion = {
      questionId: 'q-factory-1',
      taskId: 'task-1',
      runId: 'run-1',
      status: 'waiting_user',
      type: 'decision',
      originalText: 'Choose target',
      question: 'Which deployment environment?',
      header: 'Target environment',
      options: [{ label: 'Staging', description: 'Verify before release', value: 'staging' }],
      multiSelect: false,
      reference: {
        questionId: 'q-factory-1',
        questionRevision: 1,
        binding: { taskId: 'task-1', issueId: 'i-1', attemptId: 'a-1', revision: 1, candidateId: null },
        originRunId: 'run-1',
        originSessionId: 'sess-1',
      },
    } satisfies FactoryPendingQuestion
    const option = { ...factoryQuestion.options[0], recommended: true, pros: ['Fast'], cons: ['Cost'] }
    expect(toDecisionPrompt({ ...factoryQuestion, options: [option] }).options[0]).toMatchObject({
      recommended: true,
      pros: ['Fast'],
      cons: ['Cost'],
    })
    expect(toDecisionPrompt(factoryQuestion)).toEqual({
      id: 'q-factory-1',
      multiSelect: false,
      title: 'Target environment',
      prompt: 'Which deployment environment?',
      kind: 'option',
      options: [{ id: 'staging', label: 'Staging', description: 'Verify before release' }],
      allowCustomReply: true,
    })
  })

  it('allows multiple choices without a default, accidental sends on focus, or stale text', () => {
    const onSelectOption = vi.fn()
    const onSubmitCustomReply = vi.fn()
    const question = { ...questions[0], multiSelect: true }
    const render = () =>
      renderRoot(() => DecisionCard({ questions: [question], onSelectOption, onSubmitCustomReply }))
    const options = () =>
      findAll(
        render(),
        (el) =>
          el.type === 'mock-button' &&
          Boolean(el.props?.['aria-keyshortcuts']) &&
          el.props?.['aria-keyshortcuts'] !== 'Escape',
      )
    const selected = () => options().map((el) => el.props?.['aria-pressed'])
    const send = () =>
      callHandler(
        findAll(render(), (el) => el.props?.['data-slot'] === 'decision-custom-form')[0],
        'onSubmit',
        { preventDefault: () => {} },
      )
    expect(selected()).toEqual([false, false])
    send()
    callHandler(options()[0], 'onKeyDown', { key: 'ArrowDown', preventDefault: () => {} })
    expect(selected()).toEqual([false, false])
    callHandler(options()[1], 'onClick', {})
    callHandler(options()[0], 'onClick', {})
    expect(selected()).toEqual([true, true])
    callHandler(options()[0], 'onClick', {})
    expect(selected()).toEqual([false, true])
    callHandler(options()[0], 'onClick', {})
    expect(onSelectOption).not.toHaveBeenCalled()
    expect(onSubmitCustomReply).not.toHaveBeenCalled()
    send()
    expect(onSubmitCustomReply).toHaveBeenCalledWith(question, 'Cursor pagination\nOffset pagination')
    const input = findAll(render(), (el) => el.type === 'mock-input')[0]
    callHandler(input, 'onChange', { currentTarget: { value: 'Other answer' } })
    expect(selected()).toEqual([false, false])
    send()
    expect(onSubmitCustomReply).toHaveBeenLastCalledWith(question, 'Other answer')
  })

  it('defaults highlight to recommended option with smooth pros/cons reveal, roves with arrows, and sends selected option from single-row footer', () => {
    const onSelectOption = vi.fn()
    const onSubmitCustomReply = vi.fn()
    const props = { questions, onSelectOption, onSubmitCustomReply }

    const tree1 = renderRoot(() => DecisionCard(props))
    const optionWrappers = findAll(tree1, (el) => el.props?.['data-slot'] === 'decision-option')
    expect(optionWrappers[0].props?.['data-selected']).toBe('')
    expect(optionWrappers[1].props?.['data-selected']).toBeUndefined()
    const prosCons = findAll(tree1, (el) => el.props?.['data-slot'] === 'decision-pros-cons')[0]
    expect(prosCons.props?.['data-open']).toBe('')

    const firstBtn = findAll(
      tree1,
      (el) => el.type === 'mock-button' && el.props?.['aria-keyshortcuts'] === '1',
    )[0]
    callHandler(firstBtn, 'onKeyDown', { key: 'ArrowDown', preventDefault: () => {} })

    const tree2 = renderRoot(() => DecisionCard(props))
    const movedWrappers = findAll(tree2, (el) => el.props?.['data-slot'] === 'decision-option')
    expect(movedWrappers[0].props?.['data-selected']).toBeUndefined()
    expect(movedWrappers[1].props?.['data-selected']).toBe('')

    const form = findAll(tree2, (el) => el.props?.['data-slot'] === 'decision-custom-form')[0]
    callHandler(form, 'onSubmit', { preventDefault: () => {} })
    expect(onSelectOption).toHaveBeenCalledWith(questions[0], questions[0].options[1])
    expect(onSubmitCustomReply).not.toHaveBeenCalled()

    // Whitespace-only custom draft disables Send and does not fall back to submitting the selected option.
    const input = findAll(tree2, (el) => el.type === 'mock-input')[0]
    callHandler(input, 'onChange', { currentTarget: { value: '   ' } })
    const treeWhitespace = renderRoot(() => DecisionCard(props))
    const sendBtn = findAll(
      treeWhitespace,
      (el) => el.type === 'mock-button' && el.props?.type === 'submit',
    )[0]
    expect(sendBtn.props?.disabled).toBe(true)
    const wsForm = findAll(treeWhitespace, (el) => el.props?.['data-slot'] === 'decision-custom-form')[0]
    callHandler(wsForm, 'onSubmit', { preventDefault: () => {} })
    expect(onSelectOption).toHaveBeenCalledTimes(1)
    expect(onSubmitCustomReply).not.toHaveBeenCalled()

    // A number pressed outside this card cannot replace the current draft.
    const keyEvent = new Event('keydown', { cancelable: true })
    Object.defineProperty(keyEvent, 'key', { value: '1' })
    Object.defineProperty(keyEvent, 'target', { value: window })
    window.dispatchEvent(keyEvent)
    const treeAfterKey = renderRoot(() => DecisionCard(props))
    const syncedWrappers = findAll(treeAfterKey, (el) => el.props?.['data-slot'] === 'decision-option')
    expect(keyEvent.defaultPrevented).toBe(false)
    expect(syncedWrappers[0].props?.['data-selected']).toBeUndefined()
    expect(syncedWrappers[1].props?.['data-selected']).toBeUndefined()
    expect(findAll(treeAfterKey, (el) => el.type === 'mock-input')[0].props?.value).toBe('   ')
    expect(onSelectOption).toHaveBeenCalledTimes(1)
    expect(onSelectOption).toHaveBeenLastCalledWith(questions[0], questions[0].options[1])
  })
})

describe('AgentSteeringBar', () => {
  it('allows copying an unconfirmed message without changing its delivery', () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    mockClipboard(writeText)
    const items = [
      { id: 'a', text: 'Queued', status: 'queued', moveDownToken: 'b' },
      { id: 'b', text: 'Compact', status: 'queued', canSendNow: false, moveUpToken: 'a' },
      { id: 'c', text: 'On its way', status: 'delivering', canSendNow: true },
      {
        id: 'd',
        text: '[mikka-file:11111111-1111-4111-8111-111111111111:notes.txt]\n\nStopped',
        status: 'failed',
        canSendNow: true,
        moveUpToken: 'c',
        moveDownToken: 'e',
      },
      { id: 'e', text: '[mikka-file:11111111-1111-4111-8111-111111111111:only.txt]', status: 'failed' },
    ] as const
    const props = {
      items,
      onMove: vi.fn(),
      onEdit: vi.fn(),
      onCancel: vi.fn(),
      onSteerNow: vi.fn(),
      onClearAll: vi.fn(),
    }
    const tree = renderRoot(() => AgentSteeringBar(props))
    expect(collectText(tree)).toContain('Sending…')
    const warning = findAll(tree, (el) => el.props?.['aria-label'] === 'Delivery not confirmed')
    expect(warning).toHaveLength(2)
    expect(warning[0].props?.title).toBe('Delivery not confirmed')
    expect(writeText).not.toHaveBeenCalled()
    const copyBtns = findAll(tree, (el) => el.props?.['aria-label'] === 'Copy message')
    expect(copyBtns).toHaveLength(2)
    callHandler(copyBtns[0], 'onClick')
    expect(writeText).toHaveBeenCalledWith('Stopped')
    callHandler(copyBtns[1], 'onClick')
    expect(writeText).toHaveBeenLastCalledWith('[mikka-file:11111111-1111-4111-8111-111111111111:only.txt]')
    expect(props.onMove).not.toHaveBeenCalled()
    expect(props.onEdit).not.toHaveBeenCalled()
    expect(props.onSteerNow).not.toHaveBeenCalled()
    expect(props.onCancel).not.toHaveBeenCalled()
    expect(collectText(tree)).not.toContain('Steer now')
    expect(collectText(tree)).not.toContain('Clear all')
    expect(findAll(tree, (el) => el.type === 'mock-dropdown')).toHaveLength(2)
    expect(findAll(tree, (el) => el.props?.['aria-label'] === 'Edit queued message')).toHaveLength(2)
    const cancel = findAll(tree, (el) => el.props?.['aria-label'] === 'Cancel queued message')
    expect(cancel).toHaveLength(2)
    callHandler(cancel[1], 'onClick')
    expect(props.onCancel).toHaveBeenCalledWith('b')
  })

  it('returns null when empty and renders queued chips with Steer now, Cancel, and Clear all actions', async () => {
    const onSteerNow = vi.fn()
    const onCancel = vi.fn()
    const onClearAll = vi.fn()

    expect(renderRoot(() => AgentSteeringBar({ items: [], onSteerNow, onCancel }))).toBeNull()

    const items = [
      { id: 's1', text: 'Keep existing API contract', status: 'queued', canSendNow: true },
      { id: 's2', text: 'Skip snapshot updates', status: 'queued', canSendNow: true, steering: true },
    ] as const
    const tree = renderRoot(() => AgentSteeringBar({ items, onSteerNow, onCancel, onClearAll }))
    expect(collectText(tree)).toContain('Queued for next step')
    expect(findAll(tree, (el) => el.props?.['data-slot'] === 'steering-chip')).toHaveLength(2)
    expect(collectText(tree)).toContain('Steering…')

    const steerBtn = findAll(
      tree,
      (el) => el.type === 'mock-button' && collectText(el).includes('Steer now'),
    )[0]
    callHandler(steerBtn, 'onClick')
    expect(onSteerNow).toHaveBeenCalledWith('s1')

    const cancelBtns = findAll(
      tree,
      (el) => el.type === 'mock-button' && el.props?.['aria-label'] === 'Cancel queued message',
    )
    expect(cancelBtns[0].props?.disabled).toBe(false)
    expect(cancelBtns[1].props?.disabled).toBe(true)
    callHandler(cancelBtns[0], 'onClick')
    expect(onCancel).toHaveBeenCalledWith('s1')

    const clearBtn = findAll(
      tree,
      (el) => el.type === 'mock-button' && collectText(el).includes('Clear all'),
    )[0]
    callHandler(clearBtn, 'onClick')
    expect(onClearAll).toHaveBeenCalledTimes(1)

    await i18n.changeLanguage('zh-CN')
    resetHooks()
    const zhTree = renderRoot(() => AgentSteeringBar({ items: [items[0]], onSteerNow, onCancel }))
    expect(collectText(zhTree)).toContain('已排队，将在下一步生效')
    expect(collectText(zhTree)).toContain('立即引导')
  })
})
