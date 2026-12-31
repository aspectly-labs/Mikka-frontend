import { i18n } from '@mikka/i18n'
import { beforeEach, describe, expect, it } from 'vitest'
import { threadMessages, type Detail } from '@mikka/client'
import { markdownLinks } from './ai-elements/links'
import { isSafeArtifactMarkdownHref as isSafeMarkdownHref } from './artifactHelpers'
import { normalizeToolCalls, summarizeToolGroup } from './ToolCallCard'
import { formatStatusAnnouncement } from './useCopyFeedback'
import { COMPOSER_MAX_LENGTH, COMPOSER_WARN_LENGTH, getComposerCharCount } from './Composer'

beforeEach(async () => {
  await i18n.changeLanguage('zh-CN')
})

function makeWorkThreadDetail(chunks: Detail['chunks']): Detail {
  const id = crypto.randomUUID()
  return {
    thread: {
      id,
      threadId: id,
      issueId: null,
      factoryTaskId: null,
      latestRunId: id,
      prompt: '检查并修复工作线程工具折叠',
      status: 'succeeded',
      stopping: false,
      ownedByCurrentUser: true,
      replyAvailable: true,
      detail: { name: '工具折叠测试' },
    },
    chunks,
    chunksAppend: false,
    chunkCursor: null,
    messages: [],
    historyPage: { chain: id, before: null, count: chunks.length, latest: null, append: false },
  }
}

describe('summarizeToolGroup & threadMessages parts', () => {
  it('returns null when tools are empty or whitespace-only', () => {
    expect(summarizeToolGroup(normalizeToolCalls([]))).toBeNull()
    expect(summarizeToolGroup(normalizeToolCalls(['', '   ']))).toBeNull()
  })

  it('uses the single trimmed tool name when exactly one tool ran', () => {
    expect(summarizeToolGroup(normalizeToolCalls(['  read_file  ']))).toEqual({
      count: 1,
      runningCount: 0,
      errorCount: 0,
      isRunning: false,
      hasError: false,
      singleName: 'read_file',
    })
  })

  it('counts running, errored, and multi-tool sequences accurately', () => {
    expect(
      summarizeToolGroup([
        { id: '1', name: 'read_file', status: 'completed' },
        { id: '2', name: 'search_code', status: 'running' },
        { id: '3', name: 'run_tests', status: 'error' },
      ]),
    ).toEqual({
      count: 3,
      runningCount: 1,
      errorCount: 1,
      isRunning: true,
      hasError: true,
      singleName: null,
    })
  })

  it('coalesces consecutive WorkThread tool-input-start chunks into a single data-tools part', () => {
    const detail = makeWorkThreadDetail([
      { at: '2026-12-25T00:00:01Z', chunk: { type: 'tool-input-start', toolName: 'read_file' } },
      { at: '2026-12-25T00:00:02Z', chunk: { type: 'tool-input-start', toolName: 'search_code' } },
      { at: '2026-12-25T00:00:03Z', chunk: { type: 'tool-input-start', toolName: 'run_tests' } },
      { at: '2026-12-25T00:00:04Z', chunk: { type: 'text-delta', delta: '已完成检查并修复。' } },
    ])
    const rows = threadMessages(detail)
    const coordinatorRows = rows.filter((row) => row.from === 'coordinator')
    expect(coordinatorRows).toHaveLength(1)
    expect(coordinatorRows[0].text).toBe('已完成检查并修复。')
    expect(coordinatorRows[0].tools).toEqual(['read_file', 'search_code', 'run_tests'])
    const toolParts = coordinatorRows[0].parts?.filter((p) => p.type === 'data-tools') ?? []
    expect(toolParts).toHaveLength(1)
    expect(summarizeToolGroup(toolParts[0].data)).toEqual({
      count: 3,
      runningCount: 0,
      errorCount: 0,
      isRunning: false,
      hasError: false,
      singleName: null,
    })
  })

  it('keeps interleaved reasoning, tools, and prose in separate parts under one thread reply', () => {
    const detail = makeWorkThreadDetail([
      {
        at: '2026-12-25T00:00:00Z',
        chunk: { type: 'reasoning-delta', id: 'r1', delta: 'Inspecting workspace.' },
      },
      { at: '2026-12-25T00:00:00Z', chunk: { type: 'reasoning-end', id: 'r1' } },
      { at: '2026-12-25T00:00:01Z', chunk: { type: 'tool-input-start', toolName: 'read_file' } },
      { at: '2026-12-25T00:00:02Z', chunk: { type: 'text', text: '先读取文件，再运行验证。' } },
      { at: '2026-12-25T00:00:03Z', chunk: { type: 'tool-input-start', toolName: 'edit_file' } },
      { at: '2026-12-25T00:00:04Z', chunk: { type: 'tool-input-start', toolName: 'run_tests' } },
      { at: '2026-12-25T00:00:05Z', chunk: { type: 'text', text: '全部通过。' } },
    ])
    const coordinatorRows = threadMessages(detail).filter((row) => row.from === 'coordinator')
    expect(coordinatorRows).toHaveLength(1)
    expect(
      coordinatorRows[0].parts?.map((p) =>
        p.type === 'text'
          ? p.text
          : p.type === 'reasoning'
            ? { reasoning: p.text, state: p.state }
            : p.type === 'data-tools'
              ? p.data.map((call) => call.name)
              : p.data.id,
      ),
    ).toEqual([
      { reasoning: 'Inspecting workspace.', state: 'done' },
      ['read_file'],
      '先读取文件，再运行验证。',
      ['edit_file', 'run_tests'],
      '全部通过。',
    ])
    expect(coordinatorRows[0].text).toEqual('先读取文件，再运行验证。\n\n全部通过。')
    expect(coordinatorRows[0].tools).toEqual(['read_file', 'edit_file', 'run_tests'])
  })
})

