import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Detail } from '@mikka/client'
import { Disclosure, SegmentedControl } from '@mikka/ui'
import {
  DiffViewPresentation,
  extractStandaloneDiffChunks,
  extractThreadDiffs,
  formatUptime,
  observeDiffView,
  parseUnifiedDiff,
  readDocumentDiffView,
  splitTextAndDiffs,
  threadFileStatusLabel,
  threadMachineStateLabel,
  toSplitDiffRows,
} from './ContextPanel'

const SAMPLE_DIFF = [
  'diff --git a/packages/client/src/timeout.ts b/packages/client/src/timeout.ts',
  '--- a/packages/client/src/timeout.ts',
  '+++ a/packages/client/src/timeout.ts',
  '@@ -10,4 +10,5 @@ export function createTimeout() {',
  ' const retries = 3',
  '-const timeout = 5000',
  '+const timeout = 30000',
  '+const jitter = 250',
  ' return { retries, timeout }',
].join('\n')

function makeDetailWithChunks(chunks: Detail['chunks']): Detail {
  const id = crypto.randomUUID()
  return {
    thread: {
      id,
      threadId: id,
      latestRunId: id,
      prompt: '把请求超时调整到 30 秒',
      status: 'succeeded',
      stopping: false,
      ownedByCurrentUser: true,
      replyAvailable: true,
      detail: { name: '调整超时配置' },
    },
    chunks,
    chunksAppend: false,
    chunkCursor: null,
    messages: [],
    historyPage: { chain: id, before: null, count: chunks.length, latest: null, append: false },
  }
}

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
  if (el.type === Disclosure) {
    visit(el)
    if (el.props?.trigger !== undefined) walkTree(el.props.trigger, visit)
    if (el.props?.children !== undefined) walkTree(el.props.children, visit)
    return
  }
  if (el.type === SegmentedControl) {
    visit(el)
    return
  }
  if (typeof el.type === 'function') {
    walkTree((el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {}), visit)
    return
  }
  if (typeof el.type === 'string') {
    visit(el)
    if (el.props?.children !== undefined) walkTree(el.props.children, visit)
  }
}

function collectText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (!node || typeof node !== 'object') return ''
  if (Array.isArray(node)) return node.map(collectText).join('')
  const el = node as ElementNode
  if (el.type === Disclosure) {
    return collectText(el.props?.trigger) + collectText(el.props?.children)
  }
  if (el.type === SegmentedControl) {
    const options = Array.isArray(el.props?.options)
      ? (el.props.options as { label?: string }[]).map((o) => o.label ?? '').join(' ')
      : ''
    return options
  }
  if (typeof el.type === 'function') {
    return collectText((el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {}))
  }
  return collectText(el.props?.children)
}

const originalMutationObserver = globalThis.MutationObserver

afterEach(() => {
  globalThis.MutationObserver = originalMutationObserver
})

describe('unified and split diff parsing', () => {
  it('parses unified diff hunks with accurate paths, line numbers, and stats', () => {
    const files = parseUnifiedDiff(SAMPLE_DIFF)
    expect(files).toHaveLength(1)
    expect(files[0].path).toBe('packages/client/src/timeout.ts')
    expect(files[0].additions).toBe(2)
    expect(files[0].deletions).toBe(1)
    expect(files[0].hunks).toHaveLength(1)
    expect(files[0].hunks[0].lines).toEqual([
      { kind: 'context', text: 'const retries = 3', oldLine: 10, newLine: 10 },
      { kind: 'remove', text: 'const timeout = 5000', oldLine: 11 },
      { kind: 'add', text: 'const timeout = 30000', newLine: 11 },
      { kind: 'add', text: 'const jitter = 250', newLine: 12 },
      { kind: 'context', text: 'return { retries, timeout }', oldLine: 12, newLine: 13 },
    ])
  })

  it('pairs contiguous removals and additions side-by-side in split rows', () => {
    const [file] = parseUnifiedDiff(SAMPLE_DIFF)
    const rows = toSplitDiffRows(file.hunks[0].lines)
    expect(rows).toHaveLength(4)
    expect(rows[0].left?.kind).toBe('context')
    expect(rows[0].right?.kind).toBe('context')
    expect(rows[1].left).toMatchObject({ kind: 'remove', text: 'const timeout = 5000', oldLine: 11 })
    expect(rows[1].right).toMatchObject({ kind: 'add', text: 'const timeout = 30000', newLine: 11 })
    expect(rows[2].left).toBeNull()
    expect(rows[2].right).toMatchObject({ kind: 'add', text: 'const jitter = 250', newLine: 12 })
    expect(rows[3].left?.oldLine).toBe(12)
    expect(rows[3].right?.newLine).toBe(13)
  })

  it('extracts fenced diff blocks and standalone diff chunks without fabricating diffs for plain threads', () => {
    const md = '已完成超时更新：\n\n```diff\n' + SAMPLE_DIFF + '\n```\n\n请审阅。'
    const split = splitTextAndDiffs(md)
    expect(split.prose).toBe('已完成超时更新：\n\n请审阅。')
    expect(split.diffs).toHaveLength(1)
    expect(split.diffs[0].path).toBe('packages/client/src/timeout.ts')

    const withFenced = makeDetailWithChunks([
      { at: '2026-12-25T00:00:01Z', chunk: { type: 'text-delta', delta: md } },
    ])
    expect(extractThreadDiffs(withFenced)).toHaveLength(1)

    const withStandalone = makeDetailWithChunks([
      { at: '2026-12-25T00:00:02Z', chunk: { type: 'diff', text: SAMPLE_DIFF } },
    ])
    expect(extractStandaloneDiffChunks(withStandalone)).toHaveLength(1)
    expect(extractThreadDiffs(withStandalone)).toHaveLength(1)

    const plain = makeDetailWithChunks([
      { at: '2026-12-25T00:00:03Z', chunk: { type: 'text', text: '这是普通问答回复，没有代码变更。' } },
    ])
    expect(extractThreadDiffs(plain)).toEqual([])
  })
})

