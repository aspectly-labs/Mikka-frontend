import { i18n } from '@mikka/i18n'
import { beforeEach, describe, expect, it } from 'vitest'
import { threadMessages, type Detail } from '@mikka/client'
import {
  codeBlockCopyLabel,
  createMarkdownComponents,
  detectCodeLanguage,
  extractCodeBlockText,
  isSafeMarkdownHref,
  summarizeToolTrace,
} from './MessageRenderer'
import { CodeBlock, splitCodeLines } from './CodeBlock'
import { normalizeToolCalls } from './ToolCallCard'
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

describe('extractCodeBlockText', () => {
  it('strips a single trailing newline while preserving leading indentation and inner blank lines', () => {
    expect(extractCodeBlockText('const x = 1\n')).toBe('const x = 1')
    expect(extractCodeBlockText('const x = 1\r\n')).toBe('const x = 1')
    expect(extractCodeBlockText('  if True:\n    return 1\n\n  return 0\n')).toBe(
      '  if True:\n    return 1\n\n  return 0',
    )
  })

  it('extracts text recursively from nested React-like code nodes without stripping internal newlines', () => {
    const codeElement = {
      type: 'code',
      props: {
        className: 'language-ts',
        children: [
          { type: 'span', props: { children: 'const a = ' } },
          1,
          '\n',
          { type: 'span', props: { children: 'const b = 2\n' } },
        ],
      },
    }
    expect(extractCodeBlockText(codeElement as never)).toBe('const a = 1\nconst b = 2')
  })

  it('handles empty, nullish, and boolean nodes cleanly', () => {
    expect(extractCodeBlockText(null)).toBe('')
    expect(extractCodeBlockText(undefined)).toBe('')
    expect(extractCodeBlockText(false)).toBe('')
    expect(extractCodeBlockText([null, undefined, true, ''])).toBe('')
  })
})

describe('detectCodeLanguage', () => {
  it('parses language labels from code element className and normalizes casing', () => {
    expect(
      detectCodeLanguage({ props: { className: 'language-TypeScript', children: 'const x = 1\n' } }),
    ).toBe('typescript')
    expect(detectCodeLanguage({ props: { className: 'hljs language-tsx line-numbers' } })).toBe('tsx')
    expect(detectCodeLanguage({ props: { className: 'language-c++' } })).toBe('c++')
    expect(detectCodeLanguage({ props: { className: 'language-c#' } })).toBe('c#')
    expect(detectCodeLanguage({ props: { className: 'language-objective-c' } })).toBe('objective-c')
  })

  it('supports arrays, nested elements, HAST properties, and direct class strings', () => {
    expect(
      detectCodeLanguage([null, { props: { className: 'language-bash', children: 'pnpm test\n' } }]),
    ).toBe('bash')
    expect(
      detectCodeLanguage({
        props: {
          children: { props: { className: 'language-rust', children: 'fn main() {}\n' } },
        },
      }),
    ).toBe('rust')
    expect(
      detectCodeLanguage({
        props: { node: { properties: { className: ['hljs', 'language-json'] } } },
      }),
    ).toBe('json')
    expect(detectCodeLanguage('language-python')).toBe('python')
  })

  it('returns null when no language class is present', () => {
    expect(detectCodeLanguage(null)).toBeNull()
    expect(detectCodeLanguage(undefined)).toBeNull()
    expect(detectCodeLanguage('const language = 1')).toBeNull()
    expect(detectCodeLanguage({ props: { className: 'hljs code-line', children: 'plain text' } })).toBeNull()
  })
})

describe('codeBlockCopyLabel', () => {
  it('includes the detected language in the copy button accessible name', () => {
    expect(codeBlockCopyLabel('ts')).toBe('复制 ts 代码')
    expect(codeBlockCopyLabel('typescript')).toBe('复制 typescript 代码')
    expect(codeBlockCopyLabel('c++')).toBe('复制 c++ 代码')
  })

  it('falls back to generic 复制代码 when no language is detected', () => {
    expect(codeBlockCopyLabel(null)).toBe('复制代码')
    expect(codeBlockCopyLabel('')).toBe('复制代码')
  })
})

