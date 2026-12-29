import { i18n } from '@mikka/i18n'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isSafeGitHubFileUrl, type ChangedFile, type Detail, type ThreadGitStatus } from '@mikka/client'
import { Disclosure, SegmentedControl } from '@mikka/ui'

// These tests invoke components directly outside a React renderer.
vi.mock('react-i18next', () => ({
  useTranslation: (ns: Parameters<typeof i18n.getFixedT>[1]) => ({
    t: i18n.getFixedT(null, ns ?? null),
    i18n,
  }),
}))

import {
  changedFilesToDiffFiles,
  changedFileToDiffFile,
  DiffViewPresentation,
  extractStandaloneDiffChunks,
  extractThreadDiffs,
  formatUptime,
  observeDiffView,
  parseUnifiedDiff,
  readDocumentDiffView,
  resolveSandboxLifecycleAction,
  splitTextAndDiffs,
  summarizeThreadGitStatus,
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
      issueId: null,
      factoryTaskId: null,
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
    return
  }
  if (typeof el.type === 'symbol' && el.props?.children !== undefined) {
    walkTree(el.props.children, visit)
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

beforeEach(async () => {
  await i18n.changeLanguage('zh-CN')
})

afterEach(() => {
  globalThis.MutationObserver = originalMutationObserver
})

afterAll(async () => {
  await i18n.changeLanguage('en')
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

const SAMPLE_CHECKPOINT_FILES: ChangedFile[] = [
  {
    path: 'packages/patterns/src/ContextPanel.tsx',
    previousPath: null,
    status: 'modified',
    binary: false,
    additions: 2,
    deletions: 1,
    url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/88/files#diff-0123456789abcdef',
    blocks: [
      { kind: 'unchanged', count: 12 },
      { kind: 'line', line: { kind: 'context', old: 13, new: 13, text: 'const limit = 10' } },
      { kind: 'line', line: { kind: 'removed', old: 14, new: null, text: 'const mode = "legacy"' } },
      { kind: 'line', line: { kind: 'added', old: null, new: 14, text: 'const mode = "checkpoint"' } },
      { kind: 'unchanged', count: 24 },
      { kind: 'line', line: { kind: 'context', old: 39, new: 39, text: 'return { limit, mode }' } },
      { kind: 'line', line: { kind: 'added', old: null, new: 40, text: '// synced' } },
      { kind: 'unchanged', count: 5 },
    ],
  },
  {
    path: 'packages/patterns/src/CheckpointHelper.ts',
    previousPath: 'packages/patterns/src/LegacyHelper.ts',
    status: 'renamed',
    binary: false,
    additions: 0,
    deletions: 0,
    url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/88/files#diff-fedcba9876543210',
    blocks: [],
  },
  {
    path: 'assets/logo-dark.png',
    previousPath: null,
    status: 'added',
    binary: true,
    additions: 0,
    deletions: 0,
    blocks: [],
  },
  {
    path: 'packages/patterns/src/OldMock.ts',
    previousPath: null,
    status: 'deleted',
    binary: false,
    additions: 0,
    deletions: 1,
    blocks: [
      { kind: 'line', line: { kind: 'removed', old: 1, new: null, text: 'export const mock = true' } },
    ],
  },
]

describe('real Git checkpoint diff conversion and safe GitHub URL guards', () => {
  it('validates safe https://github.com file URLs at @mikka/client boundary and rejects spoofing, credentials, or unsafe schemes', () => {
    expect(
      isSafeGitHubFileUrl(
        'https://github.com/aspectly-labs/Mikka-frontend/pull/42/files#diff-0123456789abcdef',
      ),
    ).toBe(true)
    expect(isSafeGitHubFileUrl('  https://github.com/aspectly-labs/Mikka/blob/main/README.md  ')).toBe(true)

    const unsafeScheme = 'java' + 'script:alert(1)'
    expect(isSafeGitHubFileUrl(unsafeScheme)).toBe(false)
    expect(isSafeGitHubFileUrl('http://github.com/aspectly-labs/Mikka/pull/1/files')).toBe(false)
    expect(isSafeGitHubFileUrl('https://github.com.evil.com/aspectly-labs/Mikka/pull/1/files')).toBe(false)
    expect(isSafeGitHubFileUrl('https://evil.com/https://github.com/aspectly-labs/Mikka')).toBe(false)
    expect(isSafeGitHubFileUrl('https://user:pass@github.com/aspectly-labs/Mikka')).toBe(false)
    expect(isSafeGitHubFileUrl('https://github.com:8443/aspectly-labs/Mikka')).toBe(false)
    expect(isSafeGitHubFileUrl('https://github.com/aspectly-labs\\evil/Mikka')).toBe(false)
    expect(isSafeGitHubFileUrl('https://github.com/aspectly-labs/Mikka with space')).toBe(false)
    expect(isSafeGitHubFileUrl('https://github.com/')).toBe(false)
    expect(isSafeGitHubFileUrl('https://github.com/only-owner')).toBe(false)
    expect(isSafeGitHubFileUrl('')).toBe(false)
    expect(isSafeGitHubFileUrl(null)).toBe(false)
    expect(isSafeGitHubFileUrl(undefined)).toBe(false)
  })

  it('converts boundary-parsed ChangedFile blocks into hunks with unchanged fold dividers and metadata', () => {
    const converted = changedFilesToDiffFiles(SAMPLE_CHECKPOINT_FILES)
    expect(converted).toHaveLength(4)

    const modified = converted[0]
    expect(modified.status).toBe('modified')
    expect(modified.binary).toBe(false)
    expect(modified.additions).toBe(2)
    expect(modified.deletions).toBe(1)
    expect(modified.url).toBe(
      'https://github.com/aspectly-labs/Mikka-frontend/pull/88/files#diff-0123456789abcdef',
    )
    expect(modified.hunks).toEqual([
      {
        header: '',
        unchangedBefore: 12,
        lines: [
          { kind: 'context', text: 'const limit = 10', oldLine: 13, newLine: 13 },
          { kind: 'remove', text: 'const mode = "legacy"', oldLine: 14 },
          { kind: 'add', text: 'const mode = "checkpoint"', newLine: 14 },
        ],
      },
      {
        header: '',
        unchangedBefore: 24,
        unchangedAfter: 5,
        lines: [
          { kind: 'context', text: 'return { limit, mode }', oldLine: 39, newLine: 39 },
          { kind: 'add', text: '// synced', newLine: 40 },
        ],
      },
    ])

    const renamed = converted[1]
    expect(renamed.status).toBe('renamed')
    expect(renamed.previousPath).toBe('packages/patterns/src/LegacyHelper.ts')
    expect(renamed.hunks).toEqual([])

    const binary = converted[2]
    expect(binary.status).toBe('added')
    expect(binary.binary).toBe(true)
    expect(binary.hunks).toEqual([])

    const deleted = converted[3]
    expect(deleted.status).toBe('deleted')
    expect(deleted.url).toBeUndefined()
    expect(deleted.hunks[0].lines).toEqual([{ kind: 'remove', text: 'export const mock = true', oldLine: 1 }])
  })

  it('merges consecutive unchanged blocks and handles unchanged-only checkpoint files', () => {
    const file = changedFileToDiffFile({
      path: 'src/empty-gap.ts',
      previousPath: null,
      status: 'modified',
      binary: false,
      additions: 0,
      deletions: 0,
      blocks: [
        { kind: 'unchanged', count: 4 },
        { kind: 'unchanged', count: 6 },
      ],
    })
    expect(file.hunks).toEqual([{ header: '', lines: [], unchangedBefore: 10 }])
  })

  it('renders checkpoint files with status/binary badges, unchanged fold rows, compact non-duplicated GitHub links, and rename notes in unified and split layouts', () => {
    const files = changedFilesToDiffFiles(SAMPLE_CHECKPOINT_FILES)

    for (const layout of ['unified', 'split'] as const) {
      const tree = DiffViewPresentation({ files, layout, source: 'checkpoint' })
      const elements: ElementNode[] = []
      walkTree(tree, (el) => elements.push(el))

      const viewer = elements.find((el) => el.props?.['data-slot'] === 'diff-viewer')
      expect(viewer?.props?.['data-diff-source']).toBe('checkpoint')
      expect(viewer?.props?.['data-diff-layout']).toBe(layout)

      const dividers = elements.filter((el) => el.props?.['data-slot'] === 'diff-unchanged-divider')
      expect(dividers.map((d) => d.props?.['data-unchanged-count'])).toEqual([12, 24, 5])

      const binaryBadges = elements.filter((el) => el.props?.['data-slot'] === 'diff-file-binary')
      expect(binaryBadges).toHaveLength(1)
      expect(elements.some((el) => el.props?.['data-slot'] === 'diff-binary-notice')).toBe(true)
      expect(elements.some((el) => el.props?.['data-slot'] === 'diff-rename-notice')).toBe(true)

      const statusBadges = elements.filter((el) => el.props?.['data-slot'] === 'diff-file-status')
      expect(statusBadges).toHaveLength(4)

      const links = elements.filter((el) => el.props?.['data-slot'] === 'diff-file-github-link')
      expect(links).toHaveLength(2)
      expect(
        elements.filter((el) => el.type === 'img' && el.props?.['data-provider'] === 'github'),
      ).toHaveLength(2)
      expect(links.every((link) => link.type === 'a' && link.props?.rel === 'noopener noreferrer')).toBe(true)

      // Non-renamed file metadata strip shows only the GitHub link without repeating file.path verbatim
      const metaBars = elements.filter((el) => el.props?.['data-slot'] === 'diff-file-meta')
      expect(metaBars).toHaveLength(2)
      expect(collectText(metaBars[0])).not.toContain('packages/patterns/src/ContextPanel.tsx')
      expect(collectText(metaBars[0])).toContain('在 GitHub 查看')
      expect(collectText(metaBars[1])).toContain('重命名自 packages/patterns/src/LegacyHelper.ts')

      // Ensure zero <a> elements are nested inside Disclosure triggers (WCAG nested-interactive guard)
      const disclosures = elements.filter((el) => el.type === Disclosure)
      for (const disclosure of disclosures) {
        const triggerNodes: ElementNode[] = []
        walkTree(disclosure.props?.trigger, (node) => triggerNodes.push(node))
        expect(triggerNodes.some((node) => node.type === 'a')).toBe(false)
      }

      const text = collectText(tree)
      expect(text).toContain('12 行未修改')
      expect(text).toContain('24 行未修改')
      expect(text).toContain('5 行未修改')
      expect(text).toContain('修改')
      expect(text).toContain('重命名')
      expect(text).toContain('新增')
      expect(text).toContain('删除')
      expect(text).toContain('二进制文件')
      expect(text).toContain('二进制文件暂不支持行级对比')
      expect(text).toContain('重命名自 packages/patterns/src/LegacyHelper.ts')
      expect(text).toContain('文件已重命名，内容无变更')
      expect(text).toContain('在 GitHub 查看')
    }
  })
})

describe('sandbox lifecycle and thread Git status helpers', () => {
  it('resolves pause/resume lifecycle actions strictly for cloud running/paused states only', () => {
    expect(resolveSandboxLifecycleAction('running')).toBe('pause')
    expect(resolveSandboxLifecycleAction('paused')).toBe('resume')
    expect(resolveSandboxLifecycleAction('online')).toBeNull()
    expect(resolveSandboxLifecycleAction('offline')).toBeNull()
    expect(resolveSandboxLifecycleAction('starting')).toBeNull()
    expect(resolveSandboxLifecycleAction('restore')).toBeNull()
    expect(resolveSandboxLifecycleAction('ended')).toBeNull()
    expect(resolveSandboxLifecycleAction('error')).toBeNull()
  })

  it('summarizes online clean, online dirty, detached, offline frozen, and null Git status faithfully', () => {
    const sha = 'a'.repeat(40)
    expect(summarizeThreadGitStatus(null)).toBeNull()

    const cleanStatus: ThreadGitStatus = {
      ok: true,
      kind: 'git_status',
      observedAt: '2026-12-25T16:00:00Z',
      availability: 'online',
      commitSha: sha,
      branch: {
        headSha: sha,
        baseSha: null,
        branch: 'feat/wave4',
        detached: false,
        upstream: { remote: 'origin', branch: 'feat/wave4', ahead: 0, behind: 0 },
      },
      entries: [],
      truncated: false,
    }
    expect(summarizeThreadGitStatus(cleanStatus)).toEqual({
      availability: 'online',
      branchLabel: 'feat/wave4',
      detached: false,
      shortSha: 'aaaaaaa',
      clean: true,
      dirtyCount: 0,
      stagedCount: 0,
      untrackedCount: 0,
      conflictedCount: 0,
      truncated: false,
      ahead: 0,
      behind: 0,
      upstreamLabel: 'origin/feat/wave4',
      offlineReasonLabel: null,
    })

    const dirtyStatus: ThreadGitStatus = {
      ok: true,
      kind: 'git_status',
      observedAt: '2026-12-25T16:05:00Z',
      availability: 'online',
      commitSha: sha,
      branch: {
        headSha: sha,
        baseSha: sha,
        branch: null,
        detached: true,
        upstream: { remote: 'origin', branch: 'main', ahead: 3, behind: 1 },
      },
      entries: [
        {
          path: 'src/a.ts',
          previousPath: null,
          index: 'modified',
          worktree: null,
          conflicted: false,
          untracked: false,
        },
        {
          path: 'src/b.ts',
          previousPath: null,
          index: null,
          worktree: 'untracked',
          conflicted: false,
          untracked: true,
        },
        {
          path: 'src/c.ts',
          previousPath: null,
          index: 'conflicted',
          worktree: 'conflicted',
          conflicted: true,
          untracked: false,
        },
      ],
      truncated: true,
    }
    expect(summarizeThreadGitStatus(dirtyStatus)).toMatchObject({
      branchLabel: '游离 HEAD',
      detached: true,
      clean: false,
      dirtyCount: 3,
      stagedCount: 2,
      untrackedCount: 1,
      conflictedCount: 1,
      truncated: true,
      ahead: 3,
      behind: 1,
      upstreamLabel: 'origin/main',
    })

    const offlineStatus: ThreadGitStatus = {
      ok: true,
      kind: 'git_status',
      observedAt: '2026-12-25T16:10:00Z',
      availability: 'offline',
      frozen: true,
      reason: 'machine_unavailable',
      source: 'checkpoint',
      branch: 'feat/wave4',
      commitSha: sha,
      baseSha: null,
      pullRequest: null,
    }
    expect(summarizeThreadGitStatus(offlineStatus)).toEqual({
      availability: 'offline',
      branchLabel: 'feat/wave4',
      detached: false,
      shortSha: 'aaaaaaa',
      clean: null,
      dirtyCount: 0,
      stagedCount: 0,
      untrackedCount: 0,
      conflictedCount: 0,
      truncated: false,
      ahead: null,
      behind: null,
      upstreamLabel: null,
      offlineReasonLabel: '沙箱未运行，显示已保留快照信息',
    })
  })

  it('localizes diff presentation, uptime, statuses, and Git status helpers in English', async () => {
    await i18n.changeLanguage('en')

    expect(formatUptime(0)).toBe('0s')
    expect(formatUptime(45)).toBe('45s')
    expect(formatUptime(180)).toBe('3m')
    expect(formatUptime(3660)).toBe('1h 1m')
    expect(threadFileStatusLabel('added')).toBe('Added')
    expect(threadFileStatusLabel('renamed')).toBe('Renamed')
    expect(threadMachineStateLabel('running')).toBe('Running')
    expect(threadMachineStateLabel('paused')).toBe('Paused')

    const parsedFallback = parseUnifiedDiff('@@ -1,1 +1,1 @@\n-old\n+new')
    expect(parsedFallback[0]?.path).toBe('Diff snippet')

    const files = changedFilesToDiffFiles(SAMPLE_CHECKPOINT_FILES)
    const splitTree = DiffViewPresentation({ files, layout: 'split', source: 'checkpoint' })
    const text = collectText(splitTree)
    expect(text).toContain('Unified')
    expect(text).toContain('Side by side')
    expect(text).toContain('Before')
    expect(text).toContain('After')
    expect(text).toContain('12 unchanged lines')
    expect(text).toContain('Binary file')
    expect(text).toContain('No line diff for binary files')
    expect(text).toContain('Renamed from packages/patterns/src/LegacyHelper.ts')
    expect(text).toContain('Renamed with no changes')
    expect(text).toContain('View on GitHub')

    const sha = 'a'.repeat(40)
    const detached: ThreadGitStatus = {
      ok: true,
      kind: 'git_status',
      observedAt: '2026-12-25T16:05:00Z',
      availability: 'online',
      commitSha: sha,
      branch: { headSha: sha, baseSha: sha, branch: null, detached: true, upstream: null },
      entries: [],
      truncated: false,
    }
    expect(summarizeThreadGitStatus(detached)?.branchLabel).toBe('Detached HEAD')

    const offline: ThreadGitStatus = {
      ok: true,
      kind: 'git_status',
      observedAt: '2026-12-25T16:10:00Z',
      availability: 'offline',
      frozen: true,
      reason: 'machine_unavailable',
      source: 'checkpoint',
      branch: null,
      commitSha: sha,
      baseSha: null,
      pullRequest: null,
    }
    expect(summarizeThreadGitStatus(offline)).toMatchObject({
      branchLabel: 'Unknown branch',
      offlineReasonLabel: 'Sandbox stopped. Showing snapshot.',
    })
  })
})