describe('DiffViewPresentation layout rendering, inline toggle, and semantic tokens', () => {
  it('renders single-column unified hunks with Disclosure, SegmentedControl, and semantic diff tokens', () => {
    const files = parseUnifiedDiff(SAMPLE_DIFF)
    const onLayoutChange = vi.fn()
    const tree = DiffViewPresentation({ files, layout: 'unified', onLayoutChange })
    const elements: ElementNode[] = []
    walkTree(tree, (el) => elements.push(el))

    const viewer = elements.find((el) => el.props?.['data-slot'] === 'diff-viewer')
    expect(viewer?.props?.['data-diff-layout']).toBe('unified')
    expect(String(viewer?.props?.className ?? '')).toContain('@container')
    expect(elements.some((el) => el.props?.['data-diff-hunk'] === 'unified')).toBe(true)
    expect(elements.some((el) => el.props?.['data-diff-hunk'] === 'split')).toBe(false)
    expect(elements.some((el) => el.props?.['data-diff-side'] !== undefined)).toBe(false)

    // Inline Unified <-> Split SegmentedControl toggle
    const control = elements.find((el) => el.type === SegmentedControl)
    expect(control?.props?.value).toBe('unified')
    expect(control?.props?.options).toEqual([
      { value: 'unified', label: '统一视图' },
      { value: 'split', label: '分栏对比' },
    ])
    const onValueChange = control?.props?.onValueChange as ((next: string) => void) | undefined
    onValueChange?.('split')
    expect(onLayoutChange).toHaveBeenCalledWith('split')

    // Per-file collapsible Disclosure defaults open
    const disclosure = elements.find((el) => el.type === Disclosure)
    expect(disclosure?.props?.defaultOpen).toBe(true)

    // Semantic diff line tokens, top-aligned gutters, horizontal scroll region, and zero break-all shredding
    const addLines = elements.filter((el) => el.props?.['data-diff-line'] === 'add')
    const removeLines = elements.filter((el) => el.props?.['data-diff-line'] === 'remove')
    const codeNodes = elements.filter((el) => el.type === 'code')
    expect(addLines.length).toBeGreaterThan(0)
    expect(removeLines.length).toBeGreaterThan(0)
    expect(
      addLines.every(
        (line) =>
          String(line.props?.className ?? '').includes('bg-diff-add-bg') &&
          String(line.props?.className ?? '').includes('text-diff-add-fg') &&
          String(line.props?.className ?? '').includes('items-start'),
      ),
    ).toBe(true)
    expect(
      removeLines.every(
        (line) =>
          String(line.props?.className ?? '').includes('bg-diff-remove-bg') &&
          String(line.props?.className ?? '').includes('text-diff-remove-fg') &&
          String(line.props?.className ?? '').includes('items-start'),
      ),
    ).toBe(true)
    expect(codeNodes.every((node) => !String(node.props?.className ?? '').includes('break-all'))).toBe(true)
    expect(elements.some((el) => el.props?.role === 'region' && el.props?.tabIndex === 0)).toBe(true)

    const text = collectText(tree)
    expect(text).toContain('统一视图')
    expect(text).toContain('packages/client/src/timeout.ts')
    expect(text).toContain('+2 -1')
    expect(text).toContain('- const timeout = 5000')
    expect(text).toContain('+ const timeout = 30000')
  })

  it('renders two-column side-by-side split hunks with semantic tokens and switches back to unified', () => {
    const files = parseUnifiedDiff(SAMPLE_DIFF)
    const onLayoutChange = vi.fn()
    const tree = DiffViewPresentation({ files, layout: 'split', onLayoutChange })
    const elements: ElementNode[] = []
    walkTree(tree, (el) => elements.push(el))

    const viewer = elements.find((el) => el.props?.['data-slot'] === 'diff-viewer')
    expect(viewer?.props?.['data-diff-layout']).toBe('split')
    expect(String(viewer?.props?.className ?? '')).toContain('@container')
    expect(elements.some((el) => el.props?.['data-diff-hunk'] === 'split')).toBe(true)
    expect(elements.some((el) => el.props?.['data-diff-hunk'] === 'unified')).toBe(false)

    const control = elements.find((el) => el.type === SegmentedControl)
    expect(control?.props?.value).toBe('split')
    const onValueChange = control?.props?.onValueChange as ((next: string) => void) | undefined
    onValueChange?.('unified')
    expect(onLayoutChange).toHaveBeenCalledWith('unified')

    const splitRows = elements.filter((el) => el.props?.['data-diff-split-row'] === 'true')
    expect(splitRows).toHaveLength(4)
    expect(splitRows.every((row) => String(row.props?.className ?? '').includes('@md:grid-cols-2'))).toBe(
      true,
    )

    const beforeCells = elements.filter((el) => el.props?.['data-diff-side'] === 'before')
    const afterCells = elements.filter((el) => el.props?.['data-diff-side'] === 'after')
    expect(beforeCells).toHaveLength(4)
    expect(afterCells).toHaveLength(4)
    expect(beforeCells[1].props?.['data-diff-line']).toBe('remove')
    expect(String(beforeCells[1].props?.className ?? '')).toContain('bg-diff-remove-bg')
    expect(String(beforeCells[1].props?.className ?? '')).toContain('text-diff-remove-fg')
    expect(String(beforeCells[1].props?.className ?? '')).toContain('items-start')
    expect(beforeCells[2].props?.['data-diff-line']).toBe('empty')
    expect(afterCells[2].props?.['data-diff-line']).toBe('add')
    expect(String(afterCells[2].props?.className ?? '')).toContain('bg-diff-add-bg')
    expect(String(afterCells[2].props?.className ?? '')).toContain('text-diff-add-fg')
    expect(String(afterCells[2].props?.className ?? '')).toContain('items-start')
    const splitCodeNodes = elements.filter((el) => el.type === 'code')
    expect(splitCodeNodes.every((node) => !String(node.props?.className ?? '').includes('break-all'))).toBe(
      true,
    )

    const text = collectText(tree)
    expect(text).toContain('分栏对比')
    expect(text).toContain('变更前')
    expect(text).toContain('变更后')
  })
})