describe('formatStatusAnnouncement', () => {
  it('appends a non-breaking space when repeating an identical status for VoiceOver deduplication', () => {
    const first = formatStatusAnnouncement('已复制', '')
    const second = formatStatusAnnouncement('已复制', first)
    const third = formatStatusAnnouncement('已复制', second)
    expect(first).toBe('已复制')
    expect(second).toBe('已复制\u00A0')
    expect(third).toBe('已复制')

    const err1 = formatStatusAnnouncement('复制失败', third)
    const err2 = formatStatusAnnouncement('复制失败', err1)
    expect(err1).toBe('复制失败')
    expect(err2).toBe('复制失败\u00A0')
  })
})

describe('getComposerCharCount', () => {
  it('stays hidden at or below the 8000-character warning threshold', () => {
    expect(getComposerCharCount(0)).toBeNull()
    expect(getComposerCharCount(250)).toBeNull()
    expect(getComposerCharCount(COMPOSER_WARN_LENGTH)).toBeNull()
  })

  it('shows warning count between 8001 and 10000 and marks destructive above 10000', () => {
    expect(getComposerCharCount(COMPOSER_WARN_LENGTH + 1)).toEqual({
      count: 8001,
      limit: COMPOSER_MAX_LENGTH,
      label: '8001 / 10000',
      overLimit: false,
    })
    expect(getComposerCharCount(COMPOSER_MAX_LENGTH)).toEqual({
      count: 10000,
      limit: COMPOSER_MAX_LENGTH,
      label: '10000 / 10000',
      overLimit: false,
    })
    expect(getComposerCharCount(COMPOSER_MAX_LENGTH + 1)).toEqual({
      count: 10001,
      limit: COMPOSER_MAX_LENGTH,
      label: '10001 / 10000',
      overLimit: true,
    })
  })
})

describe('Live steer Composer i18n contract', () => {
  it('exposes EN and zh-CN steer, split-pane, and dispatched thread copy without CJK leaks, Work item, or Run/Conversation terms', async () => {
    const keys = [
      'Follow up or steer…',
      'Steer',
      'Worker task completed',
      'Step details',
      'Dispatched thread',
      'Open thread',
      'View details',
      'You’re all caught up',
    ] as const
    await i18n.changeLanguage('en')
    for (const key of keys) {
      const en = i18n.t(key, { ns: 'factory' })
      expect(en).toBe(key)
      expect(en).not.toMatch(/[\u4e00-\u9fff]/)
      expect(en).not.toMatch(/\bRuns?\b|Work item|Conversation/i)
    }
    expect(i18n.t('Work thread', { ns: 'shell' })).toBe('Work thread')
    await i18n.changeLanguage('zh-CN')
    for (const key of keys) {
      const zh = i18n.t(key, { ns: 'factory' })
      expect(zh).not.toBe(key)
      expect(zh).not.toContain('会话')
      expect(zh).not.toContain('工作项')
    }
    expect(i18n.t('Dispatched thread', { ns: 'factory' })).toBe('已派发线程')
    expect(i18n.t('Open thread', { ns: 'factory' })).toBe('打开线程')
    expect(i18n.t('Work thread', { ns: 'shell' })).toBe('工作线程')
    const factoryBundle = i18n.getResourceBundle('zh-CN', 'factory') as Record<string, string>
    for (const removedKey of ['Dispatched work', 'Work item', 'Open work item']) {
      expect(Object.hasOwn(factoryBundle, removedKey)).toBe(false)
    }
  })
})
describe('MessageRenderer markdown security and CodeBlock boundaries', () => {
  it('allows only http/https links and neutralizes unsafe protocols and images', () => {
    expect(isSafeMarkdownHref('https://example.com/docs')).toBe(true)
    expect(isSafeMarkdownHref('http://localhost:3000')).toBe(true)
    const unsafeHref = ['java', 'script:alert(1)'].join('')
    expect(isSafeMarkdownHref(unsafeHref)).toBe(false)
    expect(isSafeMarkdownHref('data:text/html,<script>alert(1)</script>')).toBe(false)
    expect(isSafeMarkdownHref('vbscript:msgbox(1)')).toBe(false)
    expect(isSafeMarkdownHref('/relative/path')).toBe(false)
    expect(isSafeMarkdownHref(undefined)).toBe(false)

    const components = markdownLinks
    const imgRender = components.img as (props: Record<string, unknown>) => unknown
    expect(imgRender({ src: 'https://example.com/pixel.png', alt: 'tracker' })).toBeNull()

    const linkRender = components.a as (props: { href?: string; children?: unknown }) => {
      type: unknown
      props: Record<string, unknown>
    }
    const safeLink = linkRender({ href: 'https://example.com', children: 'Docs' })
    expect(safeLink.type).toBe('a')
    expect(safeLink.props.target).toBe('_blank')
    expect(safeLink.props.rel).toBe('noopener noreferrer')

    const unsafeLink = linkRender({ href: unsafeHref, children: 'Click' })
    expect(unsafeLink.type).toBe('span')
    expect(unsafeLink.props.href).toBeUndefined()
  })

  it('normalizes tool trace names', () => {
    const normalized = normalizeToolCalls([' read_file ', '', 'run_tests'])
    expect(normalized).toHaveLength(2)
    expect(normalized[0]).toMatchObject({ name: 'read_file', status: 'recorded' })
    expect(normalized[1]).toMatchObject({ name: 'run_tests', status: 'recorded' })
  })
})