describe('summarizeToolTrace', () => {
  it('returns null when tools are empty or whitespace-only', () => {
    expect(summarizeToolTrace([])).toBeNull()
    expect(summarizeToolTrace(['', '   '])).toBeNull()
  })

  it('uses the single trimmed tool name when exactly one tool ran', () => {
    expect(summarizeToolTrace(['  read_file  '])).toEqual({
      count: 1,
      label: 'read_file',
      steps: ['read_file'],
      groups: [{ name: 'read_file', count: 1, label: 'read_file' }],
    })
  })

  it('collapses consecutive identical single-tool calls into tool ×N label and single group', () => {
    expect(summarizeToolTrace(['read_file', ' read_file ', 'read_file'])).toEqual({
      count: 3,
      label: 'read_file ×3',
      steps: ['read_file', 'read_file', 'read_file'],
      groups: [{ name: 'read_file', count: 3, label: 'read_file ×3' }],
    })
  })

  it('groups consecutive identical tools within multi-tool sequences while preserving non-adjacent occurrences', () => {
    expect(summarizeToolTrace(['read_file', 'read_file', 'search_code', 'read_file'])).toEqual({
      count: 4,
      label: '执行了 4 个步骤',
      steps: ['read_file', 'read_file', 'search_code', 'read_file'],
      groups: [
        { name: 'read_file', count: 2, label: 'read_file ×2' },
        { name: 'search_code', count: 1, label: 'search_code' },
        { name: 'read_file', count: 1, label: 'read_file' },
      ],
    })
  })

  it('summarizes multiple tool steps as 执行了 N 个步骤 while preserving order and duplicates', () => {
    expect(summarizeToolTrace(['read_file', 'search_code', 'read_file'])).toEqual({
      count: 3,
      label: '执行了 3 个步骤',
      steps: ['read_file', 'search_code', 'read_file'],
      groups: [
        { name: 'read_file', count: 1, label: 'read_file' },
        { name: 'search_code', count: 1, label: 'search_code' },
        { name: 'read_file', count: 1, label: 'read_file' },
      ],
    })
  })

  it('coalesces consecutive WorkThread tool-input-start chunks into a single 执行了 3 个步骤 Disclosure summary', () => {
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
    expect(summarizeToolTrace(coordinatorRows[0].tools)).toEqual({
      count: 3,
      label: '执行了 3 个步骤',
      steps: ['read_file', 'search_code', 'run_tests'],
      groups: [
        { name: 'read_file', count: 1, label: 'read_file' },
        { name: 'search_code', count: 1, label: 'search_code' },
        { name: 'run_tests', count: 1, label: 'run_tests' },
      ],
    })
  })

  it('keeps separate Disclosure traces when prose text splits tool runs in a WorkThread', () => {
    const detail = makeWorkThreadDetail([
      { at: '2026-12-25T00:00:01Z', chunk: { type: 'tool-input-start', toolName: 'read_file' } },
      { at: '2026-12-25T00:00:02Z', chunk: { type: 'text', text: '先读取文件，再运行验证。' } },
      { at: '2026-12-25T00:00:03Z', chunk: { type: 'tool-input-start', toolName: 'edit_file' } },
      { at: '2026-12-25T00:00:04Z', chunk: { type: 'tool-input-start', toolName: 'run_tests' } },
      { at: '2026-12-25T00:00:05Z', chunk: { type: 'text', text: '全部通过。' } },
    ])
    const coordinatorRows = threadMessages(detail).filter((row) => row.from === 'coordinator')
    expect(coordinatorRows).toHaveLength(2)
    expect(summarizeToolTrace(coordinatorRows[0].tools)).toEqual({
      count: 1,
      label: 'read_file',
      steps: ['read_file'],
      groups: [{ name: 'read_file', count: 1, label: 'read_file' }],
    })
    expect(summarizeToolTrace(coordinatorRows[1].tools)).toEqual({
      count: 2,
      label: '执行了 2 个步骤',
      steps: ['edit_file', 'run_tests'],
      groups: [
        { name: 'edit_file', count: 1, label: 'edit_file' },
        { name: 'run_tests', count: 1, label: 'run_tests' },
      ],
    })
  })

  it('localizes tool summaries and code block copy labels in English', async () => {
    await i18n.changeLanguage('en')
    expect(summarizeToolTrace(['read_file', 'search_code', 'run_tests'])).toEqual({
      count: 3,
      label: 'Ran 3 steps',
      steps: ['read_file', 'search_code', 'run_tests'],
      groups: [
        { name: 'read_file', count: 1, label: 'read_file' },
        { name: 'search_code', count: 1, label: 'search_code' },
        { name: 'run_tests', count: 1, label: 'run_tests' },
      ],
    })
    expect(summarizeToolTrace(['read_file', 'read_file', 'read_file'])?.label).toBe('read_file ×3')
    expect(codeBlockCopyLabel('typescript')).toBe('Copy typescript code')
    expect(codeBlockCopyLabel(null)).toBe('Copy code')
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

    const components = createMarkdownComponents('Data table')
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

    const preRender = components.pre as (props: { children?: unknown }) => { type: unknown }
    expect(preRender({ children: 'const ok = true' }).type).toBe(CodeBlock)
  })

  it('splits code block lines cleanly and normalizes legacy string tool traces', () => {
    expect(splitCodeLines('')).toEqual([])
    expect(splitCodeLines('line1\nline2\r\nline3')).toEqual(['line1', 'line2', 'line3'])

    const normalized = normalizeToolCalls([' read_file ', '', 'run_tests'])
    expect(normalized).toHaveLength(2)
    expect(normalized[0]).toMatchObject({ name: 'read_file', status: 'completed' })
    expect(normalized[1]).toMatchObject({ name: 'run_tests', status: 'completed' })
  })
})