describe('ContextPanel inspector formatting helpers', () => {
  it('formats uptime durations, thread file statuses, and machine states in Chinese', () => {
    expect(formatUptime(0)).toBe('0 秒')
    expect(formatUptime(45)).toBe('45 秒')
    expect(formatUptime(180)).toBe('3 分钟')
    expect(formatUptime(3660)).toBe('1 小时 1 分钟')

    expect(threadFileStatusLabel('added')).toBe('新增')
    expect(threadFileStatusLabel('modified')).toBe('修改')
    expect(threadFileStatusLabel('deleted')).toBe('删除')
    expect(threadFileStatusLabel('renamed')).toBe('重命名')
    expect(threadFileStatusLabel('untracked')).toBe('未跟踪')

    expect(threadMachineStateLabel('running')).toBe('运行中')
    expect(threadMachineStateLabel('paused')).toBe('已暂停')
    expect(threadMachineStateLabel('ended')).toBe('已结束')
    expect(threadMachineStateLabel('error')).toBe('异常')
  })
})

describe('MutationObserver data-diff-view reactivity', () => {
  it('reads dataset.diffView safely and defaults invalid or missing values to unified', () => {
    expect(readDocumentDiffView(null)).toBe('unified')
    expect(readDocumentDiffView({ dataset: {} })).toBe('unified')
    expect(readDocumentDiffView({ dataset: { diffView: 'split' } })).toBe('split')
    expect(readDocumentDiffView({ dataset: { diffView: 'unified' } })).toBe('unified')
    expect(readDocumentDiffView({ dataset: { diffView: 'invalid' } })).toBe('unified')
  })

  it('observes documentElement data-diff-view mutations and disconnects cleanly', () => {
    let observedTarget: unknown = null
    let observedOptions: MutationObserverInit | undefined
    const driver: { trigger?: () => void } = {}
    let disconnected = false

    class FakeMutationObserver {
      callback: MutationCallback
      constructor(callback: MutationCallback) {
        this.callback = callback
      }
      observe(target: Node, options?: MutationObserverInit) {
        observedTarget = target
        observedOptions = options
        driver.trigger = () => this.callback([], this as unknown as MutationObserver)
      }
      disconnect() {
        disconnected = true
      }
      takeRecords() {
        return []
      }
    }

    globalThis.MutationObserver = FakeMutationObserver as unknown as typeof MutationObserver
    const fakeRoot = { dataset: { diffView: 'unified' } } as unknown as HTMLElement
    const seen: string[] = []

    const stop = observeDiffView((next) => seen.push(next), fakeRoot)
    expect(observedTarget).toBe(fakeRoot)
    expect(observedOptions).toEqual({ attributes: true, attributeFilter: ['data-diff-view'] })
    expect(seen).toEqual(['unified'])

    fakeRoot.dataset.diffView = 'split'
    driver.trigger?.()
    expect(seen).toEqual(['unified', 'split'])

    fakeRoot.dataset.diffView = 'unified'
    driver.trigger?.()
    expect(seen).toEqual(['unified', 'split', 'unified'])

    stop()
    expect(disconnected).toBe(true)
  })
})
